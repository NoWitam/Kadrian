/**
 * The layout facts of a rendered frame (D103.1), in jsdom with a stubbed
 * browser: computed styles from the inline styles the renderer wrote, a hit
 * test of the elements' boxes in reverse tree order (the order of paint, D103
 * Context), and the rectangles of text at 10 px a character and 20 px a line.
 * The pinned test measures the same against the pinned Chromium. Here: the
 * order of the nodes, the path inside two instances of one definition, a
 * group without a box, a matte left out, a node not drawn, the shares of the
 * grid, a node above with opacity 0 that covers nothing, a text that covers
 * only inside its lines, `coveredBy` and its order, the rounding, the plane
 * maps, and that nothing is written.
 */
import { evaluateComposition } from '@kadrion/runtime';
import type { ValidatedComposition } from '@kadrion/schema';
import { compositingComposition, nestedComposition } from '@kadrion/test-fixtures';
import { afterEach, describe, expect, it } from 'vitest';

import {
  elementMatrix,
  IDENTITY,
  mapPoint,
  measureLayout,
  multiply,
  parseColor,
  parseTransform,
  readLayoutReply,
  roundTo,
  scaleAt,
  type ComputedStyle,
  type LayoutHost,
  type NodeLayout,
  type PlaneMatrix,
} from '../src/layout-facts.js';
import { mountComposition } from '../src/mount.js';
import { layoutFacts } from '../src/page.js';
import { renderState } from '../src/render.js';
import { frameFor, hostDouble } from './elements.js';
import { installMessaging, loadSrcdoc, type Messaging } from './messaging.js';
import {
  createRoot,
  createWindow,
  derived,
  DISABLED,
  reference,
  referenceUrls,
  TRUSTED,
  validated,
  type DraftNode,
} from './support.js';

/** A URL for every picture and font of a document; the stubbed browser loads none of them. */
function urlsOf(composition: ValidatedComposition): Record<string, string> {
  return Object.fromEntries(
    composition.assets
      .filter(({ type }) => type === 'image' || type === 'font' || type === 'svg')
      .map(({ id }) => [id, 'data:,']),
  );
}

// --- the stubbed browser -----------------------------------------------------

const CHARACTER_PX = 10;
const LINE_PX = 20;

function inlineOf(element: Element, property: string): string {
  return (element as HTMLElement).style.getPropertyValue(property);
}

/** An inline declaration of the element or its nearest ancestor that has one. */
function inherited(element: Element, property: string, fallback: string): string {
  for (let current: Element | null = element; current !== null; current = current.parentElement) {
    const value = inlineOf(current, property);
    if (value !== '') return value;
  }
  return fallback;
}

/** The size of an element: its inline width and height, or for a text 10 px a character and 20 px a line. */
function sizeOf(element: Element): { width: number; height: number } {
  const width = inlineOf(element, 'width');
  const height = inlineOf(element, 'height');
  if (width !== '' || height !== '') {
    return { width: Number.parseFloat(width) || 0, height: Number.parseFloat(height) || 0 };
  }
  if (element.hasAttribute('data-kadrion-node') && element.localName === 'div') {
    const lines = element.textContent.split('\n');
    return {
      width: Math.max(...lines.map((line) => line.length)) * CHARACTER_PX,
      height: lines.length * LINE_PX,
    };
  }
  return { width: 0, height: 0 };
}

/** The inline transform as a computed `matrix(…)`: translations in px or %, rotations, and scales. */
function computedTransform(element: Element): string {
  const text = inlineOf(element, 'transform');
  if (text === '' || text === 'none') return 'none';
  const { width, height } = sizeOf(element);
  let matrix = [1, 0, 0, 1, 0, 0];
  const apply = ([a, b, c, d, e, f]: number[]): void => {
    const [A = 1, B = 0, C = 0, D = 1, E = 0, F = 0] = matrix;
    matrix = [
      A * (a ?? 1) + C * (b ?? 0),
      B * (a ?? 1) + D * (b ?? 0),
      A * (c ?? 0) + C * (d ?? 1),
      B * (c ?? 0) + D * (d ?? 1),
      A * (e ?? 0) + C * (f ?? 0) + E,
      B * (e ?? 0) + D * (f ?? 0) + F,
    ];
  };
  const length = (value: string, base: number): number =>
    value.endsWith('%') ? (Number.parseFloat(value) / 100) * base : Number.parseFloat(value);
  for (const [, name, args] of text.matchAll(/(\w+)\(([^)]*)\)/g)) {
    const parts = (args ?? '').split(',').map((part) => part.trim());
    if (name === 'translate') {
      apply([1, 0, 0, 1, length(parts[0] ?? '0', width), length(parts[1] ?? '0', height)]);
    } else if (name === 'scale') {
      const x = Number(parts[0]);
      apply([x, 0, 0, Number(parts[1] ?? parts[0]), 0, 0]);
    } else if (name === 'rotate') {
      const angle = (Number.parseFloat(parts[0] ?? '0') * Math.PI) / 180;
      apply([Math.cos(angle), Math.sin(angle), -Math.sin(angle), Math.cos(angle), 0, 0]);
    } else {
      throw new Error(`The stub has no transform function ${String(name)}.`);
    }
  }
  return `matrix(${matrix.join(', ')})`;
}

function stubStyle(element: Element): ComputedStyle {
  return {
    getPropertyValue(property: string): string {
      switch (property) {
        case 'visibility':
          return inherited(element, 'visibility', 'visible');
        case 'transform':
          return computedTransform(element);
        case 'transform-origin':
          return inlineOf(element, 'transform-origin') || '0px 0px';
        case 'opacity':
          return inlineOf(element, 'opacity') || '1';
        case 'width':
          return `${String(sizeOf(element).width)}px`;
        case 'height':
          return `${String(sizeOf(element).height)}px`;
        case 'font-size':
          return inherited(element, 'font-size', '16px');
        case 'color':
          return inherited(element, 'color', 'rgb(0, 0, 0)');
        default:
          return inlineOf(element, property) || '0px';
      }
    },
  };
}

/** The plane map of an element's own box to the stage, as the stub's browser places it. */
function placed(element: Element, stage: Element): PlaneMatrix {
  let matrix = IDENTITY;
  for (let current: Element | null = element; current !== stage && current !== null;) {
    const style = stubStyle(current);
    matrix = multiply(
      elementMatrix(parseTransform(style.getPropertyValue('transform')), [0, 0, 0], [0, 0]),
      matrix,
    );
    current = current.parentElement;
  }
  return matrix;
}

/** Hidden by itself or an ancestor, or not displayed. */
function hidden(element: Element): boolean {
  for (let current: Element | null = element; current !== null; current = current.parentElement) {
    if (inlineOf(current, 'display') === 'none') return true;
  }
  return inherited(element, 'visibility', 'visible') === 'hidden';
}

/** Installs the stubbed hit test and text rectangles on the root's document; returns the host. */
function stubbed(root: HTMLElement): LayoutHost {
  const document = root.ownerDocument;
  const stage = root.firstElementChild;
  if (stage === null) throw new Error('Not mounted.');
  const elements = [...stage.querySelectorAll('*')].reverse();
  Object.defineProperty(document, 'elementsFromPoint', {
    configurable: true,
    value: (x: number, y: number): Element[] =>
      elements.filter((element) => {
        if (hidden(element)) return false;
        const { width, height } = sizeOf(element);
        if (width === 0 || height === 0) return false;
        // Every placement here is a translation and a scale.
        const matrix = placed(element, stage);
        const start = mapPoint(matrix, 0, 0);
        const end = mapPoint(matrix, width, height);
        return x >= start.x && x < end.x && y >= start.y && y < end.y;
      }),
  });
  const view = document.defaultView;
  if (view === null) throw new Error('No window.');
  Object.defineProperty(view.Range.prototype, 'getClientRects', {
    configurable: true,
    value(this: Range) {
      const text = this.startContainer;
      const owner = text.parentElement?.closest('[data-kadrion-node]');
      if (owner == null || hidden(text.parentElement as Element)) return [];
      // The characters of the node before this range, line by line.
      let before = '';
      const walk = (node: Node): boolean => {
        for (const child of node.childNodes) {
          if (child === text) {
            before += (child.textContent ?? '').slice(0, this.startOffset);
            return true;
          }
          if (child.nodeType === 3) before += child.textContent ?? '';
          else if (walk(child)) return true;
        }
        return false;
      };
      walk(owner);
      const line = before.split('\n').length - 1;
      const column = (before.split('\n').at(-1) ?? '').length;
      const corner = mapPoint(placed(owner, stage), 0, 0);
      return [
        {
          x: corner.x + column * CHARACTER_PX,
          y: corner.y + line * LINE_PX,
          width: (this.endOffset - this.startOffset) * CHARACTER_PX,
          height: LINE_PX,
        },
      ];
    },
  });
  return {
    messageTarget: { addEventListener: () => undefined, removeEventListener: () => undefined },
    startTimer: () => () => undefined,
    requestId: 0,
    computedStyle: stubStyle,
  };
}

function rendered(composition: ValidatedComposition, timeUs: number) {
  const root = createRoot();
  mountComposition(root, composition, urlsOf(composition), DISABLED);
  const state = evaluateComposition(composition, timeUs);
  renderState(root, state);
  return { root, state, host: stubbed(root) };
}

function factsOf(composition: ValidatedComposition, timeUs: number): NodeLayout[] {
  const { root, state, host } = rendered(composition, timeUs);
  return measureLayout(root, state, host);
}

function byId(nodes: readonly NodeLayout[], id: string, path: readonly string[] = []): NodeLayout {
  const node = nodes.find(
    (candidate) => candidate.id === id && candidate.path.join('/') === path.join('/'),
  );
  if (node === undefined) throw new Error(`No facts of ${[...path, id].join('/')}.`);
  return node;
}

// --- documents ---------------------------------------------------------------

/** An image of the reference, placed at `x, y` with a size and an opacity, without animations. */
function image(
  template: DraftNode,
  id: string,
  x: number,
  y: number,
  width: number,
  height: number,
  opacity = 1,
): DraftNode {
  return {
    ...structuredClone(template),
    id,
    position: { x, y },
    scale: { x: 1, y: 1 },
    width,
    height,
    opacity,
    animations: [],
  } as DraftNode;
}

/**
 * The reference with a scene of its own: the background, `under` (400 × 400
 * at 0, 0), and above it `over` on its right half, `small`, `tieA`, and
 * `tieB` over 4 points each, a `ghost` of opacity 0 over its bottom half, an
 * image half outside the frame, and a text of two lines over its top left.
 */
function grid(text: string, ghostOpacity = 0): ValidatedComposition {
  return derived((draft) => {
    const scene = draft.scenes[0];
    if (scene === undefined) throw new Error('No scene.');
    const group = scene.nodes.find((node) => node.id === 'node-group');
    const template =
      group?.type === 'group' ? group.children.find((node) => node.id === 'node-image') : undefined;
    const title = scene.nodes.find((node) => node.id === 'node-title');
    const background = scene.nodes.find((node) => node.type === 'background');
    if (template === undefined || title === undefined || background === undefined) {
      throw new Error('The reference changed.');
    }
    scene.nodes = [
      background,
      image(template, 'under', 0, 0, 400, 400),
      image(template, 'over', 200, 0, 400, 400),
      image(template, 'small', 0, 0, 100, 100),
      image(template, 'tieA', 300, 300, 100, 100),
      image(template, 'tieB', 0, 300, 100, 100),
      image(template, 'ghost', 0, 200, 200, 100, ghostOpacity),
      image(template, 'off', 900, 600, 400, 400),
      {
        ...structuredClone(title),
        id: 'label',
        position: { x: 0, y: 0 },
        opacity: 1,
        animations: [],
        text,
      } as DraftNode,
    ];
  });
}

// --- tests -------------------------------------------------------------------

describe('the facts of the nodes (D103.1)', () => {
  it('lists every node of the state in the order of paint, a group without a box', () => {
    const nodes = factsOf(validated(derived(() => undefined)), 2_500_000);
    expect(nodes.map(({ id, paintOrder }) => [id, paintOrder])).toEqual([
      ['node-background', 0],
      ['node-group', 1],
      ['node-image', 2],
      ['node-caption', 3],
      ['node-title', 4],
      ['node-custom-html', 5],
    ]);
    const group = byId(nodes, 'node-group');
    expect([group.quad, group.box, group.coverage]).toEqual([null, null, null]);
    expect(group.drawn).toBe(true);
    // Only a text and captions have the facts of text; Custom HTML has its runs, null in KL1.
    expect('fontPx' in byId(nodes, 'node-image')).toBe(false);
    expect(byId(nodes, 'node-custom-html').textRuns).toBeNull();
    const title = byId(nodes, 'node-title');
    expect([title.fontPx, title.color]).toEqual([144, [255, 255, 255, 1]]);
    // The animated opacity (0.5 at 2.5 s) times the base of 0.75 (D68).
    expect(title.effectiveOpacity).toBe(0.375);
  });

  it('names a node of a definition placed twice by one ID under two paths (D76)', () => {
    const nodes = factsOf(validated(nestedComposition), 800_000);
    const photos = nodes.filter(({ id }) => id === 'card-photo').map(({ path }) => path);
    expect(photos).toEqual([['card-left'], ['card-right'], ['card-small']]);
    expect(byId(nodes, 'badge-disc', ['card-left', 'card-badge']).type).toBe('shape');
    expect(byId(nodes, 'card-left').path).toEqual([]);
    // The nested fixture mounts three instances in jsdom: slow on a loaded runner (5 s timed out in the pinned container).
  }, 30_000);

  it('leaves a matte out and reports what masks or mattes a node (D75)', () => {
    const nodes = factsOf(validated(compositingComposition), 0);
    expect(nodes.some(({ id }) => id === 'matte-star' || id === 'matte-gradient')).toBe(false);
    expect(byId(nodes, 'matte-alpha-photo').masked).toBe('matte');
    expect(byId(nodes, 'mask-shape-photo').masked).toBe('mask');
    expect(byId(nodes, 'blend-normal').masked).toBeNull();
    expect(nodes.map(({ paintOrder }) => paintOrder)).toEqual(nodes.map((_, index) => index));
    // The compositing fixture mounts every mask and matte in jsdom: 7 s on the pinned runner of GitHub, past the default 5 s.
  }, 30_000);

  it('has no geometric fact of a node that is not drawn', () => {
    const composition = derived((draft) => {
      const title = draft.scenes[0]?.nodes.find((node) => node.id === 'node-title');
      if (title === undefined) throw new Error('No title.');
      title.startUs = 5_000_000;
      title.durationUs = 5_000_000;
    });
    const title = byId(factsOf(composition, 2_500_000), 'node-title');
    expect(title.drawn).toBe(false);
    expect([title.quad, title.box, title.coverage, title.fontPx, title.lines]).toEqual([
      null,
      null,
      null,
      null,
      null,
    ]);
    expect(title.color).toEqual([255, 255, 255, 1]);
  });
});

describe('the coverage on the grid of 8 × 8 (D103.1)', () => {
  it('counts the points outside the frame, cut, covered, and visible, and who covers', () => {
    const nodes = factsOf(grid('A\nAAAAAAAAAA'), 0);
    const under = byId(nodes, 'under');
    expect(under.quad).toEqual([
      { x: 0, y: 0 },
      { x: 400, y: 0 },
      { x: 400, y: 400 },
      { x: 0, y: 400 },
    ]);
    expect(under.box).toEqual({ x: 0, y: 0, width: 400, height: 400 });
    // `over` covers the right half (32 points), `small` and `tieB` 4 more each;
    // `tieA` and the second line of the text (2) cover points already covered,
    // and the ghost of opacity 0 covers none: 40 of 64.
    expect(under.coverage).toEqual({
      outsideFrame: 0,
      cut: 0,
      covered: 0.625,
      visibleShare: 0.375,
      coveredBy: [
        { id: 'over', path: [], share: 0.5 },
        { id: 'small', path: [], share: 0.0625 },
        { id: 'tieA', path: [], share: 0.0625 },
        { id: 'tieB', path: [], share: 0.0625 },
        { id: 'label', path: [], share: 0.0313 },
      ],
    });
    // Half of `off` lies beyond the right edge of the canvas (1080).
    expect(byId(nodes, 'off').coverage?.outsideFrame).toBe(0.5);
    expect(byId(nodes, 'label').lines).toEqual([
      { x: 0, y: 0, width: 10, height: 20 },
      { x: 0, y: 20, width: 100, height: 20 },
    ]);
  });

  it('lets a text cover only inside its lines, and a node of opacity 0 cover nothing', () => {
    const short = byId(factsOf(grid('AAAAAAAAAA\nA'), 0), 'under');
    expect(short.coverage?.coveredBy.map(({ id }) => id)).not.toContain('label');
    const shown = byId(factsOf(grid('A\nAAAAAAAAAA', 1), 0), 'under');
    expect(shown.coverage?.coveredBy).toContainEqual({ id: 'ghost', path: [], share: 0.125 });
  });

  it('counts a point where the hit test does not reach the node as cut', () => {
    const { root, state, host } = rendered(grid('A'), 0);
    const stubbedHit = root.ownerDocument.elementsFromPoint.bind(root.ownerDocument);
    const under = root.querySelector('[data-kadrion-node="under"]');
    // A clip that hides `under` left of x = 100, as `overflow` or `clip-path` would.
    Object.defineProperty(root.ownerDocument, 'elementsFromPoint', {
      configurable: true,
      value: (x: number, y: number) =>
        stubbedHit(x, y).filter((element) => element !== under || x >= 100),
    });
    const coverage = byId(measureLayout(root, state, host), 'under').coverage;
    expect(coverage?.cut).toBe(0.25);
    expect(coverage?.covered).toBe(0.5);
  });
});

describe('what the measurement leaves', () => {
  it('writes nothing into the tree', () => {
    const { root, state, host } = rendered(grid('A\nAAAAAAAAAA'), 0);
    const view = root.ownerDocument.defaultView;
    if (view === null) throw new Error('No window.');
    const before = root.innerHTML;
    const observer = new view.MutationObserver(() => undefined);
    observer.observe(root, {
      subtree: true,
      childList: true,
      attributes: true,
      characterData: true,
    });
    measureLayout(root, state, host);
    expect(observer.takeRecords()).toEqual([]);
    observer.disconnect();
    expect(root.innerHTML).toBe(before);
  });

  it('answers an invalid document with its errors through the page entry', async () => {
    const { root, host } = rendered(grid('A'), 0);
    const result = await layoutFacts(root, { schemaVersion: '0.37' }, 0, host);
    expect(result.ok).toBe(false);
    const valid = await layoutFacts(root, JSON.parse(JSON.stringify(grid('A'))), 0, host);
    expect(valid.ok && valid.nodes.map(({ id }) => id)).toContain('under');
  });
});

describe('the numbers (D103.1)', () => {
  it('rounds half away from zero on the exact decimal value, and writes -0 as 0', () => {
    expect(roundTo(0.125, 2)).toBe(0.13);
    expect(roundTo(-0.125, 2)).toBe(-0.13);
    // 1.005 is 1.00499999999999989… as a double.
    expect(roundTo(1.005, 2)).toBe(1);
    expect(Object.is(roundTo(-0.001, 2), 0)).toBe(true);
    expect(roundTo(21 / 64, 4)).toBe(0.3281);
  });

  it('reads a computed colour as [r, g, b, a]', () => {
    expect(parseColor('rgb(1, 2, 3)')).toEqual([1, 2, 3, 1]);
    expect(parseColor('rgba(1, 2, 3, 0.5)')).toEqual([1, 2, 3, 0.5]);
    expect(parseColor('color(srgb 1 0 0)')).toBeNull();
  });

  it('maps a box through computed transforms about their origins, with the perspective divide', () => {
    expect(parseTransform('none')).toEqual([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]);
    expect(() => parseTransform('rotate(30deg)')).toThrow(/not a matrix/);
    // A quarter turn about (50, 50) at an offset of (10, 20).
    const turned = elementMatrix(
      parseTransform('matrix(0, 1, -1, 0, 0, 0)'),
      [50, 50, 0],
      [10, 20],
    );
    expect(mapPoint(turned, 0, 0)).toEqual({ x: 110, y: 20 });
    expect(scaleAt(turned, 0, 0)).toBeCloseTo(1, 12);
    // A scale of 2 and 3 inside a translation: the size a viewer sees grows by √6.
    const scaled = multiply(
      elementMatrix(parseTransform('matrix(1, 0, 0, 1, 5, 7)'), [0, 0, 0], [0, 0]),
      elementMatrix(parseTransform('matrix(2, 0, 0, 3, 0, 0)'), [0, 0, 0], [0, 0]),
    );
    expect(mapPoint(scaled, 1, 1)).toEqual({ x: 7, y: 10 });
    expect(scaleAt(scaled, 3, 4)).toBeCloseTo(Math.sqrt(6), 12);
    // w = 1 + x / 100: (100, 0) lands at (50, 0), and the scale there is 1 / 2^(3/2).
    const projective = elementMatrix(
      parseTransform('matrix3d(1, 0, 0, 0.01, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1)'),
      [0, 0, 0],
      [0, 0],
    );
    expect(mapPoint(projective, 100, 0)).toEqual({ x: 50, y: 0 });
    expect(scaleAt(projective, 100, 0)).toBeCloseTo(Math.sqrt(1 / 8), 12);
  });
});

// --- the runs of text inside Custom HTML (D103.4) ----------------------------

const ELEMENT = 'node-custom-html';

/** The reference with its element holding one paragraph of `fontSize`. */
function paragraph(fontSize: string): ValidatedComposition {
  return derived((draft) => {
    const node = draft.scenes[0]?.nodes.find((candidate) => candidate.id === ELEMENT);
    if (node?.type !== 'custom-html') throw new Error('no element');
    node.html = `<p style="margin: 0; font-size: ${fontSize}; color: rgb(1, 2, 3)">Hi</p>`;
  });
}

let messaging: Messaging | undefined;
afterEach(() => {
  messaging?.restore();
  messaging = undefined;
});

/**
 * The element mounted trusted in a window that runs it, its frame given the
 * rectangles jsdom lacks before its shell starts: one line box over the whole
 * element. `load: false` leaves the frame without its shell.
 */
function trusted(composition: ValidatedComposition, load = true) {
  const window = createWindow('dangerously');
  const root = createRoot(window);
  mountComposition(root, composition, referenceUrls, TRUSTED);
  const frame = frameFor(root, ELEMENT);
  const view = frame.contentWindow;
  if (view === null) throw new Error('detached frame');
  class Rect {
    get x(): number {
      return 0;
    }
    get y(): number {
      return 0;
    }
    get width(): number {
      return 900;
    }
    get height(): number {
      return 40;
    }
  }
  class Rects {
    get length(): number {
      return 1;
    }
    item(): Rect {
      return new Rect();
    }
  }
  const target = view as unknown as Record<string, unknown>;
  target.DOMRectReadOnly = Rect;
  target.DOMRectList = Rects;
  (view as unknown as { Range: typeof Range }).Range.prototype.getClientRects = () =>
    new Rects() as unknown as DOMRectList;
  if (load) loadSrcdoc(frame);
  messaging = installMessaging(window, [view]);
  const state = evaluateComposition(composition, 0);
  renderState(root, state);
  return { window, root, state };
}

describe('the runs of text inside Custom HTML (D103.4)', () => {
  it('maps each run of the element to frame pixels, with its font size scaled', async () => {
    const { window, root } = trusted(paragraph('10px'));
    const host = hostDouble(window);
    const result = await layoutFacts(root, JSON.parse(JSON.stringify(paragraph('10px'))), 0, {
      ...stubbed(root),
      ...host.host,
    });
    if (!result.ok) throw new Error('invalid');
    const facts = byId(result.nodes, ELEMENT);
    expect(facts.textRuns).toEqual({
      source: 'element',
      status: 'ok',
      runs: [{ ...facts.box, fontPx: 10, color: [1, 2, 3, 1] }],
      truncated: false,
    });
    expect(host.listeners()).toBe(0);
    expect(host.timersCancelled()).toBe(1);
  });

  it('answers no-reply for an element that did not answer in time, and fails nothing', async () => {
    const { window, root } = trusted(paragraph('10px'), false);
    const host = hostDouble(window, { expireAtStart: true });
    const result = await layoutFacts(root, JSON.parse(JSON.stringify(paragraph('10px'))), 0, {
      ...stubbed(root),
      ...host.host,
    });
    if (!result.ok) throw new Error('invalid');
    expect(byId(result.nodes, ELEMENT).textRuns).toEqual({
      source: 'element',
      status: 'no-reply',
      runs: [],
      truncated: false,
    });
    expect(host.listeners()).toBe(0);
  });

  it('answers invalid-reply for a reply against the protocol: a font past 100 000 px', async () => {
    const { window, root } = trusted(paragraph('200000px'));
    const host = hostDouble(window);
    const result = await layoutFacts(root, JSON.parse(JSON.stringify(paragraph('200000px'))), 0, {
      ...stubbed(root),
      ...host.host,
    });
    if (!result.ok) throw new Error('invalid');
    expect(byId(result.nodes, ELEMENT).textRuns).toMatchObject({
      status: 'invalid-reply',
      runs: [],
    });
  });

  it('asks nothing of a tree mounted with Custom HTML disabled', async () => {
    const { root, host } = rendered(reference, 0);
    const result = await layoutFacts(root, JSON.parse(JSON.stringify(reference)), 0, host);
    if (!result.ok) throw new Error('invalid');
    expect(byId(result.nodes, ELEMENT).textRuns).toBeNull();
  });
});

describe('readLayoutReply (D103.4)', () => {
  const asked = { instanceId: 'html', requestId: 3, timeUs: 5 };
  const run = { x: 1, y: 2, width: 3, height: 4, fontPx: 5, color: [1, 2, 3, 0.5] };
  const valid = {
    type: 'kadrion:layout-reply',
    version: 1,
    instanceId: 'html',
    requestId: 3,
    timeUs: 5,
    runs: [run],
    truncated: false,
  };

  it('takes a valid reply, a colour of null too', () => {
    expect(readLayoutReply(valid, asked)).toEqual({ runs: [run], truncated: false });
    expect(readLayoutReply({ ...valid, runs: [{ ...run, color: null }] }, asked)).toEqual({
      runs: [{ ...run, color: null }],
      truncated: false,
    });
  });

  it.each([
    ['another type', { type: 'kadrion:time-ack' }],
    ['another element', { instanceId: 'other' }],
    ['another request', { requestId: 4 }],
    ['another time', { timeUs: 6 }],
  ])('ignores a message of %s', (_, change) => {
    expect(readLayoutReply({ ...valid, ...change }, asked)).toBeNull();
    expect(readLayoutReply([valid], asked)).toBeNull();
  });

  it.each([
    ['another version', { version: 2 }],
    ['an extra key', { text: 'Hi' }],
    ['runs that are no list', { runs: {} }],
    ['201 runs', { runs: Array.from({ length: 201 }, () => run) }],
    ['truncated that is no boolean', { truncated: 1 }],
    ['a run with an extra key', { runs: [{ ...run, text: 'Hi' }] }],
    ['a run past 100 000', { runs: [{ ...run, x: 100_001 }] }],
    ['a negative width', { runs: [{ ...run, width: -1 }] }],
    ['a number that is not finite', { runs: [{ ...run, y: Number.NaN }] }],
    ['a channel past 255', { runs: [{ ...run, color: [256, 0, 0, 1] }] }],
    ['an alpha past 1', { runs: [{ ...run, color: [0, 0, 0, 2] }] }],
    ['three channels', { runs: [{ ...run, color: [0, 0, 0] }] }],
  ])('refuses a reply with %s', (_, change) => {
    expect(readLayoutReply({ ...valid, ...change }, asked)).toBe('invalid');
  });
});
