/**
 * Shapes matched for a morph (D94.2): `matchShapeGeometries` brings every kind
 * of geometry to one structure of cubics that draws what each drew, turns the
 * start of a closed contour, keeps paths already matched, and refuses more
 * than 1000 commands; `shapeMorph` builds one transaction of
 * `SetShapeGeometry` and `AddAnimation` that the bus applies and undoes.
 */
import type { ShapeGeometry } from '@kadrion/schema';
import { shapesComposition } from '@kadrion/test-fixtures';
import { describe, expect, it } from 'vitest';

import {
  createCommandBus,
  matchShapeGeometries,
  MAX_MATCHED_COMMANDS,
  shapeMorph,
  shapeMorphArgumentsSchema,
  type PathGeometry,
} from '../src/index.js';

import { codeOf, json, nodeOf, validated } from './support.js';

const BOX = { width: 200, height: 100 };

const RECT: ShapeGeometry = { kind: 'rect', cornerRadius: 0 };
const ROUNDED: ShapeGeometry = { kind: 'rect', cornerRadius: 20 };
const ELLIPSE: ShapeGeometry = { kind: 'ellipse' };
const TRIANGLE_POINTS = [
  { x: 100, y: 0 },
  { x: 200, y: 100 },
  { x: 0, y: 100 },
];
const TRIANGLE: ShapeGeometry = { kind: 'polygon', points: TRIANGLE_POINTS };
/** A closed contour of every command, and an open line after it. */
const PATH: ShapeGeometry = {
  kind: 'path',
  fillRule: 'evenodd',
  commands: [
    { kind: 'move', x: 0, y: 50 },
    { kind: 'cubic', x1: 30, y1: 0, x2: 60, y2: 0, x: 90, y: 50 },
    { kind: 'quadratic', x1: 120, y1: 100, x: 150, y: 50 },
    { kind: 'arc', rx: 25, ry: 25, rotation: 0, largeArc: false, sweep: true, x: 150, y: 100 },
    { kind: 'line', x: 0, y: 100 },
    { kind: 'close' },
    { kind: 'move', x: 20, y: 10 },
    { kind: 'line', x: 180, y: 10 },
  ],
};
const KINDS: readonly (readonly [string, ShapeGeometry])[] = [
  ['a rectangle', RECT],
  ['a rounded rectangle', ROUNDED],
  ['an ellipse', ELLIPSE],
  ['a polygon', TRIANGLE],
  ['a path', PATH],
];

interface Point {
  readonly x: number;
  readonly y: number;
}

/** The structure of a path: its fill rule and the kinds of its commands. */
function structureOf(path: PathGeometry): string {
  return `${path.fillRule}:${path.commands.map(({ kind }) => kind).join(',')}`;
}

/** Points along every cubic of a matched path, 16 per segment. */
function samples(path: PathGeometry): Point[] {
  const points: Point[] = [];
  let at: Point = { x: 0, y: 0 };
  for (const command of path.commands) {
    if (command.kind === 'move') at = { x: command.x, y: command.y };
    if (command.kind !== 'cubic') continue;
    for (let step = 0; step <= 16; step += 1) {
      const t = step / 16;
      const u = 1 - t;
      points.push({
        x:
          u * u * u * at.x +
          3 * u * u * t * command.x1 +
          3 * u * t * t * command.x2 +
          t * t * t * command.x,
        y:
          u * u * u * at.y +
          3 * u * u * t * command.y1 +
          3 * u * t * t * command.y2 +
          t * t * t * command.y,
      });
    }
    at = { x: command.x, y: command.y };
  }
  return points;
}

function distanceToSegment(p: Point, a: Point, b: Point): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const length = dx * dx + dy * dy;
  const t =
    length === 0 ? 0 : Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / length));
  return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy));
}

function distanceToPolyline(p: Point, points: readonly Point[], closed: boolean): number {
  let best = Number.POSITIVE_INFINITY;
  const count = closed ? points.length : points.length - 1;
  for (let index = 0; index < count; index += 1) {
    const a = points[index] as Point;
    const b = points[(index + 1) % points.length] as Point;
    best = Math.min(best, distanceToSegment(p, a, b));
  }
  return best;
}

describe('matchShapeGeometries (D94.2)', () => {
  it.each(
    KINDS.flatMap(([a, first]) => KINDS.map(([b, second]) => [a, b, first, second] as const)),
  )(
    'matches %s with %s: one structure, of moves, cubics, and closes unless already matched, the fill rule of the first',
    (_, __, first, second) => {
      const [one, two] = matchShapeGeometries([first, second], BOX);
      if (one === undefined || two === undefined) throw new Error('No result.');
      expect(structureOf(one)).toBe(structureOf(two));
      expect(one.fillRule).toBe(first.kind === 'path' ? first.fillRule : 'nonzero');
      // Two paths of one structure keep their commands; anything else becomes cubics.
      if (first !== second || first.kind !== 'path') {
        for (const command of one.commands) {
          expect(['move', 'cubic', 'close']).toContain(command.kind);
        }
      }
      expect(one.commands[0]?.kind).toBe('move');
      // The same input gives the same output.
      expect(json(matchShapeGeometries([first, second], BOX))).toBe(json([one, two]));
    },
  );

  it('keeps the drawing: an ellipse on its ellipse, a rectangle and a polygon on their edges', () => {
    const [ellipse, rect, triangle] = matchShapeGeometries([ELLIPSE, RECT, TRIANGLE], BOX);
    if (ellipse === undefined || rect === undefined || triangle === undefined)
      throw new Error('No result.');
    for (const { x, y } of samples(ellipse)) {
      // A cubic of a quarter turn strays from its circle by at most 0.03 %.
      expect(Math.abs(((x - 100) / 100) ** 2 + ((y - 50) / 50) ** 2 - 1)).toBeLessThan(1e-3);
    }
    const corners = [
      { x: 0, y: 0 },
      { x: 200, y: 0 },
      { x: 200, y: 100 },
      { x: 0, y: 100 },
    ];
    for (const point of samples(rect))
      expect(distanceToPolyline(point, corners, true)).toBeLessThan(1e-9);
    for (const point of samples(triangle))
      expect(distanceToPolyline(point, TRIANGLE_POINTS, true)).toBeLessThan(1e-9);
  });

  it('keeps an arc of a path on its circle, and an open contour open', () => {
    const [path, rect] = matchShapeGeometries([PATH, RECT], BOX);
    if (path === undefined || rect === undefined) throw new Error('No result.');
    const commands = path.commands;
    // The first contour stays closed and the second open: one close only.
    expect(commands.filter(({ kind }) => kind === 'close')).toHaveLength(1);
    expect(commands.filter(({ kind }) => kind === 'move')).toHaveLength(2);
    // A rectangle gains a second contour of zero size at the start of the line.
    const second = rect.commands.findIndex(({ kind }, index) => kind === 'move' && index > 0);
    expect(rect.commands[second]).toEqual({ kind: 'move', x: 20, y: 10 });
    for (const command of rect.commands.slice(second + 1)) {
      expect(command).toEqual({ kind: 'cubic', x1: 20, y1: 10, x2: 20, y2: 10, x: 20, y: 10 });
    }
    // The arc of the path: centre (150, 75), radius 25, from (150, 50) to (150, 100).
    const circle = matchShapeGeometries(
      [
        {
          kind: 'path',
          fillRule: 'nonzero',
          commands: [
            { kind: 'move', x: 150, y: 50 },
            {
              kind: 'arc',
              rx: 25,
              ry: 25,
              rotation: 30,
              largeArc: false,
              sweep: true,
              x: 150,
              y: 100,
            },
            {
              kind: 'arc',
              rx: 25,
              ry: 25,
              rotation: 0,
              largeArc: true,
              sweep: true,
              x: 150,
              y: 50,
            },
            { kind: 'close' },
          ],
        },
        ELLIPSE,
      ],
      BOX,
    )[0];
    if (circle === undefined) throw new Error('No result.');
    for (const { x, y } of samples(circle)) {
      expect(Math.abs(Math.hypot(x - 150, y - 75) - 25)).toBeLessThan(0.01);
    }
  });

  it('opens a closed contour paired with an open one, keeping its closing line as a cubic', () => {
    const open: ShapeGeometry = {
      kind: 'path',
      fillRule: 'nonzero',
      commands: [
        { kind: 'move', x: 0, y: 0 },
        { kind: 'line', x: 200, y: 100 },
      ],
    };
    const [rect, line] = matchShapeGeometries([RECT, open], BOX);
    if (rect === undefined || line === undefined) throw new Error('No result.');
    expect(rect.commands.some(({ kind }) => kind === 'close')).toBe(false);
    // Four sides, the last back to the start.
    expect(rect.commands).toHaveLength(5);
    expect(rect.commands[4]).toMatchObject({ kind: 'cubic', x: 0, y: 0 });
    expect(line.commands).toHaveLength(5);
    expect(line.commands.at(-1)).toMatchObject({ x: 200, y: 100 });
  });

  it('halves the longest chord first, and turns the start of a closed contour to the nearest', () => {
    const square = (start: number): ShapeGeometry => {
      const corners = [
        { x: 0, y: 0 },
        { x: 100, y: 0 },
        { x: 100, y: 100 },
        { x: 0, y: 100 },
      ];
      return { kind: 'polygon', points: [...corners.slice(start), ...corners.slice(0, start)] };
    };
    // The same square started at its third corner turns back to the first.
    const [a, b] = matchShapeGeometries([square(0), square(2)], BOX);
    expect(json(b)).toBe(json(a));
    // A triangle against a square: its longest side, the first on a tie, is halved.
    const [, triangle] = matchShapeGeometries(
      [
        square(0),
        {
          kind: 'polygon',
          points: [
            { x: 0, y: 0 },
            { x: 100, y: 0 },
            { x: 0, y: 100 },
          ],
        },
      ],
      BOX,
    );
    const ends = triangle?.commands.flatMap((command) =>
      command.kind === 'cubic' || command.kind === 'move' ? [[command.x, command.y]] : [],
    );
    const expected = [
      [0, 0],
      [100, 0],
      [50, 50],
      [0, 100],
      [0, 0],
    ];
    expect(ends).toHaveLength(expected.length);
    expected.forEach(([x, y], index) => {
      expect(ends?.[index]?.[0]).toBeCloseTo(x ?? Number.NaN, 9);
      expect(ends?.[index]?.[1]).toBeCloseTo(y ?? Number.NaN, 9);
    });
  });

  it('returns paths of one structure with their numbers as they are', () => {
    const second: ShapeGeometry = JSON.parse(json(PATH).replaceAll(':50', ':60')) as ShapeGeometry;
    const result = matchShapeGeometries([PATH, second], BOX);
    expect(json(result)).toBe(json([PATH, second]));
    expect(Object.isFrozen(result[0])).toBe(true);
  });

  it('refuses fewer than two geometries, a geometry it cannot read, a bad box, and more than 1000 commands', () => {
    expect(codeOf(() => matchShapeGeometries([RECT], BOX))).toBe('invalid-argument');
    expect(codeOf(() => matchShapeGeometries([RECT, { kind: 'star' }], BOX))).toBe(
      'invalid-argument',
    );
    expect(
      codeOf(() =>
        matchShapeGeometries(
          [RECT, { kind: 'path', fillRule: 'nonzero', commands: [{ kind: 'line', x: 0, y: 0 }] }],
          BOX,
        ),
      ),
    ).toBe('invalid-argument');
    expect(codeOf(() => matchShapeGeometries([RECT, ELLIPSE], { width: -1, height: 1 }))).toBe(
      'invalid-argument',
    );
    const many = (count: number): ShapeGeometry => ({
      kind: 'polygon',
      points: Array.from({ length: count }, (_, index) => ({ x: index, y: index % 2 })),
    });
    // A move, the segments, and a close.
    expect(
      matchShapeGeometries([many(MAX_MATCHED_COMMANDS - 2), RECT], BOX)[0]?.commands,
    ).toHaveLength(MAX_MATCHED_COMMANDS);
    expect(codeOf(() => matchShapeGeometries([many(MAX_MATCHED_COMMANDS - 1), RECT], BOX))).toBe(
      'invalid-argument',
    );
  });
});

describe('shapeMorph (D94.2)', () => {
  const document = validated(shapesComposition);
  const ARGS = {
    nodeId: 'shape-star',
    animationId: 'anim-star-morph',
    keyframes: [
      {
        timeUs: 0,
        geometry: {
          kind: 'polygon',
          points: [
            { x: 60, y: 0 },
            { x: 120, y: 120 },
            { x: 0, y: 120 },
          ],
        },
        easing: { kind: 'linear' },
      },
      { timeUs: 1_000_000, geometry: { kind: 'ellipse' }, easing: { kind: 'ease-in-out' } },
    ],
  };

  it('morphs a shape in one transaction that the bus applies and undoes byte for byte', () => {
    const bus = createCommandBus(document);
    const before = json(bus.getDocument());
    const commands = shapeMorph(bus.getDocument(), ARGS);
    expect(commands.map(({ type }) => type)).toEqual(['SetShapeGeometry', 'AddAnimation']);
    const result = bus.dispatchTransaction(commands);
    const shape = nodeOf(result.document, 'shape-star') as unknown as {
      geometry: PathGeometry;
      animations: { id: string; property: string; keyframes: { value: PathGeometry }[] }[];
    };
    expect(shape.geometry.kind).toBe('path');
    const animation = shape.animations.at(-1);
    expect(animation?.id).toBe('anim-star-morph');
    expect(animation?.property).toBe('geometry');
    for (const keyframe of animation?.keyframes ?? []) {
      expect(structureOf(keyframe.value)).toBe(structureOf(shape.geometry));
    }
    bus.undo();
    expect(json(bus.getDocument())).toBe(before);
  });

  it('matches a shape inside a group', () => {
    const bus = createCommandBus(document);
    const result = bus.dispatchTransaction(
      shapeMorph(bus.getDocument(), {
        ...ARGS,
        nodeId: 'shape-badge',
        animationId: 'anim-badge-morph',
      }),
    );
    expect(
      (nodeOf(result.document, 'shape-badge') as unknown as { geometry: { kind: string } }).geometry
        .kind,
    ).toBe('path');
  });

  it('refuses what D94.2 refuses', () => {
    expect(codeOf(() => shapeMorph(document, { ...ARGS, nodeId: 'gone' }))).toBe('unknown-node');
    expect(codeOf(() => shapeMorph(document, { ...ARGS, nodeId: 'node-background' }))).toBe(
      'unsupported-node',
    );
    expect(codeOf(() => shapeMorph(document, { ...ARGS, nodeId: 'shape-morph' }))).toBe(
      'duplicate-animation-target',
    );
    expect(
      codeOf(() => shapeMorph(document, { ...ARGS, keyframes: ARGS.keyframes.slice(0, 1) })),
    ).toBe('invalid-argument');
    expect(codeOf(() => shapeMorph(document, { ...ARGS, animationId: 'bad id' }))).toBe(
      'invalid-argument',
    );
    expect(codeOf(() => shapeMorph(document, { ...ARGS, extra: 1 }))).toBe('invalid-argument');
    const bus = createCommandBus(document);
    expect(
      codeOf(() =>
        bus.dispatchTransaction(shapeMorph(document, { ...ARGS, animationId: 'anim-morph' })),
      ),
    ).toBe('id-in-use');
    expect(Object.isFrozen(shapeMorphArgumentsSchema)).toBe(true);
  });
});
