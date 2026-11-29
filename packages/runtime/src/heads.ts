/**
 * The heads of a stroke (D96.3, D96.4): a path in the pixels of the box at the
 * visible start and end of the outline as `outline.ts` measures it, pointing
 * outward. The tip lies at the length of the trim end along the measured
 * outline, at the parameter of the exact curve that the 64 chords of the
 * measure give; at a trim of exactly 0 or 1000 that is the exact start or end
 * point of the path and its exact tangent, so an untrimmed head has no drift.
 * Everything here is `+ − × /`, comparisons, and `Math.sqrt` (D24).
 */
import type { ShapeHead } from '@kadrion/schema';

import { cubicPoint, type Outline, type OutlinePoint, type OutlineSegment } from './outline.js';
import type { PathCommandState, ShapeHeadState } from './state.js';

/** A drawn head of the document: a kind and a size. */
type DrawnHead = Exclude<ShapeHead, { kind: 'none' }>;

/** The size of a head in pixels at a stroke width (D96.3). */
export function headSize(head: DrawnHead, width: number): number {
  return head.size.unit === 'px' ? head.size.value : (head.size.percent * width) / 100;
}

/**
 * How far a head shortens the stroke at its end (D96.4): its size for a
 * triangle, half of it for a circle, nothing for an arrow and a bar, so the
 * stroke does not show past a filled head.
 */
export function headInset(head: ShapeHead, width: number): number {
  switch (head.kind) {
    case 'triangle':
      return headSize(head, width);
    case 'circle':
      return headSize(head, width) / 2;
    default:
      return 0;
  }
}

/** A point of the outline and the direction of travel there. */
interface Place {
  readonly point: OutlinePoint;
  readonly direction: OutlinePoint;
}

function minus(a: OutlinePoint, b: OutlinePoint): OutlinePoint {
  return { x: a.x - b.x, y: a.y - b.y };
}

function norm(v: OutlinePoint): number {
  return Math.sqrt(v.x * v.x + v.y * v.y);
}

/** The first of `candidates` that is not of length 0, as a unit vector, or `null`. */
function firstDirection(candidates: readonly OutlinePoint[]): OutlinePoint | null {
  for (const candidate of candidates) {
    const length = norm(candidate);
    if (length > 1e-9) return { x: candidate.x / length, y: candidate.y / length };
  }
  return null;
}

/** The derivative of a cubic at `t`. */
function cubicDerivative(segment: OutlineSegment, t: number): OutlinePoint {
  const { from, c1, c2, to } = segment;
  const u = 1 - t;
  const a = 3 * u * u;
  const b = 6 * u * t;
  const c = 3 * t * t;
  return {
    x: a * (c1.x - from.x) + b * (c2.x - c1.x) + c * (to.x - c2.x),
    y: a * (c1.y - from.y) + b * (c2.y - c1.y) + c * (to.y - c2.y),
  };
}

/** The parameter of a cubic at `local` pixels along it, by its chords (D96.2). */
function parameterAt(segment: OutlineSegment, local: number): number {
  const { chords } = segment;
  const steps = chords.length - 1;
  for (let step = 1; step <= steps; step += 1) {
    const before = chords[step - 1] ?? 0;
    const after = chords[step] ?? 0;
    if (local <= after || step === steps) {
      const span = after - before;
      const within = span > 0 ? Math.min(Math.max((local - before) / span, 0), 1) : 0;
      return (step - 1 + within) / steps;
    }
  }
  return 1;
}

/**
 * The point and direction of travel at `length` pixels along an outline, on
 * the segment that holds it: for the end (`atEnd`) the last segment of a
 * length above 0 that starts before it, for the start the first that ends
 * after it. A degenerate tangent takes the next control point, then the chord.
 */
function placeAt(outline: Outline, length: number, atEnd: boolean): Place | null {
  const drawn = outline.segments.filter((segment) => segment.length > 0);
  const segment = atEnd
    ? [...drawn].reverse().find((candidate) => candidate.start < length)
    : drawn.find((candidate) => candidate.start + candidate.length > length);
  const chosen = segment ?? (atEnd ? drawn[drawn.length - 1] : drawn[0]);
  if (chosen === undefined) return null;
  const local = Math.min(Math.max(length - chosen.start, 0), chosen.length);
  const { from, c1, c2, to } = chosen;
  if (chosen.kind === 'line') {
    const t = local / chosen.length;
    const direction = firstDirection([minus(to, from)]);
    if (direction === null) return null;
    // The ends of a line are its own points, exactly.
    const point =
      t >= 1
        ? to
        : t <= 0
          ? from
          : { x: from.x + (to.x - from.x) * t, y: from.y + (to.y - from.y) * t };
    return { point, direction };
  }
  const t = local >= chosen.length ? 1 : local <= 0 ? 0 : parameterAt(chosen, local);
  const point = t === 1 ? to : t === 0 ? from : cubicPoint(from, c1, c2, to, t);
  const fallbacks =
    t >= 0.5 ? [minus(to, c1), minus(to, from)] : [minus(c2, from), minus(to, from)];
  const direction = firstDirection([cubicDerivative(chosen, t), ...fallbacks]);
  return direction === null ? null : { point, direction };
}

/**
 * The path of a head of size `size` at `tip`, pointing along the unit vector
 * `outward`, for a stroke of `width` (D96.4): an arrow two lines to the tip,
 * a triangle with its tip on the end, a circle centred on it, a bar across it.
 */
function headPath(
  kind: DrawnHead['kind'],
  tip: OutlinePoint,
  outward: OutlinePoint,
  size: number,
  width: number,
): PathCommandState[] {
  const normal = { x: -outward.y, y: outward.x };
  const at = (along: number, across: number): { x: number; y: number } => ({
    x: tip.x + outward.x * along + normal.x * across,
    y: tip.y + outward.y * along + normal.y * across,
  });
  switch (kind) {
    case 'arrow': {
      const left = at(-size, size / 2);
      const right = at(-size, -size / 2);
      return [
        { kind: 'move', ...left },
        { kind: 'line', x: tip.x, y: tip.y },
        { kind: 'line', ...right },
      ];
    }
    case 'triangle': {
      const left = at(-size, size / 2);
      const right = at(-size, -size / 2);
      return [
        { kind: 'move', x: tip.x, y: tip.y },
        { kind: 'line', ...left },
        { kind: 'line', ...right },
        { kind: 'close' },
      ];
    }
    case 'circle': {
      const r = size / 2;
      const half = (point: { x: number; y: number }): PathCommandState => ({
        kind: 'arc',
        rx: r,
        ry: r,
        rotation: 0,
        largeArc: false,
        sweep: true,
        ...point,
      });
      return [{ kind: 'move', ...at(r, 0) }, half(at(-r, 0)), half(at(r, 0)), { kind: 'close' }];
    }
    case 'bar':
      return [
        { kind: 'move', ...at(width / 2, size / 2) },
        { kind: 'line', ...at(width / 2, -size / 2) },
        { kind: 'line', ...at(-width / 2, -size / 2) },
        { kind: 'line', ...at(-width / 2, size / 2) },
        { kind: 'close' },
      ];
    default:
      return [];
  }
}

/**
 * The heads of a stroke at one instant (D96.4): the start head at `from` and
 * the end head at `to` pixels along the measured outline, in the order start,
 * end, each one that is not `none` and has a direction. The caller draws none
 * when the stroke has no width or the trim leaves nothing.
 */
export function headsOf(
  heads: { readonly start: ShapeHead; readonly end: ShapeHead },
  outline: Outline,
  from: number,
  to: number,
  width: number,
): ShapeHeadState[] {
  const states: ShapeHeadState[] = [];
  for (const end of ['start', 'end'] as const) {
    const head = heads[end];
    if (head.kind === 'none') continue;
    const atEnd = end === 'end';
    const place = placeAt(outline, atEnd ? to : from, atEnd);
    if (place === null) continue;
    const outward = atEnd
      ? place.direction
      : { x: -place.direction.x + 0, y: -place.direction.y + 0 };
    const size = headSize(head, width);
    states.push({
      end,
      kind: head.kind,
      paint: head.kind === 'arrow' ? 'stroke' : 'fill',
      path: headPath(head.kind, place.point, outward, size, width),
    });
  }
  return states;
}
