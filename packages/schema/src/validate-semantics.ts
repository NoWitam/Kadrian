/**
 * Rules that JSON Schema cannot express (D16, D17). Runs only on a structurally
 * valid document. Errors are ordered by rule and then by position; the order
 * never depends on the key order of the input.
 *
 * The rules are those of schema 0.1 to 0.5 alike: a lifetime adds none
 * (D42.1), a video node adds only the reference to an asset of type video
 * (D50), which no earlier document can have, the fields an audio clip gains
 * in 0.4 add the rules of D52.3, which no earlier clip has the fields for, and
 * the scenes of 0.5 add the clips of a scene, checked as the composition's are,
 * and the rule that the composition lasts as long as its scenes (D54.2), which
 * no earlier scene has the fields for, and the transitions of 0.6 add the
 * rules of D56, which no earlier document has the field for, and subtract
 * their durations from that sum, and the captions of 0.7 add the reference to
 * their font and the order of their words (D57), which no earlier document can
 * have, and the template section of 0.8 adds the rules of its inputs and
 * bindings (D58), which no earlier document has the field for, and the
 * conditions, repeats, and item bindings of 0.9 add the rules of D59, which no
 * earlier document has the fields for. `migrateComposition` applies them to
 * documents of 0.1 to 0.8 too (D35.4), which is why the document type is any
 * of the nine versions'; the negative corpus of 0.1 is kept
 * and pins what they were. A rule that a later version changes gets its own
 * function, never a branch here.
 */
import { compositionSchema, SCHEMA_VERSION } from './composition-schema.js';
import { hasCorners, isConvexQuadrilateral, movedCorners } from './corners.js';
import { MAX_INSTANCE_DEPTH } from './definitions.js';
import { pointer, type ValidationError } from './errors.js';
import {
  MAX_PLACED_CUSTOM_HTML,
  MAX_PLACED_VIDEOS,
  placedCustomHtmlOf,
  placedVideosOf,
} from './scenes.js';
import {
  elementTimeItems,
  elementTimeUs,
  instantiateDefinition,
  MAX_REPEAT_IDS,
  valuesOf,
} from './template-fill.js';
import { speedProblem, type Speed } from './time-map.js';
import { templateStructure } from './template-structure.js';
import {
  constraintProblem,
  copiedFrom,
  isTemplate,
  patternParts,
  valueProblem,
} from './template-values.js';
import { validateStructure } from './validate-structure.js';
import type {
  Asset,
  AudioClip,
  CaptionsNode,
  Composition,
  Corners,
  EffectAnimation,
  FragmentTrack,
  InstanceNode,
  Mask,
  MaskAnimation,
  NodeAnimation,
  SceneNode,
  ShapeGeometry,
  ShapeNode,
  TextNode,
  Definition,
  InstanceInput,
  TemplateBinding,
  TemplateCondition,
  TemplateFieldValue,
  TemplateInput,
  TemplateRepeat,
} from './types.js';
// A type only: it is erased when the module is built, so the main entry reaches no
// historical module at run time (D42.8; `migration-entry.test.ts` walks the built output).
import type { CompositionV01 } from './v0-1/composition-schema.js';
import type { CompositionV02 } from './v0-2/composition-schema.js';
import type { CompositionV03 } from './v0-3/composition-schema.js';
import type { CompositionV04 } from './v0-4/composition-schema.js';
import type { CompositionV05 } from './v0-5/composition-schema.js';
import type { CompositionV06 } from './v0-6/composition-schema.js';
import type { CompositionV07 } from './v0-7/composition-schema.js';
import type { CompositionV08 } from './v0-8/composition-schema.js';
import type { CompositionV09 } from './v0-9/composition-schema.js';
import type { CompositionV010 } from './v0-10/composition-schema.js';
import type { CompositionV011 } from './v0-11/composition-schema.js';
import type { CompositionV012 } from './v0-12/composition-schema.js';
import type { CompositionV013 } from './v0-13/composition-schema.js';
import type { CompositionV014 } from './v0-14/composition-schema.js';
import type { CompositionV015 } from './v0-15/composition-schema.js';
import type { CompositionV016 } from './v0-16/composition-schema.js';
import type { CompositionV017 } from './v0-17/composition-schema.js';
import type { CompositionV018 } from './v0-18/composition-schema.js';
import type { CompositionV019 } from './v0-19/composition-schema.js';
import type { CompositionV020 } from './v0-20/composition-schema.js';
import type { CompositionV021 } from './v0-21/composition-schema.js';
import type { CompositionV022 } from './v0-22/composition-schema.js';
import type { CompositionV023 } from './v0-23/composition-schema.js';
import type { CompositionV024 } from './v0-24/composition-schema.js';
import type { CompositionV025 } from './v0-25/composition-schema.js';
import type { CompositionV026 } from './v0-26/composition-schema.js';
import type { CompositionV027 } from './v0-27/composition-schema.js';
import type { CompositionV028 } from './v0-28/composition-schema.js';
import type { CompositionV029 } from './v0-29/composition-schema.js';
import type { CompositionV030 } from './v0-30/composition-schema.js';
import type { CompositionV031 } from './v0-31/composition-schema.js';
import type { CompositionV032 } from './v0-32/composition-schema.js';
import type { CompositionV033 } from './v0-33/composition-schema.js';
import type { CompositionV034 } from './v0-34/composition-schema.js';
import type { CompositionV035 } from './v0-35/composition-schema.js';
import type { CompositionV036 } from './v0-36/composition-schema.js';
import type { CompositionV037 } from './v0-37/composition-schema.js';
import type { CompositionV038 } from './v0-38/composition-schema.js';
import type { CompositionV039 } from './v0-39/composition-schema.js';

/** A node of a scene of 0.9, whose images and videos have no focus (D63). */
type SceneNodeV09 = CompositionV09['scenes'][number]['nodes'][number];
/** A node of 0.12, whose transformable nodes have no rotation, origin, crop, or corner radius (D68). */
type SceneNodeV012 = CompositionV012['scenes'][number]['nodes'][number];
/** A node of 0.13, whose texts have no style and no text animations (D69). */
type SceneNodeV013 = CompositionV013['scenes'][number]['nodes'][number];
/** A node of 0.14, whose captions have a highlight colour only (D70). */
type SceneNodeV014 = CompositionV014['scenes'][number]['nodes'][number];
/** A node of 0.15, which has no effects (D71). */
type SceneNodeV015 = CompositionV015['scenes'][number]['nodes'][number];
/** A node of 0.16, whose effects are CSS filters only (D72). */
type SceneNodeV016 = CompositionV016['scenes'][number]['nodes'][number];
/** A node of 0.17, which has no shape (D73). */
type SceneNodeV017 = CompositionV017['scenes'][number]['nodes'][number];
/** A node of 0.18, whose images show no SVG asset (D74). */
type SceneNodeV018 = CompositionV018['scenes'][number]['nodes'][number];
/** A node of 0.19, which has no mask, no matte, and no blend mode (D75). */
type SceneNodeV019 = CompositionV019['scenes'][number]['nodes'][number];

type SceneNodeV020 = CompositionV020['scenes'][number]['nodes'][number];
type SceneNodeV021 = CompositionV021['scenes'][number]['nodes'][number];
type SceneNodeV022 = CompositionV022['scenes'][number]['nodes'][number];
type SceneNodeV023 = CompositionV023['scenes'][number]['nodes'][number];
type SceneNodeV024 = CompositionV024['scenes'][number]['nodes'][number];
type SceneNodeV025 = CompositionV025['scenes'][number]['nodes'][number];
type SceneNodeV026 = CompositionV026['scenes'][number]['nodes'][number];
type SceneNodeV027 = CompositionV027['scenes'][number]['nodes'][number];
type SceneNodeV028 = CompositionV028['scenes'][number]['nodes'][number];
type SceneNodeV029 = CompositionV029['scenes'][number]['nodes'][number];
type SceneNodeV030 = CompositionV030['scenes'][number]['nodes'][number];
type SceneNodeV031 = CompositionV031['scenes'][number]['nodes'][number];
type SceneNodeV032 = CompositionV032['scenes'][number]['nodes'][number];
type SceneNodeV033 = CompositionV033['scenes'][number]['nodes'][number];
type SceneNodeV034 = CompositionV034['scenes'][number]['nodes'][number];
type SceneNodeV035 = CompositionV035['scenes'][number]['nodes'][number];
type SceneNodeV036 = CompositionV036['scenes'][number]['nodes'][number];
type SceneNodeV037 = CompositionV037['scenes'][number]['nodes'][number];
type SceneNodeV038 = CompositionV038['scenes'][number]['nodes'][number];
type SceneNodeV039 = CompositionV039['scenes'][number]['nodes'][number];

/**
 * Generic on purpose: every `id` anywhere in the document takes part, so a new
 * kind of entity cannot be forgotten. Keys are visited in sorted order.
 */
function checkUniqueIds(
  value: unknown,
  path: string,
  seen: Set<string>,
  errors: ValidationError[],
): void {
  if (Array.isArray(value)) {
    const items: readonly unknown[] = value;
    items.forEach((item, index) => {
      checkUniqueIds(item, pointer(path, index), seen, errors);
    });
  } else if (typeof value === 'object' && value !== null) {
    for (const [name, child] of Object.entries(value).sort(([a], [b]) => (a < b ? -1 : 1))) {
      if (name !== 'id' || typeof child !== 'string') {
        checkUniqueIds(child, pointer(path, name), seen, errors);
      } else if (seen.has(child)) {
        const message = `ID "${child}" is already used in this document.`;
        errors.push({ code: 'duplicate-id', path: pointer(path, name), message });
      } else {
        seen.add(child);
      }
    }
  }
}

/** An animation of any version: the rules read its property and the times of its keyframes only. */
type AnyAnimation = {
  readonly property:
    | NodeAnimation['property']
    | FragmentTrack['property']
    | EffectAnimation['property']
    | MaskAnimation['property'];
} & {
  readonly keyframes: readonly { readonly timeUs: number }[];
};

function checkAnimations(
  animations: readonly AnyAnimation[],
  path: string,
  errors: ValidationError[],
): void {
  const animated = new Set<string>();
  animations.forEach((animation, index) => {
    const animationPath = pointer(path, index);
    if (animated.has(animation.property)) {
      const message = `Property "${animation.property}" of this node is already animated.`;
      errors.push({
        code: 'duplicate-animation-target',
        path: pointer(animationPath, 'property'),
        message,
      });
    }
    animated.add(animation.property);
    animation.keyframes.forEach((keyframe, keyframeIndex) => {
      if (animation.property === 'crop') {
        const keyframePath = pointer(pointer(animationPath, 'keyframes'), keyframeIndex);
        checkCrop(
          (keyframe as unknown as { readonly value: Crop }).value,
          pointer(keyframePath, 'value'),
          errors,
        );
      }
      const previous = animation.keyframes[keyframeIndex - 1];
      if (previous !== undefined && keyframe.timeUs <= previous.timeUs) {
        const keyframePath = pointer(pointer(animationPath, 'keyframes'), keyframeIndex);
        const message = 'Keyframe times must ascend strictly.';
        errors.push({
          code: 'keyframes-not-ascending',
          path: pointer(keyframePath, 'timeUs'),
          message,
        });
      }
    });
  });
}

/** The animations of every effect of a list follow the rules of animations (D71). */
function checkEffects(
  effects: readonly { readonly animations: readonly AnyAnimation[] }[],
  path: string,
  errors: ValidationError[],
): void {
  effects.forEach((effect, index) => {
    checkAnimations(effect.animations, pointer(pointer(path, index), 'animations'), errors);
  });
}

/** A crop of 0.13 (D68): four insets in per mille of the picture's sides. */
interface Crop {
  readonly top: number;
  readonly right: number;
  readonly bottom: number;
  readonly left: number;
}

/** The key of a top inset, held in a constant: a literal `top` reads like the global of a page. */
const TOP = 'top';

/** Two opposite insets of a crop leave at least 1 per mille of the picture (D68). */
function cropError(crop: Crop, path: string): ValidationError | null {
  if (crop.left + crop.right <= 999 && crop[TOP] + crop.bottom <= 999) return null;
  return {
    code: 'crop-empty',
    path,
    message: 'Two opposite insets of a crop add up to at most 999 per mille.',
  };
}

function checkCrop(crop: Crop, path: string, errors: ValidationError[]): void {
  const error = cropError(crop, path);
  if (error !== null) errors.push(error);
}

/**
 * The words of a captions node are spoken one after the other (D57): each
 * starts no earlier than the one before it ends. Compared as a difference, so
 * no end is formed past the safe integers.
 */
function checkCaptionWords(
  words: readonly Pick<CaptionsNode['words'][number], 'startUs' | 'durationUs'>[],
  path: string,
  errors: ValidationError[],
): void {
  words.forEach((word, index) => {
    const previous = words[index - 1];
    if (previous !== undefined && word.startUs - previous.startUs < previous.durationUs) {
      errors.push({
        code: 'caption-words-overlap',
        path: pointer(pointer(path, index), 'startUs'),
        message: 'A word starts no earlier than the word before it ends.',
      });
    }
  });
}

/**
 * The structure of a geometry (D73): its kind, and the kinds of its commands
 * with the flags of its arcs, or the number of its points. Two geometries of
 * one structure morph number by number.
 */
export function geometryStructure(geometry: ShapeGeometry): string {
  switch (geometry.kind) {
    case 'rect':
    case 'ellipse':
      return geometry.kind;
    case 'polygon':
      return `polygon:${String(geometry.points.length)}`;
    case 'path':
      return `path:${geometry.fillRule}:${geometry.commands
        .map((command) =>
          command.kind === 'arc'
            ? `arc${command.largeArc ? '1' : '0'}${command.sweep ? '1' : '0'}`
            : command.kind,
        )
        .join(',')}`;
  }
}

/**
 * The rules of a shape (D73): its path starts with a move, the stops of a
 * gradient ascend, its dashes come in pairs, only a solid fill is animated,
 * and every keyframe of its geometry has the structure of its geometry.
 */
function checkShape(
  node: Pick<ShapeNode, 'geometry' | 'fill'> & {
    // A stroke of 0.33 or earlier lists its dashes as an array (D73, D96.1), and
    // one of 0.34 or earlier has no heads (D96.3).
    readonly stroke: {
      readonly dash: ShapeNode['stroke']['dash'] | readonly number[];
      readonly heads?: ShapeNode['stroke']['heads'];
    };
    // The rows other than geometry are read by their property alone, so a
    // position row of 0.31 or earlier, without its path (D94.1), is one too.
    readonly animations: readonly (
      | Extract<ShapeNode['animations'][number], { property: 'geometry' }>
      | { readonly property: Exclude<ShapeNode['animations'][number]['property'], 'geometry'> }
    )[];
  },
  path: string,
  errors: ValidationError[],
): void {
  const { geometry, fill, stroke } = node;
  if (geometry.kind === 'path' && geometry.commands[0]?.kind !== 'move') {
    errors.push({
      code: 'path-start-not-move',
      path: pointer(pointer(pointer(path, 'geometry'), 'commands'), 0),
      message: 'A path starts with a move.',
    });
  }
  if (fill.kind === 'linear-gradient' || fill.kind === 'radial-gradient') {
    fill.stops.forEach((stop, index) => {
      const previous = fill.stops[index - 1];
      if (previous !== undefined && stop.offset < previous.offset) {
        errors.push({
          code: 'gradient-stops-not-ascending',
          path: pointer(pointer(pointer(pointer(path, 'fill'), 'stops'), index), 'offset'),
          message: 'The stops of a gradient ascend in offset.',
        });
      }
    });
  }
  // A dash list of 0.33 or earlier is an array in per mille (D73); since 0.34 it
  // states its unit (D96.1).
  const dashPath = pointer(pointer(path, 'stroke'), 'dash');
  const tagged = 'unit' in stroke.dash ? stroke.dash : null;
  const lengths: readonly number[] =
    tagged === null ? (stroke.dash as readonly number[]) : tagged.lengths;
  const lengthsPath = tagged === null ? dashPath : pointer(dashPath, 'lengths');
  if (lengths.length % 2 !== 0) {
    errors.push({
      code: 'stroke-dash-odd',
      path: lengthsPath,
      message: 'The dashes of a stroke are pairs of a dash and a gap.',
    });
  }
  if (tagged?.unit === 'px' && lengths.every((length) => length === 0)) {
    errors.push({
      code: 'stroke-dash-zero',
      path: lengthsPath,
      message: 'Dashes in pixels that are all 0 draw nothing.',
    });
  }
  // A head needs an end: a rectangle, an ellipse, a polygon, and a path with a
  // close have none (D96.3).
  const closed =
    geometry.kind !== 'path' || geometry.commands.some((command) => command.kind === 'close');
  if (closed && stroke.heads !== undefined) {
    for (const end of ['start', 'end'] as const) {
      if (stroke.heads[end].kind === 'none') continue;
      errors.push({
        code: 'head-on-closed-outline',
        path: pointer(pointer(pointer(path, 'stroke'), 'heads'), end),
        message: 'A closed outline has no end, so it carries no head.',
      });
    }
  }
  const structure = geometryStructure(geometry);
  node.animations.forEach((animation, index) => {
    const animationPath = pointer(pointer(path, 'animations'), index);
    if (animation.property === 'fill' && fill.kind !== 'solid') {
      errors.push({
        code: 'fill-not-solid',
        path: pointer(animationPath, 'property'),
        message: 'Only a fill of one colour is animated.',
      });
    }
    if (animation.property !== 'geometry') return;
    animation.keyframes.forEach((keyframe, keyframeIndex) => {
      if (geometryStructure(keyframe.value) === structure) return;
      errors.push({
        code: 'geometry-mismatch',
        path: pointer(pointer(pointer(animationPath, 'keyframes'), keyframeIndex), 'value'),
        message:
          "A geometry keyframe has the structure of the shape's geometry: its kind, its number of points, and its commands in the same order with the same arc flags.",
      });
    });
  });
}

/**
 * The rules of a mask (D75): a shape mask's path starts with a move and every
 * keyframe of its geometry has the structure of its geometry; its animations
 * follow the rules of animations. The asset of an image mask is checked with
 * the other references.
 */
function checkMask(mask: Mask, path: string, errors: ValidationError[]): void {
  if (mask.kind === 'none') return;
  checkAnimations(mask.animations, pointer(path, 'animations'), errors);
  if (mask.kind !== 'shape') return;
  const { geometry } = mask;
  if (geometry.kind === 'path' && geometry.commands[0]?.kind !== 'move') {
    errors.push({
      code: 'path-start-not-move',
      path: pointer(pointer(pointer(path, 'geometry'), 'commands'), 0),
      message: 'A path starts with a move.',
    });
  }
  const structure = geometryStructure(geometry);
  mask.animations.forEach((animation, index) => {
    if (animation.property !== 'geometry') return;
    const animationPath = pointer(pointer(path, 'animations'), index);
    animation.keyframes.forEach((keyframe, keyframeIndex) => {
      if (geometryStructure(keyframe.value) === structure) return;
      errors.push({
        code: 'geometry-mismatch',
        path: pointer(pointer(pointer(animationPath, 'keyframes'), keyframeIndex), 'value'),
        message:
          "A geometry keyframe has the structure of the mask's geometry: its kind, its number of points, and its commands in the same order with the same arc flags.",
      });
    });
  });
}

/** A node of one parent as the matte rules read it (D75). */
interface Sibling {
  readonly id: string;
  readonly type: string;
  readonly mask?: { readonly kind: string };
  readonly matte?: { readonly kind: string; readonly nodeId?: string };
  readonly blendMode?: string;
}

/** The longest source range a reversed clip may sample, in microseconds: 10 minutes (D82.6). */
const MAX_REVERSED_SOURCE_US = 600_000_000n;

/** The source fields of a video node or an audio clip; the map's fields are those of 0.24 (D82.1). */
interface SourceFields {
  readonly durationUs: number;
  readonly sourceStartUs: number;
  readonly sourceStartRemainder?: number;
  readonly speed?: Speed;
  readonly reverse?: boolean;
}

/**
 * The time map of a video node or an audio clip (D82.1, D82.3, D82.6), then its
 * last source time: `speed-invalid` for a speed that is not one, a remainder
 * from its `den`, a freeze frame that is reversed or that an audio clip has,
 * and a reversed clip that samples more than 10 minutes of source; then
 * `source-time-out-of-range` when the greatest source time of the lifetime,
 * `F(durationUs − 1)`, is not a safe integer (D50.2, D52.3). A clip of a
 * version before 0.24 has no map and plays at speed 1.
 */
function checkSourceTimes(
  clip: SourceFields,
  path: string,
  kind: 'video' | 'audio',
  errors: ValidationError[],
): void {
  const { speed, sourceStartRemainder: remainder = 0, reverse = false } = clip;
  let num = 1n;
  let den = 1n;
  if (speed !== undefined) {
    const problem = speedProblem(speed);
    const before = errors.length;
    if (problem !== null) {
      errors.push({ code: 'speed-invalid', path: pointer(path, 'speed'), message: problem });
    } else if (speed.num === 0 && kind === 'audio') {
      errors.push({
        code: 'speed-invalid',
        path: pointer(path, 'speed'),
        message: 'An audio clip is never frozen: silence is a gap, not a clip (D82.3).',
      });
    } else if (remainder >= speed.den) {
      errors.push({
        code: 'speed-invalid',
        path: pointer(path, 'sourceStartRemainder'),
        message: `sourceStartRemainder must be below the den of the speed, ${String(speed.den)} (D82.1).`,
      });
    } else if (speed.num === 0 && reverse) {
      errors.push({
        code: 'speed-invalid',
        path: pointer(path, 'reverse'),
        message: 'A freeze frame is never reversed (D82.3).',
      });
    }
    if (errors.length > before) return;
    num = BigInt(speed.num);
    den = BigInt(speed.den);
  }
  // F(e) = sourceStartUs + ⌊(remainder + e · num) / den⌋, all terms from 0 (D82.1).
  const first = BigInt(clip.sourceStartUs) + BigInt(remainder) / den;
  const last =
    BigInt(clip.sourceStartUs) + (BigInt(remainder) + BigInt(clip.durationUs - 1) * num) / den;
  if (reverse && last - first + 1n > MAX_REVERSED_SOURCE_US) {
    errors.push({
      code: 'speed-invalid',
      path: pointer(path, 'reverse'),
      message: `A reversed clip samples at most ${String(MAX_REVERSED_SOURCE_US)} µs of source, not ${String(last - first + 1n)} (D82.6).`,
    });
    return;
  }
  if (last > BigInt(Number.MAX_SAFE_INTEGER)) {
    errors.push({
      code: 'source-time-out-of-range',
      path: pointer(path, 'sourceStartUs'),
      message:
        speed === undefined || (speed.num === 1 && speed.den === 1)
          ? 'sourceStartUs + durationUs − 1 must be a safe integer.'
          : 'The last source time of the clip, sourceStartUs + ⌊(sourceStartRemainder + (durationUs − 1) · num) / den⌋, must be a safe integer (D82.1).',
    });
  }
}

/**
 * The rules of mattes among the nodes of one parent, a scene or a group (D75):
 * a matte names another node of the same parent, a shape, that has no mask,
 * no matte, and the normal blend mode itself, and that is no side of a clip
 * transition.
 */
function checkMattes(
  siblings: readonly Sibling[],
  path: string,
  clipSides: ReadonlySet<string>,
  errors: ValidationError[],
): void {
  const byId = new Map(siblings.map((node) => [node.id, node]));
  siblings.forEach((node, index) => {
    const matte = node.matte;
    if (matte?.kind !== 'node' || matte.nodeId === undefined) return;
    const at = pointer(pointer(pointer(path, index), 'matte'), 'nodeId');
    const target = matte.nodeId === node.id ? undefined : byId.get(matte.nodeId);
    if (target === undefined) {
      errors.push({
        code: 'matte-not-sibling',
        path: at,
        message: `No other node of the same scene or group has the ID "${matte.nodeId}".`,
      });
    } else if (target.type !== 'shape') {
      errors.push({
        code: 'matte-not-shape',
        path: at,
        message: `Node "${target.id}" is a ${target.type}; a matte is a shape node.`,
      });
    } else if (
      target.mask?.kind !== 'none' ||
      target.matte?.kind !== 'none' ||
      target.blendMode !== 'normal'
    ) {
      errors.push({
        code: 'matte-not-plain',
        path: at,
        message: `Node "${target.id}" has a mask, a matte, or a blend mode of its own; a matte has none.`,
      });
    } else if (clipSides.has(target.id)) {
      errors.push({
        code: 'matte-in-transition',
        path: at,
        message: `Node "${target.id}" is a side of a clip transition; a matte is not.`,
      });
    }
  });
}

/** What the corners of a node are checked against (D91.1): its box, its transform, its rows. */
interface CorneredNode {
  readonly type: string;
  readonly corners: Corners;
  readonly position: { readonly x: number; readonly y: number };
  readonly scale: { readonly x: number; readonly y: number };
  readonly rotation: number;
  readonly origin: { readonly x: number; readonly y: number };
  readonly flip: { readonly x: boolean; readonly y: boolean };
  readonly animations: readonly { readonly property: string }[];
  readonly width?: number;
  readonly height?: number;
  readonly frame?: { readonly kind: string; readonly width?: number; readonly height?: number };
  readonly number?: { readonly kind: string };
}

/** Whether a node has corners: offsets that are not all zero, or an animation of them (D91.1). */
function isCornered(node: CorneredNode): boolean {
  return (
    hasCorners(node.corners) ||
    node.animations.some((animation) => animation.property === 'corners')
  );
}

/**
 * The corners of a node (D91.1). A node with corners needs a box the runtime
 * knows: a text has one only with a fixed frame (question 1 of D91), and a
 * group's is the canvas of what holds it. At its base values its four moved
 * corners must form a convex quadrilateral with a non-zero area, in their
 * order; while animated, an instant that does not draws nothing, which
 * `kadrion inspect` reports.
 */
function checkCorners(
  value: object,
  path: string,
  canvas: { readonly width: number; readonly height: number },
  errors: ValidationError[],
): void {
  const node = value as CorneredNode;
  if (!isCornered(node)) return;
  const at = pointer(path, 'corners');
  let box: { readonly width: number; readonly height: number } | null = null;
  if (node.type === 'group') box = canvas;
  else if (node.type === 'text') {
    if (node.frame?.kind === 'fixed' && node.frame.width !== undefined) {
      box = { width: node.frame.width, height: node.frame.height ?? 0 };
    } else if (node.number?.kind === 'number') {
      // A text with a number is measured (D91.2, question 1 of D91): its box is
      // that of its widest text, which only the font's bytes give, so its
      // quadrilateral is the runtime's to judge, frame by frame.
      return;
    }
  } else if (node.width !== undefined && node.height !== undefined) {
    box = { width: node.width, height: node.height };
  }
  if (box === null) {
    errors.push({
      code: 'invalid-corners',
      path: at,
      message:
        'A text has corners only with a fixed frame or a number, whose box the runtime knows; give it a frame first (D91.1, D91.2).',
    });
    return;
  }
  if (!isConvexQuadrilateral(movedCorners(box, node, node.corners))) {
    errors.push({
      code: 'invalid-corners',
      path: at,
      message:
        'The moved corners must form a convex quadrilateral with a non-zero area, in the order top-left, top-right, bottom-right, bottom-left: not concave, not crossed, no three on one line (D91.1).',
    });
  }
}

/**
 * No matte has corners (question 2 of D91, amended by PR-95): a matte is an
 * SVG element in a mask, and Chromium draws a perspective `matrix3d` there as
 * the affine map without its perspective, which the probe measured.
 */
function checkCorneredMattes(
  siblings: readonly object[],
  path: string,
  errors: ValidationError[],
): void {
  const list = siblings as readonly (Sibling & Partial<CorneredNode>)[];
  const mattes = new Set(
    list.flatMap((node) =>
      node.matte?.kind === 'node' && node.matte.nodeId !== undefined ? [node.matte.nodeId] : [],
    ),
  );
  list.forEach((node, index) => {
    if (!mattes.has(node.id) || node.corners === undefined) return;
    if (!isCornered(node as CorneredNode)) return;
    errors.push({
      code: 'invalid-corners',
      path: pointer(pointer(path, index), 'corners'),
      message: `Node "${node.id}" is the matte of a sibling; a matte has no corners (D91.1).`,
    });
  });
}

/** What the number of a text is checked against (D91.2). */
interface NumberedText {
  readonly text: string;
  readonly number: TextNode['number'];
  readonly animations: readonly { readonly property: string }[];
}

/**
 * The number of a text (D91.2): with a number, the text is '' and the group
 * separator is not the decimal separator; a `number` animation needs a number
 * to replace the value of.
 */
function checkNumber(value: object, path: string, errors: ValidationError[]): void {
  const node = value as NumberedText;
  const at = pointer(path, 'number');
  if (node.number.kind === 'none') {
    node.animations.forEach((animation, index) => {
      if (animation.property !== 'number') return;
      errors.push({
        code: 'invalid-number',
        path: pointer(pointer(path, 'animations'), index),
        message:
          'A number animation replaces the value of a number, and this text has none (D91.2).',
      });
    });
    return;
  }
  if (node.text !== '') {
    errors.push({
      code: 'invalid-number',
      path: pointer(path, 'text'),
      message:
        "A text with a number shows the number in place of its text, which must be '' (D91.2).",
    });
  }
  if (node.number.groupSeparator === node.number.decimalSeparator) {
    errors.push({
      code: 'invalid-number',
      path: pointer(at, 'groupSeparator'),
      message: `The group separator must not be the decimal separator, "${node.number.decimalSeparator}" (D91.2).`,
    });
  }
}

export function validateSemantics(
  composition:
    | Composition
    | CompositionV01
    | CompositionV02
    | CompositionV03
    | CompositionV04
    | CompositionV05
    | CompositionV06
    | CompositionV07
    | CompositionV08
    | CompositionV09
    | CompositionV010
    | CompositionV011
    | CompositionV012
    | CompositionV013
    | CompositionV014
    | CompositionV015
    | CompositionV016
    | CompositionV017
    | CompositionV018
    | CompositionV019
    | CompositionV020
    | CompositionV021
    | CompositionV022
    | CompositionV023
    | CompositionV024
    | CompositionV025
    | CompositionV026
    | CompositionV027
    | CompositionV028
    | CompositionV029
    | CompositionV030
    | CompositionV031
    | CompositionV032
    | CompositionV033
    | CompositionV034
    | CompositionV035
    | CompositionV036
    | CompositionV037
    | CompositionV038
    | CompositionV039,
  options: SemanticOptions = CHECK_EVERYTHING,
): ValidationError[] {
  const errors: ValidationError[] = [];
  checkUniqueIds(composition, '', new Set(), errors);

  const assets = new Map(composition.assets.map((asset) => [asset.id, asset]));
  const checkReference = (
    assetId: string,
    type: Asset['type'] | readonly Asset['type'][],
    path: string,
  ): void => {
    const asset = assets.get(assetId);
    const types: readonly Asset['type'][] = typeof type === 'string' ? [type] : type;
    if (asset === undefined) {
      const message = `No asset has the ID "${assetId}".`;
      errors.push({ code: 'unresolved-asset-reference', path, message });
    } else if (!types.includes(asset.type)) {
      const message = `Asset "${assetId}" is of type ${asset.type}, expected ${types.join(' or ')}.`;
      errors.push({ code: 'asset-type-mismatch', path, message });
    }
  };
  const animationErrors: ValidationError[] = [];
  const sourceErrors: ValidationError[] = [];
  const fadeErrors: ValidationError[] = [];
  /** Fades longer than their lifetime (D52.3, and a video's of 0.26, D85.1). */
  const checkFades = (
    holder: { readonly durationUs: number; readonly fadeInUs: number; readonly fadeOutUs: number },
    path: string,
  ): void => {
    // Both fades are at most a safe integer each, so their sum is exact as a double
    // only up to 2^53; compared as a difference, it never rounds.
    if (holder.fadeInUs > holder.durationUs - holder.fadeOutUs) {
      fadeErrors.push({
        code: 'clip-fades-exceed-duration',
        path: pointer(path, 'fadeOutUs'),
        message: 'fadeInUs + fadeOutUs must not exceed durationUs.',
      });
    }
  };
  const captionErrors: ValidationError[] = [];
  const shapeErrors: ValidationError[] = [];
  const matteErrors: ValidationError[] = [];
  const cornerErrors: ValidationError[] = [];
  const numberErrors: ValidationError[] = [];

  // The nodes of every scene, and of every definition of 0.21 (D76), which are
  // checked as the nodes of a scene are.
  const holders: {
    readonly nodes: readonly (
      | SceneNode
      | SceneNodeV09
      | SceneNodeV019
      | SceneNodeV020
      | SceneNodeV021
      | SceneNodeV022
      | SceneNodeV023
      | SceneNodeV024
      | SceneNodeV025
      | SceneNodeV026
      | SceneNodeV027
      | SceneNodeV028
      | SceneNodeV029
      | SceneNodeV030
      | SceneNodeV031
      | SceneNodeV032
      | SceneNodeV033
      | SceneNodeV034
      | SceneNodeV035
      | SceneNodeV036
      | SceneNodeV037
      | SceneNodeV038
      | SceneNodeV039
    )[];
    readonly transitions?: readonly { readonly fromNodeId: string; readonly toNodeId: string }[];
    readonly effects?: Composition['scenes'][number]['effects'];
    readonly path: string;
    /** The canvas a group of this holder is as large as (D15, D76). */
    readonly canvas: { readonly width: number; readonly height: number };
  }[] = [
    ...(composition.scenes as readonly Composition['scenes'][number][]).map((scene, index) => ({
      ...scene,
      path: pointer(pointer('', 'scenes'), index),
      canvas: composition,
    })),
    ...('definitions' in composition ? composition.definitions : []).map((definition, index) => ({
      nodes: definition.nodes,
      transitions: definition.transitions,
      path: pointer(pointer('', 'definitions'), index),
      canvas: definition,
    })),
  ];
  holders.forEach((scene) => {
    // The sides of the clip transitions of 0.6 (D56), which no matte may be (D75).
    const clipSides = new Set(
      scene.transitions === undefined
        ? []
        : scene.transitions.flatMap((transition) => [transition.fromNodeId, transition.toNodeId]),
    );
    const nodesPath = pointer(scene.path, 'nodes');
    scene.nodes.forEach((node, nodeIndex) => {
      const nodePath = pointer(nodesPath, nodeIndex);
      const members =
        node.type === 'group'
          ? node.children.map((child, childIndex) => ({
              node: child,
              path: pointer(pointer(nodePath, 'children'), childIndex),
            }))
          : [];
      for (const member of [{ node, path: nodePath }, ...members]) {
        if (member.node.type === 'image') {
          // An image node shows an image, or an SVG drawing as an image (D74).
          checkReference(member.node.assetId, ['image', 'svg'], pointer(member.path, 'assetId'));
        } else if (member.node.type === 'video') {
          checkReference(member.node.assetId, 'video', pointer(member.path, 'assetId'));
          // The alpha of 0.36: a second video asset, which may be the picture's own (D99.1).
          if ('alpha' in member.node && member.node.alpha.kind === 'video') {
            checkReference(
              member.node.alpha.assetId,
              'video',
              pointer(pointer(member.path, 'alpha'), 'assetId'),
            );
          }
          // Every source time of the lifetime stays a safe integer (D50.2), so the
          // runtime never forms one that is not; the map of 0.24 is checked first (D82.1).
          checkSourceTimes(member.node, member.path, 'video', sourceErrors);
          // The fades of a video's sound of 0.26 (D85.1).
          if ('fadeInUs' in member.node) checkFades(member.node, member.path);
        } else if (member.node.type === 'text') {
          checkReference(member.node.fontAssetId, 'font', pointer(member.path, 'fontAssetId'));
          // The number of 0.31 (D91.2).
          if ('number' in member.node) checkNumber(member.node, member.path, numberErrors);
          // The tracks of a text animation of 0.14 follow the rules of animations (D69).
          if ('textAnimations' in member.node) {
            member.node.textAnimations.forEach((item, index) => {
              const tracksPath = pointer(
                pointer(pointer(member.path, 'textAnimations'), index),
                'tracks',
              );
              checkAnimations(item.tracks, tracksPath, animationErrors);
            });
          }
        } else if (member.node.type === 'custom-html' && 'fontAssetIds' in member.node) {
          // The fonts and parameters of an element of 0.23 (D78).
          checkCustomHtml(member.node, member.path, checkReference, errors);
        } else if (member.node.type === 'captions') {
          checkReference(member.node.fontAssetId, 'font', pointer(member.path, 'fontAssetId'));
          checkCaptionWords(member.node.words, pointer(member.path, 'words'), captionErrors);
          // The tracks of the highlight and of the page animations of 0.15 follow the
          // rules of animations (D70).
          const { style } = member.node;
          const stylePath = pointer(member.path, 'style');
          if ('highlight' in style) {
            const highlightPath = pointer(stylePath, 'highlight');
            checkAnimations(
              style.highlight.tracks,
              pointer(highlightPath, 'tracks'),
              animationErrors,
            );
            for (const key of ['pageIn', 'pageOut'] as const) {
              const page = style[key];
              if (page.kind === 'animate') {
                checkAnimations(
                  page.tracks,
                  pointer(pointer(stylePath, key), 'tracks'),
                  animationErrors,
                );
              }
            }
          }
        }
        if (member.node.type === 'shape') {
          checkShape(member.node, member.path, shapeErrors);
        }
        // A background has animations since 0.13 (D68).
        if ('animations' in member.node) {
          const animationsPath = pointer(member.path, 'animations');
          checkAnimations(member.node.animations, animationsPath, animationErrors);
        }
        if ('crop' in member.node) {
          checkCrop(member.node.crop, pointer(member.path, 'crop'), animationErrors);
        }
        // The effects of 0.16 follow the rules of animations, one list per effect (D71).
        if ('effects' in member.node) {
          checkEffects(member.node.effects, pointer(member.path, 'effects'), animationErrors);
        }
        // The corners of 0.30 (D91.1).
        if ('corners' in member.node) {
          checkCorners(member.node, member.path, scene.canvas, cornerErrors);
        }
        // The mask of 0.20 (D75): an image mask shows an image asset.
        if ('mask' in member.node) {
          const maskPath = pointer(member.path, 'mask');
          if (member.node.mask.kind === 'image') {
            checkReference(member.node.mask.assetId, 'image', pointer(maskPath, 'assetId'));
          }
          checkMask(member.node.mask, maskPath, shapeErrors);
        }
      }
      // The mattes of 0.20 among the children of a group (D75).
      if (node.type === 'group') {
        checkMattes(node.children, pointer(nodePath, 'children'), clipSides, matteErrors);
        checkCorneredMattes(node.children, pointer(nodePath, 'children'), cornerErrors);
      }
    });
    // The mattes of 0.20 among the nodes of a scene (D75).
    checkMattes(scene.nodes, nodesPath, clipSides, matteErrors);
    checkCorneredMattes(scene.nodes, nodesPath, cornerErrors);
    if (scene.effects !== undefined) {
      checkEffects(scene.effects, pointer(scene.path, 'effects'), animationErrors);
    }
  });
  const checkClip = (clip: AudioClip | CompositionV03['clips'][number], clipPath: string): void => {
    checkReference(clip.assetId, 'audio', pointer(clipPath, 'assetId'));
    // The fields of 0.4 (D52.3); a clip of an earlier version has none of them.
    if ('sourceStartUs' in clip) {
      checkSourceTimes(clip, clipPath, 'audio', sourceErrors);
      checkFades(clip, clipPath);
    }
    // The volume curve of 0.26 follows the rules of animations (D85.2).
    if ('animations' in clip) {
      checkAnimations(clip.animations, pointer(clipPath, 'animations'), animationErrors);
    }
  };
  const clips: readonly (AudioClip | CompositionV03['clips'][number])[] = composition.clips;
  clips.forEach((clip, clipIndex) => {
    checkClip(clip, pointer(pointer('', 'clips'), clipIndex));
  });
  // The scenes of 0.5 (D54.2); a scene of an earlier version has no duration and no clips.
  const durationErrors: ValidationError[] = [];
  const scenes: readonly (
    Composition['scenes'][number] | { readonly id: string; readonly nodes: readonly unknown[] }
  )[] = composition.scenes;
  // Exact in BigInt: the durations may add up past the safe integers before the
  // transitions of 0.6 are subtracted (D56).
  let totalUs = 0n;
  let measured = true;
  for (const [sceneIndex, scene] of scenes.entries()) {
    if (!('durationUs' in scene)) {
      measured = false;
      break;
    }
    scene.clips.forEach((clip, clipIndex) => {
      checkClip(
        clip,
        pointer(pointer(pointer(pointer('', 'scenes'), sceneIndex), 'clips'), clipIndex),
      );
    });
    totalUs += BigInt(scene.durationUs);
  }
  // The clips of the definitions of 0.21, checked as a scene's are (D76).
  if ('definitions' in composition) {
    composition.definitions.forEach((definition, definitionIndex) => {
      definition.clips.forEach((clip, clipIndex) => {
        checkClip(
          clip,
          pointer(
            pointer(pointer(pointer('', 'definitions'), definitionIndex), 'clips'),
            clipIndex,
          ),
        );
      });
    });
  }
  // The transitions of 0.6 (D56); no earlier document has the field.
  const transitionErrors: ValidationError[] = [];
  if ('transitions' in composition) {
    for (const transition of composition.transitions) totalUs -= BigInt(transition.durationUs);
    transitionErrors.push(...checkTransitions(composition));
  }
  if (measured && totalUs !== BigInt(composition.durationUs)) {
    const safe = totalUs <= BigInt(Number.MAX_SAFE_INTEGER);
    durationErrors.push({
      code: 'composition-duration-mismatch',
      path: '/durationUs',
      message: `durationUs must be the sum of the durationUs of the scenes less those of the scene transitions, ${safe ? String(totalUs) : 'which exceeds the safe integers'}.`,
    });
  }

  // The safe area of 0.15 (D70); no earlier document has the field.
  const safeAreaErrors: ValidationError[] = [];
  if ('safeArea' in composition) {
    const area = composition.safeArea;
    if (
      area.fromLeft + area.fromRight >= composition.width ||
      area.fromTop + area.fromBottom >= composition.height
    ) {
      safeAreaErrors.push({
        code: 'safe-area-empty',
        path: '/safeArea',
        message: 'Two opposite insets of the safe area leave at least 1 pixel of the canvas.',
      });
    }
  }

  // The definitions and instances of 0.21 (D76); no earlier document has the field.
  const definitionErrors: ValidationError[] =
    'definitions' in composition ? checkDefinitions(composition) : [];

  // The elements of 0.22 (D77): the templates of definitions and the values of instances.
  if (
    composition.schemaVersion === SCHEMA_VERSION ||
    composition.schemaVersion === '0.39' ||
    composition.schemaVersion === '0.38' ||
    composition.schemaVersion === '0.37' ||
    composition.schemaVersion === '0.36' ||
    composition.schemaVersion === '0.35' ||
    composition.schemaVersion === '0.34' ||
    composition.schemaVersion === '0.33' ||
    composition.schemaVersion === '0.32' ||
    composition.schemaVersion === '0.31' ||
    composition.schemaVersion === '0.30' ||
    composition.schemaVersion === '0.29' ||
    composition.schemaVersion === '0.28' ||
    composition.schemaVersion === '0.27' ||
    composition.schemaVersion === '0.26' ||
    composition.schemaVersion === '0.25' ||
    composition.schemaVersion === '0.24' ||
    composition.schemaVersion === '0.23' ||
    composition.schemaVersion === '0.22'
  ) {
    definitionErrors.push(...checkElements(composition, options));
  }
  // The videos that the definitions of 0.39 place, counted after instantiation, once the
  // definitions and the values of the instances hold (D104.3).
  if (
    options.instanceValues &&
    (composition.schemaVersion === SCHEMA_VERSION || composition.schemaVersion === '0.39') &&
    definitionErrors.length === 0
  ) {
    const placed = placedVideosOf(composition as Composition).filter(
      ({ instances }) => instances.length > 0,
    ).length;
    if (placed > MAX_PLACED_VIDEOS) {
      definitionErrors.push({
        code: 'placements-exceeded',
        path: '/scenes',
        message: `The definitions of the document place ${String(placed)} videos, more than ${String(MAX_PLACED_VIDEOS)} (D104.3).`,
      });
    }
    // And the Custom HTML elements that those of 0.40 place, counted alike (D104.4).
    if (composition.schemaVersion === SCHEMA_VERSION) {
      const elements = placedCustomHtmlOf(composition).filter(
        ({ instances }) => instances.length > 0,
      ).length;
      if (elements > MAX_PLACED_CUSTOM_HTML) {
        definitionErrors.push({
          code: 'placements-exceeded',
          path: '/scenes',
          message: `The definitions of the document place ${String(elements)} Custom HTML elements, more than ${String(MAX_PLACED_CUSTOM_HTML)} (D104.4).`,
        });
      }
    }
  }

  // The template section of 0.8 (D58); no earlier document has the field.
  const templateErrors = 'template' in composition ? checkTemplate(composition) : [];

  return [
    ...errors,
    ...animationErrors,
    ...sourceErrors,
    ...fadeErrors,
    ...durationErrors,
    ...transitionErrors,
    ...captionErrors,
    ...shapeErrors,
    ...matteErrors,
    ...cornerErrors,
    ...numberErrors,
    ...safeAreaErrors,
    ...definitionErrors,
    ...templateErrors,
  ];
}

/**
 * The rules of definitions and instances (D65.4, D76): an instance names a
 * definition of the document and shows no more of it than it has; no
 * definition places itself, directly or through others; and no chain of
 * instances, counted from a scene, is more than `MAX_INSTANCE_DEPTH` deep.
 */
function checkDefinitions(
  composition:
    | Composition
    | CompositionV021
    | CompositionV022
    | CompositionV023
    | CompositionV024
    | CompositionV025
    | CompositionV026
    | CompositionV027
    | CompositionV028
    | CompositionV029
    | CompositionV030
    | CompositionV031
    | CompositionV032
    | CompositionV033
    | CompositionV034
    | CompositionV035
    | CompositionV036
    | CompositionV037
    | CompositionV038
    | CompositionV039,
): ValidationError[] {
  const errors: ValidationError[] = [];
  const definitions = new Map(
    composition.definitions.map((definition) => [definition.id, definition]),
  );
  const checkInstances = (nodes: readonly { readonly type: string }[], nodesPath: string): void => {
    nodes.forEach((node, index) => {
      if (!isInstance(node)) return;
      const path = pointer(nodesPath, index);
      const definition = definitions.get(node.definitionId);
      if (definition === undefined) {
        errors.push({
          code: 'unresolved-definition-reference',
          path: pointer(path, 'definitionId'),
          message: `No definition has the ID "${node.definitionId}".`,
        });
      } else if (node.sourceStartUs > definition.durationUs - node.durationUs) {
        // Compared as a difference, so that no end is formed past the safe integers.
        errors.push({
          code: 'instance-exceeds-definition',
          path: pointer(path, 'sourceStartUs'),
          message: `sourceStartUs + durationUs must be at most the durationUs of definition "${definition.id}", ${String(definition.durationUs)}.`,
        });
      }
    });
  };
  composition.scenes.forEach((scene, index) => {
    checkInstances(scene.nodes, pointer(pointer(pointer('', 'scenes'), index), 'nodes'));
  });
  composition.definitions.forEach((definition, index) => {
    checkInstances(definition.nodes, pointer(pointer(pointer('', 'definitions'), index), 'nodes'));
  });

  // The definitions each definition places directly, known ones only.
  const placed = new Map(
    composition.definitions.map((definition) => [
      definition.id,
      [
        ...new Set(
          (definition.nodes as readonly { readonly type: string }[])
            .filter(isInstance)
            .map((node) => node.definitionId)
            .filter((id) => definitions.has(id)),
        ),
      ],
    ]),
  );
  // The depth of a definition: 1 and the deepest of what it places; a cycle has none.
  const depths = new Map<string, number>();
  const visiting = new Set<string>();
  const depthOf = (id: string): number | null => {
    const known = depths.get(id);
    if (known !== undefined) return known;
    if (visiting.has(id)) return null;
    visiting.add(id);
    let deepest = 0;
    let cyclic = false;
    for (const inner of placed.get(id) ?? []) {
      const depth = depthOf(inner);
      if (depth === null) cyclic = true;
      else deepest = Math.max(deepest, depth);
    }
    visiting.delete(id);
    if (cyclic) return null;
    depths.set(id, deepest + 1);
    return deepest + 1;
  };
  // Whether a definition places itself, directly or through others: only the
  // definitions on a cycle are named, not those that merely reach one.
  const placesItself = (id: string): boolean => {
    const seen = new Set<string>();
    const pending = [...(placed.get(id) ?? [])];
    for (let inner = pending.pop(); inner !== undefined; inner = pending.pop()) {
      if (inner === id) return true;
      if (seen.has(inner)) continue;
      seen.add(inner);
      pending.push(...(placed.get(inner) ?? []));
    }
    return false;
  };
  composition.definitions.forEach((definition, index) => {
    const path = pointer(pointer('', 'definitions'), index);
    // A definition that reaches a cycle without being on it has no depth; the
    // cycle is named where it is.
    const depth = depthOf(definition.id);
    if (placesItself(definition.id)) {
      errors.push({
        code: 'definition-cycle',
        path,
        message: `Definition "${definition.id}" places itself, directly or through other definitions.`,
      });
    } else if (depth !== null && depth > MAX_INSTANCE_DEPTH) {
      errors.push({
        code: 'definition-too-deep',
        path,
        message: `Definition "${definition.id}" places instances ${String(depth)} deep, more than ${String(MAX_INSTANCE_DEPTH)}.`,
      });
    }
  });
  return errors;
}

/** What `validateSemantics` checks besides the rules every document follows. */
export interface SemanticOptions {
  /**
   * Whether the values of every instance are checked against its element (D77).
   * The validation of an instantiated definition leaves them out: the values
   * of the instances inside it are the document's, checked once there.
   */
  readonly instanceValues: boolean;
}

const CHECK_EVERYTHING: SemanticOptions = Object.freeze({ instanceValues: true });

/**
 * A definition of 0.22 or 0.23 with the time map of speed 1 on every audio clip
 * that has none (D82.8): `sourceStartRemainder: 0`, `speed: 1/1`, and
 * `reverse: false` after its `sourceStartUs`, as the step to 0.24 writes them.
 * A definition holds no video node (D76.1).
 */
function withSpeedOne(definition: Definition): Definition {
  const clips = definition.clips.map((clip): AudioClip => {
    if ('speed' in clip) return clip;
    return Object.fromEntries(
      Object.entries(clip).flatMap(([key, value]): [string, unknown][] =>
        key === 'sourceStartUs'
          ? [
              [key, value],
              ['sourceStartRemainder', 0],
              ['speed', { num: 1, den: 1 }],
              ['reverse', false],
            ]
          : [[key, value]],
      ),
    ) as unknown as AudioClip;
  });
  return { ...definition, clips };
}

/** A record with `added` after its key `key`; one that has the first added key already is kept. */
function withAfter(value: object, key: string, added: readonly [string, unknown][]): object {
  const first = added[0]?.[0] ?? '';
  if (first in value) return value;
  return Object.fromEntries(
    Object.entries(value).flatMap(([name, child]): [string, unknown][] =>
      name === key ? [[name, child], ...added] : [[name, child]],
    ),
  );
}

/**
 * A definition of 0.22 to 0.24 with the fields of 0.25 that its texts and
 * captions lack (D83.9), as the step to 0.25 writes them: `frame` of kind
 * `none` after a text's `fontSize`, `align: left` and `verticalAlign: top`
 * after the `box` of its style, `lineBreak: characters` after the `maxLines`
 * of a captions style, and an outline and a shadow of kind `none` after the
 * `box` of its highlight. A group of a definition holds texts too.
 */
function withFrames(definition: Definition): Definition {
  const node = (value: object): object => {
    const record = value as Readonly<Record<string, unknown>>;
    if (record['type'] === 'group') {
      const children = record['children'] as readonly object[];
      return { ...record, children: children.map(node) };
    }
    if (record['type'] === 'text') {
      const text = withAfter(value, 'fontSize', [['frame', { kind: 'none' }]]);
      const style = withAfter(record['style'] as object, 'box', [
        ['align', 'left'],
        ['verticalAlign', 'top'],
      ]);
      return { ...text, style };
    }
    if (record['type'] === 'captions') {
      const old = record['style'] as Readonly<Record<string, unknown>>;
      const style = withAfter(old, 'maxLines', [['lineBreak', 'characters']]);
      const highlight = withAfter(old['highlight'] as object, 'box', [
        ['stroke', { kind: 'none' }],
        ['shadow', { kind: 'none' }],
      ]);
      return { ...record, style: { ...style, highlight } };
    }
    return value;
  };
  return { ...definition, nodes: definition.nodes.map((child) => node(child) as typeof child) };
}

/**
 * A definition of 0.25 or earlier with the volume curve of 0.26 on its clips:
 * none, `animations: []` after each `fadeOutUs`, which hears what the clip
 * heard (D85.7). A definition holds no video node (D76.1).
 */
function withCurves(definition: Definition): Definition {
  const clips = definition.clips.map(
    (clip) => withAfter(clip, 'fadeOutUs', [['animations', []]]) as AudioClip,
  );
  return { ...definition, clips };
}

/**
 * A definition of 0.26 or earlier with the flip of 0.27 on its nodes: none,
 * `flip: { x: false, y: false }` after the `origin` of every transformable
 * node and of every child of a group, which draws what the node drew (D89.3).
 */
function withFlips(definition: Definition): Definition {
  const node = (value: object): object => {
    const record = value as Readonly<Record<string, unknown>>;
    const flipped = withAfter(value, 'origin', [['flip', { x: false, y: false }]]);
    if (record['type'] !== 'group') return flipped;
    const children = record['children'] as readonly object[];
    return { ...flipped, children: children.map(node) };
  };
  return { ...definition, nodes: definition.nodes.map((child) => node(child) as typeof child) };
}

/** Four zero corners, a new object at every call: no quadrilateral (D91.1). */
function zeroCorners(): Corners {
  return {
    topLeft: { x: 0, y: 0 },
    topRight: { x: 0, y: 0 },
    bottomRight: { x: 0, y: 0 },
    bottomLeft: { x: 0, y: 0 },
  };
}

/**
 * A definition of 0.29 or earlier with the corners of 0.30 on its nodes: four
 * zero corners after the `flip` of every transformable node and of every child
 * of a group, which draws what the node drew (D91.1). `withFlips` runs first.
 */
function withCorners(definition: Definition): Definition {
  const node = (value: object): object => {
    const record = value as Readonly<Record<string, unknown>>;
    const cornered = withAfter(value, 'flip', [['corners', zeroCorners()]]);
    if (record['type'] !== 'group') return cornered;
    const children = record['children'] as readonly object[];
    return { ...cornered, children: children.map(node) };
  };
  return { ...definition, nodes: definition.nodes.map((child) => node(child) as typeof child) };
}

/**
 * A definition of 0.30 or earlier with the number of 0.31 on its texts: the
 * number `none` after the `text` of every text node and of every text among
 * the children of a group, which shows the text it showed (D91.2).
 */
function withNumbers(definition: Definition): Definition {
  const node = (value: object): object => {
    const record = value as Readonly<Record<string, unknown>>;
    if (record['type'] === 'text') return withAfter(value, 'text', [['number', { kind: 'none' }]]);
    if (record['type'] !== 'group') return value;
    const children = record['children'] as readonly object[];
    return { ...value, children: children.map(node) };
  };
  return { ...definition, nodes: definition.nodes.map((child) => node(child) as typeof child) };
}

/**
 * A definition of 0.33 or earlier with the dashes of 0.34 on its shapes: the
 * dash array of every shape's stroke, and of every shape among the children of
 * a group, as `{ unit: 'permille', lengths }`, which draws what it drew (D96.1).
 */
function withDashUnits(definition: Definition): Definition {
  const node = (value: object): object => {
    const record = value as Readonly<Record<string, unknown>>;
    if (record['type'] === 'shape') {
      const stroke = record['stroke'] as Readonly<Record<string, unknown>>;
      if (!Array.isArray(stroke['dash'])) return value;
      return {
        ...value,
        stroke: { ...stroke, dash: { unit: 'permille', lengths: stroke['dash'] } },
      };
    }
    if (record['type'] !== 'group') return value;
    const children = record['children'] as readonly object[];
    return { ...value, children: children.map(node) };
  };
  return { ...definition, nodes: definition.nodes.map((child) => node(child) as typeof child) };
}

/**
 * A definition of 0.34 or earlier with the heads of 0.35 on its shapes: heads
 * of none after the join of every shape's stroke, and of every shape among the
 * children of a group, which draws what it drew (D96.3).
 */
function withHeads(definition: Definition): Definition {
  const node = (value: object): object => {
    const record = value as Readonly<Record<string, unknown>>;
    if (record['type'] === 'shape') {
      const stroke = record['stroke'] as Readonly<Record<string, unknown>>;
      if ('heads' in stroke) return value;
      return {
        ...value,
        stroke: { ...stroke, heads: { start: { kind: 'none' }, end: { kind: 'none' } } },
      };
    }
    if (record['type'] !== 'group') return value;
    const children = record['children'] as readonly object[];
    return { ...value, children: children.map(node) };
  };
  return { ...definition, nodes: definition.nodes.map((child) => node(child) as typeof child) };
}

/**
 * A definition of 0.36 or earlier with the page starts of 0.37 on the words of
 * its captions: `pageStart: false` after every word's `durationUs`, which
 * pages the words as they were paged (D102). Captions are never a child of a
 * group (D57.1).
 */
function withPageStarts(definition: Definition): Definition {
  const node = (value: object): object => {
    const record = value as Readonly<Record<string, unknown>>;
    if (record['type'] !== 'captions') return value;
    const words = record['words'] as readonly object[];
    return {
      ...value,
      words: words.map((word) => withAfter(word, 'durationUs', [['pageStart', false]])),
    };
  };
  return { ...definition, nodes: definition.nodes.map((child) => node(child) as typeof child) };
}

/** A definition seen as a composition of one scene: its nodes, clips, and transitions (D77). */
function definitionHolder(
  composition: Pick<Composition, 'fps' | 'assets'>,
  definition: Definition,
  definitions: readonly Definition[],
  template: Composition['template'],
): Composition {
  return {
    schemaVersion: SCHEMA_VERSION,
    width: definition.width,
    height: definition.height,
    safeArea: { fromTop: 0, fromRight: 0, fromBottom: 0, fromLeft: 0 },
    clear: 'white',
    fps: composition.fps,
    durationUs: definition.durationUs,
    assets: composition.assets,
    scenes: [
      {
        id: definition.id,
        durationUs: definition.durationUs,
        nodes: definition.nodes,
        clips: definition.clips,
        transitions: definition.transitions,
        effects: [],
      },
    ],
    clips: [],
    transitions: [],
    definitions,
    template,
  };
}

/**
 * The fonts and parameters of a Custom HTML element (D78): every font is a
 * font asset, listed once; the parameters are sorted by key in UTF-16 code
 * unit order, each key once, so that one set of parameters has one form.
 */
function checkCustomHtml(
  node: Pick<Extract<SceneNode, { type: 'custom-html' }>, 'fontAssetIds' | 'parameters'> & {
    readonly assetIds?: readonly string[];
  },
  path: string,
  checkReference: (
    assetId: string,
    type: Asset['type'] | readonly Asset['type'][],
    path: string,
  ) => void,
  errors: ValidationError[],
): void {
  // The assets of an element of 0.33: images, SVG, data, and scripts, each once (D94.3).
  const listed = new Set<string>();
  (node.assetIds ?? []).forEach((assetId, index) => {
    const at = pointer(pointer(path, 'assetIds'), index);
    checkReference(assetId, ['image', 'svg', 'data', 'script'], at);
    if (listed.has(assetId)) {
      errors.push({
        code: 'duplicate-asset-reference',
        path: at,
        message: `Asset "${assetId}" is listed more than once.`,
      });
    }
    listed.add(assetId);
  });
  // An asset parameter of 0.40: an image, SVG, or data asset of the document (D104.5).
  node.parameters.forEach((parameter, index) => {
    if (parameter.type !== 'asset') return;
    const at = pointer(pointer(pointer(path, 'parameters'), index), 'value');
    checkReference(parameter.value, ['image', 'svg', 'data'], at);
  });
  // A list parameter of 0.33: every item has the fields of the first, each key once (D94.4).
  node.parameters.forEach((parameter, index) => {
    if (parameter.type !== 'list') return;
    const items = parameter.value as readonly (readonly { key: string; type: string }[])[];
    const shape = (item: readonly { key: string; type: string }[]): string =>
      JSON.stringify(item.map(({ key, type }) => [key, type]));
    const first = items[0];
    const bad = items.findIndex(
      (item) =>
        new Set(item.map(({ key }) => key)).size !== item.length ||
        (first !== undefined && shape(item) !== shape(first)),
    );
    if (bad >= 0) {
      errors.push({
        code: 'parameter-list-invalid',
        path: pointer(pointer(pointer(pointer(path, 'parameters'), index), 'value'), bad),
        message: `Every item of the list parameter "${parameter.key}" has the fields of the first, in the same order and of the same types, each key once.`,
      });
    }
  });
  const fonts = new Set<string>();
  node.fontAssetIds.forEach((assetId, index) => {
    const at = pointer(pointer(path, 'fontAssetIds'), index);
    checkReference(assetId, 'font', at);
    if (fonts.has(assetId)) {
      errors.push({
        code: 'duplicate-font-asset',
        path: at,
        message: `Font asset "${assetId}" is listed more than once.`,
      });
    }
    fonts.add(assetId);
  });
  node.parameters.forEach((parameter, index) => {
    const previous = node.parameters[index - 1];
    if (previous !== undefined && !(previous.key < parameter.key)) {
      errors.push({
        code: 'parameters-not-sorted',
        path: pointer(pointer(pointer(path, 'parameters'), index), 'key'),
        message:
          previous.key === parameter.key
            ? `The parameter "${parameter.key}" is listed more than once.`
            : `The parameters are sorted by key: "${parameter.key}" comes before "${previous.key}".`,
      });
    }
  });
}

/** A path into a definition's holder as a path into the definition at `base` (D77). */
function heldPath(path: string, base: string): string {
  if (path === '/scenes/0' || path.startsWith('/scenes/0/')) return base + path.slice(9);
  if (path === '/template' || path.startsWith('/template/')) return base + path;
  return path;
}

const ASSET_TYPES: readonly string[] = ['image', 'video', 'audio'];

/**
 * The rules of elements (D77): the template of a definition follows the rules
 * of a document's template over the definition's nodes, with no input of an
 * asset type, no binding of an asset, and no target but a node of it; the
 * values of an instance name inputs of its definition once each, sorted by
 * input ID, and fit their types and constraints; and the definition
 * instantiated with them is a valid definition. The copies of the repeats of
 * every instance count together toward `MAX_REPEAT_IDS`.
 */
function checkElements(
  document:
    | Composition
    | CompositionV022
    | CompositionV023
    | CompositionV024
    | CompositionV025
    | CompositionV026
    | CompositionV027
    | CompositionV028
    | CompositionV029
    | CompositionV030
    | CompositionV031
    | CompositionV032
    | CompositionV033
    | CompositionV034
    | CompositionV035
    | CompositionV036
    | CompositionV037
    | CompositionV038
    | CompositionV039,
  options: SemanticOptions,
): ValidationError[] {
  // The definitions of 0.22 to 0.26 are those of 0.27 without the time maps of their
  // clips (before 0.24), the frames and alignments of their texts and the line
  // breaks and highlight outlines of their captions (before 0.25), the volume
  // curves of their clips (before 0.26), and the flips of their nodes, which
  // `withSpeedOne`, `withFrames`, `withCurves`, and `withFlips` add where a
  // definition is validated as one (D82.8, D83.9, D85.7, D89.3); those of 0.27 are
  // those of 0.28, since a definition has no clear (D89.2), and those of 0.28 are
  // those of 0.29, whose bound of a side only grows (D89.1); those of 0.29 lack the
  // corners of 0.30, which `withCorners` adds as four zero vectors (D91.1).
  const composition = document as Composition;
  const errors: ValidationError[] = [];
  const definitions = new Map(
    composition.definitions.map((definition) => [definition.id, definition]),
  );
  composition.definitions.forEach((definition, index) => {
    const base = pointer(pointer('', 'definitions'), index);
    const { template } = definition;
    if (!isTemplate(definition)) return;
    const templatePath = pointer(base, 'template');
    template.inputs.forEach((input, at) => {
      const asset =
        ASSET_TYPES.includes(input.type) ||
        (input.type === 'list' && input.fields.some((field) => ASSET_TYPES.includes(field.type)));
      if (asset) {
        errors.push({
          code: 'element-asset-input',
          path: pointer(pointer(templatePath, 'inputs'), at),
          message: `Input "${input.id}" holds an asset; an element has no inputs of an asset type (D77).`,
        });
      }
    });
    template.bindings.forEach((binding, at) => {
      if (binding.kind === 'asset' || binding.kind === 'item-asset') {
        errors.push({
          code: 'element-asset-input',
          path: pointer(pointer(templatePath, 'bindings'), at),
          message: `Binding "${binding.id}" writes an asset; an element binds no asset (D77).`,
        });
      }
    });
    for (const key of ['conditions', 'repeats'] as const) {
      template[key].forEach((item, at) => {
        if (item.targetId !== definition.id) return;
        errors.push({
          code: 'unresolved-target-reference',
          path: pointer(pointer(pointer(templatePath, key), at), 'targetId'),
          message: `The template of definition "${definition.id}" targets its nodes, not the definition.`,
        });
      });
    }
    const holder = definitionHolder(composition, definition, [], template);
    // The time and asset inputs of a Custom HTML parameter are those of 0.40 (D104.5).
    for (const error of checkTemplate(holder, true, document.schemaVersion === SCHEMA_VERSION)) {
      errors.push({ ...error, path: heldPath(error.path, base) });
    }
  });
  if (!options.instanceValues) return errors;

  // The definitions an instance of each definition reaches, which its instantiation's validation reads.
  const reached = (id: string): Definition[] => {
    const seen = new Set<string>([id]);
    const found: Definition[] = [];
    const pending = [id];
    for (let at = pending.pop(); at !== undefined; at = pending.pop()) {
      for (const node of definitions.get(at)?.nodes ?? []) {
        if (node.type !== 'instance' || seen.has(node.definitionId)) continue;
        seen.add(node.definitionId);
        const inner = definitions.get(node.definitionId);
        if (inner === undefined) continue;
        found.push(inner);
        pending.push(inner.id);
      }
    }
    return found;
  };
  // One instantiation for each definition and values, however many instances share them.
  const verdicts = new Map<string, { problems: readonly ValidationError[]; copiedIds: number }>();
  let copiedIds = 0;
  const checkInstance = (node: InstanceNode, path: string): void => {
    const definition = definitions.get(node.definitionId);
    if (definition === undefined) return;
    const inputsPath = pointer(path, 'inputs');
    const own = instanceValueErrors(node.inputs, definition, inputsPath, composition.assets);
    if (own.length > 0) {
      errors.push(...own);
      return;
    }
    if (!isTemplate(definition)) return;
    // The values with every time of the holder converted into definition time (D104.2), so
    // two instances whose times land alike share one verdict.
    const values = valuesOf(node.inputs, node);
    const key = `${definition.id}\u0000${JSON.stringify(values)}`;
    let verdict = verdicts.get(key);
    if (verdict === undefined) {
      const made = instantiateDefinition(definition, values);
      if (!made.ok) {
        verdict = {
          problems: made.errors.map((error) => ({
            code: 'instance-input-invalid',
            path: inputsPath,
            message: `${error.message}${error.path === '' ? '' : ` (at ${error.path})`}`,
          })),
          copiedIds: 0,
        };
      } else {
        // A document of 0.22 or 0.23 has no time maps; its clips play at speed 1, which the
        // map of 0.24 states as its defaults, and a document before 0.25 has no frames; its
        // texts and captions look as the defaults of 0.25 draw them, so the current schema
        // judges them as theirs did, and a document before 0.26 has no volume curves, which
        // `animations: []` states, and one before 0.27 no flips, which `flip` of false on
        // both axes states, and one before 0.30 no corners, which four zero vectors state,
        // and one before 0.31 no numbers, which the number `none` states, and one before
        // 0.34 dashes without a unit, which are in per mille, and one before 0.35 no heads,
        // which heads of none state (D82.8, D83.9, D85.7, D89.3, D91.1, D91.2, D96.1, D96.3).
        // The step to 0.36 changes no definition: a definition holds no video (D76, D99.1).
        // One before 0.37 has no page starts, which pageStart false on every word states (D102).
        const current = document.schemaVersion === SCHEMA_VERSION;
        const upgraded = (from: Definition): Definition =>
          withPageStarts(
            withHeads(
              withDashUnits(
                withNumbers(withCorners(withFlips(withCurves(withFrames(withSpeedOne(from)))))),
              ),
            ),
          );
        const instantiated = definitionHolder(
          composition,
          current ? made.definition : upgraded(made.definition),
          current ? reached(definition.id) : reached(definition.id).map(upgraded),
          { inputs: [], bindings: [], conditions: [], repeats: [] },
        );
        const found = [...validateStructure(compositionSchema, instantiated)];
        if (found.length === 0) {
          // An asset the instantiation names is the definition's own, a default, or a
          // value, each judged where it is written; judged again here, it would hide
          // the users of a removed asset behind its instances (D40.4, D104.1).
          found.push(
            ...validateSemantics(instantiated, { instanceValues: false }).filter(
              (error) =>
                heldPath(error.path, '') !== error.path &&
                !ASSET_REFERENCE_CODES.includes(error.code),
            ),
          );
        }
        verdict = {
          problems: found.map((error) => ({
            code: 'instance-input-invalid',
            path: inputsPath,
            message: `Definition "${definition.id}" instantiated with these values is no valid definition: ${error.message} (at ${heldPath(error.path, '')}).`,
          })),
          copiedIds: made.copiedIds,
        };
      }
      verdicts.set(key, verdict);
    }
    errors.push(...verdict.problems);
    copiedIds += verdict.copiedIds;
  };
  const visit = (nodes: readonly { readonly type: string }[], nodesPath: string): void => {
    nodes.forEach((node, index) => {
      if (isInstance(node)) checkInstance(node, pointer(nodesPath, index));
    });
  };
  composition.scenes.forEach((scene, index) => {
    visit(scene.nodes, pointer(pointer(pointer('', 'scenes'), index), 'nodes'));
  });
  composition.definitions.forEach((definition, index) => {
    visit(definition.nodes, pointer(pointer(pointer('', 'definitions'), index), 'nodes'));
  });
  if (copiedIds > MAX_REPEAT_IDS) {
    errors.push({
      code: 'instance-input-invalid',
      path: '/definitions',
      message: `The copies of the repeats of every instance would hold ${String(copiedIds)} IDs, more than ${String(MAX_REPEAT_IDS)} (D59.4, D77).`,
    });
  }
  return errors;
}

/** The codes of an asset reference, judged where the reference is written (D104.1). */
const ASSET_REFERENCE_CODES: readonly string[] = Object.freeze([
  'unresolved-asset-reference',
  'asset-type-mismatch',
]);

/** The errors of the values of one instance against the inputs of its definition (D77). */
function instanceValueErrors(
  inputs: readonly InstanceInput[],
  definition: Definition,
  path: string,
  assets: readonly Asset[],
): ValidationError[] {
  const errors: ValidationError[] = [];
  const invalid = (at: string, message: string): ValidationError => ({
    code: 'instance-input-invalid',
    path: at,
    message,
  });
  const byId = new Map(definition.template.inputs.map((input) => [input.id, input]));
  inputs.forEach((given, index) => {
    const at = pointer(path, index);
    const before = inputs[index - 1];
    // UTF-16 code units, as Array.prototype.sort orders strings: no locale (D77).
    if (before !== undefined && !(before.inputId < given.inputId)) {
      errors.push(
        invalid(
          pointer(at, 'inputId'),
          'The values are sorted by inputId, each input at most once.',
        ),
      );
    }
    const input = byId.get(given.inputId);
    if (input === undefined) {
      errors.push({
        code: 'unresolved-input-reference',
        path: pointer(at, 'inputId'),
        message: `Definition "${definition.id}" has no input "${given.inputId}".`,
      });
      return;
    }
    if (input.type !== given.type) {
      errors.push(
        invalid(
          pointer(at, 'type'),
          `Input "${input.id}" is of type ${input.type}, not ${given.type}.`,
        ),
      );
      return;
    }
    if (input.type === 'list' && given.type === 'list') {
      const valuePath = pointer(at, 'value');
      if (given.value.length < input.minItems || given.value.length > input.maxItems) {
        errors.push(
          invalid(
            valuePath,
            `Expected ${String(input.minItems)} to ${String(input.maxItems)} items, got ${String(given.value.length)}.`,
          ),
        );
      }
      errors.push(...itemErrors(input, given.value, valuePath, invalid));
      return;
    }
    if (input.type === 'list') return;
    const problem = valueProblem(input, given.value);
    if (problem !== null) errors.push(invalid(pointer(at, 'value'), problem));
    // An asset value names an asset of the document of the input's type (D104.1), and the
    // asset counts as used: RemoveAsset finds the instance by this error (D40.4).
    if (input.type === 'asset' && given.type === 'asset') {
      const asset = assets.find(({ id }) => id === given.value);
      const valuePath = pointer(at, 'value');
      if (asset === undefined) {
        errors.push({
          code: 'unresolved-asset-reference',
          path: valuePath,
          message: `No asset has the ID "${given.value}".`,
        });
      } else if (asset.type !== input.assetType) {
        errors.push({
          code: 'asset-type-mismatch',
          path: valuePath,
          message: `Asset "${asset.id}" is of type ${asset.type}, expected ${input.assetType}.`,
        });
      }
    }
  });
  return errors;
}

/** Whether a node is an instance of 0.21 (D76). */
function isInstance(node: { readonly type: string }): node is InstanceNode {
  return node.type === 'instance';
}

/** The errors of one input: its constraints, then its default against them (D58.1). */
function inputErrors(input: TemplateInput, path: string): ValidationError[] {
  const invalid = (at: string, message: string): ValidationError => ({
    code: 'template-input-invalid',
    path: at,
    message,
  });
  if (input.type !== 'list') {
    const contradiction = constraintProblem(input);
    if (contradiction !== null)
      return [invalid(pointer(path, contradiction.key), contradiction.message)];
    const problem = valueProblem(input, input.default);
    return problem === null ? [] : [invalid(pointer(path, 'default'), `The default: ${problem}`)];
  }
  const errors: ValidationError[] = [];
  if (input.minItems > input.maxItems) {
    errors.push(invalid(pointer(path, 'maxItems'), 'maxItems must not be less than minItems.'));
  }
  const keys = new Set<string>();
  input.fields.forEach((field, index) => {
    const fieldPath = pointer(pointer(path, 'fields'), index);
    if (keys.has(field.key)) {
      errors.push(
        invalid(
          pointer(fieldPath, 'key'),
          `The key "${field.key}" is already a field of this list.`,
        ),
      );
    }
    keys.add(field.key);
    const contradiction = constraintProblem(field);
    if (contradiction !== null) {
      errors.push(invalid(pointer(fieldPath, contradiction.key), contradiction.message));
    }
  });
  if (errors.length > 0) return errors;
  const defaultPath = pointer(path, 'default');
  if (input.default.length < input.minItems || input.default.length > input.maxItems) {
    errors.push(
      invalid(
        defaultPath,
        `The default has ${String(input.default.length)} items, expected ${String(input.minItems)} to ${String(input.maxItems)}.`,
      ),
    );
  }
  errors.push(...itemErrors(input, input.default, defaultPath, invalid));
  return errors;
}

/**
 * The errors of the items of a list as the document stores them (D58.1): each
 * item a value for each field, in the order of the fields, with its key and
 * type, and a value of the field's type and constraints.
 */
function itemErrors(
  input: Extract<TemplateInput, { type: 'list' }>,
  items: readonly (readonly TemplateFieldValue[])[],
  path: string,
  invalid: (at: string, message: string) => ValidationError,
): ValidationError[] {
  const errors: ValidationError[] = [];
  items.forEach((item, itemIndex) => {
    const itemPath = pointer(path, itemIndex);
    if (item.length !== input.fields.length) {
      errors.push(
        invalid(
          itemPath,
          `An item holds one value for each of the ${String(input.fields.length)} fields, in their order.`,
        ),
      );
      return;
    }
    item.forEach((entry, entryIndex) => {
      const field = input.fields[entryIndex];
      const entryPath = pointer(itemPath, entryIndex);
      if (field === undefined) return;
      if (entry.key !== field.key || entry.type !== field.type) {
        errors.push(
          invalid(
            entryPath,
            `Expected the value of the ${field.type} field "${field.key}", the field at this place.`,
          ),
        );
        return;
      }
      const problem = valueProblem(field, entry.value);
      if (problem !== null) errors.push(invalid(pointer(entryPath, 'value'), problem));
    });
  });
  return errors;
}

/** The node types whose property a binding may write, and the input type it takes (D58.2). */
const BOUND_PROPERTIES = {
  text: { nodeTypes: ['text'], inputType: 'text' },
  color: { nodeTypes: ['text', 'background'], inputType: 'color' },
} as const;

/** The fields of a list whose items are timed words (D57, D77). */
const WORD_FIELDS: readonly (readonly [string, 'text' | 'number'])[] = [
  ['text', 'text'],
  ['startUs', 'number'],
  ['durationUs', 'number'],
];

/** The field types an item binding of a property takes (D59.3), as `BOUND_PROPERTIES`. */
const ITEM_FIELD_TYPES = { text: 'text', color: 'color' } as const;

/** What `checkTemplate` lends the rule of one asset-id binding. */
interface BindingContext {
  readonly inputOf: (inputId: string) => TemplateInput | undefined;
  readonly claim: (target: string) => boolean;
  readonly push: (code: ValidationError['code'], at: string, message: string) => void;
  readonly nodes: ReadonlyMap<string, Located['node']>;
  readonly clips: ReadonlyMap<string, { readonly assetId: string }>;
}

/**
 * The rule of the binding asset-id (D104.1): an asset input written into one
 * asset reference of the definition, the slot `asset` of an image node (an
 * image or an svg), of a video node (a video), or of an audio clip (a sound),
 * or the slot `alpha` of a video node with an alpha video (a video); each slot
 * bound once, and holding the input's default.
 */
function checkAssetIdBinding(
  binding: Extract<TemplateBinding, { kind: 'asset-id' }>,
  path: string,
  element: boolean,
  { inputOf, claim, push, nodes, clips }: BindingContext,
): void {
  const input = inputOf(binding.inputId);
  if (!element) {
    push('binding-type-mismatch', path, 'Only an element binds an asset by its ID (D104.1).');
    return;
  }
  const node = nodes.get(binding.targetId);
  const clip = clips.get(binding.targetId);
  if (node === undefined && clip === undefined) {
    push(
      'unresolved-target-reference',
      pointer(path, 'targetId'),
      `No node or audio clip has the ID "${binding.targetId}".`,
    );
  }
  if (input === undefined || (node === undefined && clip === undefined)) return;
  if (input.type !== 'asset') {
    push(
      'binding-type-mismatch',
      pointer(path, 'inputId'),
      `The binding asset-id reads an asset input, and "${input.id}" is of type ${input.type}.`,
    );
    return;
  }
  /** The asset types the slot takes and the ID it holds, or `null` when the target has no such slot. */
  const slot = ((): { types: readonly string[]; holds: string } | null => {
    if (clip !== undefined)
      return binding.slot === 'asset' ? { types: ['audio'], holds: clip.assetId } : null;
    if (node?.type === 'image' && binding.slot === 'asset') {
      return { types: ['image', 'svg'], holds: node.assetId };
    }
    if (node?.type !== 'video') return null;
    if (binding.slot === 'asset') return { types: ['video'], holds: node.assetId };
    return 'alpha' in node && node.alpha.kind === 'video'
      ? { types: ['video'], holds: node.alpha.assetId }
      : null;
  })();
  if (slot === null) {
    push(
      'binding-type-mismatch',
      pointer(path, 'slot'),
      `"${binding.targetId}" has no asset reference in the slot ${binding.slot}.`,
    );
    return;
  }
  if (!slot.types.includes(input.assetType)) {
    push(
      'binding-type-mismatch',
      pointer(path, 'inputId'),
      `The slot ${binding.slot} of "${binding.targetId}" takes an asset of type ${slot.types.join(' or ')}, and "${input.id}" names one of type ${input.assetType}.`,
    );
    return;
  }
  if (!claim(`slot:${binding.targetId}/${binding.slot}`)) return;
  if (slot.holds !== input.default) {
    push(
      'binding-value-mismatch',
      path,
      `The slot ${binding.slot} of "${binding.targetId}" must hold the default of input "${input.id}".`,
    );
  }
}

/** The input types each test of a condition reads (D59.1). */
const TESTED_TYPES: Readonly<Record<TemplateCondition['test'], readonly string[]>> = {
  empty: ['text', 'list'],
  'not-empty': ['text', 'list'],
  true: ['boolean'],
  false: ['boolean'],
  'equal-text': ['text'],
  'equal-number': ['number'],
};

/**
 * The rules of the template section (D58, D59): every input's constraints and
 * default; every binding's target and input, which exist and agree in type;
 * one binding per target; a bound property or asset that holds its input's
 * default; placeholders that parse and name a text or number input, or a text
 * or number field of a list that repeats them; item bindings inside a repeat
 * over their list; conditions and repeats whose targets and inputs exist and
 * fit; no repeat inside another, none of a side of a clip transition; and no
 * ID of the form of a copy of a repeated ID.
 */
function checkTemplate(
  composition:
    | Composition
    | CompositionV012
    | CompositionV015
    | CompositionV016
    | CompositionV017
    | CompositionV018
    | CompositionV019
    | CompositionV020
    | CompositionV021
    | CompositionV022
    | CompositionV023
    | CompositionV024
    | CompositionV025
    | CompositionV026
    | CompositionV027
    | CompositionV028
    | CompositionV029
    | CompositionV030
    | CompositionV031
    | CompositionV032
    | CompositionV033
    | CompositionV034
    | CompositionV035
    | CompositionV036
    | CompositionV037
    | CompositionV038
    | CompositionV039
    | CompositionV014
    | CompositionV013
    | CompositionV011
    | CompositionV010
    | CompositionV09
    | CompositionV08,
  element = false,
  media = true,
): ValidationError[] {
  const errors: ValidationError[] = [];
  const { inputs, bindings } = composition.template;
  // The lists of 0.9 (D59); a template of 0.8 has neither.
  const flow = 'repeats' in composition.template;
  const conditions: readonly TemplateCondition[] = flow ? composition.template.conditions : [];
  const repeats: readonly TemplateRepeat[] = flow ? composition.template.repeats : [];
  const structure = templateStructure(composition);
  const inputById = new Map<string, TemplateInput>();
  const assets = new Map(composition.assets.map((asset) => [asset.id, asset]));
  inputs.forEach((input, index) => {
    if (!inputById.has(input.id)) inputById.set(input.id, input);
    const inputPath = pointer(pointer('/template', 'inputs'), index);
    // An asset or a time input, and a time field, are an element's (D104.1, D104.2).
    const elementOnly =
      input.type === 'asset' ||
      input.type === 'time' ||
      (input.type === 'list' && input.fields.some((field) => field.type === 'time'));
    if (elementOnly && !element) {
      errors.push({
        code: 'template-input-invalid',
        path: inputPath,
        message: `Input "${input.id}" holds an asset by its ID or a time; only an element has such inputs, and a document's template replaces an asset's bytes instead (D104.1, D104.2).`,
      });
      return;
    }
    errors.push(...inputErrors(input, inputPath));
    // The default of an asset input names an asset of the document of its type (D104.1).
    if (input.type === 'asset') {
      const asset = assets.get(input.default);
      const at = pointer(inputPath, 'default');
      if (asset === undefined) {
        errors.push({
          code: 'unresolved-asset-reference',
          path: at,
          message: `No asset has the ID "${input.default}".`,
        });
      } else if (asset.type !== input.assetType) {
        errors.push({
          code: 'asset-type-mismatch',
          path: at,
          message: `Asset "${asset.id}" is of type ${asset.type}, expected ${input.assetType}.`,
        });
      }
    }
  });
  const nodes = new Map<string, Located['node']>();
  /** The audio clips of the scenes, of a definition's holder its clips (D104.1). */
  const clips = new Map<string, { readonly assetId: string }>();
  for (const scene of composition.scenes) {
    for (const node of scene.nodes) {
      nodes.set(node.id, node);
      if (node.type === 'group') for (const child of node.children) nodes.set(child.id, child);
    }
    if ('clips' in scene) for (const clip of scene.clips) clips.set(clip.id, clip);
  }
  const targets = new Set<string>();
  /** The field `key` of the list input `inputId`, or why there is none (D59). */
  const fieldOf = (
    input: TemplateInput,
    key: string,
  ): Extract<TemplateInput, { type: 'list' }>['fields'][number] | undefined =>
    input.type === 'list' ? input.fields.find((field) => field.key === key) : undefined;
  bindings.forEach((binding, index) => {
    const path = pointer(pointer('/template', 'bindings'), index);
    const push = (code: ValidationError['code'], at: string, message: string): void => {
      errors.push({ code, path: at, message });
    };
    const inputOf = (inputId: string): TemplateInput | undefined => {
      const input = inputById.get(inputId);
      if (input === undefined) {
        push(
          'unresolved-input-reference',
          pointer(path, 'inputId'),
          `No input has the ID "${inputId}".`,
        );
      }
      return input;
    };
    const claim = (target: string): boolean => {
      if (targets.has(target)) {
        push('duplicate-binding-target', path, 'Another binding writes the same target.');
        return false;
      }
      targets.add(target);
      return true;
    };
    /** The field of an item binding, after its input is known to be a list (D59.3). */
    const itemFieldOf = (
      input: TemplateInput,
      key: string,
    ): Extract<TemplateInput, { type: 'list' }>['fields'][number] | undefined => {
      if (input.type !== 'list') {
        push(
          'binding-type-mismatch',
          pointer(path, 'inputId'),
          `An item binding reads a list input, and "${input.id}" is of type ${input.type}.`,
        );
        return undefined;
      }
      const field = fieldOf(input, key);
      if (field === undefined) {
        push(
          'unresolved-field-reference',
          pointer(path, 'key'),
          `The items of "${input.id}" have no field "${key}".`,
        );
      }
      return field;
    };
    if (binding.kind === 'asset' || binding.kind === 'item-asset') {
      const asset = assets.get(binding.assetId);
      if (asset === undefined) {
        push(
          'unresolved-asset-reference',
          pointer(path, 'assetId'),
          `No asset has the ID "${binding.assetId}".`,
        );
      }
      const input = inputOf(binding.inputId);
      if (asset === undefined || input === undefined) return;
      if (binding.kind === 'item-asset') {
        const field = itemFieldOf(input, binding.key);
        if (field === undefined) return;
        if (field.type !== asset.type) {
          push(
            'binding-type-mismatch',
            pointer(path, 'key'),
            `Asset "${asset.id}" is of type ${asset.type} and takes a field of its type, not ${field.type}.`,
          );
          return;
        }
        if (!claim(`asset:${asset.id}`)) return;
        // Every user of the asset lies in the target of one repeat over the list (D59.3).
        const users = structure.assetUsers.get(asset.id) ?? [];
        const holders = new Set(
          users.map((user) => (user === null ? null : structure.repeatHolding(user))),
        );
        const [holder] = [...holders];
        if (
          holders.size !== 1 ||
          holder === null ||
          holder === undefined ||
          holder.inputId !== input.id
        ) {
          push(
            'item-outside-repeat',
            path,
            `Asset "${asset.id}" must be used, and only inside the target of one repeat over "${input.id}".`,
          );
        }
        return;
      }
      if (input.type !== asset.type) {
        push(
          'binding-type-mismatch',
          pointer(path, 'inputId'),
          `Asset "${asset.id}" is of type ${asset.type} and takes an input of its type, not ${input.type}.`,
        );
        return;
      }
      if (!claim(`asset:${asset.id}`)) return;
      if (asset.contentHash !== input.default) {
        push(
          'binding-value-mismatch',
          path,
          `Asset "${asset.id}" must hold the default of input "${input.id}".`,
        );
      }
      return;
    }
    if (binding.kind === 'asset-id') {
      checkAssetIdBinding(binding, path, element, { inputOf, claim, push, nodes, clips });
      return;
    }
    const node = nodes.get(binding.nodeId);
    if (node === undefined) {
      push(
        'unresolved-node-reference',
        pointer(path, 'nodeId'),
        `No node has the ID "${binding.nodeId}".`,
      );
    }
    if (binding.kind === 'cue') {
      const input = inputOf(binding.inputId);
      if (!element) {
        push(
          'binding-type-mismatch',
          path,
          'Only an element moves a node to a time input (D104.2).',
        );
        return;
      }
      if (node === undefined || input === undefined) return;
      if (input.type !== 'time') {
        push(
          'binding-type-mismatch',
          pointer(path, 'inputId'),
          `A cue reads a time input, and "${input.id}" is of type ${input.type}.`,
        );
        return;
      }
      // The words of captions are bound by words, not moved by a cue (D77.4, D104.2).
      if (node.type === 'captions') {
        push(
          'binding-type-mismatch',
          pointer(path, 'nodeId'),
          `A captions node is no target of a cue; its words take a list by the binding words.`,
        );
        return;
      }
      if (!claim(`node:${node.id}/cue`)) return;
      if (node.startUs !== input.default) {
        push(
          'binding-value-mismatch',
          path,
          `The startUs of "${node.id}" must hold the default of input "${input.id}".`,
        );
      }
      return;
    }
    // A text with a number shows no text, so nothing may write one (D91.2).
    if (
      node?.type === 'text' &&
      'number' in node &&
      node.number.kind === 'number' &&
      (binding.kind === 'placeholders' ||
        ((binding.kind === 'property' || binding.kind === 'item-property') &&
          binding.property === 'text'))
    ) {
      push(
        'invalid-number',
        pointer(path, 'nodeId'),
        `The text "${node.id}" shows a number, and a binding may not write its text (D91.2).`,
      );
      return;
    }
    if (binding.kind === 'words') {
      const input = inputOf(binding.inputId);
      if (node === undefined || input === undefined) return;
      if (node.type !== 'captions') {
        push('binding-type-mismatch', pointer(path, 'nodeId'), `A ${node.type} node has no words.`);
        return;
      }
      if (input.type !== 'list') {
        push(
          'binding-type-mismatch',
          pointer(path, 'inputId'),
          `Words are read from a list input, and "${input.id}" is of type ${input.type}.`,
        );
        return;
      }
      // Exactly the fields of a timed word, in any order, and the page start of 0.37 if the
      // list has it (D57, D77, D102).
      const missing = WORD_FIELDS.filter(([key, type]) => fieldOf(input, key)?.type !== type);
      const paged = fieldOf(input, 'pageStart')?.type === 'boolean';
      if (missing.length > 0 || input.fields.length !== WORD_FIELDS.length + (paged ? 1 : 0)) {
        push(
          'binding-type-mismatch',
          pointer(path, 'inputId'),
          `Words are read from a list whose fields are exactly text (a text), startUs, and durationUs (numbers), and pageStart (a boolean) if it has a fourth; "${input.id}" has other fields.`,
        );
        return;
      }
      if (!claim(`node:${node.id}/words`)) return;
      const value = (entries: readonly TemplateFieldValue[], key: string): unknown =>
        entries.find((entry) => entry.key === key)?.value;
      const expected = input.default.map((entries) => ({
        text: value(entries, 'text'),
        startUs: value(entries, 'startUs'),
        durationUs: value(entries, 'durationUs'),
        pageStart: paged ? value(entries, 'pageStart') : false,
      }));
      // A word of 0.36 or earlier has no page start, which false states (D102).
      const stored = node.words.map((word) => ({
        text: word.text,
        startUs: word.startUs,
        durationUs: word.durationUs,
        pageStart: 'pageStart' in word ? word.pageStart : false,
      }));
      if (JSON.stringify(stored) !== JSON.stringify(expected)) {
        push(
          'binding-value-mismatch',
          path,
          `The words of "${node.id}" must be the default items of input "${input.id}".`,
        );
      }
      return;
    }
    if (binding.kind === 'placeholders') {
      if (node === undefined) return;
      if (node.type !== 'text') {
        push(
          'binding-type-mismatch',
          pointer(path, 'nodeId'),
          `A ${node.type} node has no text to fill.`,
        );
        return;
      }
      if (!claim(`node:${node.id}/text`)) return;
      const parts = patternParts(node.text);
      // A field of an item is a placeholder of 0.9 (D59.3); 0.8 knew {{inputId}} only.
      if (
        parts === null ||
        (!flow && parts.some((part) => typeof part !== 'string' && part.key !== null))
      ) {
        push(
          'invalid-placeholder',
          path,
          `The text of "${node.id}" has a {{ that does not begin a placeholder {{inputId}} or {{inputId.key}}.`,
        );
        return;
      }
      for (const part of parts) {
        if (typeof part === 'string') continue;
        const input = inputById.get(part.inputId);
        if (input === undefined) {
          push('unresolved-input-reference', path, `No input has the ID "${part.inputId}".`);
          continue;
        }
        if (part.key === null) {
          if (input.type !== 'text' && input.type !== 'number') {
            push(
              'binding-type-mismatch',
              path,
              `A placeholder takes a text or number input, and "${input.id}" is of type ${input.type}.`,
            );
          }
          continue;
        }
        if (input.type !== 'list') {
          push(
            'binding-type-mismatch',
            path,
            `A placeholder {{${input.id}.${part.key}}} reads a list input, and "${input.id}" is of type ${input.type}.`,
          );
          continue;
        }
        const field = fieldOf(input, part.key);
        if (field === undefined) {
          push(
            'unresolved-field-reference',
            path,
            `The items of "${input.id}" have no field "${part.key}".`,
          );
        } else if (field.type !== 'text' && field.type !== 'number') {
          push(
            'binding-type-mismatch',
            path,
            `A placeholder takes a text or number field, and "${part.key}" of "${input.id}" is of type ${field.type}.`,
          );
        } else if (structure.repeatHolding(node.id)?.inputId !== input.id) {
          push(
            'item-outside-repeat',
            path,
            `The text of "${node.id}" reads an item of "${input.id}" outside every repeat over it.`,
          );
        }
      }
      return;
    }
    if (binding.kind === 'parameter') {
      const input = inputOf(binding.inputId);
      if (node === undefined || input === undefined) return;
      if (node.type !== 'custom-html' || !('parameters' in node)) {
        push(
          'binding-type-mismatch',
          pointer(path, 'nodeId'),
          `A ${node.type} node has no parameters.`,
        );
        return;
      }
      const parameter = node.parameters.find((item) => item.key === binding.key);
      if (parameter === undefined) {
        push(
          'unresolved-parameter-reference',
          pointer(path, 'key'),
          `The Custom HTML element "${node.id}" has no parameter "${binding.key}".`,
        );
        return;
      }
      // An element of 0.40 binds a time input into a number parameter, as a time of the
      // element (D104.5).
      const timed = element && media && input.type === 'time' && parameter.type === 'number';
      if (input.type !== parameter.type && !timed) {
        push(
          'binding-type-mismatch',
          pointer(path, 'inputId'),
          `The parameter "${parameter.key}" is of type ${parameter.type} and takes an input of its type${parameter.type === 'number' ? ' or a time input of an element' : ''}, not ${input.type}.`,
        );
        return;
      }
      // An asset parameter takes an asset input of an image, SVG, or data asset (D104.5).
      if (input.type === 'asset' && !['image', 'svg', 'data'].includes(input.assetType)) {
        push(
          'binding-type-mismatch',
          pointer(path, 'inputId'),
          `The asset parameter "${parameter.key}" takes an image, SVG, or data asset, and "${input.id}" is an input of ${input.assetType} assets.`,
        );
        return;
      }
      // A list parameter takes a list input of text, number, boolean, and colour fields (D94.4),
      // and in an element of 0.40 time fields too, each a number in the element's time (D104.5).
      const fieldTypes = [
        'text',
        'number',
        'boolean',
        'color',
        ...(element && media ? ['time'] : []),
      ];
      if (input.type === 'list' && input.fields.some((field) => !fieldTypes.includes(field.type))) {
        push(
          'binding-type-mismatch',
          pointer(path, 'inputId'),
          `The list parameter "${parameter.key}" takes text, number, boolean, and colour fields${element && media ? ', and time fields' : ''}, and "${input.id}" has a field of another type.`,
        );
        return;
      }
      if (!claim(`node:${node.id}/parameters/${parameter.key}`)) return;
      const startUs = 'startUs' in node ? node.startUs : 0;
      const holds =
        parameter.type === 'list'
          ? JSON.stringify(parameter.value) ===
            JSON.stringify(
              input.type === 'list' ? elementTimeItems(input.default, startUs) : input.default,
            )
          : timed
            ? parameter.value === elementTimeUs(input.default, startUs)
            : parameter.value === input.default;
      if (!holds) {
        push(
          'binding-value-mismatch',
          path,
          `The parameter "${parameter.key}" of "${node.id}" must hold the default of input "${input.id}".`,
        );
      }
      return;
    }
    const input = inputOf(binding.inputId);
    if (node === undefined || input === undefined) return;
    const rule = BOUND_PROPERTIES[binding.property];
    if (!(rule.nodeTypes as readonly string[]).includes(node.type)) {
      push(
        'binding-type-mismatch',
        pointer(path, 'property'),
        `A ${node.type} node has no bindable ${binding.property}.`,
      );
      return;
    }
    // An animation of 0.13 replaces the colour at every instant (D68), so a bound
    // colour would never be seen.
    // A colour track of a text animation of 0.14 replaces it for every fragment, and
    // every glyph lies in a fragment (D69).
    const animated: readonly { readonly property: string }[] = [
      ...('animations' in node ? node.animations : []),
      ...('textAnimations' in node ? node.textAnimations.flatMap((item) => item.tracks) : []),
    ];
    if (animated.some((animation) => animation.property === binding.property)) {
      push(
        'bound-property-animated',
        pointer(path, 'property'),
        `The ${binding.property} of "${node.id}" is animated, and an animation replaces it at every instant.`,
      );
      return;
    }
    if (binding.kind === 'item-property') {
      const field = itemFieldOf(input, binding.key);
      if (field === undefined) return;
      if (field.type !== ITEM_FIELD_TYPES[binding.property]) {
        push(
          'binding-type-mismatch',
          pointer(path, 'key'),
          `The ${binding.property} takes a ${rule.inputType} field, and "${field.key}" is of type ${field.type}.`,
        );
        return;
      }
      if (!claim(`node:${node.id}/${binding.property}`)) return;
      if (structure.repeatHolding(node.id)?.inputId !== input.id) {
        push(
          'item-outside-repeat',
          path,
          `Node "${node.id}" lies outside every repeat over "${input.id}".`,
        );
      }
      return;
    }
    if (input.type !== rule.inputType) {
      push(
        'binding-type-mismatch',
        pointer(path, 'inputId'),
        `The ${binding.property} takes a ${rule.inputType} input, and "${input.id}" is of type ${input.type}.`,
      );
      return;
    }
    if (!claim(`node:${node.id}/${binding.property}`)) return;
    const stored: unknown = (node as unknown as Readonly<Record<string, unknown>>)[
      binding.property
    ];
    if (stored !== input.default) {
      push(
        'binding-value-mismatch',
        path,
        `The ${binding.property} of "${node.id}" must hold the default of input "${input.id}".`,
      );
    }
  });

  conditions.forEach((condition, index) => {
    const path = pointer(pointer('/template', 'conditions'), index);
    if (!structure.elements.has(condition.targetId)) {
      errors.push({
        code: 'unresolved-target-reference',
        path: pointer(path, 'targetId'),
        message: `No scene and no node has the ID "${condition.targetId}".`,
      });
    }
    const input = inputById.get(condition.inputId);
    if (input === undefined) {
      errors.push({
        code: 'unresolved-input-reference',
        path: pointer(path, 'inputId'),
        message: `No input has the ID "${condition.inputId}".`,
      });
    } else if (!TESTED_TYPES[condition.test].includes(input.type)) {
      errors.push({
        code: 'condition-type-mismatch',
        path: pointer(path, 'test'),
        message: `The test ${condition.test} reads a ${TESTED_TYPES[condition.test].join(' or ')} input, and "${input.id}" is of type ${input.type}.`,
      });
    }
  });

  const clipSides = new Set<string>();
  for (const scene of composition.scenes) {
    for (const transition of scene.transitions) {
      clipSides.add(transition.fromNodeId);
      clipSides.add(transition.toNodeId);
    }
  }
  // The nodes of 0.20 that matte a sibling (D75), whose copies no sibling would name.
  const mattes = new Set<string>();
  for (const node of nodes.values()) {
    if ('matte' in node && node.matte.kind === 'node') mattes.add(node.matte.nodeId);
  }
  const repeated = new Set<string>();
  repeats.forEach((repeat, index) => {
    const path = pointer(pointer('/template', 'repeats'), index);
    const element = structure.elements.get(repeat.targetId);
    if (element === undefined) {
      errors.push({
        code: 'unresolved-target-reference',
        path: pointer(path, 'targetId'),
        message: `No scene and no node has the ID "${repeat.targetId}".`,
      });
    }
    const input = inputById.get(repeat.inputId);
    if (input === undefined) {
      errors.push({
        code: 'unresolved-input-reference',
        path: pointer(path, 'inputId'),
        message: `No input has the ID "${repeat.inputId}".`,
      });
    } else if (input.type !== 'list') {
      errors.push({
        code: 'repeat-type-mismatch',
        path: pointer(path, 'inputId'),
        message: `A repeat reads a list input, and "${input.id}" is of type ${input.type}.`,
      });
    } else if (repeat.duration === 'field') {
      const field = fieldOf(input, repeat.key);
      if (field === undefined) {
        errors.push({
          code: 'unresolved-field-reference',
          path: pointer(path, 'key'),
          message: `The items of "${input.id}" have no field "${repeat.key}".`,
        });
      } else if (field.type !== 'number') {
        errors.push({
          code: 'repeat-type-mismatch',
          path: pointer(path, 'key'),
          message: `A duration is read from a number field, and "${field.key}" is of type ${field.type}.`,
        });
      }
    }
    if (element === undefined) return;
    const outer = structure.chain(repeat.targetId).slice(1);
    if (repeated.has(repeat.targetId) || outer.some((id) => structure.repeatOf.has(id))) {
      errors.push({
        code: 'nested-repeat',
        path: pointer(path, 'targetId'),
        message: `"${repeat.targetId}" is repeated already, or lies inside a repeated scene or group.`,
      });
    }
    repeated.add(repeat.targetId);
    if (element.kind === 'node' && clipSides.has(repeat.targetId)) {
      errors.push({
        code: 'repeat-in-transition',
        path: pointer(path, 'targetId'),
        message: `Node "${repeat.targetId}" is a side of a clip transition, whose overlap its copies cannot keep.`,
      });
    }
    if (element.kind === 'node' && mattes.has(repeat.targetId)) {
      errors.push({
        code: 'repeat-of-matte',
        path: pointer(path, 'targetId'),
        message: `Node "${repeat.targetId}" is the matte of a sibling, which its copies would not be.`,
      });
    }
  });

  // No ID has the form of a copy of an ID that a repeat copies (D59.2).
  if (repeats.length > 0) {
    const copied = new Set<string>();
    for (const repeat of repeats) {
      collectIds(subtreeOf(composition, repeat.targetId), copied);
    }
    for (const binding of bindings) {
      if (binding.kind === 'item-asset') copied.add(binding.assetId);
    }
    const all: { id: string; path: string }[] = [];
    collectIdPaths(composition, '', all);
    for (const { id, path } of all) {
      const from = copiedFrom(id);
      if (from !== null && copied.has(from)) {
        errors.push({
          code: 'repeat-id-reserved',
          path,
          message: `"${id}" has the form of the ID of a copy of "${from}", which a repeat copies.`,
        });
      }
    }
  }
  return errors;
}

/** The scene or node with that ID, or `undefined`. */
function subtreeOf(
  composition:
    | Composition
    | CompositionV012
    | CompositionV015
    | CompositionV016
    | CompositionV017
    | CompositionV018
    | CompositionV019
    | CompositionV020
    | CompositionV021
    | CompositionV022
    | CompositionV023
    | CompositionV024
    | CompositionV025
    | CompositionV026
    | CompositionV027
    | CompositionV028
    | CompositionV029
    | CompositionV030
    | CompositionV031
    | CompositionV032
    | CompositionV033
    | CompositionV034
    | CompositionV035
    | CompositionV036
    | CompositionV037
    | CompositionV038
    | CompositionV039
    | CompositionV014
    | CompositionV013
    | CompositionV011
    | CompositionV010
    | CompositionV09
    | CompositionV08,
  id: string,
): unknown {
  for (const scene of composition.scenes) {
    if (scene.id === id) return scene;
    for (const node of scene.nodes) {
      if (node.id === id) return node;
      if (node.type === 'group') {
        const child = node.children.find((member) => member.id === id);
        if (child !== undefined) return child;
      }
    }
  }
  return undefined;
}

/** Every `id` of a value, at any depth. */
function collectIds(value: unknown, into: Set<string>): void {
  if (Array.isArray(value)) {
    for (const item of value as readonly unknown[]) collectIds(item, into);
  } else if (typeof value === 'object' && value !== null) {
    for (const [name, child] of Object.entries(value)) {
      if (name === 'id' && typeof child === 'string') into.add(child);
      else collectIds(child, into);
    }
  }
}

/** Every `id` of a value with its path, in sorted key order like `checkUniqueIds`. */
function collectIdPaths(value: unknown, path: string, into: { id: string; path: string }[]): void {
  if (Array.isArray(value)) {
    (value as readonly unknown[]).forEach((item, index) => {
      collectIdPaths(item, pointer(path, index), into);
    });
  } else if (typeof value === 'object' && value !== null) {
    for (const [name, child] of Object.entries(value).sort(([a], [b]) => (a < b ? -1 : 1))) {
      if (name === 'id' && typeof child === 'string')
        into.push({ id: child, path: pointer(path, name) });
      else collectIdPaths(child, pointer(path, name), into);
    }
  }
}

/** A node of a scene with where it lives: its parent's ID, or `null` for the scene itself. */
interface Located {
  readonly node:
    | SceneNode
    | Extract<SceneNode, { type: 'group' }>['children'][number]
    | SceneNodeV09
    | Extract<SceneNodeV09, { type: 'group' }>['children'][number]
    | SceneNodeV012
    | Extract<SceneNodeV012, { type: 'group' }>['children'][number]
    | SceneNodeV013
    | Extract<SceneNodeV013, { type: 'group' }>['children'][number]
    | SceneNodeV014
    | Extract<SceneNodeV014, { type: 'group' }>['children'][number]
    | SceneNodeV015
    | Extract<SceneNodeV015, { type: 'group' }>['children'][number]
    | SceneNodeV016
    | Extract<SceneNodeV016, { type: 'group' }>['children'][number]
    | SceneNodeV017
    | Extract<SceneNodeV017, { type: 'group' }>['children'][number]
    | SceneNodeV018
    | Extract<SceneNodeV018, { type: 'group' }>['children'][number]
    | SceneNodeV019
    | Extract<SceneNodeV019, { type: 'group' }>['children'][number]
    | SceneNodeV020
    | Extract<SceneNodeV020, { type: 'group' }>['children'][number]
    | SceneNodeV021
    | Extract<SceneNodeV021, { type: 'group' }>['children'][number]
    | SceneNodeV022
    | Extract<SceneNodeV022, { type: 'group' }>['children'][number]
    | SceneNodeV023
    | Extract<SceneNodeV023, { type: 'group' }>['children'][number]
    | SceneNodeV024
    | Extract<SceneNodeV024, { type: 'group' }>['children'][number]
    | SceneNodeV025
    | Extract<SceneNodeV025, { type: 'group' }>['children'][number]
    | SceneNodeV026
    | Extract<SceneNodeV026, { type: 'group' }>['children'][number]
    | SceneNodeV027
    | Extract<SceneNodeV027, { type: 'group' }>['children'][number]
    | SceneNodeV028
    | Extract<SceneNodeV028, { type: 'group' }>['children'][number]
    | SceneNodeV029
    | Extract<SceneNodeV029, { type: 'group' }>['children'][number]
    | SceneNodeV030
    | Extract<SceneNodeV030, { type: 'group' }>['children'][number]
    | SceneNodeV031
    | Extract<SceneNodeV031, { type: 'group' }>['children'][number]
    | SceneNodeV032
    | Extract<SceneNodeV032, { type: 'group' }>['children'][number]
    | SceneNodeV033
    | Extract<SceneNodeV033, { type: 'group' }>['children'][number]
    | SceneNodeV034
    | Extract<SceneNodeV034, { type: 'group' }>['children'][number]
    | SceneNodeV035
    | Extract<SceneNodeV035, { type: 'group' }>['children'][number]
    | SceneNodeV036
    | Extract<SceneNodeV036, { type: 'group' }>['children'][number]
    | SceneNodeV037
    | Extract<SceneNodeV037, { type: 'group' }>['children'][number]
    | SceneNodeV038
    | Extract<SceneNodeV038, { type: 'group' }>['children'][number]
    | SceneNodeV039
    | Extract<SceneNodeV039, { type: 'group' }>['children'][number];
  readonly parentId: string | null;
}

/**
 * The rules of transitions (D49.4, D56). A scene transition joins a scene and
 * the scene directly after it, at most one per boundary; a clip transition
 * joins two siblings of one parent of its scene, neither a background, whose
 * lifetimes overlap by exactly its duration; a side meets at most one
 * transition at each end; and a transition is at most as long as either side,
 * and the two of one side together at most as long as it.
 */
function checkTransitions(
  composition:
    | Composition
    | CompositionV06
    | CompositionV07
    | CompositionV08
    | CompositionV09
    | CompositionV010
    | CompositionV011
    | CompositionV012
    | CompositionV013
    | CompositionV014
    | CompositionV015
    | CompositionV016
    | CompositionV017
    | CompositionV018
    | CompositionV019
    | CompositionV020
    | CompositionV021
    | CompositionV022
    | CompositionV023
    | CompositionV024
    | CompositionV025
    | CompositionV026
    | CompositionV027
    | CompositionV028
    | CompositionV029
    | CompositionV030
    | CompositionV031
    | CompositionV032
    | CompositionV033
    | CompositionV034
    | CompositionV035
    | CompositionV036
    | CompositionV037
    | CompositionV038
    | CompositionV039,
): ValidationError[] {
  const errors: ValidationError[] = [];
  const sceneIndex = new Map(composition.scenes.map((scene, index) => [scene.id, index]));
  const sideErrors = (
    sides: { readonly id: string; readonly durationUs: number }[],
    entries: readonly {
      readonly from: string;
      readonly to: string;
      readonly durationUs: number;
      readonly path: string;
    }[],
  ): void => {
    const outgoing = new Map<string, number>();
    const incoming = new Map<string, number>();
    for (const entry of entries) {
      if (outgoing.has(entry.from) || incoming.has(entry.to)) {
        errors.push({
          code: 'duplicate-transition',
          path: entry.path,
          message: 'A side meets at most one transition at each of its ends.',
        });
        continue;
      }
      outgoing.set(entry.from, entry.durationUs);
      incoming.set(entry.to, entry.durationUs);
    }
    for (const side of sides) {
      const both = (incoming.get(side.id) ?? 0) + (outgoing.get(side.id) ?? 0);
      // Each of the two is at most the side's duration, so the sum is below 2^54 and exact
      // as a comparison of one against the other's complement.
      if ((incoming.get(side.id) ?? 0) > side.durationUs - (outgoing.get(side.id) ?? 0)) {
        const entry = entries.find(({ to }) => to === side.id);
        errors.push({
          code: 'transition-too-long',
          path: entry?.path ?? '',
          message: `The transitions into and out of "${side.id}" last ${String(both)} µs together, more than its durationUs.`,
        });
      }
    }
  };

  const sceneEntries: { from: string; to: string; durationUs: number; path: string }[] = [];
  composition.transitions.forEach((transition, index) => {
    const path = pointer(pointer('', 'transitions'), index);
    const from = sceneIndex.get(transition.fromSceneId);
    const to = sceneIndex.get(transition.toSceneId);
    for (const [key, at] of [
      ['fromSceneId', from],
      ['toSceneId', to],
    ] as const) {
      if (at === undefined) {
        errors.push({
          code: 'unresolved-scene-reference',
          path: pointer(path, key),
          message: `No scene has the ID "${transition[key]}".`,
        });
      }
    }
    if (from === undefined || to === undefined) return;
    if (to !== from + 1) {
      errors.push({
        code: 'transition-not-adjacent',
        path: pointer(path, 'toSceneId'),
        message: `Scene "${transition.toSceneId}" does not directly follow scene "${transition.fromSceneId}".`,
      });
      return;
    }
    const sides = [composition.scenes[from], composition.scenes[to]];
    if (sides.some((side) => side !== undefined && transition.durationUs > side.durationUs)) {
      errors.push({
        code: 'transition-too-long',
        path: pointer(path, 'durationUs'),
        message: 'A transition lasts at most as long as either of its scenes.',
      });
      return;
    }
    sceneEntries.push({
      from: transition.fromSceneId,
      to: transition.toSceneId,
      durationUs: transition.durationUs,
      path,
    });
  });
  sideErrors([...composition.scenes], sceneEntries);

  // The clip transitions of every scene, and of every definition of 0.21 (D76).
  const holders = [
    ...composition.scenes.map((scene, index) => ({
      scene,
      scenePath: pointer(pointer('', 'scenes'), index),
    })),
    ...('definitions' in composition ? composition.definitions : []).map((scene, index) => ({
      scene,
      scenePath: pointer(pointer('', 'definitions'), index),
    })),
  ];
  holders.forEach(({ scene, scenePath }) => {
    const located = new Map<string, Located>();
    for (const node of scene.nodes) {
      located.set(node.id, { node, parentId: null });
      if (node.type === 'group') {
        for (const child of node.children)
          located.set(child.id, { node: child, parentId: node.id });
      }
    }
    const clipEntries: { from: string; to: string; durationUs: number; path: string }[] = [];
    scene.transitions.forEach((transition, transitionIndex) => {
      const path = pointer(pointer(scenePath, 'transitions'), transitionIndex);
      const from = located.get(transition.fromNodeId);
      const to = located.get(transition.toNodeId);
      for (const [key, at] of [
        ['fromNodeId', from],
        ['toNodeId', to],
      ] as const) {
        if (at === undefined) {
          errors.push({
            code: 'unresolved-node-reference',
            path: pointer(path, key),
            message: `No node of this scene has the ID "${transition[key]}".`,
          });
        }
      }
      if (from === undefined || to === undefined) return;
      if (from.node.type === 'background' || to.node.type === 'background') {
        errors.push({
          code: 'transition-node-type',
          path,
          message: 'A background has no opacity and takes no clip transition.',
        });
        return;
      }
      if (from.node.id === to.node.id || from.parentId !== to.parentId) {
        errors.push({
          code: 'transition-not-siblings',
          path: pointer(path, 'toNodeId'),
          message: 'The two sides of a clip transition are two different children of one parent.',
        });
        return;
      }
      const { durationUs } = transition;
      if (durationUs > from.node.durationUs || durationUs > to.node.durationUs) {
        errors.push({
          code: 'transition-too-long',
          path: pointer(path, 'durationUs'),
          message: 'A transition lasts at most as long as either of its clips.',
        });
        return;
      }
      // The outgoing clip ends exactly durationUs after the incoming one starts, compared
      // as differences so that no end is ever formed past the safe integers.
      if (from.node.durationUs - durationUs !== to.node.startUs - from.node.startUs) {
        errors.push({
          code: 'transition-overlap-mismatch',
          path: pointer(path, 'durationUs'),
          message: `The lifetimes of "${from.node.id}" and "${to.node.id}" must overlap by exactly durationUs.`,
        });
        return;
      }
      clipEntries.push({
        from: from.node.id,
        to: to.node.id,
        durationUs,
        path,
      });
    });
    sideErrors(
      [...located.values()].map(({ node }) => node),
      clipEntries,
    );
  });
  return errors;
}
