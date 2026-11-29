/**
 * A shape at one instant (D73): its box, its geometry as a path of absolute
 * commands, its fill, and its stroke with the dashes that draw the part of the
 * outline its trim keeps. Every length along the outline of a shape whose
 * dashes are in per mille is in per mille of the outline, which the browser
 * measures as `pathLength` 1000, so nothing measures it here. A shape whose
 * dashes are in pixels is measured by `outline.ts` and drawn without
 * `pathLength`, its dash array in pixels (D96.2).
 */
import type { NodeAnimation, ShapeGeometry, ShapeNode } from '@kadrion/schema';

import { easedValue, type Bounds } from './easing.js';
import { unsupported } from './errors.js';
import { headInset, headsOf } from './heads.js';
import { measureOutline } from './outline.js';
import {
  PROPERTY_BOUNDS,
  sampleColorKeyframes,
  sampleKeyframes,
  sampleNumberKeyframes,
  sampleSize,
  type Keyframe,
} from './keyframes.js';
import type {
  HeadPaintState,
  PathCommandState,
  ShapeFillState,
  ShapeHeadState,
  ShapeStrokeState,
  Size,
  TrimState,
} from './state.js';

type AnimationOf<P extends NodeAnimation['property']> = Extract<NodeAnimation, { property: P }>;

/** The animation of a row of a shape, when it has one (D65.1, D73). */
function animationOf<P extends NodeAnimation['property']>(
  animations: readonly NodeAnimation[],
  property: P,
): AnimationOf<P> | undefined {
  return animations.find(
    (animation): animation is AnimationOf<P> => animation.property === property,
  );
}

/** The bounds of a coordinate, of a length, and of the turn of an arc (D73). */
const COORDINATE: Bounds = PROPERTY_BOUNDS.geometry;
const LENGTH: Bounds = { min: 0, max: 1_000_000 };
const TURN: Bounds = { min: -360, max: 360 };

/** Every number of a geometry with its bounds, in the order of the document (D73). */
function numbersOf(geometry: ShapeGeometry): { values: number[]; bounds: Bounds[] } {
  const values: number[] = [];
  const bounds: Bounds[] = [];
  const add = (value: number, within: Bounds): void => {
    values.push(value);
    bounds.push(within);
  };
  switch (geometry.kind) {
    case 'rect':
      add(geometry.cornerRadius, LENGTH);
      break;
    case 'ellipse':
      break;
    case 'polygon':
      for (const point of geometry.points) {
        add(point.x, COORDINATE);
        add(point.y, COORDINATE);
      }
      break;
    case 'path':
      for (const command of geometry.commands) {
        switch (command.kind) {
          case 'move':
          case 'line':
            add(command.x, COORDINATE);
            add(command.y, COORDINATE);
            break;
          case 'cubic':
            add(command.x1, COORDINATE);
            add(command.y1, COORDINATE);
            add(command.x2, COORDINATE);
            add(command.y2, COORDINATE);
            add(command.x, COORDINATE);
            add(command.y, COORDINATE);
            break;
          case 'quadratic':
            add(command.x1, COORDINATE);
            add(command.y1, COORDINATE);
            add(command.x, COORDINATE);
            add(command.y, COORDINATE);
            break;
          case 'arc':
            add(command.rx, LENGTH);
            add(command.ry, LENGTH);
            add(command.rotation, TURN);
            add(command.x, COORDINATE);
            add(command.y, COORDINATE);
            break;
          case 'close':
            break;
          default:
            unsupported(command, 'kind');
        }
      }
      break;
    default:
      unsupported(geometry, 'kind');
  }
  return { values, bounds };
}

/**
 * The geometry of `structure` with `values` in place of its numbers, in the
 * order `numbersOf` reads them; it shares no object with the document.
 */
function withNumbers(structure: ShapeGeometry, values: readonly number[]): ShapeGeometry {
  let at = 0;
  const next = (): number => values[at++] ?? 0;
  switch (structure.kind) {
    case 'rect':
      return { kind: 'rect', cornerRadius: next() };
    case 'ellipse':
      return { kind: 'ellipse' };
    case 'polygon':
      return { kind: 'polygon', points: structure.points.map(() => ({ x: next(), y: next() })) };
    case 'path':
      return {
        kind: 'path',
        fillRule: structure.fillRule,
        commands: structure.commands.map((command) => {
          switch (command.kind) {
            case 'move':
            case 'line':
              return { kind: command.kind, x: next(), y: next() };
            case 'cubic':
              return {
                kind: 'cubic',
                x1: next(),
                y1: next(),
                x2: next(),
                y2: next(),
                x: next(),
                y: next(),
              };
            case 'quadratic':
              return { kind: 'quadratic', x1: next(), y1: next(), x: next(), y: next() };
            case 'arc':
              return {
                kind: 'arc',
                rx: next(),
                ry: next(),
                rotation: next(),
                largeArc: command.largeArc,
                sweep: command.sweep,
                x: next(),
                y: next(),
              };
            case 'close':
              return { kind: 'close' };
            default:
              return unsupported(command, 'kind');
          }
        }),
      };
    default:
      return unsupported(structure, 'kind');
  }
}

/**
 * The geometry of a shape at `timeUs` (D73): its own, or the geometry its
 * animation replaces it with. Between two keyframes every number moves on its
 * own by the rule of D18 under the easing of the earlier keyframe (D67), held
 * within its bounds where eased; validation guarantees that every keyframe has
 * the structure of the shape's geometry, so the numbers pair up one by one.
 */
export function geometryAt(node: ShapeNode, timeUs: number): ShapeGeometry {
  return animatedGeometry(node.geometry, animationOf(node.animations, 'geometry'), timeUs);
}

/**
 * A geometry at `timeUs` under its animation, if any (D73): the rule of
 * `geometryAt`, which a shape mask follows too (D75).
 */
export function animatedGeometry(
  geometry: ShapeGeometry,
  animation: { readonly keyframes: readonly Keyframe<ShapeGeometry>[] } | undefined,
  timeUs: number,
): ShapeGeometry {
  if (animation === undefined) return geometry;
  return sampleKeyframes(
    animation.keyframes,
    timeUs,
    (value) => value,
    (previous, next) => {
      const elapsedUs = timeUs - previous.timeUs;
      const spanUs = next.timeUs - previous.timeUs;
      const a = numbersOf(previous.value);
      const b = numbersOf(next.value).values;
      const values = a.values.map((from, index) =>
        easedValue(
          previous.easing,
          from,
          b[index] ?? from,
          elapsedUs,
          spanUs,
          a.bounds[index] ?? COORDINATE,
        ),
      );
      return withNumbers(previous.value, values);
    },
  );
}

/** A rectangle of the box, its radius reduced to half the shorter side, clockwise from the top edge (D73). */
function rectPath(size: Size, cornerRadius: number): PathCommandState[] {
  const { width: w, height: h } = size;
  const r = Math.min(cornerRadius, w / 2, h / 2);
  if (r <= 0) {
    return [
      { kind: 'move', x: 0, y: 0 },
      { kind: 'line', x: w, y: 0 },
      { kind: 'line', x: w, y: h },
      { kind: 'line', x: 0, y: h },
      { kind: 'close' },
    ];
  }
  const corner = (x: number, y: number): PathCommandState => ({
    kind: 'arc',
    rx: r,
    ry: r,
    rotation: 0,
    largeArc: false,
    sweep: true,
    x,
    y,
  });
  const commands: PathCommandState[] = [{ kind: 'move', x: r, y: 0 }];
  // A side that the corners take whole has no straight part.
  if (w - r > r) commands.push({ kind: 'line', x: w - r, y: 0 });
  commands.push(corner(w, r));
  if (h - r > r) commands.push({ kind: 'line', x: w, y: h - r });
  commands.push(corner(w - r, h));
  if (w - r > r) commands.push({ kind: 'line', x: r, y: h });
  commands.push(corner(0, h - r));
  if (h - r > r) commands.push({ kind: 'line', x: 0, y: r });
  commands.push(corner(r, 0), { kind: 'close' });
  return commands;
}

/** An ellipse of the box in two half arcs, clockwise from its rightmost point (D73). */
function ellipsePath(size: Size): PathCommandState[] {
  const rx = size.width / 2;
  const ry = size.height / 2;
  const half = (x: number): PathCommandState => ({
    kind: 'arc',
    rx,
    ry,
    rotation: 0,
    largeArc: false,
    sweep: true,
    x,
    y: ry,
  });
  return [{ kind: 'move', x: size.width, y: ry }, half(0), half(size.width), { kind: 'close' }];
}

/** The path of a geometry in a box of `size` (D73): every geometry is drawn as one path. */
export function shapePath(geometry: ShapeGeometry, size: Size): PathCommandState[] {
  switch (geometry.kind) {
    case 'rect':
      return rectPath(size, geometry.cornerRadius);
    case 'ellipse':
      return ellipsePath(size);
    case 'polygon':
      return [
        ...geometry.points.map((point, index): PathCommandState => ({
          kind: index === 0 ? 'move' : 'line',
          x: point.x,
          y: point.y,
        })),
        { kind: 'close' },
      ];
    case 'path':
      return geometry.commands.map((command) => ({ ...command }));
    default:
      return unsupported(geometry, 'kind');
  }
}

/**
 * The visible parts of an outline (D73): the dashes of `dash` from its start,
 * repeated, cut to `[start, end]` and to the outline, as intervals in per
 * mille of its length. Without dashes the whole trimmed part is one interval.
 */
function visibleParts(
  dash: readonly number[],
  start: number,
  end: number,
): (readonly [number, number])[] {
  const from = Math.max(start, 0);
  const to = Math.min(end, 1000);
  if (to <= from) return [];
  if (dash.length === 0) return [[from, to]];
  const parts: (readonly [number, number])[] = [];
  let at = 0;
  // Every dash and gap is at least 1 per mille, so this ends within 1000 turns.
  for (let index = 0; at < to; index += 1) {
    const length = dash[index % dash.length] ?? 1000;
    if (index % 2 === 0) {
      const a = Math.max(at, from);
      const b = Math.min(at + length, to);
      if (b > a) parts.push([a, b]);
    }
    at += length;
  }
  return parts;
}

/**
 * The most visible parts of a dash pattern in pixels that a trimmed stroke
 * lists (D96.2); a pattern of tiny dashes along a long outline draws its
 * first parts only, so the dash array stays bounded.
 */
export const MAX_DASH_PARTS = 10_000;

/**
 * The visible parts of an outline whose dashes are in pixels (D96.2): the
 * dashes of `lengths` from its start, repeated, cut to `[from, to]` in pixels.
 * A dash of 0 inside the range is kept, since its cap draws a dot.
 */
function visiblePixelParts(
  lengths: readonly number[],
  from: number,
  to: number,
): (readonly [number, number])[] {
  const period = lengths.reduce((sum, length) => sum + length, 0);
  // Validation keeps the period above 0 (`stroke-dash-zero`).
  if (period <= 0) return [];
  const parts: (readonly [number, number])[] = [];
  // Whole periods before the range are skipped.
  let at = Math.floor(from / period) * period;
  for (let index = 0; at <= to && parts.length < MAX_DASH_PARTS; index += 1) {
    const length = lengths[index % lengths.length] ?? 0;
    if (index % 2 === 0) {
      const a = Math.max(at, from);
      const b = Math.min(at + length, to);
      if (b > a || (length === 0 && at >= from)) parts.push([a, Math.max(a, b)]);
    }
    at += length;
  }
  return parts;
}

/**
 * The dash array of visible parts (D73.3): each part and the gap to the next,
 * the last gap `last` so that the pattern never repeats, and the offset that
 * moves its first part to where it begins; `null` when nothing is visible.
 */
function dashesOf(
  parts: readonly (readonly [number, number])[],
  last: number,
): { readonly dashArray: number[]; readonly dashOffset: number } | null {
  const first = parts[0];
  if (first === undefined) return null;
  const dashArray: number[] = [];
  parts.forEach(([a, b], index) => {
    const following = parts[index + 1];
    dashArray.push(b - a, following === undefined ? last : following[0] - b);
  });
  return { dashArray, dashOffset: -first[0] + 0 };
}

/**
 * The stroke of a shape at one instant (D73), or `null` when it draws nothing:
 * a width of 0, or a trim or dashes that leave no part of the outline, which
 * the renderer must not draw because caps would show (D65.5, probe 5).
 *
 * An untrimmed stroke without dashes has no dash array at all. Otherwise the
 * array lists every visible part and the gap after it, in per mille of the
 * outline, and ends with a gap of 1000, so that the pattern never repeats
 * along the outline; the offset moves its first part to where it begins.
 *
 * Dashes in pixels (D96.2) are drawn without `pathLength`, marked by
 * `dashUnit: 'px'`: an untrimmed stroke writes its pattern for the browser
 * to repeat; a trimmed one is cut to the trim along the outline as the
 * runtime measures it, its last gap the measured length plus 1000.
 */
function strokeOf(
  stroke: ShapeNode['stroke'],
  color: string,
  width: number,
  trim: TrimState,
  path: readonly PathCommandState[],
): ShapeStrokeState | null {
  if (width <= 0) return null;
  const base = { color, width, cap: stroke.cap, join: stroke.join };
  const { dash } = stroke;
  const whole = trim.start <= 0 && trim.end >= 1000;
  if (dash.unit === 'px') {
    if (whole) return { ...base, dashArray: [...dash.lengths], dashOffset: 0, dashUnit: 'px' };
    const { length } = measureOutline(path);
    const from = (Math.max(trim.start, 0) * length) / 1000;
    const to = (Math.min(trim.end, 1000) * length) / 1000;
    if (to <= from) return null;
    const dashes = dashesOf(visiblePixelParts(dash.lengths, from, to), length + 1000);
    return dashes === null ? null : { ...base, ...dashes, dashUnit: 'px' };
  }
  if (dash.lengths.length === 0 && whole) {
    return { ...base, dashArray: null, dashOffset: 0 };
  }
  const dashes = dashesOf(visibleParts(dash.lengths, trim.start, trim.end), 1000);
  return dashes === null ? null : { ...base, ...dashes };
}

/** Whether a stroke has a head that is not `none` (D96.3). */
function hasHeads(stroke: ShapeNode['stroke']): boolean {
  return stroke.heads.start.kind !== 'none' || stroke.heads.end.kind !== 'none';
}

/** The stroke and the heads of a shape whose stroke has heads (D96.2, D96.4). */
interface HeadedStroke {
  readonly stroke: ShapeStrokeState | null;
  readonly heads: readonly ShapeHeadState[];
  readonly headPaint: HeadPaintState;
}

/**
 * The stroke and the heads of a shape with heads at one instant (D96.2,
 * D96.4), or `null` when nothing is drawn: a width of 0 or a trim that leaves
 * nothing. The outline is measured; the visible range of the trim, in pixels,
 * is shortened at each end by the inset of its head, and the dashes, in
 * pixels or converted from per mille by the measured length, are cut to it.
 * The stroke is `null` when the heads take the whole of it.
 */
function headedStrokeOf(
  stroke: ShapeNode['stroke'],
  color: string,
  width: number,
  trim: TrimState,
  path: readonly PathCommandState[],
): HeadedStroke | null {
  if (width <= 0) return null;
  const outline = measureOutline(path);
  const { length } = outline;
  const from = (Math.max(trim.start, 0) * length) / 1000;
  const to = (Math.min(trim.end, 1000) * length) / 1000;
  if (to <= from) return null;
  const headPaint = { color, width, cap: stroke.cap, join: stroke.join };
  const heads = headsOf(stroke.heads, outline, from, to, width);
  const a = from + headInset(stroke.heads.start, width);
  const b = to - headInset(stroke.heads.end, width);
  const { dash } = stroke;
  const lengths =
    dash.unit === 'px' ? dash.lengths : dash.lengths.map((each) => (each * length) / 1000);
  let drawn: ShapeStrokeState | null = null;
  if (b > a) {
    if (lengths.length === 0 && a <= 0 && b >= length) {
      drawn = { ...headPaint, dashArray: null, dashOffset: 0, dashUnit: 'px' };
    } else {
      const parts = lengths.length === 0 ? [[a, b] as const] : visiblePixelParts(lengths, a, b);
      const dashes = dashesOf(parts, length + 1000);
      drawn = dashes === null ? null : { ...headPaint, ...dashes, dashUnit: 'px' };
    }
  }
  return { stroke: drawn, heads, headPaint };
}

/** What a shape is filled with at one instant (D73). */
function fillOf(node: ShapeNode, timeUs: number): ShapeFillState {
  switch (node.fill.kind) {
    case 'none':
      return { kind: 'none' };
    case 'solid': {
      const animation = animationOf(node.animations, 'fill');
      return {
        kind: 'solid',
        color:
          animation === undefined
            ? node.fill.color
            : sampleColorKeyframes(animation.keyframes, timeUs),
      };
    }
    case 'linear-gradient':
    case 'radial-gradient':
      return { kind: 'gradient' };
    default:
      return unsupported(node.fill, 'kind');
  }
}

/** A number of a row in `replace` mode, its own or sampled (D65.1, D73). */
function numberOf(
  animations: readonly NodeAnimation[],
  property: 'stroke/width' | 'trim/start' | 'trim/end',
  own: number,
  timeUs: number,
): number {
  const animation = animationOf(animations, property);
  if (animation === undefined) return own;
  const keyframes: readonly Keyframe<number>[] = animation.keyframes;
  return sampleNumberKeyframes(keyframes, PROPERTY_BOUNDS[property], timeUs);
}

/** The evaluated values of a shape (D73), besides its transform. */
export interface ShapeValues {
  readonly size: Size;
  readonly path: readonly PathCommandState[];
  readonly fill: ShapeFillState;
  readonly stroke: ShapeStrokeState | null;
  readonly trim: TrimState;
  /** The heads that are drawn (D96.4); absent when none is. */
  readonly heads?: readonly ShapeHeadState[];
  /** The paint of the heads (D96.4); present with `heads`. */
  readonly headPaint?: HeadPaintState;
}

/** The values of a shape at `timeUs` (D73): each row its own value or what its animation replaces it with. */
export function shapeAt(node: ShapeNode, timeUs: number): ShapeValues {
  const sized = animationOf(node.animations, 'size');
  const size =
    sized === undefined ? { width: node.width, height: node.height } : sampleSize(sized, timeUs);
  const trim = {
    start: numberOf(node.animations, 'trim/start', node.trim.start, timeUs),
    end: numberOf(node.animations, 'trim/end', node.trim.end, timeUs),
  };
  const strokeColor = animationOf(node.animations, 'stroke/color');
  const color =
    strokeColor === undefined
      ? node.stroke.color
      : sampleColorKeyframes(strokeColor.keyframes, timeUs);
  const width = numberOf(node.animations, 'stroke/width', node.stroke.width, timeUs);
  const path = shapePath(geometryAt(node, timeUs), size);
  const fill = fillOf(node, timeUs);
  if (hasHeads(node.stroke)) {
    const headed = headedStrokeOf(node.stroke, color, width, trim, path);
    if (headed === null || headed.heads.length === 0) {
      return { size, path, fill, stroke: headed?.stroke ?? null, trim };
    }
    return {
      size,
      path,
      fill,
      stroke: headed.stroke,
      trim,
      heads: headed.heads,
      headPaint: headed.headPaint,
    };
  }
  return { size, path, fill, stroke: strokeOf(node.stroke, color, width, trim, path), trim };
}
