/**
 * The render check of `check_custom_html` (D78): one Custom HTML element of a
 * document, rendered alone at sampled times of its lifetime twice — the second
 * time in the reverse order — in the pinned Chromium of the Producer, frames
 * compared byte for byte. A frame that differs between the two renders shows
 * state the element keeps from frame to frame, or reads from a clock the
 * managed clock does not drive; a time it does not answer, or a document it
 * navigates to, ends a render and is reported as such. It renders through
 * `renderFrames`, so the element meets exactly the page, the shell, and the
 * time contract of every render (D23, D28).
 */
import {
  frameCount,
  placedCustomHtml,
  frameToTimeUs,
  validateComposition,
  type CustomHtmlNode,
  type ValidatedComposition,
} from '@kadrion/schema';

import type { LaunchedChromium } from './environment.js';
import { ProducerError } from './errors.js';
import type { ProducerAssetResolver } from './media-path.js';
import { renderFrames, type RenderResult, type RenderTimeouts } from './render.js';
import type { RuntimeBuild } from './runtime.js';

/** The ID of the background of the document of the element alone. */
const CHECK_BACKGROUND = 'check-background';

/** How many times of the element's lifetime the check renders, unless a request says otherwise. */
export const CUSTOM_HTML_CHECK_SAMPLES = 5;

export interface CustomHtmlCheckRequest extends RenderTimeouts {
  readonly document: unknown;
  /**
   * The ID of a Custom HTML node of the document: of a scene, a group, or a
   * definition, whose every placement is checked, or the path of one placement
   * (D104.4).
   */
  readonly nodeId: string;
  /** Bytes for the element's fonts and assets (D14, D94.3). */
  readonly resolveAsset: ProducerAssetResolver;
  /** How many times to sample, from 1 to the number of frames of the element; 5 by default. */
  readonly samples?: number;
  readonly chromium?: LaunchedChromium;
  readonly runtime?: RuntimeBuild;
}

/** One problem a render showed (D78). */
export interface CustomHtmlCheckProblem {
  readonly code:
    | 'no-acknowledgement'
    | 'navigated'
    | 'refused'
    | 'too-large'
    | 'frames-differ'
    | 'render-failed';
  /** The time of the element, from its start, it concerns; `null` when it concerns no one time. */
  readonly timeUs: number | null;
  readonly message: string;
}

/** What the render check found (D78). */
export interface CustomHtmlCheck {
  /**
   * The times of the element it rendered, from its start, in the order of the
   * first render; of the first placement where definitions place it (D104.4).
   */
  readonly timesUs: readonly number[];
  readonly problems: readonly CustomHtmlCheckProblem[];
}

/** What the check renders with; a test passes a fake (not exported by the package). */
export type CheckRender = (request: Parameters<typeof renderFrames>[0]) => Promise<RenderResult>;

type AnyNode =
  | ValidatedComposition['scenes'][number]['nodes'][number]
  | Extract<
      ValidatedComposition['scenes'][number]['nodes'][number],
      { type: 'group' }
    >['children'][number];

/** The node `nodeId` among `nodes` and the children of their groups, or `null`. */
function findNode(nodes: readonly AnyNode[], nodeId: string): AnyNode | null {
  for (const node of nodes) {
    if (node.id === nodeId) return node;
    if (node.type === 'group') {
      const found = findNode(node.children, nodeId);
      if (found !== null) return found;
    }
  }
  return null;
}

/** One frame of a Custom HTML element that the check renders: its path and its node (D104.4). */
export interface CustomHtmlPlacement {
  /** Its ID in a scene, its path where an instance places it (D76.3). */
  readonly path: string;
  /** The node, of the instance's instantiated definition where an instance places it (D77). */
  readonly node: CustomHtmlNode;
}

/**
 * The frames of the Custom HTML node `nodeId` that the check renders (D93,
 * D104.4): the node of a scene or a group; else every placement that a
 * definition makes of it, named by `nodeId` as its path or as the document ID
 * of the node it places, each with the instance's values; else the node of a
 * definition that no instance shows, as the definition holds it. Another type
 * of node, or none, is `invalid-document`.
 */
export function customHtmlPlacements(
  composition: ValidatedComposition,
  nodeId: string,
): CustomHtmlPlacement[] {
  const holders = [
    ...composition.scenes.map((scene) => scene.nodes),
    ...composition.definitions.map((definition) => definition.nodes as readonly AnyNode[]),
  ];
  const found = holders.map((nodes) => findNode(nodes, nodeId)).find((node) => node !== null);
  if (found != null && found.type !== 'custom-html') {
    throw new ProducerError(
      'invalid-document',
      `Node "${nodeId}" is a ${found.type} node, not Custom HTML.`,
    );
  }
  const inScene = composition.scenes.some((scene) => findNode(scene.nodes, nodeId) !== null);
  if (inScene && found?.type === 'custom-html') return [{ path: nodeId, node: found }];
  const placed = placedCustomHtml(composition)
    .filter(
      ({ instances, node }) =>
        instances.length > 0 &&
        (node.id === nodeId || node.id.slice(node.id.lastIndexOf('/') + 1) === nodeId),
    )
    .map(({ node }) => ({ path: node.id, node }));
  if (placed.length > 0) return placed;
  if (found?.type === 'custom-html') return [{ path: nodeId, node: found }];
  throw new ProducerError('invalid-document', `No Custom HTML node has the ID "${nodeId}".`);
}

/** The fonts and assets of an element, an asset parameter's asset included, each once (D94.3, D104.5). */
export function customHtmlAssetIds(node: CustomHtmlNode): string[] {
  const ids = [...node.fontAssetIds, ...node.assetIds];
  for (const parameter of node.parameters) {
    if (parameter.type === 'asset' && !ids.includes(parameter.value)) ids.push(parameter.value);
  }
  return ids;
}

/**
 * A document of the element alone: the canvas and the frame rate of its
 * document, one scene as long as the element, which starts at 0 at the
 * top-left corner, unscaled, unrotated, unflipped, opaque, and unanimated, over a mid
 * grey background on a white clear, so that white and black content both show, and its fonts
 * and assets as the only assets (D94.3). The managed clock counts from the node's start (D78), so
 * the element sees the times it sees in its document.
 */
export function customHtmlCheckDocument(
  composition: ValidatedComposition,
  node: CustomHtmlNode,
): unknown {
  const own = new Set(customHtmlAssetIds(node));
  // A placed element is checked under its document ID, the last segment of its path, which
  // seeds its clock as its path's frame does (D104.4); a scene holds no path.
  const id = node.id.slice(node.id.lastIndexOf('/') + 1);
  return {
    schemaVersion: composition.schemaVersion,
    width: composition.width,
    height: composition.height,
    safeArea: { fromTop: 0, fromRight: 0, fromBottom: 0, fromLeft: 0 },
    clear: 'white',
    fps: composition.fps,
    durationUs: node.durationUs,
    assets: composition.assets.filter((asset) => own.has(asset.id)),
    scenes: [
      {
        id: 'check',
        durationUs: node.durationUs,
        nodes: [
          {
            id: id === CHECK_BACKGROUND ? `${CHECK_BACKGROUND}-1` : CHECK_BACKGROUND,
            type: 'background',
            startUs: 0,
            durationUs: node.durationUs,
            color: '#808080',
            animations: [],
          },
          {
            ...node,
            id,
            startUs: 0,
            position: { x: 0, y: 0 },
            scale: { x: 1, y: 1 },
            rotation: 0,
            origin: { x: 0, y: 0 },
            flip: { x: false, y: false },
            corners: {
              topLeft: { x: 0, y: 0 },
              topRight: { x: 0, y: 0 },
              bottomRight: { x: 0, y: 0 },
              bottomLeft: { x: 0, y: 0 },
            },
            opacity: 1,
            animations: [],
          },
        ],
        clips: [],
        transitions: [],
        effects: [],
      },
    ],
    clips: [],
    transitions: [],
    definitions: [],
    template: { inputs: [], bindings: [], conditions: [], repeats: [] },
  };
}

/** `samples` frame times spread over `frames` frames: the first, the last, and evenly between. */
export function sampledTimes(frames: number, fps: number, samples: number): number[] {
  const count = Math.min(samples, frames);
  const indices = new Set<number>();
  for (let at = 0; at < count; at += 1) {
    indices.add(count === 1 ? 0 : Math.round((at * (frames - 1)) / (count - 1)));
  }
  return [...indices].sort((a, b) => a - b).map((frame) => frameToTimeUs(frame, fps));
}

function problemOf(reason: unknown): CustomHtmlCheckProblem {
  const message = reason instanceof Error ? reason.message : String(reason);
  if (reason instanceof ProducerError && reason.code === 'custom-html-timeout') {
    return { code: 'no-acknowledgement', timeUs: null, message };
  }
  if (reason instanceof ProducerError && reason.code === 'custom-html-navigated') {
    return { code: 'navigated', timeUs: null, message };
  }
  if (reason instanceof ProducerError && reason.code === 'custom-html-refused') {
    return { code: 'refused', timeUs: null, message };
  }
  if (reason instanceof ProducerError && reason.code === 'custom-html-too-large') {
    return { code: 'too-large', timeUs: null, message };
  }
  return { code: 'render-failed', timeUs: null, message };
}

/** `checkCustomHtml` on the given render. */
export async function checkCustomHtmlWith(
  request: CustomHtmlCheckRequest,
  render: CheckRender,
): Promise<CustomHtmlCheck> {
  // A template is checked too: the document of the element alone has no template.
  const result = validateComposition(request.document);
  if (!result.ok) {
    const details = result.errors.map(({ path, message }) => `${path}: ${message}`).join('; ');
    throw new ProducerError('invalid-document', `The document is not valid: ${details}`);
  }
  const composition = result.composition;
  const placements = customHtmlPlacements(composition, request.nodeId);
  const samples = request.samples ?? CUSTOM_HTML_CHECK_SAMPLES;
  if (!Number.isSafeInteger(samples) || samples < 1) {
    throw new ProducerError(
      'invalid-document',
      `samples must be a whole number from 1, got ${String(samples)}.`,
    );
  }
  // Once per placement, each with its own values, a problem named by its path (D104.4).
  let timesUs: readonly number[] = [];
  const problems: CustomHtmlCheckProblem[] = [];
  for (const [index, { path, node }] of placements.entries()) {
    const checked = await checkOne(request, render, composition, node, samples);
    if (index === 0) timesUs = checked.timesUs;
    const named = path.includes('/');
    for (const problem of checked.problems) {
      problems.push(
        named ? { ...problem, message: `The placement "${path}": ${problem.message}` } : problem,
      );
    }
  }
  return Object.freeze({ timesUs, problems });
}

/** The check of one frame of an element: its document alone, forward and backward (D78). */
async function checkOne(
  request: CustomHtmlCheckRequest,
  render: CheckRender,
  composition: ValidatedComposition,
  node: CustomHtmlNode,
  samples: number,
): Promise<CustomHtmlCheck> {
  const document = customHtmlCheckDocument(composition, node);
  const timesUs = sampledTimes(
    frameCount(node.durationUs, composition.fps),
    composition.fps,
    samples,
  );
  const pass = async (
    order: readonly number[],
  ): Promise<Map<number, Uint8Array> | CustomHtmlCheckProblem> => {
    try {
      const { frames } = await render({
        document,
        resolveAsset: request.resolveAsset,
        timesUs: order,
        ...(request.chromium === undefined ? {} : { chromium: request.chromium }),
        ...(request.runtime === undefined ? {} : { runtime: request.runtime }),
        ...(request.ackTimeoutMs === undefined ? {} : { ackTimeoutMs: request.ackTimeoutMs }),
        ...(request.pageTimeoutMs === undefined ? {} : { pageTimeoutMs: request.pageTimeoutMs }),
        ...(request.presentationTimeoutMs === undefined
          ? {}
          : { presentationTimeoutMs: request.presentationTimeoutMs }),
      });
      return new Map(frames.map(({ timeUs, png }) => [timeUs, png]));
    } catch (reason) {
      return problemOf(reason);
    }
  };
  const forward = await pass(timesUs);
  if (!(forward instanceof Map)) return { timesUs, problems: [forward] };
  const backward = await pass([...timesUs].reverse());
  if (!(backward instanceof Map)) return { timesUs, problems: [backward] };
  const problems: CustomHtmlCheckProblem[] = [];
  for (const timeUs of timesUs) {
    const a = forward.get(timeUs);
    const b = backward.get(timeUs);
    if (a === undefined || b === undefined || !Buffer.from(a).equals(Buffer.from(b))) {
      problems.push({
        code: 'frames-differ',
        timeUs,
        message: `The frame at ${String(timeUs)} µs of the element differs between a render forward and one backward: it keeps state from frame to frame, or reads a clock the managed clock does not drive.`,
      });
    }
  }
  return { timesUs, problems };
}

/**
 * Renders one Custom HTML element of `document` alone at sampled times of its
 * lifetime, forward and then backward, and reports a time it did not answer, a
 * navigation, and every frame that differs between the two renders (D78).
 * An element that definitions place is checked once per placement, with each
 * instance's values, and a problem of one names its path (D104.4). An invalid
 * document or a node that is not Custom HTML rejects with `invalid-document`; a
 * failed render is a problem of the report.
 */
export function checkCustomHtml(request: CustomHtmlCheckRequest): Promise<CustomHtmlCheck> {
  return checkCustomHtmlWith(request, renderFrames);
}
