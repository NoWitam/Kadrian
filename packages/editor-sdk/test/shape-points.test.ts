/**
 * The points of a shape (D96.5): `MoveShapePoint`, `InsertShapePoint`,
 * `DeleteShapePoint`, and `SetShapeSegmentCurve` edit one point or segment of
 * a polygon or a path, are undone by `SetShapeGeometry` with the geometry the
 * shape had, write no history when nothing changes, refuse a rectangle, an
 * ellipse, and any other node with `unsupported-node`, a point or segment
 * that is not there with `index-out-of-range`, and leave the rest to the full
 * validation of the result.
 */
import type { ValidatedComposition } from '@kadrion/schema';
import { describe, expect, it } from 'vitest';

import { applyCommand, type Command } from '../src/index.js';

import { codeOf, everyType, json, nodeOf, SHAPE_NODE } from './support.js';

const SHAPE = SHAPE_NODE.id;

interface Point {
  readonly x: number;
  readonly y: number;
}

const TRIANGLE = {
  kind: 'polygon',
  points: [
    { x: 0, y: 0 },
    { x: 100, y: 0 },
    { x: 100, y: 100 },
  ],
} as const;

/** A path of every kind of command: a line, a quadratic, a cubic, an arc, and a close. */
const PATH = {
  kind: 'path',
  fillRule: 'evenodd',
  commands: [
    { kind: 'move', x: 0, y: 0 },
    { kind: 'line', x: 100, y: 0 },
    { kind: 'quadratic', x1: 150, y1: 0, x: 150, y: 50 },
    { kind: 'cubic', x1: 150, y1: 100, x2: 100, y2: 150, x: 50, y: 150 },
    { kind: 'arc', rx: 50, ry: 50, rotation: 0, largeArc: false, sweep: true, x: 0, y: 100 },
    { kind: 'close' },
  ],
} as const;

function withGeometry(geometry: unknown): ValidatedComposition {
  return applyCommand(everyType(), {
    type: 'SetShapeGeometry',
    nodeId: SHAPE,
    geometry,
  } as Command).document;
}

function geometryOf(document: unknown): {
  kind: string;
  points?: Point[];
  commands?: Record<string, unknown>[];
} {
  return (nodeOf(document, SHAPE) as unknown as { geometry: never }).geometry;
}

/** Applies `command` and checks that its inverse restores the document byte for byte. */
function applied(document: ValidatedComposition, command: Command): ValidatedComposition {
  const result = applyCommand(document, command);
  if (result.inverse === null) throw new Error('No inverse.');
  expect(result.inverse.type).toBe('SetShapeGeometry');
  expect(json(applyCommand(result.document, result.inverse).document)).toBe(json(document));
  return result.document;
}

function cubicAt(p0: Point, p1: Point, p2: Point, p3: Point, t: number): Point {
  const u = 1 - t;
  const a = u * u * u;
  const b = 3 * u * u * t;
  const c = 3 * u * t * t;
  const d = t * t * t;
  return {
    x: a * p0.x + b * p1.x + c * p2.x + d * p3.x,
    y: a * p0.y + b * p1.y + c * p2.y + d * p3.y,
  };
}

function near(a: Point, b: Point): void {
  expect(a.x).toBeCloseTo(b.x, 9);
  expect(a.y).toBeCloseTo(b.y, 9);
}

describe('the points of a polygon (D96.5)', () => {
  const polygon = (): ValidatedComposition => withGeometry(TRIANGLE);

  it('moves a point, inserts one in a segment, and deletes one', () => {
    const moved = applied(polygon(), {
      type: 'MoveShapePoint',
      nodeId: SHAPE,
      index: 1,
      part: 'point',
      x: 120,
      y: -10,
    });
    expect(geometryOf(moved).points).toEqual([
      { x: 0, y: 0 },
      { x: 120, y: -10 },
      { x: 100, y: 100 },
    ]);
    // The last segment runs back to the first point.
    const inserted = applied(polygon(), {
      type: 'InsertShapePoint',
      nodeId: SHAPE,
      segment: 2,
      at: 250,
    });
    expect(geometryOf(inserted).points).toEqual([
      { x: 0, y: 0 },
      { x: 100, y: 0 },
      { x: 100, y: 100 },
      { x: 75, y: 75 },
    ]);
    const deleted = applied(inserted, { type: 'DeleteShapePoint', nodeId: SHAPE, index: 0 });
    expect(geometryOf(deleted).points).toEqual([
      { x: 100, y: 0 },
      { x: 100, y: 100 },
      { x: 75, y: 75 },
    ]);
  });

  it('leaves a polygon of fewer than 3 points to the validation of the result', () => {
    expect(
      codeOf(() => applyCommand(polygon(), { type: 'DeleteShapePoint', nodeId: SHAPE, index: 0 })),
    ).toBe('invalid-result');
  });

  it('becomes the path that draws it when a segment is made a cubic, and stays for a line', () => {
    const curve = { x1: 10, y1: 20, x2: 30, y2: 40 };
    const middle = applied(polygon(), {
      type: 'SetShapeSegmentCurve',
      nodeId: SHAPE,
      segment: 1,
      curve,
    });
    expect(geometryOf(middle)).toEqual({
      kind: 'path',
      fillRule: 'nonzero',
      commands: [
        { kind: 'move', x: 0, y: 0 },
        { kind: 'line', x: 100, y: 0 },
        { kind: 'cubic', ...curve, x: 100, y: 100 },
        { kind: 'close' },
      ],
    });
    const last = applied(polygon(), {
      type: 'SetShapeSegmentCurve',
      nodeId: SHAPE,
      segment: 2,
      curve,
    });
    expect(geometryOf(last).commands).toEqual([
      { kind: 'move', x: 0, y: 0 },
      { kind: 'line', x: 100, y: 0 },
      { kind: 'line', x: 100, y: 100 },
      { kind: 'cubic', ...curve, x: 0, y: 0 },
      { kind: 'close' },
    ]);
    const line: Command = { type: 'SetShapeSegmentCurve', nodeId: SHAPE, segment: 0, curve: null };
    expect(applyCommand(polygon(), line).inverse).toBeNull();
  });

  it('refuses a control point, and a point or segment that is not there', () => {
    expect(
      codeOf(() =>
        applyCommand(polygon(), {
          type: 'MoveShapePoint',
          nodeId: SHAPE,
          index: 0,
          part: 'control1',
          x: 0,
          y: 0,
        }),
      ),
    ).toBe('invalid-argument');
    for (const command of [
      { type: 'MoveShapePoint', nodeId: SHAPE, index: 3, part: 'point', x: 0, y: 0 },
      { type: 'InsertShapePoint', nodeId: SHAPE, segment: 3, at: 500 },
      { type: 'DeleteShapePoint', nodeId: SHAPE, index: 3 },
      { type: 'SetShapeSegmentCurve', nodeId: SHAPE, segment: 3, curve: null },
    ] as const) {
      expect(
        codeOf(() => applyCommand(polygon(), command)),
        command.type,
      ).toBe('index-out-of-range');
    }
  });
});

describe('the points of a path (D96.5)', () => {
  const path = (): ValidatedComposition => withGeometry(PATH);

  it('moves an end point with the control points of the cubics on either side of it', () => {
    // The quadratic ends at 150, 50; the cubic after it starts there.
    const quadratic = applied(path(), {
      type: 'MoveShapePoint',
      nodeId: SHAPE,
      index: 2,
      part: 'point',
      x: 160,
      y: 40,
    });
    const commands = geometryOf(quadratic).commands;
    expect(commands?.[2]).toEqual({ kind: 'quadratic', x1: 150, y1: 0, x: 160, y: 40 });
    expect(commands?.[3]).toEqual({
      kind: 'cubic',
      x1: 160,
      y1: 90,
      x2: 100,
      y2: 150,
      x: 50,
      y: 150,
    });
    // The cubic ends at 50, 150: its second control point moves with it.
    const cubic = applied(path(), {
      type: 'MoveShapePoint',
      nodeId: SHAPE,
      index: 3,
      part: 'point',
      x: 40,
      y: 160,
    });
    expect(geometryOf(cubic).commands?.[3]).toEqual({
      kind: 'cubic',
      x1: 150,
      y1: 100,
      x2: 90,
      y2: 160,
      x: 40,
      y: 160,
    });
  });

  it('moves a control point of a quadratic and of a cubic alone', () => {
    const first = applied(path(), {
      type: 'MoveShapePoint',
      nodeId: SHAPE,
      index: 2,
      part: 'control1',
      x: 140,
      y: 5,
    });
    expect(geometryOf(first).commands?.[2]).toEqual({
      kind: 'quadratic',
      x1: 140,
      y1: 5,
      x: 150,
      y: 50,
    });
    const second = applied(path(), {
      type: 'MoveShapePoint',
      nodeId: SHAPE,
      index: 3,
      part: 'control2',
      x: 90,
      y: 140,
    });
    expect(geometryOf(second).commands?.[3]).toMatchObject({ x1: 150, y1: 100, x2: 90, y2: 140 });
    for (const [index, part] of [
      [1, 'control1'],
      [2, 'control2'],
      [4, 'control1'],
    ] as const) {
      const command: Command = { type: 'MoveShapePoint', nodeId: SHAPE, index, part, x: 0, y: 0 };
      expect(
        codeOf(() => applyCommand(path(), command)),
        `${String(index)} ${part}`,
      ).toBe('invalid-argument');
    }
  });

  it('inserts a point into a line, a quadratic, a cubic, and a close without changing what is drawn', () => {
    const line = applied(path(), { type: 'InsertShapePoint', nodeId: SHAPE, segment: 1, at: 250 });
    expect(geometryOf(line).commands?.slice(1, 3)).toEqual([
      { kind: 'line', x: 25, y: 0 },
      { kind: 'line', x: 100, y: 0 },
    ]);
    const quadratic = applied(path(), {
      type: 'InsertShapePoint',
      nodeId: SHAPE,
      segment: 2,
      at: 500,
    });
    expect(geometryOf(quadratic).commands?.slice(2, 4)).toEqual([
      { kind: 'quadratic', x1: 125, y1: 0, x: 137.5, y: 12.5 },
      { kind: 'quadratic', x1: 150, y1: 25, x: 150, y: 50 },
    ]);
    const cubic = applied(path(), { type: 'InsertShapePoint', nodeId: SHAPE, segment: 3, at: 300 });
    const halves = geometryOf(cubic).commands?.slice(3, 5) as unknown as {
      x1: number;
      y1: number;
      x2: number;
      y2: number;
      x: number;
      y: number;
    }[];
    const [first, second] = halves;
    if (first === undefined || second === undefined) throw new Error('No halves.');
    const p0 = { x: 150, y: 50 };
    const p1 = { x: 150, y: 100 };
    const p2 = { x: 100, y: 150 };
    const p3 = { x: 50, y: 150 };
    // The new point lies on the curve at 0.3, and each half draws its part of it.
    near(first, cubicAt(p0, p1, p2, p3, 0.3));
    for (const t of [0.25, 0.5, 0.75]) {
      near(
        cubicAt(p0, { x: first.x1, y: first.y1 }, { x: first.x2, y: first.y2 }, first, t),
        cubicAt(p0, p1, p2, p3, 0.3 * t),
      );
      near(
        cubicAt(first, { x: second.x1, y: second.y1 }, { x: second.x2, y: second.y2 }, second, t),
        cubicAt(p0, p1, p2, p3, 0.3 + 0.7 * t),
      );
    }
    expect(second).toMatchObject({ x: 50, y: 150 });
    const close = applied(path(), { type: 'InsertShapePoint', nodeId: SHAPE, segment: 5, at: 500 });
    expect(geometryOf(close).commands?.slice(5)).toEqual([
      { kind: 'line', x: 0, y: 50 },
      { kind: 'close' },
    ]);
  });

  it('inserts a point into an arc as its cubics, the point on the arc', () => {
    // A quarter of the circle about 50, 100 of radius 50, from 50, 150 to 0, 100.
    const arc = applied(path(), { type: 'InsertShapePoint', nodeId: SHAPE, segment: 4, at: 500 });
    const commands = geometryOf(arc).commands ?? [];
    expect(commands.map(({ kind }) => kind)).toEqual([
      'move',
      'line',
      'quadratic',
      'cubic',
      'cubic',
      'cubic',
      'close',
    ]);
    const point = commands[4] as unknown as Point;
    expect(Math.hypot(point.x - 50, point.y - 100)).toBeCloseTo(50, 2);
    expect(commands[5]).toMatchObject({ x: 0, y: 100 });
  });

  it('deletes a point, never the leading move, and refuses a close and a move as a segment', () => {
    const deleted = applied(path(), { type: 'DeleteShapePoint', nodeId: SHAPE, index: 2 });
    expect(geometryOf(deleted).commands?.map(({ kind }) => kind)).toEqual([
      'move',
      'line',
      'cubic',
      'arc',
      'close',
    ]);
    for (const command of [
      { type: 'DeleteShapePoint', nodeId: SHAPE, index: 0 },
      { type: 'DeleteShapePoint', nodeId: SHAPE, index: 5 },
      { type: 'MoveShapePoint', nodeId: SHAPE, index: 5, part: 'point', x: 0, y: 0 },
      { type: 'MoveShapePoint', nodeId: SHAPE, index: 6, part: 'point', x: 0, y: 0 },
      { type: 'InsertShapePoint', nodeId: SHAPE, segment: 0, at: 500 },
      { type: 'InsertShapePoint', nodeId: SHAPE, segment: 6, at: 500 },
      { type: 'SetShapeSegmentCurve', nodeId: SHAPE, segment: 0, curve: null },
    ] as const) {
      expect(
        codeOf(() => applyCommand(path(), command)),
        JSON.stringify(command),
      ).toBe('index-out-of-range');
    }
  });

  it('makes a segment a cubic or a line, keeping its end, and a close a cubic back to its start', () => {
    const curve = { x1: 10, y1: -20, x2: 90, y2: -20 };
    const cubic = applied(path(), {
      type: 'SetShapeSegmentCurve',
      nodeId: SHAPE,
      segment: 1,
      curve,
    });
    expect(geometryOf(cubic).commands?.[1]).toEqual({ kind: 'cubic', ...curve, x: 100, y: 0 });
    const line = applied(cubic, {
      type: 'SetShapeSegmentCurve',
      nodeId: SHAPE,
      segment: 1,
      curve: null,
    });
    expect(json(line)).toBe(json(path()));
    const arc = applied(path(), {
      type: 'SetShapeSegmentCurve',
      nodeId: SHAPE,
      segment: 4,
      curve: null,
    });
    expect(geometryOf(arc).commands?.[4]).toEqual({ kind: 'line', x: 0, y: 100 });
    const close = applied(path(), {
      type: 'SetShapeSegmentCurve',
      nodeId: SHAPE,
      segment: 5,
      curve,
    });
    expect(geometryOf(close).commands?.slice(5)).toEqual([
      { kind: 'cubic', ...curve, x: 0, y: 0 },
      { kind: 'close' },
    ]);
    const unchanged: Command = {
      type: 'SetShapeSegmentCurve',
      nodeId: SHAPE,
      segment: 5,
      curve: null,
    };
    expect(applyCommand(path(), unchanged).inverse).toBeNull();
  });

  it('writes no history when a point is moved to where it is', () => {
    const command: Command = {
      type: 'MoveShapePoint',
      nodeId: SHAPE,
      index: 1,
      part: 'point',
      x: 100,
      y: 0,
    };
    expect(applyCommand(path(), command).inverse).toBeNull();
  });

  it('moves a point of an animated geometry, and leaves a change of its structure to the validation of the result', () => {
    const animated = applyCommand(path(), {
      type: 'AddAnimation',
      nodeId: SHAPE,
      index: 0,
      animation: {
        id: 'anim-shape-geometry',
        property: 'geometry',
        keyframes: [
          { timeUs: 0, value: PATH, easing: { kind: 'linear' } },
          { timeUs: 500_000, value: PATH, easing: { kind: 'linear' } },
        ],
      },
    }).document;
    applied(animated, {
      type: 'MoveShapePoint',
      nodeId: SHAPE,
      index: 1,
      part: 'point',
      x: 90,
      y: 0,
    });
    for (const command of [
      { type: 'InsertShapePoint', nodeId: SHAPE, segment: 1, at: 500 },
      { type: 'DeleteShapePoint', nodeId: SHAPE, index: 1 },
      {
        type: 'SetShapeSegmentCurve',
        nodeId: SHAPE,
        segment: 1,
        curve: { x1: 0, y1: 0, x2: 0, y2: 0 },
      },
    ] as const) {
      expect(
        codeOf(() => applyCommand(animated, command)),
        command.type,
      ).toBe('invalid-result');
    }
  });
});

describe('what the commands of points refuse (D96.5)', () => {
  const COMMANDS: readonly Command[] = [
    { type: 'MoveShapePoint', nodeId: SHAPE, index: 0, part: 'point', x: 1, y: 1 },
    { type: 'InsertShapePoint', nodeId: SHAPE, segment: 0, at: 500 },
    { type: 'DeleteShapePoint', nodeId: SHAPE, index: 0 },
    {
      type: 'SetShapeSegmentCurve',
      nodeId: SHAPE,
      segment: 0,
      curve: { x1: 0, y1: 0, x2: 1, y2: 1 },
    },
  ];

  it.each(COMMANDS)(
    'refuses a rectangle, an ellipse, and a node that is not a shape: $type',
    (command) => {
      // The shape of `everyType` is a rectangle.
      expect(codeOf(() => applyCommand(everyType(), command))).toBe('unsupported-node');
      expect(codeOf(() => applyCommand(withGeometry({ kind: 'ellipse' }), command))).toBe(
        'unsupported-node',
      );
      const text = { ...command, nodeId: 'node-title' } as Command;
      expect(codeOf(() => applyCommand(everyType(), text))).toBe('unsupported-node');
      const missing = { ...command, nodeId: 'node-missing' } as Command;
      expect(codeOf(() => applyCommand(everyType(), missing))).toBe('unknown-node');
    },
  );

  it('refuses malformed arguments before the document is read', () => {
    for (const command of [
      { type: 'MoveShapePoint', nodeId: SHAPE, index: -1, part: 'point', x: 0, y: 0 },
      { type: 'MoveShapePoint', nodeId: SHAPE, index: 0.5, part: 'point', x: 0, y: 0 },
      { type: 'MoveShapePoint', nodeId: SHAPE, index: 0, part: 'handle', x: 0, y: 0 },
      { type: 'MoveShapePoint', nodeId: SHAPE, index: 0, part: 'point', x: 1_000_001, y: 0 },
      { type: 'MoveShapePoint', nodeId: SHAPE, index: 0, part: 'point', x: Number.NaN, y: 0 },
      { type: 'InsertShapePoint', nodeId: SHAPE, segment: 0, at: 0 },
      { type: 'InsertShapePoint', nodeId: SHAPE, segment: 0, at: 1000 },
      { type: 'InsertShapePoint', nodeId: SHAPE, segment: 0, at: 500.5 },
      { type: 'DeleteShapePoint', nodeId: SHAPE, index: '1' },
      { type: 'SetShapeSegmentCurve', nodeId: SHAPE, segment: 0, curve: { x1: 0, y1: 0 } },
      { type: 'SetShapeSegmentCurve', nodeId: SHAPE, segment: 0 },
    ]) {
      expect(
        codeOf(() => applyCommand(withGeometry(TRIANGLE), command as unknown as Command)),
        JSON.stringify(command),
      ).toBe('invalid-argument');
    }
  });
});
