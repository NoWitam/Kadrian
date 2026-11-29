/**
 * The outline of a shape measured by the runtime (D96.2): only a shape whose
 * dashes are in pixels or whose stroke has heads needs it; every other shape
 * leaves the measure to the browser, over `pathLength` 1000 (D73.3).
 *
 * Every drawing command becomes a line or cubic segments: a quadratic its exact
 * cubic, an arc cubics of at most a quarter turn each by the conversion of SVG
 * 1.1, appendix F.6.5, which `@kadrion/editor-sdk` uses for a morph (D94.2) and
 * which is written here again because the runtime depends on the schema alone
 * (D12). A line is its exact length; a cubic is measured by 64 equal steps of
 * its parameter, the sum of the chords. A move adds no length; a close is the
 * line back to the start of its subpath. Everything here is `+ − × /`,
 * comparisons, `Math.sqrt`, `cosSinOfDegrees`, and `atan2Degrees` (D24).
 */
import { atan2Degrees, cosSinOfDegrees } from '@kadrion/schema';

import { unsupported } from './errors.js';
import type { PathCommandState } from './state.js';

/**
 * The steps of the parameter in which a cubic is measured (D96.2): 64, since
 * 16 put the tip of a head up to 4.3 pixels from the end of the stroke on a
 * cubic as wide as a frame of 1080p, and 64 keep it under 0.3 (D96.6).
 */
export const OUTLINE_STEPS = 64;

export interface OutlinePoint {
  readonly x: number;
  readonly y: number;
}

/**
 * One segment of a measured outline: a line, or a cubic from `from` through
 * `c1` and `c2` to `to`. `start` is the length of the outline before it;
 * `chords` the lengths along it at each of the 64 steps of a cubic, the first
 * 0 and the last its length (a line has the two only).
 */
export interface OutlineSegment {
  readonly kind: 'line' | 'cubic';
  readonly from: OutlinePoint;
  readonly c1: OutlinePoint;
  readonly c2: OutlinePoint;
  readonly to: OutlinePoint;
  /** The index of its subpath, counted from 0 by the moves of the path. */
  readonly subpath: number;
  readonly start: number;
  readonly length: number;
  readonly chords: readonly number[];
}

/** An outline measured by the runtime (D96.2): its segments in order and its length in pixels. */
export interface Outline {
  readonly segments: readonly OutlineSegment[];
  readonly length: number;
}

function lerp(a: OutlinePoint, b: OutlinePoint, t: number): OutlinePoint {
  return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t };
}

function distance(a: OutlinePoint, b: OutlinePoint): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  return Math.sqrt(dx * dx + dy * dy);
}

/** A point of a cubic at parameter `t`. */
export function cubicPoint(
  from: OutlinePoint,
  c1: OutlinePoint,
  c2: OutlinePoint,
  to: OutlinePoint,
  t: number,
): OutlinePoint {
  const u = 1 - t;
  const a = u * u * u;
  const b = 3 * u * u * t;
  const c = 3 * u * t * t;
  const d = t * t * t;
  return {
    x: a * from.x + b * c1.x + c * c2.x + d * to.x,
    y: a * from.y + b * c1.y + c * c2.y + d * to.y,
  };
}

interface Cubic {
  readonly c1: OutlinePoint;
  readonly c2: OutlinePoint;
  readonly to: OutlinePoint;
}

/**
 * An elliptical arc as cubics of at most a quarter turn each (SVG 1.1, F.6.5),
 * as `arcSegments` of `@kadrion/editor-sdk` draws it (D94.2). Endpoints that
 * coincide draw nothing; a radius of zero draws a line, given as `null`, and
 * radii too small are scaled up, as SVG does.
 */
export function arcCubics(
  from: OutlinePoint,
  command: Extract<PathCommandState, { kind: 'arc' }>,
): Cubic[] | null {
  const to: OutlinePoint = { x: command.x, y: command.y };
  if (from.x === to.x && from.y === to.y) return [];
  let rx = Math.abs(command.rx);
  let ry = Math.abs(command.ry);
  if (rx === 0 || ry === 0) return null;
  const { cos, sin } = cosSinOfDegrees(command.rotation);
  const hx = (from.x - to.x) / 2;
  const hy = (from.y - to.y) / 2;
  const x1 = cos * hx + sin * hy;
  const y1 = -sin * hx + cos * hy;
  const lambda = (x1 * x1) / (rx * rx) + (y1 * y1) / (ry * ry);
  if (lambda > 1) {
    const scale = Math.sqrt(lambda);
    rx *= scale;
    ry *= scale;
  }
  const numerator = rx * rx * ry * ry - rx * rx * y1 * y1 - ry * ry * x1 * x1;
  const denominator = rx * rx * y1 * y1 + ry * ry * x1 * x1;
  const root = Math.sqrt(Math.max(0, numerator / denominator));
  const sign = command.largeArc === command.sweep ? -1 : 1;
  const cx1 = (sign * root * rx * y1) / ry;
  const cy1 = (-sign * root * ry * x1) / rx;
  const cx = cos * cx1 - sin * cy1 + (from.x + to.x) / 2;
  const cy = sin * cx1 + cos * cy1 + (from.y + to.y) / 2;
  const startAngle = atan2Degrees((y1 - cy1) / ry, (x1 - cx1) / rx);
  let turn = atan2Degrees((-y1 - cy1) / ry, (-x1 - cx1) / rx) - startAngle;
  if (!command.sweep && turn > 0) turn -= 360;
  if (command.sweep && turn < 0) turn += 360;
  const count = Math.max(1, Math.ceil(Math.abs(turn) / 90));
  const step = turn / count;
  const quarter = cosSinOfDegrees(step / 4);
  const k = (4 / 3) * (quarter.sin / quarter.cos);
  const place = (ux: number, uy: number): OutlinePoint => ({
    x: cos * rx * ux - sin * ry * uy + cx,
    y: sin * rx * ux + cos * ry * uy + cy,
  });
  const cubics: Cubic[] = [];
  for (let index = 0; index < count; index += 1) {
    const a = cosSinOfDegrees(startAngle + step * index);
    const b = cosSinOfDegrees(startAngle + step * (index + 1));
    cubics.push({
      c1: place(a.cos - k * a.sin, a.sin + k * a.cos),
      c2: place(b.cos + k * b.sin, b.sin - k * b.cos),
      // The last cubic ends exactly where the arc does.
      to: index === count - 1 ? to : place(b.cos, b.sin),
    });
  }
  return cubics;
}

/**
 * The outline of a path measured in pixels (D96.2): its segments, each with the
 * length before it and its chords, and its whole length.
 */
export function measureOutline(path: readonly PathCommandState[]): Outline {
  const segments: OutlineSegment[] = [];
  let length = 0;
  let subpath = -1;
  let start: OutlinePoint = { x: 0, y: 0 };
  let at: OutlinePoint = { x: 0, y: 0 };
  const line = (to: OutlinePoint): void => {
    const own = distance(at, to);
    segments.push({
      kind: 'line',
      from: at,
      c1: lerp(at, to, 1 / 3),
      c2: lerp(at, to, 2 / 3),
      to,
      subpath: Math.max(subpath, 0),
      start: length,
      length: own,
      chords: [0, own],
    });
    length += own;
    at = to;
  };
  const cubic = ({ c1, c2, to }: Cubic): void => {
    const chords = [0];
    let previous = at;
    let own = 0;
    for (let step = 1; step <= OUTLINE_STEPS; step += 1) {
      const point = step === OUTLINE_STEPS ? to : cubicPoint(at, c1, c2, to, step / OUTLINE_STEPS);
      own += distance(previous, point);
      chords.push(own);
      previous = point;
    }
    segments.push({
      kind: 'cubic',
      from: at,
      c1,
      c2,
      to,
      subpath: Math.max(subpath, 0),
      start: length,
      length: own,
      chords,
    });
    length += own;
    at = to;
  };
  for (const command of path) {
    switch (command.kind) {
      case 'move':
        subpath += 1;
        start = { x: command.x, y: command.y };
        at = start;
        break;
      case 'line':
        line({ x: command.x, y: command.y });
        break;
      case 'cubic':
        cubic({
          c1: { x: command.x1, y: command.y1 },
          c2: { x: command.x2, y: command.y2 },
          to: { x: command.x, y: command.y },
        });
        break;
      case 'quadratic': {
        const control = { x: command.x1, y: command.y1 };
        const to = { x: command.x, y: command.y };
        cubic({ c1: lerp(at, control, 2 / 3), c2: lerp(to, control, 2 / 3), to });
        break;
      }
      case 'arc': {
        const cubics = arcCubics(at, command);
        if (cubics === null) line({ x: command.x, y: command.y });
        else for (const each of cubics) cubic(each);
        break;
      }
      case 'close':
        line(start);
        break;
      default:
        unsupported(command, 'kind');
    }
  }
  return { segments, length };
}
