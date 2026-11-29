/**
 * The heads of a stroke at one instant (D96.4): a path in the pixels of the
 * box at the visible start and end of the outline, pointing outward, painted
 * in the colour of the stroke; the stroke shortened by the inset of a filled
 * head; nothing without a stroke. At a trim of exactly 0 or 1000 the tip is
 * the exact end point and its direction the exact tangent.
 */
import { headsComposition } from '@kadrion/test-fixtures';
import { describe, expect, it } from 'vitest';

import { measureOutline } from '../src/outline.js';
import { evaluateComposition, type ShapeNodeState } from '../src/index.js';
import { validated, stateNode } from './support.js';

type Head = Record<string, unknown>;
const NONE = { kind: 'none' };
const px = (kind: string, value: number): Head => ({ kind, size: { unit: 'px', value } });

interface Options {
  readonly commands: readonly Record<string, unknown>[];
  readonly start?: Head;
  readonly end?: Head;
  readonly width?: number;
  readonly dash?: unknown;
  readonly trim?: { start: number; end: number };
  readonly animations?: readonly unknown[];
}

/** The line of the composition of heads with another path, stroke, and trim, at `timeUs`. */
function shape(options: Options, timeUs = 0): ShapeNodeState {
  const draft = structuredClone(headsComposition) as {
    scenes: { nodes: Record<string, unknown>[] }[];
  };
  const node = draft.scenes[0]?.nodes[1];
  if (node === undefined) throw new Error('No line.');
  node['animations'] = options.animations ?? [];
  node['geometry'] = { kind: 'path', fillRule: 'nonzero', commands: options.commands };
  node['stroke'] = {
    color: '#ffffff',
    width: options.width ?? 4,
    dash: options.dash ?? { unit: 'permille', lengths: [] },
    cap: 'butt',
    join: 'miter',
    heads: { start: options.start ?? NONE, end: options.end ?? NONE },
  };
  node['trim'] = options.trim ?? { start: 0, end: 1000 };
  const state = stateNode(evaluateComposition(validated(draft), timeUs), 'heads-line');
  if (state.type !== 'shape') throw new Error('Not a shape.');
  return state as ShapeNodeState;
}

const M = (x: number, y: number) => ({ kind: 'move', x, y });
const L = (x: number, y: number) => ({ kind: 'line', x, y });
const LINE = [M(0, 10), L(200, 10)];
const CUBIC = [M(0, 0), { kind: 'cubic', x1: 50, y1: -80, x2: 150, y2: 80, x: 200, y: 0 }];

function close(actual: number | undefined, expected: number, digits = 9): void {
  expect(actual).toBeCloseTo(expected, digits);
}

describe('the heads of a stroke (D96.4)', () => {
  it('draws an arrow at the exact end of an untrimmed line, stroked, without shortening it', () => {
    const state = shape({ commands: LINE, end: px('arrow', 20) });
    expect(state.heads).toEqual([
      {
        end: 'end',
        kind: 'arrow',
        paint: 'stroke',
        path: [
          { kind: 'move', x: 180, y: 20 },
          { kind: 'line', x: 200, y: 10 },
          { kind: 'line', x: 180, y: 0 },
        ],
      },
    ]);
    expect(state.headPaint).toEqual({ color: '#ffffff', width: 4, cap: 'butt', join: 'miter' });
    expect(state.stroke).toEqual({
      color: '#ffffff',
      width: 4,
      cap: 'butt',
      join: 'miter',
      dashArray: null,
      dashOffset: 0,
      dashUnit: 'px',
    });
  });

  it('points the start head against the direction of travel', () => {
    const [head] = shape({ commands: LINE, start: px('triangle', 10) }).heads ?? [];
    expect(head).toEqual({
      end: 'start',
      kind: 'triangle',
      paint: 'fill',
      path: [
        { kind: 'move', x: 0, y: 10 },
        { kind: 'line', x: 10, y: 5 },
        { kind: 'line', x: 10, y: 15 },
        { kind: 'close' },
      ],
    });
  });

  it('shortens the stroke by a triangle, half a circle, and neither an arrow nor a bar', () => {
    expect(shape({ commands: LINE, end: px('triangle', 12) }).stroke).toMatchObject({
      dashArray: [188, 1200],
      dashOffset: 0,
      dashUnit: 'px',
    });
    expect(shape({ commands: LINE, start: px('circle', 12) }).stroke).toMatchObject({
      dashArray: [194, 1200],
      dashOffset: -6,
    });
    expect(
      shape({ commands: LINE, start: px('bar', 12), end: px('arrow', 12) }).stroke,
    ).toMatchObject({ dashArray: null });
  });

  it('draws a circle centred on the tip and a bar across it, as thick as the stroke', () => {
    const [circle, bar] =
      shape({ commands: LINE, start: px('circle', 12), end: px('bar', 16), width: 6 }).heads ?? [];
    expect(circle?.path).toEqual([
      { kind: 'move', x: -6, y: 10 },
      { kind: 'arc', rx: 6, ry: 6, rotation: 0, largeArc: false, sweep: true, x: 6, y: 10 },
      { kind: 'arc', rx: 6, ry: 6, rotation: 0, largeArc: false, sweep: true, x: -6, y: 10 },
      { kind: 'close' },
    ]);
    expect(bar?.path).toEqual([
      { kind: 'move', x: 203, y: 18 },
      { kind: 'line', x: 203, y: 2 },
      { kind: 'line', x: 197, y: 2 },
      { kind: 'line', x: 197, y: 18 },
      { kind: 'close' },
    ]);
  });

  it('sizes a head by the width of the stroke at the instant, which an animation moves', () => {
    const width = {
      id: 'anim-width',
      property: 'stroke/width',
      keyframes: [
        { timeUs: 0, value: 2, easing: { kind: 'linear' } },
        { timeUs: 1_000_000, value: 6, easing: { kind: 'linear' } },
      ],
    };
    const head = { kind: 'triangle', size: { unit: 'stroke', percent: 500 } };
    const early = shape({ commands: LINE, end: head, animations: [width] }, 0);
    const late = shape({ commands: LINE, end: head, animations: [width] }, 500_000);
    expect(early.heads?.[0]?.path[1]).toEqual({ kind: 'line', x: 190, y: 15 });
    expect(late.heads?.[0]?.path[1]).toEqual({ kind: 'line', x: 180, y: 20 });
    expect(late.stroke?.dashArray).toEqual([180, 1200]);
  });

  it('puts the tip at the end of a trim along the measured outline', () => {
    const state = shape({
      commands: LINE,
      start: px('arrow', 10),
      end: px('arrow', 10),
      trim: { start: 250, end: 600 },
    });
    const [start, end] = state.heads ?? [];
    expect(start?.path[1]).toEqual({ kind: 'line', x: 50, y: 10 });
    expect(end?.path[1]).toEqual({ kind: 'line', x: 120, y: 10 });
    expect(state.stroke).toMatchObject({ dashArray: [70, 1200], dashOffset: -50 });
  });

  it('puts the tip of an untrimmed cubic on its exact end, along its exact tangent', () => {
    const [head] = shape({ commands: CUBIC, end: px('arrow', 10) }).heads ?? [];
    // The tangent at the end is 3 (to − c2) = (150, −240).
    const length = Math.sqrt(50 * 50 + 80 * 80);
    const u = { x: 50 / length, y: -80 / length };
    expect(head?.path[1]).toEqual({ kind: 'line', x: 200, y: 0 });
    const left = head?.path[0] as { x: number; y: number };
    close(left.x, 200 - 10 * u.x + 5 * -u.y);
    close(left.y, 0 - 10 * u.y + 5 * u.x);
  });

  it('puts the tip of a trimmed cubic on the curve, at the measured length', () => {
    const state = shape({ commands: CUBIC, end: px('arrow', 10), trim: { start: 0, end: 500 } });
    const tip = state.heads?.[0]?.path[1] as { x: number; y: number };
    // The cubic is symmetric about its middle, so half its length is its middle point.
    close(tip.x, 100, 6);
    close(tip.y, 0, 6);
    const { length } = measureOutline([
      { kind: 'move', x: 0, y: 0 },
      { kind: 'cubic', x1: 50, y1: -80, x2: 150, y2: 80, x: 200, y: 0 },
    ]);
    expect(state.stroke?.dashArray).toEqual([length / 2, length + 1000]);
  });

  it('takes the next control point when the tangent at an end is degenerate', () => {
    const commands = [M(0, 0), { kind: 'cubic', x1: 0, y1: 0, x2: 100, y2: 100, x: 100, y: 0 }];
    const [start] = shape({ commands, start: px('arrow', 10) }).heads ?? [];
    // c1 lies on the start, so the direction is towards c2, (1, 1) / √2; outward is its opposite.
    const left = start?.path[0] as { x: number; y: number };
    const r = Math.SQRT1_2;
    close(left.x, 10 * r + 5 * r);
    close(left.y, 10 * r - 5 * r);
  });

  it('carries heads on the first and the last visible point of several subpaths only', () => {
    const commands = [M(0, 0), L(100, 0), M(0, 50), L(100, 50)];
    const [start, end] =
      shape({ commands, start: px('arrow', 10), end: px('arrow', 10) }).heads ?? [];
    expect(start?.path[1]).toEqual({ kind: 'line', x: 0, y: 0 });
    expect(end?.path[1]).toEqual({ kind: 'line', x: 100, y: 50 });
  });

  it('puts the tip of an arc on its exact end', () => {
    const arc = {
      kind: 'arc',
      rx: 50,
      ry: 50,
      rotation: 0,
      largeArc: false,
      sweep: true,
      x: 100,
      y: 50,
    };
    const [head] = shape({ commands: [M(0, 50), arc], end: px('arrow', 10) }).heads ?? [];
    expect(head?.path[1]).toEqual({ kind: 'line', x: 100, y: 50 });
    const left = head?.path[0] as { x: number; y: number };
    // At the end of the upper half circle the stroke runs straight down, so the
    // first point of the arrow lies 10 above the tip and 5 to its left.
    close(left.x, 95, 6);
    close(left.y, 40, 6);
  });

  it('follows a morph of the geometry', () => {
    const geometry = {
      id: 'anim-geometry',
      property: 'geometry',
      keyframes: [
        {
          timeUs: 0,
          value: { kind: 'path', fillRule: 'nonzero', commands: LINE },
          easing: { kind: 'linear' },
        },
        {
          timeUs: 1_000_000,
          value: { kind: 'path', fillRule: 'nonzero', commands: [M(0, 10), L(100, 10)] },
          easing: { kind: 'linear' },
        },
      ],
    };
    const state = shape({ commands: LINE, end: px('arrow', 10), animations: [geometry] }, 500_000);
    expect(state.heads?.[0]?.path[1]).toEqual({ kind: 'line', x: 150, y: 10 });
  });

  it('draws no head for a stroke of width 0 or a trim that leaves nothing', () => {
    for (const state of [
      shape({ commands: LINE, end: px('arrow', 10), width: 0 }),
      shape({ commands: LINE, end: px('arrow', 10), trim: { start: 500, end: 500 } }),
    ]) {
      expect(state.stroke).toBeNull();
      expect('heads' in state).toBe(false);
      expect('headPaint' in state).toBe(false);
    }
  });

  it('keeps the heads but no stroke when the heads take the whole of it', () => {
    const state = shape({
      commands: [M(0, 0), L(20, 0)],
      start: px('triangle', 12),
      end: px('triangle', 12),
    });
    expect(state.stroke).toBeNull();
    expect(state.heads?.map(({ end }) => end)).toEqual(['start', 'end']);
  });

  it('converts dashes in per mille to pixels by the measured length and cuts them to the shortened range', () => {
    const state = shape({
      commands: LINE,
      end: px('triangle', 20),
      dash: { unit: 'permille', lengths: [100, 100] },
    });
    // Dashes of 20 every 40 pixels, cut at 180.
    expect(state.stroke?.dashArray).toEqual([20, 20, 20, 20, 20, 20, 20, 20, 20, 1200]);
  });

  it('gives a shape without heads no keys of heads', () => {
    const state = shape({ commands: LINE });
    expect('heads' in state).toBe(false);
    expect('headPaint' in state).toBe(false);
    expect(state.stroke?.dashUnit).toBeUndefined();
  });
});

describe('the composition of heads (D96.4)', () => {
  const composition = validated(headsComposition);

  it('draws every head of the fixture once its stroke shows', () => {
    const state = evaluateComposition(composition, 1_400_000);
    const heads = (id: string) => {
      const node = stateNode(state, id);
      return node.type === 'shape' ? (node as ShapeNodeState).heads?.map(({ end }) => end) : [];
    };
    expect(heads('heads-line')).toEqual(['start', 'end']);
    expect(heads('heads-curve')).toEqual(['start', 'end']);
    expect(heads('heads-arc')).toEqual(['start', 'end']);
    expect(heads('heads-morph')).toEqual(['end']);
    expect(heads('heads-polyline')).toEqual(['start', 'end']);
  });

  it('draws nothing of the line before it is drawn on', () => {
    const node = stateNode(evaluateComposition(composition, 0), 'heads-line') as ShapeNodeState;
    expect(node.stroke).toBeNull();
    expect('heads' in node).toBe(false);
  });
});
