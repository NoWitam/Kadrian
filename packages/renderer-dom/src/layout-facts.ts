/**
 * Layout facts of a rendered frame (D103.1): for every node of the state, in
 * the order of paint, where its element lies in frame pixels, how much of it
 * is outside the frame, cut, or covered and by which nodes, its effective
 * opacity, and for a text or captions its size in pixels and its lines. The
 * facts are read from the tree that `frame` wrote for the same instant, after
 * its capture (D86.2), and from the browser that painted it: computed styles,
 * `elementsFromPoint`, and `Range.getClientRects`. Nothing is written: no
 * style, no element, and the only objects created are `Range` objects that are
 * never inserted. Nothing is kept between calls; the host lends the computed
 * styles, as it lends the timer and the font constructor (D20.2).
 *
 * Facts describe; they judge nothing (D103.6).
 */
import type { CaptionsNodeState, CompositionState, NodeState } from '@kadrion/runtime';
import { INSTANCE_PATH_SEPARATOR } from '@kadrion/schema';

import { RenderError } from './errors.js';
import { MATTE_ATTRIBUTE } from './masks.js';
import {
  CAPTION_LINE_BOX_ATTRIBUTE,
  CAPTION_PAGE_ATTRIBUTE,
  CAPTION_UNDERLINE_ATTRIBUTE,
  CAPTION_WORD_ATTRIBUTE,
  CAPTION_WORD_BOX_ATTRIBUTE,
  NODE_ATTRIBUTE,
  TEXT_BOX_ATTRIBUTE,
  TEXT_LINE_ATTRIBUTE,
} from './mount.js';
import { mountedNodes } from './render.js';
import { LAYOUT_MESSAGE, LAYOUT_REPLY_MESSAGE, MAX_ELEMENT_TEXT_RUNS } from './sandbox.js';
import { frameOf, mountedDisabled, ownValue, type CustomHtmlHost } from './synchronize.js';

export { MAX_ELEMENT_TEXT_RUNS };

/** The points of the coverage grid along each side of a node's box (D103.1): 8 × 8. */
export const COVERAGE_GRID = 8;
/** The most covering nodes `coveredBy` lists (D103.1). */
export const MAX_COVERED_BY = 8;

/** An axis-aligned rectangle in frame pixels, the composition's top-left corner at `(0, 0)`. */
export interface LayoutRect {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

/**
 * The 64 points of a node's own box (D103.1), as shares of 1: `outsideFrame`
 * outside the canvas; `cut` inside it where the hit test does not reach the
 * node; `covered` where it does but another drawing node lies above it;
 * `visibleShare` the rest. The four add up to 1 before they are rounded.
 */
export interface NodeCoverage {
  readonly outsideFrame: number;
  readonly cut: number;
  readonly covered: number;
  readonly visibleShare: number;
  /** At most 8, by their share (largest first, then by paint order). */
  readonly coveredBy: readonly {
    readonly id: string;
    readonly path: readonly string[];
    readonly share: number;
  }[];
}

/**
 * The runs of text a Custom HTML element's shell reports (D103.4). They are
 * the author's word: a host never relies on them for safety or isolation.
 * `no-reply` (the host's timer expired) and `invalid-reply` have no runs.
 */
export interface ElementTextRuns {
  readonly source: 'element';
  readonly status: 'ok' | 'no-reply' | 'invalid-reply';
  readonly runs: readonly {
    readonly x: number;
    readonly y: number;
    readonly width: number;
    readonly height: number;
    readonly fontPx: number;
    /** `null` when the computed colour is in another form than `rgb()` or `rgba()`. */
    readonly color: readonly [number, number, number, number] | null;
  }[];
  readonly truncated: boolean;
}

/**
 * The facts of one node at one instant (D103.1). A node that is not drawn has
 * every geometric fact `null`; a group has no box of its own. The members of a
 * text and captions, and of Custom HTML, are present on those types alone.
 */
export interface NodeLayout {
  /** The node's own ID; inside an instance its document ID, the last part of its path (D76). */
  readonly id: string;
  /** The schema's node type. */
  readonly type: NodeState['type'];
  /** The IDs of the instances around the node, outermost first; empty in a scene (D76). */
  readonly path: readonly string[];
  /** From 0 at the bottom: the order of the node elements in the tree. */
  readonly paintOrder: number;
  /** Whether its element is painted (`visibility` is `visible`). */
  readonly drawn: boolean;
  /** The corners of its border box: top left, top right, bottom right, bottom left. */
  readonly quad:
    | readonly [
        { readonly x: number; readonly y: number },
        { readonly x: number; readonly y: number },
        { readonly x: number; readonly y: number },
        { readonly x: number; readonly y: number },
      ]
    | null;
  /** The axis-aligned rectangle around `quad`. */
  readonly box: LayoutRect | null;
  /** The product of the computed opacity of its element and of every ancestor up to the stage. */
  readonly effectiveOpacity: number;
  /** A mask or a matte from the state (D75); neither is in the coverage. */
  readonly masked: 'mask' | 'matte' | null;
  readonly coverage: NodeCoverage | null;
  /** A text and captions: the computed `font-size` times the scale of the accumulated transform. */
  readonly fontPx?: number | null;
  /** A text and captions: the computed colour as `[r, g, b, a]`. */
  readonly color?: readonly [number, number, number, number] | null;
  /** A text and captions: one rectangle per line box (of the page shown). */
  readonly lines?: readonly LayoutRect[] | null;
  /** Captions: the page shown and the word being spoken, from the state (D57.4). */
  readonly page?: number | null;
  readonly spokenWord?: number | null;
  /** Captions: every word of the page shown, by its index in the node's words. */
  readonly words?: readonly { readonly index: number; readonly rect: LayoutRect }[] | null;
  /** Captions: the box of the spoken word when it is painted (shown, and of some area). */
  readonly highlight?: LayoutRect | null;
  /**
   * Custom HTML: the runs its shell reports (D103.4); `null` when the element
   * is not drawn or the tree was mounted with Custom HTML disabled (D36).
   */
  readonly textRuns?: ElementTextRuns | null;
}

/** The part of a computed style declaration that the measurement reads. */
export interface ComputedStyle {
  getPropertyValue(property: string): string;
}

/**
 * What the host lends `layoutFacts` (D103.2): what it lends `frame`, and the
 * computed style of an element of the render page, which its window answers
 * (`getComputedStyle`). The renderer reaches no window of its own (D24).
 */
export interface LayoutHost extends CustomHtmlHost {
  readonly computedStyle: (element: Element) => ComputedStyle;
}

// --- numbers ----------------------------------------------------------------

/**
 * `value` rounded to `digits` decimals, half away from zero, on its exact
 * decimal value (`toFixed`), with `-0` written as `0` (D103.1).
 */
export function roundTo(value: number, digits: number): number {
  const magnitude = Number(Math.abs(value).toFixed(digits));
  const signed = value < 0 ? -magnitude : magnitude;
  return signed === 0 ? 0 : signed;
}

/** A length: 0.01 px. */
function px(value: number): number {
  return roundTo(value, 2);
}

/** A share or an opacity: 0.0001. */
function share(value: number): number {
  return roundTo(value, 4);
}

/** The number of a computed length in pixels, `0` for anything else (`auto`). */
export function pixels(text: string): number {
  const value = Number.parseFloat(text);
  return Number.isFinite(value) ? value : 0;
}

/** A computed colour, `rgb(r, g, b)` or `rgba(r, g, b, a)`, as `[r, g, b, a]`; `null` in any other form. */
export function parseColor(text: string): readonly [number, number, number, number] | null {
  const match = /^rgba?\(([^)]*)\)$/.exec(text.trim());
  if (match === null) return null;
  const parts = (match[1] ?? '')
    .split(/[\s,/]+/)
    .filter((part) => part !== '')
    .map(Number);
  if ((parts.length !== 3 && parts.length !== 4) || parts.some((part) => !Number.isFinite(part))) {
    return null;
  }
  const [r = 0, g = 0, b = 0, a = 1] = parts;
  return [r, g, b, share(a)];
}

// --- the accumulated transform ----------------------------------------------

/**
 * A projective map of the plane, row by row: `(x, y, 1)` goes to
 * `(m0 x + m1 y + m2, m3 x + m4 y + m5, m6 x + m7 y + m8)`, divided by the
 * last. Every element flattens its children into its plane (`transform-style:
 * flat`), so the map of a chain is the product of each element's 4 × 4 matrix
 * without its row and column of z.
 */
export type PlaneMatrix = readonly [
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number,
];

export const IDENTITY: PlaneMatrix = Object.freeze([1, 0, 0, 0, 1, 0, 0, 0, 1]);

/**
 * A computed `transform` as the sixteen numbers of a CSS `matrix3d`, column by
 * column: `none`, `matrix(a, b, c, d, e, f)`, or `matrix3d(…)`, the resolved
 * forms of a computed style. Any other text is not a computed transform.
 */
export function parseTransform(text: string): readonly number[] {
  const trimmed = text.trim();
  if (trimmed === 'none' || trimmed === '') {
    return [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
  }
  const match = /^(matrix|matrix3d)\(([^)]*)\)$/.exec(trimmed);
  const values = (match?.[2] ?? '').split(',').map((part) => Number(part.trim()));
  if (
    match === null ||
    values.some((value) => !Number.isFinite(value)) ||
    values.length !== (match[1] === 'matrix' ? 6 : 16)
  ) {
    throw new RenderError(
      'state-mismatch',
      `The computed transform ${JSON.stringify(text)} is not a matrix (D103.1).`,
    );
  }
  if (match[1] === 'matrix3d') return values;
  const [a = 1, b = 0, c = 0, d = 1, e = 0, f = 0] = values;
  return [a, b, 0, 0, c, d, 0, 0, 0, 0, 1, 0, e, f, 0, 1];
}

/**
 * The plane map of one element: its computed transform about its
 * `transform-origin` (x, y, z), at its offset in its parent (left, top).
 */
export function elementMatrix(
  transform: readonly number[],
  origin: readonly [number, number, number],
  offset: readonly [number, number],
): PlaneMatrix {
  const m = (index: number): number => transform[index] ?? 0;
  const [ox, oy, oz] = origin;
  // The point moved by -origin, transformed (z = -oz in), z dropped.
  const wx = m(3);
  const wy = m(7);
  const w0 = m(15) - m(3) * ox - m(7) * oy - m(11) * oz;
  const x0 = m(12) - m(0) * ox - m(4) * oy - m(8) * oz;
  const y0 = m(13) - m(1) * ox - m(5) * oy - m(9) * oz;
  // Then moved by the origin and the offset, in homogeneous coordinates.
  const tx = offset[0] + ox;
  const ty = offset[1] + oy;
  return [
    m(0) + tx * wx,
    m(4) + tx * wy,
    x0 + tx * w0,
    m(1) + ty * wx,
    m(5) + ty * wy,
    y0 + ty * w0,
    wx,
    wy,
    w0,
  ];
}

/** `outer · inner`: first `inner`, then `outer`. */
export function multiply(outer: PlaneMatrix, inner: PlaneMatrix): PlaneMatrix {
  const out: number[] = [];
  for (let row = 0; row < 3; row += 1) {
    for (let column = 0; column < 3; column += 1) {
      let sum = 0;
      for (let k = 0; k < 3; k += 1) {
        sum += (outer[row * 3 + k] ?? 0) * (inner[k * 3 + column] ?? 0);
      }
      out.push(sum);
    }
  }
  return out as unknown as PlaneMatrix;
}

/** A point mapped with the perspective divide. */
export function mapPoint(matrix: PlaneMatrix, x: number, y: number): { x: number; y: number } {
  const [a, b, c, d, e, f, g, h, i] = matrix;
  const w = g * x + h * y + i;
  return { x: (a * x + b * y + c) / w, y: (d * x + e * y + f) / w };
}

/**
 * The scale of the map at a point: the square root of the absolute
 * determinant of its Jacobian there, which for a projective map is
 * `det(M) / w³` (D103.1).
 */
export function scaleAt(matrix: PlaneMatrix, x: number, y: number): number {
  const [a, b, c, d, e, f, g, h, i] = matrix;
  const determinant = a * (e * i - f * h) - b * (d * i - f * g) + c * (d * h - e * g);
  const w = g * x + h * y + i;
  return Math.sqrt(Math.abs(determinant / (w * w * w)));
}

// --- the measurement --------------------------------------------------------

/** A rectangle by its edges in frame pixels: `x0` left, `y0` top, `x1` right, `y1` bottom. */
interface Rect {
  readonly x0: number;
  readonly y0: number;
  readonly x1: number;
  readonly y1: number;
}

/** How client coordinates of the render page relate to frame pixels: the stage's corner and scale. */
interface FrameSpace {
  readonly x: number;
  readonly y: number;
  readonly scale: number;
  readonly width: number;
  readonly height: number;
}

/** What the first pass reads of one node; the coverage of the second pass reads it of the others. */
interface Measured {
  readonly element: HTMLElement;
  readonly state: NodeState;
  readonly id: string;
  readonly path: readonly string[];
  readonly paintOrder: number;
  readonly drawn: boolean;
  /** Any node but a group and an instance's box. */
  readonly drawing: boolean;
  readonly opacity: number;
  /** The map from the element's own box to frame pixels, and the box's size; `null` without a box. */
  readonly matrix: PlaneMatrix | null;
  readonly size: { readonly width: number; readonly height: number } | null;
  /** The lines of a text or captions, in frame pixels, unrounded. */
  readonly lines: readonly Rect[];
}

/** The painted boxes behind a text or captions (D69, D70), which cover like its lines. */
const BOX_ATTRIBUTES = [
  TEXT_BOX_ATTRIBUTE,
  CAPTION_LINE_BOX_ATTRIBUTE,
  CAPTION_WORD_BOX_ATTRIBUTE,
  CAPTION_UNDERLINE_ATTRIBUTE,
] as const;

function union(rects: readonly Rect[]): Rect | null {
  if (rects.length === 0) return null;
  return {
    x0: Math.min(...rects.map((rect) => rect.x0)),
    y0: Math.min(...rects.map((rect) => rect.y0)),
    x1: Math.max(...rects.map((rect) => rect.x1)),
    y1: Math.max(...rects.map((rect) => rect.y1)),
  };
}

function layoutRect(rect: Rect): LayoutRect {
  return {
    x: px(rect.x0),
    y: px(rect.y0),
    width: px(rect.x1 - rect.x0),
    height: px(rect.y1 - rect.y0),
  };
}

/** The text nodes under `node`, in tree order. */
function textNodes(node: Node, out: Text[] = []): Text[] {
  for (const child of node.childNodes) {
    // 3: a text node; 1: an element (the constants of `Node`, whose realm may differ).
    if (child.nodeType === 3) out.push(child as Text);
    else if (child.nodeType === 1) textNodes(child, out);
  }
  return out;
}

/**
 * The measurement of one call: the host's computed styles, the page's
 * document, and the frame's space. Everything it holds lives for the call.
 */
function measurer(root: Element, host: LayoutHost) {
  const document = root.ownerDocument;
  const stage = root.firstElementChild as HTMLElement;
  const style = (element: Element): ComputedStyle => host.computedStyle(element);
  const stageRect = stage.getBoundingClientRect();
  const width = pixels(style(stage).getPropertyValue('width'));
  const height = pixels(style(stage).getPropertyValue('height'));
  const space: FrameSpace = {
    x: stageRect.x,
    y: stageRect.y,
    scale: width > 0 && stageRect.width > 0 ? stageRect.width / width : 1,
    width,
    height,
  };
  // A client rectangle by its corner and size: `top` is not read, as it names the top window too (D24).
  const fromClient = (rect: { x: number; y: number; width: number; height: number }): Rect => ({
    x0: (rect.x - space.x) / space.scale,
    y0: (rect.y - space.y) / space.scale,
    x1: (rect.x + rect.width - space.x) / space.scale,
    y1: (rect.y + rect.height - space.y) / space.scale,
  });
  const range = document.createRange();
  /** The client rectangles of characters `start` to `end` of a text node, in frame pixels. */
  const textRects = (text: Text, start = 0, end = text.data.length): Rect[] => {
    if (end <= start) return [];
    range.setStart(text, start);
    range.setEnd(text, end);
    return [...range.getClientRects()]
      .filter((rect) => rect.width > 0 && rect.height > 0)
      .map(fromClient);
  };
  return { document, stage, style, space, fromClient, textRects };
}

type Measurer = ReturnType<typeof measurer>;

/** The plane map from an element's own box to the stage, and the product of the opacities on the way. */
function accumulated(
  element: Element,
  { stage, style }: Measurer,
): { matrix: PlaneMatrix; opacity: number } {
  let matrix = IDENTITY;
  let opacity = 1;
  for (
    let current: Element | null = element;
    current !== null && current !== stage;
    current = current.parentElement
  ) {
    const computed = style(current);
    const origin = computed
      .getPropertyValue('transform-origin')
      .split(/\s+/)
      .map((part) => pixels(part));
    const placed = computed.getPropertyValue('position');
    const offset: [number, number] =
      placed === 'absolute' || placed === 'relative'
        ? [pixels(computed.getPropertyValue('left')), pixels(computed.getPropertyValue('top'))]
        : [0, 0];
    const own = elementMatrix(
      parseTransform(computed.getPropertyValue('transform')),
      [origin[0] ?? 0, origin[1] ?? 0, origin[2] ?? 0],
      offset,
    );
    matrix = multiply(own, matrix);
    const value = Number.parseFloat(computed.getPropertyValue('opacity'));
    opacity *= Number.isFinite(value) ? value : 1;
  }
  return { matrix, opacity };
}

/** The size of an element's border box, untransformed. */
function borderBox(element: Element, { style }: Measurer): { width: number; height: number } {
  const computed = style(element);
  const sum = (...properties: string[]): number =>
    properties.reduce((total, property) => total + pixels(computed.getPropertyValue(property)), 0);
  return {
    width: sum('width', 'padding-left', 'padding-right', 'border-left-width', 'border-right-width'),
    height: sum(
      'height',
      'padding-top',
      'padding-bottom',
      'border-top-width',
      'border-bottom-width',
    ),
  };
}

/**
 * The lines of a text (D103.1): one per measured line element when it has
 * them (a frame, a number, D83, D91.2), else one per line of its text, which
 * is never wrapped (`white-space: pre`), split at its line feeds across the
 * text nodes of its fragments (D69). A line without a character has none.
 */
function textLinesOf(element: HTMLElement, measure: Measurer): Rect[] {
  const measured = [...element.children].filter((child) => child.hasAttribute(TEXT_LINE_ATTRIBUTE));
  if (measured.length > 0) {
    return measured.flatMap((line) => {
      const merged = union(textNodes(line).flatMap((text) => measure.textRects(text)));
      return merged === null ? [] : [merged];
    });
  }
  const lines: Rect[][] = [[]];
  for (const text of textNodes(element)) {
    let start = 0;
    for (;;) {
      const feed = text.data.indexOf('\n', start);
      const end = feed < 0 ? text.data.length : feed;
      lines[lines.length - 1]?.push(...measure.textRects(text, start, end));
      if (feed < 0) break;
      lines.push([]);
      start = feed + 1;
    }
  }
  return lines.flatMap((rects) => {
    const merged = union(rects);
    return merged === null ? [] : [merged];
  });
}

/** The element of the page a captions node shows, or `null`. */
function shownPage(element: HTMLElement, page: number | null): HTMLElement | null {
  if (page === null) return null;
  return element.querySelector<HTMLElement>(`[${CAPTION_PAGE_ATTRIBUTE}="${String(page)}"]`);
}

/** The lines of the page a captions node shows: each line element of the page (D57, D70). */
function captionLinesOf(element: HTMLElement, state: CaptionsNodeState, measure: Measurer): Rect[] {
  const page = shownPage(element, state.page);
  if (page === null) return [];
  return [...page.children].flatMap((line) => {
    const merged = union(textNodes(line).flatMap((text) => measure.textRects(text)));
    return merged === null ? [] : [merged];
  });
}

/** The words of the page shown and the box of the spoken word when it is painted (D57, D70). */
function captionWordsOf(
  element: HTMLElement,
  state: CaptionsNodeState,
  measure: Measurer,
): { words: { index: number; rect: LayoutRect }[]; highlight: LayoutRect | null } {
  const page = shownPage(element, state.page);
  if (page === null) return { words: [], highlight: null };
  const words = [...page.querySelectorAll(`[${CAPTION_WORD_ATTRIBUTE}]`)].flatMap((word) => {
    const merged = union(textNodes(word).flatMap((text) => measure.textRects(text)));
    const index = Number(word.getAttribute(CAPTION_WORD_ATTRIBUTE));
    return merged === null ? [] : [{ index, rect: layoutRect(merged) }];
  });
  let highlight: LayoutRect | null = null;
  if (state.word !== null) {
    const box = page
      .querySelector(`[${CAPTION_WORD_ATTRIBUTE}="${String(state.word)}"]`)
      ?.querySelector(`:scope > [${CAPTION_WORD_BOX_ATTRIBUTE}]`);
    // Painted: shown, and of some area (a word scaled to nothing has none).
    const rect = box?.getBoundingClientRect();
    if (
      box != null &&
      rect !== undefined &&
      rect.width > 0 &&
      rect.height > 0 &&
      measure.style(box).getPropertyValue('display') !== 'none'
    ) {
      highlight = layoutRect(measure.fromClient(rect));
    }
  }
  return { words, highlight };
}

/** The state's own ID split into the node's document ID and the instances around it (D76). */
function splitPath(stateId: string): { id: string; path: string[] } {
  const parts = stateId.split(INSTANCE_PATH_SEPARATOR);
  return { id: parts.at(-1) ?? stateId, path: parts.slice(0, -1) };
}

function maskedOf(state: NodeState): 'mask' | 'matte' | null {
  if (!('mask' in state)) return null;
  if (state.mask.kind !== 'none') return 'mask';
  return state.matte.kind === 'node' ? 'matte' : null;
}

/** Whether a frame point lies in a rectangle, edges included. */
function inside(rect: Rect, x: number, y: number): boolean {
  return x >= rect.x0 && x <= rect.x1 && y >= rect.y0 && y <= rect.y1;
}

/**
 * The coverage of one node on its grid of 8 × 8 points (D103.1, D103.8): each
 * point the centre of a cell of its box, mapped like its corners; outside the
 * canvas, or hit-tested with `elementsFromPoint` in client coordinates.
 */
function coverageOf(
  node: Measured,
  byElement: ReadonlyMap<Element, Measured>,
  measure: Measurer,
): NodeCoverage | null {
  const { matrix, size } = node;
  if (matrix === null || size === null) return null;
  const { space, document } = measure;
  let outside = 0;
  let cut = 0;
  let covered = 0;
  const coverers = new Map<Measured, number>();
  const ownerOf = (element: Element): Measured | undefined => {
    const owner = element.closest(`[${NODE_ATTRIBUTE}]`);
    return owner === null ? undefined : byElement.get(owner);
  };
  for (let row = 0; row < COVERAGE_GRID; row += 1) {
    for (let column = 0; column < COVERAGE_GRID; column += 1) {
      const point = mapPoint(
        matrix,
        ((column + 0.5) / COVERAGE_GRID) * size.width,
        ((row + 0.5) / COVERAGE_GRID) * size.height,
      );
      if (!(point.x >= 0 && point.x < space.width && point.y >= 0 && point.y < space.height)) {
        outside += 1;
        continue;
      }
      const stack = document.elementsFromPoint(
        space.x + point.x * space.scale,
        space.y + point.y * space.scale,
      );
      const at = stack.findIndex((element) => ownerOf(element) === node);
      if (at < 0) {
        cut += 1;
        continue;
      }
      const here = new Set<Measured>();
      for (const element of stack.slice(0, at)) {
        const other = ownerOf(element);
        if (
          other === undefined ||
          other === node ||
          !other.drawing ||
          other.opacity <= 0 ||
          node.element.contains(other.element)
        ) {
          continue;
        }
        // A text or captions covers inside its lines, or with a box painted behind them.
        const textual = other.state.type === 'text' || other.state.type === 'captions';
        if (
          textual &&
          !other.lines.some((line) => inside(line, point.x, point.y)) &&
          !BOX_ATTRIBUTES.some((attribute) => element.hasAttribute(attribute))
        ) {
          continue;
        }
        here.add(other);
      }
      if (here.size > 0) covered += 1;
      for (const other of here) coverers.set(other, (coverers.get(other) ?? 0) + 1);
    }
  }
  const points = COVERAGE_GRID * COVERAGE_GRID;
  const visible = points - outside - cut - covered;
  return {
    outsideFrame: share(outside / points),
    cut: share(cut / points),
    covered: share(covered / points),
    visibleShare: share(visible / points),
    coveredBy: [...coverers]
      .sort(([a, countA], [b, countB]) => countB - countA || a.paintOrder - b.paintOrder)
      .slice(0, MAX_COVERED_BY)
      .map(([other, count]) => ({ id: other.id, path: other.path, share: share(count / points) })),
  };
}

/**
 * The layout facts of every node that `state` evaluates, except a matte (it
 * is never drawn by itself, D75), in the order of paint (D103.1). `root` holds
 * the tree that `frame` rendered for the same state, which `mountedNodes`
 * checks first; a mismatch throws a `RenderError` and nothing is read.
 */
export function measureLayout(
  root: Element,
  state: CompositionState,
  host: LayoutHost,
): NodeLayout[] {
  const mounted = mountedNodes(root, state).filter(
    ({ element }) => !element.hasAttribute(MATTE_ATTRIBUTE),
  );
  const measure = measurer(root, host);
  const measured: Measured[] = mounted.map(({ element, state: node }, paintOrder) => {
    const { id, path } = splitPath(node.id);
    const drawn = measure.style(element).getPropertyValue('visibility') === 'visible';
    const { matrix, opacity } = accumulated(element, measure);
    const boxed = drawn && node.type !== 'group';
    const lines =
      !drawn || (node.type !== 'text' && node.type !== 'captions')
        ? []
        : node.type === 'text'
          ? textLinesOf(element, measure)
          : captionLinesOf(element, node, measure);
    return {
      element,
      state: node,
      id,
      path,
      paintOrder,
      drawn,
      drawing: node.type !== 'group' && node.type !== 'instance',
      opacity,
      matrix: boxed ? matrix : null,
      size: boxed ? borderBox(element, measure) : null,
      lines,
    };
  });
  const byElement = new Map(measured.map((node) => [node.element as Element, node]));
  return measured.map((node) => factsOf(node, byElement, measure));
}

function factsOf(
  node: Measured,
  byElement: ReadonlyMap<Element, Measured>,
  measure: Measurer,
): NodeLayout {
  const { matrix, size, element, state } = node;
  let quad: NodeLayout['quad'] = null;
  let box: LayoutRect | null = null;
  if (matrix !== null && size !== null) {
    const corners = [
      mapPoint(matrix, 0, 0),
      mapPoint(matrix, size.width, 0),
      mapPoint(matrix, size.width, size.height),
      mapPoint(matrix, 0, size.height),
    ] as const;
    box = layoutRect({
      x0: Math.min(...corners.map(({ x }) => x)),
      y0: Math.min(...corners.map(({ y }) => y)),
      x1: Math.max(...corners.map(({ x }) => x)),
      y1: Math.max(...corners.map(({ y }) => y)),
    });
    const [a, b, c, d] = corners.map(({ x, y }) => ({ x: px(x), y: px(y) }));
    if (a !== undefined && b !== undefined && c !== undefined && d !== undefined) {
      quad = [a, b, c, d];
    }
  }
  const facts: NodeLayout = {
    id: node.id,
    type: state.type,
    path: node.path,
    paintOrder: node.paintOrder,
    drawn: node.drawn,
    quad,
    box,
    effectiveOpacity: share(node.opacity),
    masked: maskedOf(state),
    coverage: coverageOf(node, byElement, measure),
  };
  if (state.type === 'custom-html') return { ...facts, textRuns: null };
  if (state.type !== 'text' && state.type !== 'captions') return facts;
  const computed = measure.style(element);
  const textual = {
    fontPx:
      matrix === null || size === null
        ? null
        : px(
            pixels(computed.getPropertyValue('font-size')) *
              scaleAt(matrix, size.width / 2, size.height / 2),
          ),
    color: parseColor(computed.getPropertyValue('color')),
    lines: node.drawn ? node.lines.map(layoutRect) : null,
  };
  if (state.type === 'text') return { ...facts, ...textual };
  const { words, highlight } = node.drawn
    ? captionWordsOf(element, state, measure)
    : { words: null, highlight: null };
  return {
    ...facts,
    ...textual,
    page: state.page,
    spokenWord: state.word,
    words,
    highlight,
  };
}

// --- text inside Custom HTML (D103.4) ----------------------------------------

/** The keys of a reply, sorted. */
const REPLY_KEYS = 'instanceId,requestId,runs,timeUs,truncated,type,version';
/** The keys of a run, sorted. */
const RUN_KEYS = 'color,fontPx,height,width,x,y';
/** The largest magnitude of a number in a run (D103.4). */
const RUN_LIMIT = 100_000;

type ElementRun = ElementTextRuns['runs'][number];

interface Asked {
  readonly index: number;
  readonly instanceId: string;
  readonly frame: HTMLIFrameElement;
  readonly timeUs: number;
  readonly matrix: PlaneMatrix;
}

function plainObject(value: unknown): value is object {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function keysOf(value: object): string {
  return Object.keys(value).sort().join(',');
}

function bounded(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && Math.abs(value) <= RUN_LIMIT;
}

function runColor(value: unknown): readonly [number, number, number, number] | null | undefined {
  if (value === null) return null;
  if (!Array.isArray(value) || value.length !== 4) return undefined;
  const [r, g, b, a] = value as unknown[];
  const channel = (part: unknown): part is number =>
    typeof part === 'number' && Number.isFinite(part) && part >= 0 && part <= 255;
  if (!channel(r) || !channel(g) || !channel(b)) return undefined;
  if (typeof a !== 'number' || !Number.isFinite(a) || a < 0 || a > 1) return undefined;
  return [r, g, b, a];
}

/** One run of a reply, in the element's own pixels; `undefined` when it breaks D103.4. */
function runOf(value: unknown): ElementRun | undefined {
  if (!plainObject(value) || keysOf(value) !== RUN_KEYS) return undefined;
  const [x, y, width, height, fontPx] = ['x', 'y', 'width', 'height', 'fontPx'].map((key) =>
    ownValue(value, key),
  );
  if (!bounded(x) || !bounded(y) || !bounded(width) || !bounded(height) || !bounded(fontPx)) {
    return undefined;
  }
  if (width < 0 || height < 0 || fontPx < 0) return undefined;
  const color = runColor(ownValue(value, 'color'));
  if (color === undefined) return undefined;
  return { x, y, width, height, fontPx, color };
}

/**
 * A reply to `asked`: `null` when it is not one (another type, element,
 * request, or time: it is ignored, as a stray acknowledgement is), `invalid`
 * when it is one but breaks D103.4, or its runs.
 */
export function readLayoutReply(
  data: unknown,
  asked: { readonly instanceId: string; readonly requestId: number; readonly timeUs: number },
): { runs: ElementRun[]; truncated: boolean } | 'invalid' | null {
  if (!plainObject(data)) return null;
  if (
    ownValue(data, 'type') !== LAYOUT_REPLY_MESSAGE ||
    ownValue(data, 'instanceId') !== asked.instanceId ||
    ownValue(data, 'requestId') !== asked.requestId ||
    ownValue(data, 'timeUs') !== asked.timeUs
  ) {
    return null;
  }
  if (keysOf(data) !== REPLY_KEYS || ownValue(data, 'version') !== 1) return 'invalid';
  const runs = ownValue(data, 'runs');
  const truncated = ownValue(data, 'truncated');
  if (
    !Array.isArray(runs) ||
    runs.length > MAX_ELEMENT_TEXT_RUNS ||
    typeof truncated !== 'boolean'
  ) {
    return 'invalid';
  }
  const read: ElementRun[] = [];
  for (const run of runs as unknown[]) {
    const one = runOf(run);
    if (one === undefined) return 'invalid';
    read.push(one);
  }
  return { runs: read, truncated };
}

/** A run of the element's own pixels, mapped to frame pixels by its frame's transform (D103.4). */
function mappedRun(matrix: PlaneMatrix, run: ElementRun): ElementRun {
  const corners = [
    mapPoint(matrix, run.x, run.y),
    mapPoint(matrix, run.x + run.width, run.y),
    mapPoint(matrix, run.x + run.width, run.y + run.height),
    mapPoint(matrix, run.x, run.y + run.height),
  ];
  const rect = layoutRect({
    x0: Math.min(...corners.map(({ x }) => x)),
    y0: Math.min(...corners.map(({ y }) => y)),
    x1: Math.max(...corners.map(({ x }) => x)),
    y1: Math.max(...corners.map(({ y }) => y)),
  });
  const scale = scaleAt(matrix, run.x + run.width / 2, run.y + run.height / 2);
  const color =
    run.color === null
      ? null
      : ([px(run.color[0]), px(run.color[1]), px(run.color[2]), share(run.color[3])] as const);
  return { ...rect, fontPx: px(run.fontPx * scale), color };
}

/**
 * The runs of text of every drawn Custom HTML element of `nodes` (D103.4):
 * posts `kadrion:layout` to each element's frame, as `kadrion:time` is posted
 * (D23.3), and waits for the replies with the timer the host lends. A reply is
 * taken only from that element's window, with the origin `null`. When every
 * element answered, or the timer expired (`no-reply` for the rest), it
 * resolves with `nodes`, `textRuns` filled in. Nothing fails the call: an
 * element answers for itself. `nodes` is what `measureLayout` returned for the
 * same `root`, `state`, and host.
 */
export function readElementText(
  root: Element,
  state: CompositionState,
  host: LayoutHost,
  nodes: readonly NodeLayout[],
): Promise<NodeLayout[]> {
  return new Promise<NodeLayout[]>((resolve) => {
    const out = [...nodes];
    const mounted = mountedNodes(root, state).filter(
      ({ element }) => !element.hasAttribute(MATTE_ATTRIBUTE),
    );
    if (mountedDisabled(root)) {
      resolve(out);
      return;
    }
    const measure = measurer(root, host);
    const asked: Asked[] = [];
    mounted.forEach(({ element, state: node, sceneTimeUs }, index) => {
      if (node.type !== 'custom-html' || out[index]?.drawn !== true) return;
      const frame = frameOf(element, node.id);
      asked.push({
        index,
        instanceId: node.id,
        frame,
        timeUs: sceneTimeUs,
        matrix: accumulated(frame, measure).matrix,
      });
    });
    if (asked.length === 0) {
      resolve(out);
      return;
    }
    const waiting = new Set(asked);
    const answer = (entry: Asked, textRuns: ElementTextRuns): void => {
      const facts = out[entry.index];
      if (facts !== undefined) out[entry.index] = { ...facts, textRuns };
      waiting.delete(entry);
    };
    const run = { settled: false, cancelTimer: (): void => undefined };
    const settle = (): void => {
      run.settled = true;
      host.messageTarget.removeEventListener('message', onMessage);
      run.cancelTimer();
      resolve(out);
    };
    function onMessage(event: MessageEvent): void {
      if (run.settled || event.origin !== 'null') return;
      const entry = [...waiting].find(({ frame }) => frame.contentWindow === event.source);
      if (entry === undefined) return;
      const reply = readLayoutReply(event.data, { ...entry, requestId: host.requestId });
      if (reply === null) return;
      answer(
        entry,
        reply === 'invalid'
          ? { source: 'element', status: 'invalid-reply', runs: [], truncated: false }
          : {
              source: 'element',
              status: 'ok',
              runs: reply.runs.map((one) => mappedRun(entry.matrix, one)),
              truncated: reply.truncated,
            },
      );
      if (waiting.size === 0) settle();
    }
    const expire = (): void => {
      if (run.settled) return;
      for (const entry of [...waiting]) {
        answer(entry, { source: 'element', status: 'no-reply', runs: [], truncated: false });
      }
      settle();
    };
    host.messageTarget.addEventListener('message', onMessage);
    const cancel = host.startTimer(expire);
    if (run.settled) {
      cancel();
      return;
    }
    run.cancelTimer = cancel;
    for (const entry of asked) {
      // Directly to this frame's window, never broadcast: its origin is opaque (D23.3).
      entry.frame.contentWindow?.postMessage(
        {
          type: LAYOUT_MESSAGE,
          version: 1,
          instanceId: entry.instanceId,
          requestId: host.requestId,
          timeUs: entry.timeUs,
        },
        '*',
      );
    }
  });
}
