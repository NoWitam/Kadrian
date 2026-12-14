/**
 * The layout facts of rendered frames (D103.3): `inspectLayout` renders each
 * instant of a document in the pinned Chromium as `renderFrames` does, and
 * after each capture reads, in the same render page and with the same runtime
 * build, the facts of every node (D103.1, D103.2). Each instant carries the
 * SHA-256 of its PNG, the hash `render-frames` writes for that time, so a host
 * keeps the facts with the picture they describe. Facts describe; they judge
 * nothing (D103.6).
 *
 * Everything that can be checked before a page opens is checked first: the
 * document, the times, the limits of the job and of the facts, and the
 * assets. The number of nodes of every instant is counted on the state the
 * runtime evaluates without a browser, with the metrics of the fonts of the
 * measured nodes, as `segment-keys` does (D92.1).
 *
 * Regions (D103.5) are measured in Node on the picture `export` encodes: the
 * captures of the facts, or, for a document with a transparent clear or a
 * `regionsDocument`, a second render of the regions' instants with a white
 * clear, whose frames are measured and never returned.
 */
import type { NodeLayout } from '@kadrion/renderer-dom';
import { evaluateComposition, type NodeState } from '@kadrion/runtime';

import { hostNetworkInterfaces, launchChromium, type LaunchedChromium } from './environment.js';
import { asProducerError, ProducerError } from './errors.js';
import { pinnedFfmpeg, type FfmpegPaths } from './ffmpeg.js';
import {
  checkAssetLimits,
  checkDocumentLimits,
  failure,
  throwIfCancelled,
  type JobOptions,
} from './job.js';
import { sha256, type RenderManifest } from './manifest.js';
import type { ProducerAssetResolver } from './media-path.js';
import { decodePng, regionStatistics, type RegionStatistics } from './png.js';
import {
  chromiumSequence,
  frameIndexOf,
  manifestBase,
  validated,
  verifiedAssets,
  withWhiteClear,
  type PreparedRender,
  type RenderTimeouts,
} from './render.js';
import { loadRuntimeBuild, type RuntimeBuild } from './runtime.js';
import { measuredFonts } from './segment-keys.js';
import { prepareVideos, videoNodes } from './video.js';

/** The version of the shape and the rules of the facts (D103.7): it rises when a fact changes. */
export const LAYOUT_FACTS_VERSION = 1;
/** The most instants one request measures (D103.3). */
export const MAX_LAYOUT_INSTANTS = 64;
/** The most nodes in the state of any instant of a request (D103.3). */
export const MAX_LAYOUT_NODES = 512;
/** The most regions one request names (D103.3, D103.5). */
export const MAX_LAYOUT_REGIONS = 256;

export interface LayoutRequest extends RenderTimeouts, JobOptions {
  readonly document: unknown;
  /** Bytes for every asset, or a path for a video or an audio asset (D14, D64.1). */
  readonly resolveAsset: ProducerAssetResolver;
  /** Frame times of the composition, measured in this order (D28.4). */
  readonly timesUs: readonly number[];
  /** A browser from `launchChromium` to reuse; otherwise one is launched and closed. */
  readonly chromium?: LaunchedChromium;
  readonly runtime?: RuntimeBuild;
  /** The pinned executables; required when the document has video nodes (D50.5). */
  readonly ffmpeg?: FfmpegPaths;
  /** Rectangles of whole frame pixels whose pixel statistics each instant answers (D103.5). */
  readonly regions?: readonly LayoutRegion[];
  /**
   * A document the host derives, of the same canvas, frame rate, and duration,
   * whose frames the regions are measured on instead (D103.5).
   */
  readonly regionsDocument?: unknown;
}

/** A region of D103.5: whole frame pixels at a time of `timesUs`. */
export interface LayoutRegion {
  readonly timeUs: number;
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

export type { RegionStatistics } from './png.js';

/** One instant measured (D103.3). */
export interface LayoutInstant {
  readonly timeUs: number;
  /** Its index on the composition's frame grid. */
  readonly frame: number;
  /** The SHA-256 of the PNG captured at it: the hash `render-frames` writes for that time (D103.2). */
  readonly frameSha256: string;
  /** The facts of every node but a matte, in paint order (D103.1). */
  readonly nodes: readonly NodeLayout[];
  /** The pixel statistics of the regions of this instant, in the order of the request (D103.5). */
  readonly regions: readonly RegionStatistics[];
}

/** The manifest of a measurement: the render manifest's base with the frames measured (D103.3). */
export type LayoutManifest = Omit<RenderManifest, 'preset' | 'ffmpeg'>;

/** What `inspectLayout` answers (D103.3). */
export interface LayoutResult {
  readonly factsVersion: typeof LAYOUT_FACTS_VERSION;
  readonly manifest: LayoutManifest;
  /** In the order of `timesUs`. */
  readonly instants: readonly LayoutInstant[];
}

function invalid(message: string): ProducerError {
  return new ProducerError('layout-request-invalid', `${message} (D103.3).`);
}

/** Checks each region against the canvas and the times measured (D103.3). */
function checkRegions(
  regions: readonly LayoutRegion[],
  timesUs: readonly number[],
  canvas: { readonly width: number; readonly height: number },
): void {
  const times = new Set(timesUs);
  regions.forEach((region, index) => {
    const name = `Region ${String(index)}`;
    const { x, y, width, height } = region;
    if (![x, y, width, height].every((value) => Number.isSafeInteger(value))) {
      throw invalid(`${name} is not in whole pixels`);
    }
    if (width <= 0 || height <= 0) throw invalid(`${name} has no area`);
    if (x < 0 || y < 0 || x + width > canvas.width || y + height > canvas.height) {
      throw invalid(
        `${name} is not inside the canvas of ${String(canvas.width)} × ${String(canvas.height)}`,
      );
    }
    if (!times.has(region.timeUs)) {
      throw invalid(`${name} is at ${String(region.timeUs)}, which is not one of timesUs`);
    }
  });
}

function tooMany(name: string, value: number, limit: number): ProducerError {
  return new ProducerError(
    'limit-exceeded',
    `${name} is ${String(value)}, more than the limit of ${String(limit)} (D103.3).`,
  );
}

/** The nodes of a state at any depth: a group's children and an instance's nodes included. */
export function stateNodeCount(nodes: readonly NodeState[]): number {
  let count = 0;
  for (const node of nodes) {
    count += 1;
    if (node.type === 'group') count += node.children.length;
    if (node.type === 'instance') count += stateNodeCount(node.nodes);
  }
  return count;
}

/**
 * Renders each of `timesUs` and reads its layout facts after its capture
 * (D103.2, D103.3), and the pixel statistics of the regions (D103.5). The
 * errors are those of `renderFrames`, `limit-exceeded` naming
 * `layoutInstants`, `layoutRegions`, or `layoutNodes`, and
 * `layout-request-invalid`.
 */
export async function inspectLayout(request: LayoutRequest): Promise<LayoutResult> {
  try {
    return await layoutOf(request);
  } catch (reason) {
    throw failure(reason, request.signal);
  }
}

async function layoutOf(request: LayoutRequest): Promise<LayoutResult> {
  const { signal, onProgress } = request;
  throwIfCancelled(signal);
  if (request.timesUs.length > MAX_LAYOUT_INSTANTS) {
    throw tooMany('layoutInstants', request.timesUs.length, MAX_LAYOUT_INSTANTS);
  }
  const regions = request.regions ?? [];
  if (regions.length > MAX_LAYOUT_REGIONS) {
    throw tooMany('layoutRegions', regions.length, MAX_LAYOUT_REGIONS);
  }
  const composition = validated(request.document);
  const grid = request.timesUs.map((timeUs) => ({
    index: frameIndexOf(composition, timeUs),
    timeUs,
  }));
  checkRegions(regions, request.timesUs, composition);
  const derived = request.regionsDocument === undefined ? null : validated(request.regionsDocument);
  if (
    derived !== null &&
    (derived.width !== composition.width ||
      derived.height !== composition.height ||
      JSON.stringify(derived.fps) !== JSON.stringify(composition.fps) ||
      derived.durationUs !== composition.durationUs)
  ) {
    throw invalid(
      'The regionsDocument has another canvas, frame rate, or duration than the document',
    );
  }
  // The regions' own pass: a derived document, or a transparent clear, which
  // `export` encodes over white (D89.2); only the instants that have regions.
  const regionTimes = new Set(regions.map(({ timeUs }) => timeUs));
  const secondPass =
    regions.length > 0 && (derived !== null || composition.clear === 'transparent')
      ? grid.filter(({ timeUs }) => regionTimes.has(timeUs))
      : [];
  checkDocumentLimits(request.limits, composition, grid.length + secondPass.length);
  const assets = await verifiedAssets(composition, request.resolveAsset, request.limits);
  checkAssetLimits(request.limits, assets);
  const fonts = measuredFonts(composition, assets);
  for (const { timeUs } of grid) {
    let nodes: number;
    try {
      const state = evaluateComposition(composition, timeUs, fonts);
      nodes = state.scenes.reduce((total, scene) => total + stateNodeCount(scene.nodes), 0);
    } catch (reason) {
      throw asProducerError(reason);
    }
    if (nodes > MAX_LAYOUT_NODES) throw tooMany('layoutNodes', nodes, MAX_LAYOUT_NODES);
  }
  const tools =
    request.ffmpeg !== undefined && videoNodes(composition).length > 0
      ? await pinnedFfmpeg(request.ffmpeg)
      : null;
  const runtime = request.runtime ?? loadRuntimeBuild();
  const prepared: PreparedRender = {
    composition,
    assets,
    runtime,
    videos: await prepareVideos(composition, assets, tools),
  };
  let regionsPrepared: PreparedRender | null = null;
  if (secondPass.length > 0) {
    const source = derived ?? composition;
    const sourceAssets =
      derived === null
        ? assets
        : await verifiedAssets(derived, request.resolveAsset, request.limits);
    if (derived !== null) checkAssetLimits(request.limits, sourceAssets);
    const sourceTools =
      derived === null
        ? tools
        : request.ffmpeg !== undefined && videoNodes(derived).length > 0
          ? await pinnedFfmpeg(request.ffmpeg)
          : null;
    const white = withWhiteClear(source);
    regionsPrepared = {
      composition: white,
      assets: sourceAssets,
      runtime,
      videos: await prepareVideos(white, sourceAssets, sourceTools),
    };
  }
  const regionsAt = (timeUs: number): readonly LayoutRegion[] =>
    regions.filter((region) => region.timeUs === timeUs);
  const measure = (png: Uint8Array, timeUs: number): RegionStatistics[] => {
    const wanted = regionsAt(timeUs);
    if (wanted.length === 0) return [];
    const image = decodePng(png);
    return wanted.map((region) => regionStatistics(image, region));
  };
  throwIfCancelled(signal);
  const chromium = request.chromium ?? (await launchChromium());
  try {
    const frames = grid.length + secondPass.length;
    onProgress?.({ event: 'start', frames, segments: 0 });
    const facts = new Map<number, readonly NodeLayout[]>();
    const instants: LayoutInstant[] = [];
    const { blockedRequests } = await chromiumSequence(chromium, {
      ...request,
      capture: 'reference',
      afterCapture: async (session, { timeUs }) => {
        facts.set(instants.length, await session.layout(timeUs));
      },
    })(prepared, grid, ({ index, timeUs, png }) => {
      const nodes = facts.get(instants.length);
      if (nodes === undefined) throw new ProducerError('page-error', 'No layout facts were read.');
      facts.delete(instants.length);
      instants.push({
        timeUs,
        frame: index,
        frameSha256: sha256(png),
        nodes,
        regions: regionsPrepared === null ? measure(png, timeUs) : [],
      });
      onProgress?.({ event: 'frame', frame: index, done: instants.length, frames });
      return Promise.resolve();
    });
    const measured = new Map<number, RegionStatistics[]>();
    let blockedSecond: readonly string[] = [];
    if (regionsPrepared !== null) {
      // Its frames are measured and never returned (D103.5).
      const second = await chromiumSequence(chromium, {
        ...request,
        capture: 'reference',
      })(regionsPrepared, secondPass, ({ index, timeUs, png }) => {
        measured.set(timeUs, measure(png, timeUs));
        onProgress?.({
          event: 'frame',
          frame: index,
          done: instants.length + measured.size,
          frames,
        });
        return Promise.resolve();
      });
      blockedSecond = second.blockedRequests;
    }
    const answered =
      regionsPrepared === null
        ? instants
        : instants.map((instant) => ({ ...instant, regions: measured.get(instant.timeUs) ?? [] }));
    const manifest: LayoutManifest = {
      ...manifestBase(prepared, chromium, hostNetworkInterfaces()),
      frames: instants.map(({ frame, timeUs, frameSha256 }) => ({
        index: frame,
        timeUs,
        sha256: frameSha256,
      })),
      blockedRequests: [...blockedRequests, ...blockedSecond],
    };
    return { factsVersion: LAYOUT_FACTS_VERSION, manifest, instants: answered };
  } finally {
    if (request.chromium === undefined) await chromium.browser.close();
  }
}
