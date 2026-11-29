/**
 * Shapes matched for a morph (D94.2). A geometry animation morphs number by
 * number between keyframes of one structure (D73.4); a rectangle and a star,
 * or two paths of different commands, have none in common. This module brings
 * two or more geometries to one structure of cubic segments that draws what
 * each drew, and builds the commands of one transaction that morph a shape
 * through them, so that a host's button and a model take one path through the
 * bus (D30, D31). It reads the document and changes nothing.
 */
import {
  atan2Degrees,
  compositionSchema,
  cosSinOfDegrees,
  type PathCommand,
  type ShapeGeometry,
  type ValidatedComposition,
} from '@kadrion/schema';

import {
  deepFreeze,
  fieldsOf,
  parseAddAnimation,
  parseSetShapeGeometry,
  type Command,
} from './commands.js';
import type { DocumentObject } from './document.js';
import { EditorError } from './errors.js';

/** The box of a shape, in composition pixels (D73). */
export interface ShapeBox {
  readonly width: number;
  readonly height: number;
}

/** A path geometry, the form `matchShapeGeometries` returns (D94.2). */
export type PathGeometry = Extract<ShapeGeometry, { kind: 'path' }>;

/** The most commands of a matched geometry, as of any path (D73). */
export const MAX_MATCHED_COMMANDS = 1000;

interface Point {
  readonly x: number;
  readonly y: number;
}

/** A cubic segment from the end of the one before it (or the start of its contour). */
export interface Segment {
  readonly c1: Point;
  readonly c2: Point;
  readonly to: Point;
}

/** A subpath as cubic segments: open, or closed with its last segment ending at its start. */
interface Contour {
  start: Point;
  segments: Segment[];
  closed: boolean;
}

function refused(message: string): EditorError {
  return new EditorError('invalid-argument', message);
}

const ZERO: Point = { x: 0, y: 0 };

function lerp(a: Point, b: Point, t: number): Point {
  return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t };
}

function same(a: Point, b: Point): boolean {
  return a.x === b.x && a.y === b.y;
}

function squared(a: Point, b: Point): number {
  const dx = a.x - b.x;
  const dy = a.y - b.y;
  return dx * dx + dy * dy;
}

/** A line as a cubic, its control points at a third and two thirds (D94.2). */
function lineSegment(from: Point, to: Point): Segment {
  return { c1: lerp(from, to, 1 / 3), c2: lerp(from, to, 2 / 3), to };
}

/** A quadratic as its exact cubic (D94.2). */
function quadraticSegment(from: Point, control: Point, to: Point): Segment {
  return { c1: lerp(from, control, 2 / 3), c2: lerp(to, control, 2 / 3), to };
}

/**
 * An elliptical arc as cubics of at most a quarter turn each (D94.2), by the
 * conversion of SVG 1.1, appendix F.6.5, with `cosSinOfDegrees`,
 * `atan2Degrees`, and `Math.sqrt` only. Endpoints that coincide draw nothing;
 * a radius of zero draws a line, and radii too small are scaled up, as SVG does.
 */
export function arcSegments(
  from: Point,
  command: Extract<PathCommand, { kind: 'arc' }>,
): Segment[] {
  const to: Point = { x: command.x, y: command.y };
  if (same(from, to)) return [];
  let rx = Math.abs(command.rx);
  let ry = Math.abs(command.ry);
  if (rx === 0 || ry === 0) return [lineSegment(from, to)];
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
  // A point of the unit circle, stretched by the radii, turned, and moved to the centre.
  const place = (ux: number, uy: number): Point => ({
    x: cos * rx * ux - sin * ry * uy + cx,
    y: sin * rx * ux + cos * ry * uy + cy,
  });
  const segments: Segment[] = [];
  for (let index = 0; index < count; index += 1) {
    const a = cosSinOfDegrees(startAngle + step * index);
    const b = cosSinOfDegrees(startAngle + step * (index + 1));
    segments.push({
      c1: place(a.cos - k * a.sin, a.sin + k * a.cos),
      c2: place(b.cos + k * b.sin, b.sin - k * b.cos),
      // The last segment ends exactly where the arc does.
      to: index === count - 1 ? to : place(b.cos, b.sin),
    });
  }
  return segments;
}

/** The commands of a rectangle in its box, as the runtime draws it (D73.1). */
function rectCommands(box: ShapeBox, cornerRadius: number): PathCommand[] {
  const { width: w, height: h } = box;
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
  const corner = (x: number, y: number): PathCommand => ({
    kind: 'arc',
    rx: r,
    ry: r,
    rotation: 0,
    largeArc: false,
    sweep: true,
    x,
    y,
  });
  const commands: PathCommand[] = [{ kind: 'move', x: r, y: 0 }];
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

/** The commands of an ellipse in its box, as the runtime draws it (D73.1). */
function ellipseCommands(box: ShapeBox): PathCommand[] {
  const rx = box.width / 2;
  const ry = box.height / 2;
  const half = (x: number): PathCommand => ({
    kind: 'arc',
    rx,
    ry,
    rotation: 0,
    largeArc: false,
    sweep: true,
    x,
    y: ry,
  });
  return [{ kind: 'move', x: box.width, y: ry }, half(0), half(box.width), { kind: 'close' }];
}

/** Every geometry drawn as one path of commands, as the runtime draws it (D73). */
function commandsOf(geometry: ShapeGeometry, box: ShapeBox): readonly PathCommand[] {
  switch (geometry.kind) {
    case 'rect':
      return rectCommands(box, geometry.cornerRadius);
    case 'ellipse':
      return ellipseCommands(box);
    case 'polygon':
      return [
        ...geometry.points.map((point, index): PathCommand => ({
          kind: index === 0 ? 'move' : 'line',
          x: point.x,
          y: point.y,
        })),
        { kind: 'close' },
      ];
    case 'path':
      return geometry.commands;
  }
}

/** The contours of a geometry, every segment a cubic (D94.2, step 1). */
function contoursOf(geometry: ShapeGeometry, box: ShapeBox): Contour[] {
  const contours: Contour[] = [];
  let current: Contour | null = null;
  let point: Point = ZERO;
  const open = (): Contour => {
    if (current === null) {
      current = { start: point, segments: [], closed: false };
      contours.push(current);
    }
    return current;
  };
  for (const command of commandsOf(geometry, box)) {
    switch (command.kind) {
      case 'move':
        point = { x: command.x, y: command.y };
        current = { start: point, segments: [], closed: false };
        contours.push(current);
        break;
      case 'line': {
        const to = { x: command.x, y: command.y };
        open().segments.push(lineSegment(point, to));
        point = to;
        break;
      }
      case 'cubic': {
        const to = { x: command.x, y: command.y };
        open().segments.push({
          c1: { x: command.x1, y: command.y1 },
          c2: { x: command.x2, y: command.y2 },
          to,
        });
        point = to;
        break;
      }
      case 'quadratic': {
        const to = { x: command.x, y: command.y };
        open().segments.push(quadraticSegment(point, { x: command.x1, y: command.y1 }, to));
        point = to;
        break;
      }
      case 'arc':
        open().segments.push(...arcSegments(point, command));
        point = { x: command.x, y: command.y };
        break;
      case 'close': {
        const contour = open();
        // The closing line is a segment of its own, so that the start can turn.
        if (!same(point, contour.start)) contour.segments.push(lineSegment(point, contour.start));
        contour.closed = true;
        point = contour.start;
        // A drawing command after a close starts a new subpath at the same point.
        current = null;
        break;
      }
    }
  }
  for (const contour of contours) {
    // A contour that draws nothing is one segment of zero length.
    if (contour.segments.length === 0) {
      contour.segments.push({ c1: contour.start, c2: contour.start, to: contour.start });
    }
  }
  return contours;
}

/** The segment `segment` from `from` halved at its middle parameter (de Casteljau). */
function halved(from: Point, segment: Segment): [Segment, Segment] {
  const ab = lerp(from, segment.c1, 0.5);
  const bc = lerp(segment.c1, segment.c2, 0.5);
  const cd = lerp(segment.c2, segment.to, 0.5);
  const abc = lerp(ab, bc, 0.5);
  const bcd = lerp(bc, cd, 0.5);
  const middle = lerp(abc, bcd, 0.5);
  return [
    { c1: ab, c2: abc, to: middle },
    { c1: bcd, c2: cd, to: segment.to },
  ];
}

/** Halves the segment of the longest chord (the first on a tie) until `count` (D94.2, step 3). */
function subdivide(contour: Contour, count: number): void {
  while (contour.segments.length < count) {
    let longest = 0;
    let longestChord = -1;
    let from = contour.start;
    let longestFrom = from;
    contour.segments.forEach((segment, index) => {
      const chord = squared(from, segment.to);
      if (chord > longestChord) {
        longest = index;
        longestChord = chord;
        longestFrom = from;
      }
      from = segment.to;
    });
    const segment = contour.segments[longest];
    if (segment === undefined) return;
    contour.segments.splice(longest, 1, ...halved(longestFrom, segment));
  }
}

/** The points of a contour in order: its start, then the control points and end of each segment. */
function pointsOf(start: Point, segments: readonly Segment[]): Point[] {
  return [start, ...segments.flatMap((segment) => [segment.c1, segment.c2, segment.to])];
}

/**
 * Turns the start of a closed contour to the segment that minimises the sum of
 * squared distances to `reference`; the smallest turn wins a tie (D94.2, step 4).
 */
function turnStart(contour: Contour, reference: Contour): void {
  const target = pointsOf(reference.start, reference.segments);
  const count = contour.segments.length;
  let best = 0;
  let bestDistance = Number.POSITIVE_INFINITY;
  for (let turn = 0; turn < count; turn += 1) {
    const start = turn === 0 ? contour.start : (contour.segments[turn - 1]?.to ?? contour.start);
    const segments = [...contour.segments.slice(turn), ...contour.segments.slice(0, turn)];
    const points = pointsOf(start, segments);
    let distance = 0;
    points.forEach((point, index) => {
      distance += squared(point, target[index] ?? point);
    });
    if (distance < bestDistance) {
      best = turn;
      bestDistance = distance;
    }
  }
  if (best === 0) return;
  contour.start = contour.segments[best - 1]?.to ?? contour.start;
  contour.segments = [...contour.segments.slice(best), ...contour.segments.slice(0, best)];
}

/** `-0` becomes 0, as everywhere (D30.3). */
function plain(value: number): number {
  return value === 0 ? 0 : value;
}

function pathOf(contours: readonly Contour[], fillRule: PathGeometry['fillRule']): PathGeometry {
  const commands: PathCommand[] = [];
  for (const contour of contours) {
    commands.push({ kind: 'move', x: plain(contour.start.x), y: plain(contour.start.y) });
    for (const { c1, c2, to } of contour.segments) {
      commands.push({
        kind: 'cubic',
        x1: plain(c1.x),
        y1: plain(c1.y),
        x2: plain(c2.x),
        y2: plain(c2.y),
        x: plain(to.x),
        y: plain(to.y),
      });
    }
    if (contour.closed) commands.push({ kind: 'close' });
  }
  return { kind: 'path', fillRule, commands };
}

const finite = (value: unknown): value is number =>
  typeof value === 'number' && Number.isFinite(value);

/** Whether `value` has the fields of a geometry this module reads, finite numbers each (D73). */
function readable(value: unknown): value is ShapeGeometry {
  if (typeof value !== 'object' || value === null) return false;
  const geometry = value as Record<string, unknown>;
  switch (geometry['kind']) {
    case 'rect':
      return finite(geometry['cornerRadius']);
    case 'ellipse':
      return true;
    case 'polygon': {
      const points = geometry['points'];
      return (
        Array.isArray(points) &&
        points.length >= 3 &&
        points.every(
          (point) =>
            typeof point === 'object' &&
            point !== null &&
            finite((point as Record<string, unknown>)['x']) &&
            finite((point as Record<string, unknown>)['y']),
        )
      );
    }
    case 'path': {
      const commands = geometry['commands'];
      if (geometry['fillRule'] !== 'nonzero' && geometry['fillRule'] !== 'evenodd') return false;
      if (!Array.isArray(commands) || commands.length === 0) return false;
      return commands.every((command, index) => {
        if (typeof command !== 'object' || command === null) return false;
        const fields = command as Record<string, unknown>;
        const numbers = (names: readonly string[]): boolean =>
          names.every((name) => finite(fields[name]));
        if (index === 0 && fields['kind'] !== 'move') return false;
        switch (fields['kind']) {
          case 'move':
          case 'line':
            return numbers(['x', 'y']);
          case 'cubic':
            return numbers(['x1', 'y1', 'x2', 'y2', 'x', 'y']);
          case 'quadratic':
            return numbers(['x1', 'y1', 'x', 'y']);
          case 'arc':
            return (
              numbers(['rx', 'ry', 'rotation', 'x', 'y']) &&
              typeof fields['largeArc'] === 'boolean' &&
              typeof fields['sweep'] === 'boolean'
            );
          case 'close':
            return true;
          default:
            return false;
        }
      });
    }
    default:
      return false;
  }
}

/** The structure of a path: its fill rule and the kinds and arc flags of its commands (D73.4). */
function pathStructure(geometry: PathGeometry): string {
  return `${geometry.fillRule}:${geometry.commands
    .map((command) =>
      command.kind === 'arc'
        ? `arc${command.largeArc ? '1' : '0'}${command.sweep ? '1' : '0'}`
        : command.kind,
    )
    .join(',')}`;
}

/**
 * Brings two or more geometries of a shape to one structure (D94.2): one `path`
 * geometry for each, with the same commands in the same order (D73.4), each
 * drawing what its geometry drew in the box `box`.
 *
 * 1. Every geometry becomes contours of cubic segments: a rectangle and an
 *    ellipse as D73.1 draws them in the box, a polygon as lines, a path
 *    command by command; a line is a cubic with its control points at a third
 *    and two thirds, a quadratic its exact cubic, an arc cubics of at most a
 *    quarter turn.
 * 2. A geometry with fewer contours gains contours of zero size at the start
 *    of the first contour of that index in another geometry.
 * 3. A contour closed in one geometry and open in another is opened in all,
 *    its closing line kept as a cubic; then the segment of the longest chord
 *    (the first on a tie) is halved until every contour of an index has as
 *    many segments as the longest.
 * 4. The start of a closed contour of every geometry after the first turns to
 *    the segment that minimises the sum of squared distances between its
 *    points and those of the first geometry; the smallest turn wins a tie.
 * 5. The fill rule is that of the first geometry (`nonzero` for a rectangle,
 *    an ellipse, or a polygon).
 *
 * Paths that already share one structure are returned with their numbers as
 * they are. The same input gives the same output. Refused with
 * `invalid-argument` for fewer than two geometries, a geometry this module
 * cannot read, a box that is not two finite numbers from 0, and a result of
 * more than `MAX_MATCHED_COMMANDS` commands.
 */
export function matchShapeGeometries(
  geometries: readonly unknown[],
  box: ShapeBox,
): readonly PathGeometry[] {
  if (!Array.isArray(geometries) || geometries.length < 2) {
    throw refused('A morph matches at least two geometries.');
  }
  const size = box as unknown as Readonly<Record<string, unknown>> | null;
  if (
    typeof size !== 'object' ||
    size === null ||
    !finite(size['width']) ||
    !finite(size['height']) ||
    size['width'] < 0 ||
    size['height'] < 0
  ) {
    throw refused('The box of a shape is a width and a height, finite numbers from 0.');
  }
  const read: ShapeGeometry[] = geometries.map((geometry, index) => {
    if (!readable(geometry)) {
      throw refused(
        `The geometry ${String(index)} is no rect, ellipse, polygon, or path of finite numbers, the first command of a path a move (D73).`,
      );
    }
    return geometry;
  });
  const [first] = read;
  if (first === undefined) throw refused('A morph matches at least two geometries.');
  const paths = read.filter((geometry): geometry is PathGeometry => geometry.kind === 'path');
  if (paths.length === read.length) {
    const structure = pathStructure(paths[0] as PathGeometry);
    if (paths.every((path) => pathStructure(path) === structure)) {
      return deepFreeze(
        paths.map((path): PathGeometry => ({
          kind: 'path',
          fillRule: path.fillRule,
          commands: path.commands.map((command) => ({ ...command })),
        })),
      );
    }
  }
  const fillRule = first.kind === 'path' ? first.fillRule : 'nonzero';
  const all = read.map((geometry) => contoursOf(geometry, box));
  const contourCount = Math.max(...all.map((contours) => contours.length));
  for (let index = 0; index < contourCount; index += 1) {
    const paired = all.map((contours) => contours[index]);
    const model = paired.find((contour): contour is Contour => contour !== undefined);
    if (model === undefined) continue;
    const closed = paired.every((contour) => contour === undefined || contour.closed);
    for (const contours of all) {
      if (contours[index] === undefined) {
        const start = model.start;
        contours[index] = { start, segments: [{ c1: start, c2: start, to: start }], closed };
      }
    }
    const matched = all.map((contours) => contours[index] as Contour);
    for (const contour of matched) contour.closed = closed;
    const count = Math.max(...matched.map((contour) => contour.segments.length));
    for (const contour of matched) subdivide(contour, count);
    const reference = matched[0];
    if (closed && reference !== undefined) {
      for (const contour of matched.slice(1)) turnStart(contour, reference);
    }
  }
  const result = all.map((contours) => pathOf(contours, fillRule));
  const length = result[0]?.commands.length ?? 0;
  if (length > MAX_MATCHED_COMMANDS) {
    throw refused(
      `The matched geometries have ${String(length)} commands each; a path has at most ${String(MAX_MATCHED_COMMANDS)} (D73, D94.2).`,
    );
  }
  return deepFreeze(result);
}

/** One keyframe of a morph, as a caller states it (D94.2). */
export interface ShapeMorphKeyframe {
  /** The scene time of the keyframe, in integer microseconds, as any keyframe (D18). */
  readonly timeUs: number;
  /** Any geometry: a rect, an ellipse, a polygon, or a path (D73). */
  readonly geometry: unknown;
  /** The easing towards the next keyframe, as any keyframe has (D67). */
  readonly easing: unknown;
}

/** What a caller states for `shapeMorph` and its tool (D94.2). */
export interface ShapeMorphArguments {
  /** The shape node that morphs, a child of a group included. */
  readonly nodeId: string;
  /** An ID unused in the document, for the new geometry animation. */
  readonly animationId: string;
  /** At least two keyframes, in the order of their times. */
  readonly keyframes: readonly ShapeMorphKeyframe[];
}

/** The JSON Schema of the arguments of `shapeMorph` and its tool (D94.2). */
export interface ShapeMorphArgumentsSchema {
  readonly type: 'object';
  readonly description: string;
  readonly properties: {
    readonly nodeId: {
      readonly type: 'string';
      readonly description: string;
      readonly minLength: 1;
    };
    readonly animationId: {
      readonly type: 'string';
      readonly description: string;
      readonly pattern: string;
    };
    readonly keyframes: {
      readonly type: 'array';
      readonly description: string;
      readonly minItems: 2;
      readonly items: {
        readonly type: 'object';
        readonly properties: {
          readonly timeUs: { readonly type: 'integer'; readonly description: string };
          readonly geometry: { readonly type: 'object'; readonly description: string };
          readonly easing: { readonly type: 'object'; readonly description: string };
        };
        readonly required: readonly (keyof ShapeMorphKeyframe)[];
        readonly additionalProperties: false;
      };
    };
  };
  readonly required: readonly (keyof ShapeMorphArguments)[];
  readonly additionalProperties: false;
}

const ID_PATTERN: string = compositionSchema.properties.scenes.items.properties.id.pattern;

export const shapeMorphArgumentsSchema: ShapeMorphArgumentsSchema = deepFreeze({
  type: 'object',
  description:
    "Morphs a shape through two or more geometries of any kinds in one step: each is matched to one structure of cubic segments that draws what it drew, the shape's own geometry first, and the shape gets a geometry animation through the keyframes (D94.2).",
  properties: {
    nodeId: {
      type: 'string',
      description:
        'The stable ID of a shape node without a geometry animation, a child of a group included.',
      minLength: 1,
    },
    animationId: {
      type: 'string',
      description: 'An ID unused in the document, for the new geometry animation.',
      pattern: ID_PATTERN,
    },
    keyframes: {
      type: 'array',
      description:
        "At least two keyframes in ascending time, each a geometry the shape shows at that time: a rect (cornerRadius), an ellipse, a polygon (points), or a path (fillRule, commands, the first a move), in composition pixels of the node's box (D73). The shape's own geometry is matched too and keeps drawing what it drew.",
      minItems: 2,
      items: {
        type: 'object',
        properties: {
          timeUs: {
            type: 'integer',
            description:
              "The keyframe's time in integer microseconds of the scene, as any keyframe (D18).",
          },
          geometry: {
            type: 'object',
            description: 'The geometry at that time, of any kind (D73).',
          },
          easing: {
            type: 'object',
            description:
              'The easing towards the next keyframe, as any keyframe has, for example {"kind":"linear"} or {"kind":"ease-in-out"} (D67).',
          },
        },
        required: ['timeUs', 'geometry', 'easing'],
        additionalProperties: false,
      },
    },
  },
  required: ['nodeId', 'animationId', 'keyframes'],
  additionalProperties: false,
});

type SceneNode = ValidatedComposition['scenes'][number]['nodes'][number];
type ChildNode = Extract<SceneNode, { type: 'group' }>['children'][number];
type ShapeOf = Extract<SceneNode | ChildNode, { type: 'shape' }>;

/** The shape `nodeId`, or the refusal the planner gives. */
function shapeOf(document: ValidatedComposition, nodeId: string): ShapeOf {
  const notShape = (type: string): EditorError =>
    new EditorError(
      'unsupported-node',
      `The node \`${nodeId}\` is a ${type} node; only a shape morphs (D94.2).`,
    );
  for (const holder of [...document.scenes, ...document.definitions]) {
    for (const node of holder.nodes) {
      if (node.id === nodeId) {
        if (node.type !== 'shape') throw notShape(node.type);
        return node;
      }
      if (node.type !== 'group') continue;
      for (const child of node.children) {
        if (child.id !== nodeId) continue;
        if (child.type !== 'shape') throw notShape(child.type);
        return child;
      }
    }
  }
  throw new EditorError('unknown-node', `The document has no node \`${nodeId}\`.`);
}

/** The arguments, read as `shapeMorphArgumentsSchema` states them. */
function argumentsOf(args: unknown): ShapeMorphArguments {
  const fields = fieldsOf(args, ['nodeId', 'animationId', 'keyframes'], 'A morph');
  const nodeId = fields['nodeId'];
  if (typeof nodeId !== 'string' || nodeId === '') {
    throw refused('`nodeId` must be a non-empty string.');
  }
  const animationId = fields['animationId'];
  if (typeof animationId !== 'string' || !new RegExp(ID_PATTERN).test(animationId)) {
    throw refused(`\`animationId\` must be an ID of the document's form, ${ID_PATTERN}.`);
  }
  const keyframes: unknown = fields['keyframes'];
  if (!Array.isArray(keyframes) || keyframes.length < 2) {
    throw refused('`keyframes` must be an array of at least two keyframes.');
  }
  return {
    nodeId,
    animationId,
    keyframes: keyframes.map((keyframe: unknown, index) => {
      const read = fieldsOf(
        keyframe,
        ['timeUs', 'geometry', 'easing'],
        `The keyframe ${String(index)}`,
      );
      return {
        timeUs: read['timeUs'] as number,
        geometry: read['geometry'],
        easing: read['easing'],
      };
    }),
  };
}

/**
 * The commands of one transaction that morph the shape `nodeId` through the
 * geometries of `keyframes` (D94.2): `matchShapeGeometries` of the shape's own
 * geometry and the keyframes' in its box, then `SetShapeGeometry` with the
 * matched own geometry and `AddAnimation` of the row `geometry` (appended to
 * the shape's animations) with the matched keyframes. Dispatched with
 * `dispatchTransaction`, they are one step and one undo. The box is the
 * shape's `width` and `height`; a rectangle or an ellipse matched at it keeps
 * that size while a size animation changes the box.
 *
 * Refused with `invalid-argument` for arguments that are not as
 * `shapeMorphArgumentsSchema` states and whatever `matchShapeGeometries`
 * refuses, `unknown-node`, `unsupported-node` for anything but a shape,
 * `duplicate-animation-target` for a shape that already has a geometry
 * animation, and by the bus with `id-in-use` and whatever it refuses for the
 * commands (times, easings, and bounds among them), as it would for each alone.
 */
export function shapeMorph(document: ValidatedComposition, args: unknown): readonly Command[] {
  const { nodeId, animationId, keyframes } = argumentsOf(args);
  const shape = shapeOf(document, nodeId);
  if (shape.animations.some((animation) => animation.property === 'geometry')) {
    throw new EditorError(
      'duplicate-animation-target',
      `The shape \`${nodeId}\` already has a geometry animation; remove it before a morph (D94.2).`,
    );
  }
  const [own, ...matched] = matchShapeGeometries(
    [shape.geometry, ...keyframes.map(({ geometry }) => geometry)],
    { width: shape.width, height: shape.height },
  );
  const animation: DocumentObject = {
    id: animationId,
    property: 'geometry',
    keyframes: keyframes.map(({ timeUs, easing }, index) => ({
      timeUs,
      value: matched[index],
      easing,
    })),
  };
  return Object.freeze([
    parseSetShapeGeometry({ type: 'SetShapeGeometry', nodeId, geometry: own }),
    parseAddAnimation({
      type: 'AddAnimation',
      nodeId,
      index: shape.animations.length,
      animation,
    }),
  ]);
}
