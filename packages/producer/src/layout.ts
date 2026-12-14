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
import {
  chromiumSequence,
  frameIndexOf,
  manifestBase,
  validated,
  verifiedAssets,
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
/** The most regions one request names (D103.3, D103.5; the regions come with KL4). */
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
}

/** One instant measured (D103.3). */
export interface LayoutInstant {
  readonly timeUs: number;
  /** Its index on the composition's frame grid. */
  readonly frame: number;
  /** The SHA-256 of the PNG captured at it: the hash `render-frames` writes for that time (D103.2). */
  readonly frameSha256: string;
  /** The facts of every node but a matte, in paint order (D103.1). */
  readonly nodes: readonly NodeLayout[];
  /** The pixel statistics of the regions of this instant (D103.5): empty until KL4. */
  readonly regions: readonly never[];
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
 * (D103.2, D103.3). The errors are those of `renderFrames`, and
 * `limit-exceeded` naming `layoutInstants` or `layoutNodes`.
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
  const composition = validated(request.document);
  const grid = request.timesUs.map((timeUs) => ({
    index: frameIndexOf(composition, timeUs),
    timeUs,
  }));
  checkDocumentLimits(request.limits, composition, grid.length);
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
  const prepared: PreparedRender = {
    composition,
    assets,
    runtime: request.runtime ?? loadRuntimeBuild(),
    videos: await prepareVideos(composition, assets, tools),
  };
  throwIfCancelled(signal);
  const chromium = request.chromium ?? (await launchChromium());
  try {
    onProgress?.({ event: 'start', frames: grid.length, segments: 0 });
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
      instants.push({ timeUs, frame: index, frameSha256: sha256(png), nodes, regions: [] });
      onProgress?.({
        event: 'frame',
        frame: index,
        done: instants.length,
        frames: grid.length,
      });
      return Promise.resolve();
    });
    const manifest: LayoutManifest = {
      ...manifestBase(prepared, chromium, hostNetworkInterfaces()),
      frames: instants.map(({ frame, timeUs, frameSha256 }) => ({
        index: frame,
        timeUs,
        sha256: frameSha256,
      })),
      blockedRequests,
    };
    return { factsVersion: LAYOUT_FACTS_VERSION, manifest, instants };
  } finally {
    if (request.chromium === undefined) await chromium.browser.close();
  }
}
