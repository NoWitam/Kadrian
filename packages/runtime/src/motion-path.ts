/**
 * The path of a position animation (D94.1): between two keyframes whose
 * tangents are zero a straight line, sampled channel by channel exactly as
 * D18 and D67 sample it; otherwise a cubic Bézier through the keyframes'
 * values and their tangents, which the node follows by its length, measured
 * in `PATH_STEPS` chords. A node that turns with its path gains the angle of
 * its direction.
 *
 * Everything here is `+ − × /`, comparisons, `Math.sqrt`, and `atan2Degrees`
 * of the schema, in a fixed order and a fixed number of steps (D18, D24): the
 * state of an instant depends on the document and the time alone.
 */
import { atan2Degrees, type PositionAnimation, type PositionKeyframe } from '@kadrion/schema';

import { easedProgress, easedValue, stepsTaken, within } from './easing.js';
import { PROPERTY_BOUNDS, sampleKeyframes } from './keyframes.js';
import type { Vec2 } from './state.js';

/** The number of equal steps of a curve's parameter whose chords measure its length (D94.1). */
export const PATH_STEPS = 64;

/** One segment of a path, between two keyframes, in composition pixels of the offset (D94.1). */
export interface MotionPathSegment {
  /** The scene time of the keyframe it starts at. */
  readonly startUs: number;
  /** The scene time of the keyframe it ends at. */
  readonly endUs: number;
  /** The value of the first keyframe. */
  readonly p0: Vec2;
  /** The value of the first keyframe plus its out tangent. */
  readonly p1: Vec2;
  /** The value of the second keyframe plus its in tangent. */
  readonly p2: Vec2;
  /** The value of the second keyframe. */
  readonly p3: Vec2;
  /** Whether both tangents are zero, so that the segment is the straight line of D18. */
  readonly straight: boolean;
}

/** The offset of a position animation at an instant, and the angle of its path there (D94.1). */
export interface PositionSample {
  readonly offset: Vec2;
  /** Degrees, clockwise as CSS `rotate()`; what the node's rotation gains with `orientToPath`. */
  readonly angle: number;
}

const ZERO: Vec2 = { x: 0, y: 0 };

function isZero(vector: Vec2): boolean {
  return vector.x === 0 && vector.y === 0;
}

function added(a: Vec2, b: Vec2): Vec2 {
  return { x: a.x + b.x, y: a.y + b.y };
}

function less(a: Vec2, b: Vec2): Vec2 {
  return { x: a.x - b.x, y: a.y - b.y };
}

function segmentOf(previous: PositionKeyframe, next: PositionKeyframe): MotionPathSegment {
  return {
    startUs: previous.timeUs,
    endUs: next.timeUs,
    p0: { x: previous.value.x, y: previous.value.y },
    p1: added(previous.value, previous.outTangent),
    p2: added(next.value, next.inTangent),
    p3: { x: next.value.x, y: next.value.y },
    straight: isZero(previous.outTangent) && isZero(next.inTangent),
  };
}

/** The segments of a path, one between each two keyframes, in their order (D94.1). */
export function motionPathSegments(animation: PositionAnimation): readonly MotionPathSegment[] {
  const segments: MotionPathSegment[] = [];
  for (let index = 1; index < animation.keyframes.length; index += 1) {
    const previous = animation.keyframes[index - 1];
    const next = animation.keyframes[index];
    if (previous !== undefined && next !== undefined) segments.push(segmentOf(previous, next));
  }
  return segments;
}

/** The power form of one axis of a cubic Bézier: `((a·s + b)·s + c)·s + d` (D67.3). */
interface Axis {
  readonly a: number;
  readonly b: number;
  readonly c: number;
  readonly d: number;
}

function axis(p0: number, p1: number, p2: number, p3: number): Axis {
  const c = 3 * (p1 - p0);
  const b = 3 * (p2 - p1) - c;
  const a = p3 - p0 - c - b;
  return { a, b, c, d: p0 };
}

function at(axis: Axis, s: number): number {
  return ((axis.a * s + axis.b) * s + axis.c) * s + axis.d;
}

function slope(axis: Axis, s: number): number {
  return (3 * axis.a * s + 2 * axis.b) * s + axis.c;
}

interface Curve {
  readonly segment: MotionPathSegment;
  readonly x: Axis;
  readonly y: Axis;
  /** The length from the start at each of the `PATH_STEPS + 1` parameters `i / PATH_STEPS`. */
  readonly lengths: readonly number[];
}

function curveOf(segment: MotionPathSegment): Curve {
  const x = axis(segment.p0.x, segment.p1.x, segment.p2.x, segment.p3.x);
  const y = axis(segment.p0.y, segment.p1.y, segment.p2.y, segment.p3.y);
  const lengths = [0];
  let previous: Vec2 = segment.p0;
  let total = 0;
  for (let step = 1; step <= PATH_STEPS; step += 1) {
    const s = step / PATH_STEPS;
    const point = { x: at(x, s), y: at(y, s) };
    const dx = point.x - previous.x;
    const dy = point.y - previous.y;
    total += Math.sqrt(dx * dx + dy * dy);
    lengths.push(total);
    previous = point;
  }
  return { segment, x, y, lengths };
}

/** The parameter of the point at `progress` of the length, 0 ≤ progress ≤ 1 (D94.1). */
function parameterAt(curve: Curve, progress: number): number {
  const total = curve.lengths[PATH_STEPS] ?? 0;
  if (progress <= 0 || total === 0) return 0;
  if (progress >= 1) return 1;
  const target = progress * total;
  for (let step = 1; step <= PATH_STEPS; step += 1) {
    const end = curve.lengths[step] ?? total;
    if (end >= target) {
      const start = curve.lengths[step - 1] ?? 0;
      const chord = end - start;
      const fraction = chord === 0 ? 0 : (target - start) / chord;
      return (step - 1 + fraction) / PATH_STEPS;
    }
  }
  return 1;
}

/**
 * The direction of a curved segment at the parameter `s`: its derivative, or
 * where that is a zero vector the next control point that differs, the chord,
 * or `null` for a segment whose control points all coincide.
 */
function curveDirection(curve: Curve, s: number): Vec2 | null {
  const { p0, p1, p2, p3 } = curve.segment;
  const candidates =
    s <= 0
      ? [less(p1, p0), less(p2, p0), less(p3, p0)]
      : s >= 1
        ? [less(p3, p2), less(p3, p1), less(p3, p0)]
        : [{ x: slope(curve.x, s), y: slope(curve.y, s) }, less(p3, p0), less(p2, p1)];
  return candidates.find((candidate) => !isZero(candidate)) ?? null;
}

/** The direction of a segment at the parameter `s`, `null` where it does not move. */
function directionOf(segment: MotionPathSegment, s: number): Vec2 | null {
  if (segment.straight) {
    const chord = less(segment.p3, segment.p0);
    return isZero(chord) ? null : chord;
  }
  return curveDirection(curveOf(segment), s);
}

/** The unit vector of `direction`, or zero. */
function unit(direction: Vec2 | null): Vec2 {
  if (direction === null) return ZERO;
  const length = Math.sqrt(direction.x * direction.x + direction.y * direction.y);
  return { x: direction.x / length, y: direction.y / length };
}

/** The progress of a segment at `elapsedUs` of `spanUs` under its easing (D67, D94.1). */
function progressOf(previous: PositionKeyframe, elapsedUs: number, spanUs: number): number {
  const easing = previous.easing;
  switch (easing.kind) {
    case 'linear':
      return elapsedUs / spanUs;
    case 'hold':
      return 0;
    case 'steps':
      return stepsTaken(easing.count, easing.position, elapsedUs, spanUs) / easing.count;
    default:
      return easedProgress(easing, elapsedUs / spanUs);
  }
}

/**
 * The point of a curved segment at a progress along its length (D94.1): a
 * progress below 0 or above 1 continues along the direction at the end it
 * leaves; every channel is held within the bounds of the row.
 */
function curvePoint(curve: Curve, progress: number): Vec2 {
  const { min, max } = PROPERTY_BOUNDS.position;
  const total = curve.lengths[PATH_STEPS] ?? 0;
  let point: Vec2;
  if (progress < 0) {
    const direction = unit(curveDirection(curve, 0));
    const along = progress * total;
    point = added(curve.segment.p0, { x: direction.x * along, y: direction.y * along });
  } else if (progress > 1) {
    const direction = unit(curveDirection(curve, 1));
    const along = (progress - 1) * total;
    point = added(curve.segment.p3, { x: direction.x * along, y: direction.y * along });
  } else {
    const s = parameterAt(curve, progress);
    point = { x: at(curve.x, s), y: at(curve.y, s) };
  }
  return { x: within(point.x, min, max), y: within(point.y, min, max) };
}

/** Where the path is at `timeUs`: the segment, and the parameter on it (D94.1). */
interface PathPlace {
  readonly index: number;
  readonly s: number;
}

/**
 * The offset of a position animation at `timeUs` (D16.6, D94.1). On a
 * keyframe, before the first, and after the last, the keyframe's value holds
 * without any arithmetic; a straight segment is sampled exactly as D18 and D67
 * sample two channels, so a document whose tangents are all zero gives the bits
 * it gave before D94.
 */
export function positionOffsetAt(animation: PositionAnimation, timeUs: number): Vec2 {
  const bounds = PROPERTY_BOUNDS.position;
  // The keyframes it hands back are those of the animation, so each is a position keyframe.
  return sampleKeyframes<Vec2, Vec2>(
    animation.keyframes,
    timeUs,
    (value) => ({ x: value.x, y: value.y }),
    (before, after) => {
      const previous = before as PositionKeyframe;
      const next = after as PositionKeyframe;
      const elapsedUs = timeUs - previous.timeUs;
      const spanUs = next.timeUs - previous.timeUs;
      const segment = segmentOf(previous, next);
      if (segment.straight) {
        const { value: a } = previous;
        const { value: b } = next;
        return {
          x: easedValue(previous.easing, a.x, b.x, elapsedUs, spanUs, bounds),
          y: easedValue(previous.easing, a.y, b.y, elapsedUs, spanUs, bounds),
        };
      }
      return curvePoint(curveOf(segment), progressOf(previous, elapsedUs, spanUs));
    },
  );
}

/** The segment and the parameter of the path at `timeUs` (D94.1). */
function placeAt(animation: PositionAnimation, timeUs: number): PathPlace {
  const keyframes = animation.keyframes;
  const last = keyframes.length - 2;
  const first = keyframes[0];
  if (first === undefined || timeUs <= first.timeUs) return { index: 0, s: 0 };
  for (let index = 0; index <= last; index += 1) {
    const previous = keyframes[index];
    const next = keyframes[index + 1];
    if (previous === undefined || next === undefined) break;
    if (timeUs === previous.timeUs) return { index, s: 0 };
    if (timeUs < next.timeUs) {
      const segment = segmentOf(previous, next);
      if (segment.straight) return { index, s: 0 };
      const progress = progressOf(
        previous,
        timeUs - previous.timeUs,
        next.timeUs - previous.timeUs,
      );
      return { index, s: parameterAt(curveOf(segment), progress) };
    }
  }
  return { index: last, s: 1 };
}

/**
 * The angle of the direction of the path at `timeUs`, in degrees (D94.1):
 * before the first keyframe the start of the path counts, after the last its
 * end, and on a keyframe the segment that starts there; a segment that does not
 * move takes the direction at the end of the nearest earlier segment that
 * moves, else at the start of the nearest later one, else 0.
 */
export function pathAngleAt(animation: PositionAnimation, timeUs: number): number {
  const segments = motionPathSegments(animation);
  const place = placeAt(animation, timeUs);
  const here = segments[place.index];
  let direction = here === undefined ? null : directionOf(here, place.s);
  for (let index = place.index - 1; direction === null && index >= 0; index -= 1) {
    const segment = segments[index];
    if (segment !== undefined) direction = directionOf(segment, 1);
  }
  for (let index = place.index + 1; direction === null && index < segments.length; index += 1) {
    const segment = segments[index];
    if (segment !== undefined) direction = directionOf(segment, 0);
  }
  return direction === null ? 0 : atan2Degrees(direction.y, direction.x);
}

/** The offset and the angle of a position animation at `timeUs` (D94.1). */
export function positionAt(animation: PositionAnimation, timeUs: number): PositionSample {
  return { offset: positionOffsetAt(animation, timeUs), angle: pathAngleAt(animation, timeUs) };
}
