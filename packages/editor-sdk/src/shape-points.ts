/**
 * The points of a shape (D96.5): one point of a polygon or a path moved,
 * inserted, or deleted, or one segment made a cubic or a line. Each function
 * takes the stored geometry and returns the edited one; the bus validates the
 * document that holds it in full, so a polygon of fewer than 3 points or a
 * geometry that leaves the structure of its animation is `invalid-result`.
 *
 * - A point of a polygon is an index of its points; its segment `i` runs from
 *   point `i` to the next, the last back to the first.
 * - A point of a path is an index of its commands, the end point of a move,
 *   line, quadratic, cubic, or arc (a close has none); its segment `i` is what
 *   command `i` draws from the point before it, a close back to the start of
 *   its subpath (a move draws none).
 *
 * Only `+ - * /` here, and the conversion of an arc that the morph uses (D94.2).
 */
import type { PathCommand, ShapeGeometry } from '@kadrion/schema';

import type { ShapePointPart, ShapeSegmentCurve } from './commands.js';
import { EditorError } from './errors.js';
import { arcSegments, type Segment } from './shape-morph.js';

type Polygon = Extract<ShapeGeometry, { kind: 'polygon' }>;
type Path = Extract<ShapeGeometry, { kind: 'path' }>;
type Cubic = Extract<PathCommand, { kind: 'cubic' }>;

interface Point {
  readonly x: number;
  readonly y: number;
}

function lerp(a: Point, b: Point, t: number): Point {
  return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t };
}

function line(to: Point): PathCommand {
  return { kind: 'line', x: to.x, y: to.y };
}

function cubic(c1: Point, c2: Point, to: Point): Cubic {
  return { kind: 'cubic', x1: c1.x, y1: c1.y, x2: c2.x, y2: c2.y, x: to.x, y: to.y };
}

/** The polygon or path of a shape, or `unsupported-node` for a rectangle or an ellipse. */
function pointsOf(geometry: ShapeGeometry, nodeId: string): Polygon | Path {
  if (geometry.kind === 'polygon' || geometry.kind === 'path') return geometry;
  throw new EditorError(
    'unsupported-node',
    `The shape \`${nodeId}\` is a ${geometry.kind}, which has no points: only a polygon or a path has.`,
  );
}

function outOfRange(message: string): EditorError {
  return new EditorError('index-out-of-range', message);
}

/** The point each command of a path draws from, and the start of its subpath. */
function placesOf(commands: readonly PathCommand[]): { from: Point; start: Point }[] {
  const places: { from: Point; start: Point }[] = [];
  let current: Point = { x: 0, y: 0 };
  let start: Point = current;
  for (const command of commands) {
    places.push({ from: current, start });
    if (command.kind === 'close') {
      current = start;
    } else {
      current = { x: command.x, y: command.y };
      if (command.kind === 'move') start = current;
    }
  }
  return places;
}

/** The command of a path that ends at the point `index`, or `index-out-of-range`. */
function pathPoint(
  path: Path,
  index: number,
  nodeId: string,
): Exclude<PathCommand, { kind: 'close' }> {
  const command = path.commands[index];
  if (command === undefined) {
    throw outOfRange(
      `The path of \`${nodeId}\` has ${String(path.commands.length)} commands; no point ${String(index)}.`,
    );
  }
  if (command.kind === 'close') {
    throw outOfRange(
      `Command ${String(index)} of the path of \`${nodeId}\` is a close, which has no point.`,
    );
  }
  return command;
}

/** The command of a path that draws the segment `segment`, or `index-out-of-range`. */
function pathSegment(path: Path, segment: number, nodeId: string): PathCommand {
  const command = path.commands[segment];
  if (command === undefined || command.kind === 'move') {
    throw outOfRange(
      `Command ${String(segment)} of the path of \`${nodeId}\` draws no segment: ${command === undefined ? `the path has ${String(path.commands.length)} commands` : 'it is a move'}.`,
    );
  }
  return command;
}

function polygonIndex(polygon: Polygon, index: number, nodeId: string, what: string): void {
  if (index >= polygon.points.length) {
    throw outOfRange(
      `The polygon \`${nodeId}\` has ${String(polygon.points.length)} points; no ${what} ${String(index)}.`,
    );
  }
}

function replaced(
  path: Path,
  index: number,
  count: number,
  commands: readonly PathCommand[],
): Path {
  return {
    ...path,
    commands: [
      ...path.commands.slice(0, index),
      ...commands,
      ...path.commands.slice(index + count),
    ],
  };
}

/**
 * Moves one point (D96.5): a point of a polygon, or the end point or a control
 * point of a path command. Moving the end point of a path command moves the
 * control points attached to it by the same offset: the second of a cubic
 * that ends there, and the first of a cubic that starts there.
 */
export function moveShapePoint(
  geometry: ShapeGeometry,
  nodeId: string,
  index: number,
  part: ShapePointPart,
  to: Point,
): ShapeGeometry {
  const shape = pointsOf(geometry, nodeId);
  if (shape.kind === 'polygon') {
    polygonIndex(shape, index, nodeId, 'point');
    if (part !== 'point') {
      throw new EditorError(
        'invalid-argument',
        `A point of a polygon has no control points; \`part\` must be "point", not "${part}".`,
      );
    }
    return {
      ...shape,
      points: shape.points.map((point, at) => (at === index ? { x: to.x, y: to.y } : point)),
    };
  }
  const command = pathPoint(shape, index, nodeId);
  if (part === 'control1') {
    if (command.kind !== 'cubic' && command.kind !== 'quadratic') {
      throw new EditorError(
        'invalid-argument',
        `Command ${String(index)} of the path of \`${nodeId}\` is a ${command.kind}, which has no first control point.`,
      );
    }
    return replaced(shape, index, 1, [{ ...command, x1: to.x, y1: to.y }]);
  }
  if (part === 'control2') {
    if (command.kind !== 'cubic') {
      throw new EditorError(
        'invalid-argument',
        `Command ${String(index)} of the path of \`${nodeId}\` is a ${command.kind}, which has no second control point.`,
      );
    }
    return replaced(shape, index, 1, [{ ...command, x2: to.x, y2: to.y }]);
  }
  const dx = to.x - command.x;
  const dy = to.y - command.y;
  const moved: PathCommand =
    command.kind === 'cubic'
      ? { ...command, x2: command.x2 + dx, y2: command.y2 + dy, x: to.x, y: to.y }
      : { ...command, x: to.x, y: to.y };
  const next = shape.commands[index + 1];
  if (next?.kind === 'cubic') {
    return replaced(shape, index, 2, [moved, { ...next, x1: next.x1 + dx, y1: next.y1 + dy }]);
  }
  return replaced(shape, index, 1, [moved]);
}

/** A cubic from `from` split at `t` by de Casteljau: two cubics, the second ending exactly at its end. */
function splitCubic(from: Point, segment: Segment, t: number): [Cubic, Cubic] {
  const a = lerp(from, segment.c1, t);
  const b = lerp(segment.c1, segment.c2, t);
  const c = lerp(segment.c2, segment.to, t);
  const d = lerp(a, b, t);
  const e = lerp(b, c, t);
  const at = lerp(d, e, t);
  return [cubic(a, d, at), cubic(e, c, segment.to)];
}

/** An arc as cubics (D94.2), split at `t` of its parameter. */
function splitArc(
  from: Point,
  arc: Extract<PathCommand, { kind: 'arc' }>,
  t: number,
): PathCommand[] {
  const segments = arcSegments(from, arc);
  const to: Point = { x: arc.x, y: arc.y };
  // An arc whose ends coincide draws nothing; it splits as the line it is.
  if (segments.length === 0) return [line(lerp(from, to, t)), line(to)];
  const scaled = t * segments.length;
  const chosen = Math.min(Math.floor(scaled), segments.length - 1);
  const local = scaled - chosen;
  const commands: PathCommand[] = [];
  let start = from;
  segments.forEach((segment, index) => {
    // At a joint of two cubics the point is already there: no split.
    if (index === chosen && local > 0) commands.push(...splitCubic(start, segment, local));
    else commands.push(cubic(segment.c1, segment.c2, segment.to));
    start = segment.to;
  });
  return commands;
}

/**
 * Inserts a point in a segment at `at` per mille of its parameter (D96.5), by
 * de Casteljau: a line and a close become two lines, a quadratic two
 * quadratics, a cubic two cubics, and an arc its cubics with one of them split.
 */
export function insertShapePoint(
  geometry: ShapeGeometry,
  nodeId: string,
  segment: number,
  at: number,
): ShapeGeometry {
  const shape = pointsOf(geometry, nodeId);
  const t = at / 1000;
  if (shape.kind === 'polygon') {
    polygonIndex(shape, segment, nodeId, 'segment');
    const from = shape.points[segment];
    const to = shape.points[(segment + 1) % shape.points.length];
    if (from === undefined || to === undefined) throw new Error('No point of the polygon.');
    const point = lerp(from, to, t);
    return {
      ...shape,
      points: [...shape.points.slice(0, segment + 1), point, ...shape.points.slice(segment + 1)],
    };
  }
  const command = pathSegment(shape, segment, nodeId);
  const place = placesOf(shape.commands)[segment];
  if (place === undefined) throw new Error('No place of the command.');
  const { from, start } = place;
  switch (command.kind) {
    case 'close':
      return replaced(shape, segment, 0, [line(lerp(from, start, t))]);
    case 'line': {
      const to = { x: command.x, y: command.y };
      return replaced(shape, segment, 1, [line(lerp(from, to, t)), command]);
    }
    case 'quadratic': {
      const control = { x: command.x1, y: command.y1 };
      const to = { x: command.x, y: command.y };
      const a = lerp(from, control, t);
      const b = lerp(control, to, t);
      const point = lerp(a, b, t);
      return replaced(shape, segment, 1, [
        { kind: 'quadratic', x1: a.x, y1: a.y, x: point.x, y: point.y },
        { kind: 'quadratic', x1: b.x, y1: b.y, x: to.x, y: to.y },
      ]);
    }
    case 'cubic': {
      const halves = splitCubic(
        from,
        {
          c1: { x: command.x1, y: command.y1 },
          c2: { x: command.x2, y: command.y2 },
          to: { x: command.x, y: command.y },
        },
        t,
      );
      return replaced(shape, segment, 1, halves);
    }
    case 'arc':
      return replaced(shape, segment, 1, splitArc(from, command, t));
    default:
      throw new Error('A move draws no segment.');
  }
}

/**
 * Deletes one point (D96.5): a point of a polygon, or the command of a path
 * that ends at it; the segment after it then starts from the point before.
 * The leading move of a path is not deleted.
 */
export function deleteShapePoint(
  geometry: ShapeGeometry,
  nodeId: string,
  index: number,
): ShapeGeometry {
  const shape = pointsOf(geometry, nodeId);
  if (shape.kind === 'polygon') {
    polygonIndex(shape, index, nodeId, 'point');
    return { ...shape, points: shape.points.filter((_, at) => at !== index) };
  }
  if (index === 0) {
    throw outOfRange(`The leading move of the path of \`${nodeId}\` is not deleted.`);
  }
  pathPoint(shape, index, nodeId);
  return replaced(shape, index, 1, []);
}

/**
 * Makes one segment a cubic with the control points `curve`, or a line for
 * `null` (D96.5), keeping its end point. A close made a cubic becomes a cubic
 * back to the start of its subpath before the close. A polygon whose segment
 * is made a cubic becomes the path that draws it, filled by the non-zero rule
 * as the polygon was; a polygon's segment made a line is already one.
 */
export function setShapeSegmentCurve(
  geometry: ShapeGeometry,
  nodeId: string,
  segment: number,
  curve: ShapeSegmentCurve | null,
): ShapeGeometry {
  const shape = pointsOf(geometry, nodeId);
  const control1 = curve === null ? null : { x: curve.x1, y: curve.y1 };
  const control2 = curve === null ? null : { x: curve.x2, y: curve.y2 };
  if (shape.kind === 'polygon') {
    polygonIndex(shape, segment, nodeId, 'segment');
    if (control1 === null || control2 === null) return shape;
    const [first, ...rest] = shape.points;
    if (first === undefined) throw new Error('No point of the polygon.');
    const commands: PathCommand[] = [{ kind: 'move', x: first.x, y: first.y }];
    rest.forEach((point, at) => {
      commands.push(at === segment ? cubic(control1, control2, point) : line(point));
    });
    if (segment === shape.points.length - 1) commands.push(cubic(control1, control2, first));
    commands.push({ kind: 'close' });
    return { kind: 'path', fillRule: 'nonzero', commands };
  }
  const command = pathSegment(shape, segment, nodeId);
  if (command.kind === 'close') {
    if (control1 === null || control2 === null) return shape;
    const place = placesOf(shape.commands)[segment];
    if (place === undefined) throw new Error('No place of the command.');
    return replaced(shape, segment, 0, [cubic(control1, control2, place.start)]);
  }
  if (command.kind === 'move') throw new Error('A move draws no segment.');
  const to = { x: command.x, y: command.y };
  return replaced(shape, segment, 1, [
    control1 === null || control2 === null ? line(to) : cubic(control1, control2, to),
  ]);
}
