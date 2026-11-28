/**
 * The motion path of a position animation (D94.1, PR-103): a segment whose two
 * tangents are zero is the straight line of D18 and D67, bit for bit; any other
 * is a cubic Bézier through the keyframes' values and their tangents, followed
 * by its length, its timing that of the segment's easing; a progress outside
 * 0 to 1 continues along the direction at the end it leaves; and a node that
 * turns with its path gains the angle of its direction, which falls back to
 * the nearest segment that moves.
 */
import type { PositionAnimation, PositionKeyframe } from '@kadrion/schema';
import { generateProportionalFont, motionPathComposition } from '@kadrion/test-fixtures';
import { describe, expect, it } from 'vitest';

import {
  evaluateComposition,
  fontMetrics,
  motionPathSegments,
  PATH_STEPS,
  pathAngleAt,
  positionAt,
  positionOffsetAt,
} from '../src/index.js';
import { sampleVec2 } from '../src/keyframes.js';
import { derived, draftNode, stateNode, validated } from './support.js';

type Easing = PositionKeyframe['easing'];
type Vec = { readonly x: number; readonly y: number };

const ZERO: Vec = { x: 0, y: 0 };
const LINEAR: Easing = { kind: 'linear' };

function keyframe(
  timeUs: number,
  value: Vec,
  options: { easing?: Easing; inTangent?: Vec; outTangent?: Vec } = {},
): PositionKeyframe {
  return {
    timeUs,
    value,
    easing: options.easing ?? LINEAR,
    inTangent: options.inTangent ?? ZERO,
    outTangent: options.outTangent ?? ZERO,
  };
}

function path(keyframes: PositionKeyframe[], orientToPath = false): PositionAnimation {
  return { id: 'path', property: 'position', orientToPath, keyframes };
}

const EASINGS: readonly Easing[] = [
  { kind: 'linear' },
  { kind: 'hold' },
  { kind: 'ease-in' },
  { kind: 'ease-out' },
  { kind: 'ease-in-out' },
  { kind: 'cubic-bezier', x1: 0.3, y1: -0.6, x2: 0.6, y2: 1.6 },
  { kind: 'steps', count: 4, position: 'end' },
  { kind: 'steps', count: 3, position: 'start' },
];

/** An S of two curved segments, symmetric about its middle keyframe at 300, 0. */
const S_PATH = path(
  [
    keyframe(0, { x: 0, y: 0 }, { outTangent: { x: 160, y: -200 } }),
    keyframe(
      800_000,
      { x: 300, y: 0 },
      { inTangent: { x: -160, y: -200 }, outTangent: { x: 160, y: 200 } },
    ),
    keyframe(1_600_000, { x: 600, y: 0 }, { inTangent: { x: -160, y: 200 } }),
  ],
  true,
);

describe('a segment whose tangents are zero (D94.1, D18, D67)', () => {
  it('gives the bits of the straight sampling of D18 under every easing, at every microsecond probed', () => {
    for (const easing of EASINGS) {
      const animation = path([
        keyframe(0, { x: -7, y: 3 }, { easing }),
        keyframe(999_999, { x: 1_234, y: -987 }, { easing }),
        keyframe(1_500_001, { x: 5, y: 5 }),
      ]);
      for (let timeUs = -10_000; timeUs <= 1_600_000; timeUs += 7_919) {
        const expected = sampleVec2(animation, timeUs);
        const found = positionOffsetAt(animation, timeUs);
        expect(Object.is(found.x, expected.x), `${easing.kind} ${String(timeUs)}`).toBe(true);
        expect(Object.is(found.y, expected.y), `${easing.kind} ${String(timeUs)}`).toBe(true);
      }
    }
  });

  it('marks the segment straight, its control points the values themselves', () => {
    const [segment] = motionPathSegments(path([keyframe(0, ZERO), keyframe(10, { x: 4, y: 2 })]));
    expect(segment).toEqual({
      startUs: 0,
      endUs: 10,
      p0: ZERO,
      p1: ZERO,
      p2: { x: 4, y: 2 },
      p3: { x: 4, y: 2 },
      straight: true,
    });
  });

  it('points along the chord, 0 to the right and 90 down', () => {
    expect(pathAngleAt(path([keyframe(0, ZERO), keyframe(10, { x: 5, y: 0 })]), 3)).toBe(0);
    expect(pathAngleAt(path([keyframe(0, ZERO), keyframe(10, { x: 0, y: 5 })]), 3)).toBe(90);
    expect(pathAngleAt(path([keyframe(0, ZERO), keyframe(10, { x: -5, y: 0 })]), 3)).toBe(180);
    expect(pathAngleAt(path([keyframe(0, ZERO), keyframe(10, { x: 0, y: -5 })]), 3)).toBe(-90);
    expect(pathAngleAt(path([keyframe(0, ZERO), keyframe(10, { x: 5, y: 5 })]), 3)).toBe(45);
  });
});

describe('a curved segment (D94.1)', () => {
  it('starts and ends on the values of its keyframes, which hold outside them', () => {
    expect(positionOffsetAt(S_PATH, -5)).toEqual({ x: 0, y: 0 });
    expect(positionOffsetAt(S_PATH, 0)).toEqual({ x: 0, y: 0 });
    expect(positionOffsetAt(S_PATH, 800_000)).toEqual({ x: 300, y: 0 });
    expect(positionOffsetAt(S_PATH, 1_600_000)).toEqual({ x: 600, y: 0 });
    expect(positionOffsetAt(S_PATH, 9_000_000)).toEqual({ x: 600, y: 0 });
  });

  it('records its control points as the values plus their tangents', () => {
    const [first, second] = motionPathSegments(S_PATH);
    expect(first).toMatchObject({
      p0: { x: 0, y: 0 },
      p1: { x: 160, y: -200 },
      p2: { x: 140, y: -200 },
      p3: { x: 300, y: 0 },
      straight: false,
    });
    expect(second).toMatchObject({ p1: { x: 460, y: 200 }, p2: { x: 440, y: 200 } });
    expect(PATH_STEPS).toBe(64);
  });

  it('leaves the straight line: half way along the first arc it is above it, and the S is point-symmetric', () => {
    const quarter = positionOffsetAt(S_PATH, 400_000);
    const threeQuarters = positionOffsetAt(S_PATH, 1_200_000);
    // The first arc bows upwards (negative y), the second downwards.
    expect(quarter.y).toBeLessThan(-100);
    expect(threeQuarters.y).toBeGreaterThan(100);
    // The middle of a symmetric arc lies on its axis of symmetry, x = 150.
    expect(quarter.x).toBeCloseTo(150, 6);
    expect(threeQuarters.x).toBeCloseTo(450, 6);
    expect(threeQuarters.y).toBeCloseTo(-quarter.y, 6);
  });

  it('moves along the length at the speed its linear easing gives: equal times, equal arcs', () => {
    const animation = path([
      keyframe(0, ZERO, { outTangent: { x: 0, y: -300 } }),
      keyframe(1_000_000, { x: 400, y: 0 }, { inTangent: { x: 0, y: -300 } }),
    ]);
    const points = Array.from({ length: 11 }, (_, i) => positionOffsetAt(animation, i * 100_000));
    const steps = points
      .slice(1)
      .map((point, i) => Math.hypot(point.x - (points[i]?.x ?? 0), point.y - (points[i]?.y ?? 0)));
    const mean = steps.reduce((sum, step) => sum + step, 0) / steps.length;
    for (const step of steps) expect(Math.abs(step - mean) / mean).toBeLessThan(0.01);
  });

  it('holds at its start through a hold, and jumps in steps of the length', () => {
    const curve = (easing: Easing): PositionAnimation =>
      path([
        keyframe(0, ZERO, { easing, outTangent: { x: 0, y: 100 } }),
        keyframe(1_000_000, { x: 100, y: 0 }, { inTangent: { x: 0, y: 100 } }),
      ]);
    expect(positionOffsetAt(curve({ kind: 'hold' }), 999_999)).toEqual({ x: 0, y: 0 });
    const steps = curve({ kind: 'steps', count: 4, position: 'end' });
    expect(positionOffsetAt(steps, 100_000)).toEqual({ x: 0, y: 0 });
    expect(positionOffsetAt(steps, 249_999)).toEqual({ x: 0, y: 0 });
    expect(positionOffsetAt(steps, 250_000)).toEqual(positionOffsetAt(steps, 400_000));
    expect(positionOffsetAt(steps, 250_000)).not.toEqual({ x: 0, y: 0 });
  });

  it('continues past either end along the direction there when its easing overshoots', () => {
    const animation = path([
      keyframe(
        0,
        { x: 0, y: 0 },
        {
          easing: { kind: 'cubic-bezier', x1: 0.3, y1: -0.6, x2: 0.6, y2: 1.6 },
          outTangent: { x: 100, y: 0 },
        },
      ),
      keyframe(1_000_000, { x: 200, y: 200 }, { inTangent: { x: 0, y: -100 } }),
    ]);
    // Early on the progress is negative: behind the start, against the out tangent.
    const early = positionOffsetAt(animation, 100_000);
    expect(early.x).toBeLessThan(0);
    expect(early.y).toBe(0);
    // Late it is above 1: beyond the end, along the in tangent's opposite (down).
    const late = positionOffsetAt(animation, 850_000);
    expect(late.x).toBe(200);
    expect(late.y).toBeGreaterThan(200);
  });

  it('is held within the bounds of the row', () => {
    const animation = path([
      keyframe(0, { x: 999_990, y: 0 }, { outTangent: { x: 1_000_000, y: 0 } }),
      keyframe(1_000_000, { x: 999_990, y: 10 }, { inTangent: { x: 1_000_000, y: 0 } }),
    ]);
    for (let timeUs = 0; timeUs <= 1_000_000; timeUs += 50_000) {
      expect(positionOffsetAt(animation, timeUs).x).toBeLessThanOrEqual(1_000_000);
    }
  });

  it('gives the same offset however often and in whatever order it is asked (D24)', () => {
    const times = [1_200_000, 0, 400_000, 1_566_666, 400_000, 800_001];
    const first = times.map((timeUs) => positionAt(S_PATH, timeUs));
    const again = [...times].reverse().map((timeUs) => positionAt(S_PATH, timeUs));
    expect(JSON.stringify(first)).toBe(JSON.stringify(again.reverse()));
  });
});

describe('the angle of the path (D94.1)', () => {
  it('follows the tangents at the keyframes of the S, and its derivative between them', () => {
    // At 0 the out tangent (160, -200); at 800 000 µs the next segment's start,
    // its out tangent (160, 200); after the end the in tangent (-160, 200) reversed.
    const at = (timeUs: number): number => pathAngleAt(S_PATH, timeUs);
    expect(at(0)).toBeCloseTo((Math.atan2(-200, 160) * 180) / Math.PI, 10);
    expect(at(800_000)).toBeCloseTo((Math.atan2(200, 160) * 180) / Math.PI, 10);
    expect(at(1_600_000)).toBeCloseTo((Math.atan2(-200, 160) * 180) / Math.PI, 10);
    expect(at(-1)).toBe(at(0));
    expect(at(2_000_000)).toBe(at(1_600_000));
    // The top of the first arc is level.
    expect(at(400_000)).toBeCloseTo(0, 6);
  });

  it('takes the next control point that differs where a tangent is zero', () => {
    const animation = path([
      keyframe(0, ZERO),
      keyframe(1_000_000, { x: 100, y: 0 }, { inTangent: { x: 0, y: 100 } }),
    ]);
    // At the start the out tangent is zero: towards p2 = (100, 100), 45°.
    expect(pathAngleAt(animation, 0)).toBe(45);
    // At the end the in tangent points down from p3, so the path arrives upwards.
    expect(pathAngleAt(animation, 1_000_000)).toBe(-90);
  });

  it('takes the direction of the nearest segment that moves across a still one, or 0', () => {
    const animation = path([
      keyframe(0, ZERO),
      keyframe(100, { x: 0, y: 10 }),
      keyframe(200, { x: 0, y: 10 }),
      keyframe(300, { x: 10, y: 10 }),
    ]);
    expect(pathAngleAt(animation, 150)).toBe(90);
    const still = path([
      keyframe(0, { x: 3, y: 3 }),
      keyframe(100, { x: 3, y: 3 }),
      keyframe(200, { x: 9, y: 3 }),
    ]);
    expect(pathAngleAt(still, 50)).toBe(0);
    expect(pathAngleAt(path([keyframe(0, ZERO), keyframe(10, ZERO)]), 5)).toBe(0);
  });
});

describe('a node that turns with its path (D94.1)', () => {
  it('adds the angle of the path to its rotation, and keeps its rotation without orientToPath', () => {
    const at = (orientToPath: boolean): { rotation: number; position: Vec } => {
      const document = derived((draft) => {
        const title = draftNode(draft, 'node-title');
        title.rotation = 10;
        title.position = { x: 100, y: 100 };
        title.animations = [
          {
            id: 'anim-title-position',
            property: 'position',
            orientToPath,
            keyframes: [
              { ...keyframe(0, ZERO), value: { x: 0, y: 0 } },
              { ...keyframe(1_000_000, { x: 0, y: 50 }) },
            ],
          },
        ];
      });
      const node = stateNode(evaluateComposition(document, 500_000), 'node-title') as {
        rotation: number;
        position: Vec;
      };
      return { rotation: node.rotation, position: node.position };
    };
    expect(at(true)).toEqual({ rotation: 100, position: { x: 100, y: 125 } });
    expect(at(false)).toEqual({ rotation: 10, position: { x: 100, y: 125 } });
  });

  it('evaluates the fixture of the motion path, its arrow turned along the S', () => {
    const fonts = new Map([['asset-font-proportional', fontMetrics(generateProportionalFont())]]);
    const document = validated(motionPathComposition);
    const arrow = (timeUs: number): { rotation: number; position: Vec } =>
      stateNode(evaluateComposition(document, timeUs, fonts), 'path-arrow');
    expect(arrow(0).position).toEqual({ x: 40, y: 140 });
    expect(arrow(0).rotation).toBeCloseTo((Math.atan2(-200, 160) * 180) / Math.PI, 10);
    expect(arrow(800_000).position).toEqual({ x: 300, y: 140 });
    expect(arrow(1_566_666).position.x).toBeLessThan(540);
    expect(arrow(400_000).position.y).toBeLessThan(100);
  });
});
