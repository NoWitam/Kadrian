/**
 * The closed registry of the commands this build knows (D38.1, D39.9). One
 * entry per member of `Command`, typed so that a member without an entry, or an
 * entry without a member, fails compilation. The table is deep-frozen at module
 * scope and not exported: no caller can add, replace, or remove a command, and
 * there is no way to load one from outside the package.
 *
 * Each entry reads the fields of its command (`parse`) and edits the document
 * (`edit`); `executeCommand`, behind the public `applyCommand`, does the rest of
 * D30.4 for every command alike — validating the result in full, and only then
 * returning it with its inverse.
 */
import {
  advanceClipSource,
  compositionSchema,
  type ClipTiming,
  type ShapeGeometry,
  type Speed,
  type TextNumber,
} from '@kadrion/schema';

import { keyframeMinimum } from './animations.js';
import {
  copyNode,
  deepFreeze,
  isPlainObject,
  parseAddAnimation,
  parseAddAsset,
  parseAddAudioClip,
  parseAddKeyframe,
  parseAddNode,
  parseAddScene,
  parseAddDefinition,
  parseConvertToDefinition,
  parseExpandInstance,
  parseRemoveDefinition,
  parseClearInstanceInput,
  parseReplaceDefinition,
  parseSetCustomHtml,
  parseSetInstanceInput,
  parseAddClipTransition,
  parseAddSceneTransition,
  parseRemoveTransition,
  parseSetTransitionDuration,
  parseSetTransitionEffect,
  parseSetTransitionEasing,
  parseSetCaptionStyle,
  parseSetTextStyle,
  parseSetTextNumber,
  storedTextNumber,
  textNumberArgument,
  parseSetShapeFill,
  parseSetBlendMode,
  parseSetNodeMask,
  parseSetNodeMatte,
  parseSetShapeGeometry,
  parseSetShapeStroke,
  parseSetShapeTrim,
  parseMoveShapePoint,
  parseInsertShapePoint,
  parseDeleteShapePoint,
  parseSetShapeSegmentCurve,
  parseAddTextAnimation,
  parseRemoveTextAnimation,
  parseSetTextAnimation,
  parseSetCaptionHighlight,
  parseSetCaptionPageAnimation,
  parseSetSafeArea,
  parseSetCompositionClear,
  parseAddEffect,
  parseRemoveEffect,
  parseReorderEffect,
  parseSetEffect,
  parseSetCaptionPageStarts,
  parseSetCaptionWord,
  parseSetCaptionWords,
  parseAddTemplateBinding,
  parseAddTemplateInput,
  parseRemoveTemplateBinding,
  parseAddTemplateCondition,
  parseRemoveTemplateCondition,
  parseAddTemplateRepeat,
  parseRemoveTemplateRepeat,
  parseRemoveTemplateInput,
  parseSetTemplateInput,
  parseAddSceneAudioClip,
  parseJoinClips,
  parseSetClipReverse,
  parseSetClipSpeed,
  parseMoveClip,
  parseSplitClip,
  parseTrimClipEnd,
  parseTrimClipStart,
  parseDuplicateScene,
  parseMoveNodeToScene,
  parseRemoveScene,
  parseReorderScene,
  parseSetSceneDuration,
  parseDuplicateNode,
  parseMoveKeyframe,
  parseSetKeyframeEasing,
  parseRemoveAnimation,
  parseRemoveAsset,
  parseRemoveAudioClip,
  parseRemoveKeyframe,
  parseRemoveNode,
  parseReorderNode,
  parseSetClipFades,
  parseSetClipSource,
  parseSetClipVolume,
  parseSetImageAsset,
  parseSetNodeColor,
  parseSetNodeFit,
  parseSetNodeFocus,
  parseSetNodeRotation,
  parseSetNodeOrigin,
  parseSetNodeFlip,
  parseSetNodeCorners,
  parseSetNodeCrop,
  parseSetNodeCornerRadius,
  parseSetKeyframeValue,
  normalizedKeyframeValue,
  GENERIC_KEYFRAME_PROPERTIES,
  parseSetNodeLifetime,
  parseSetNodeOpacity,
  parseSetNodePosition,
  parseSetNodeScale,
  parseSetNodeSize,
  parseSetOpacityKeyframe,
  parseSetPositionKeyframe,
  parseSetKeyframeTangents,
  parseSetPositionOrient,
  parseSetScaleKeyframe,
  parseSetTextContent,
  parseSetTextFont,
  parseSetTextFontSize,
  parseSetVideoAlpha,
  parseSetVideoAsset,
  parseSetVideoSource,
  parseSetVideoVolume,
  type Command,
  type KeyframeValueData,
  type CommandPosition,
  type SetNodeSizeCommand,
} from './commands.js';
import {
  deleteShapePoint,
  insertShapePoint,
  moveShapePoint,
  setShapeSegmentCurve,
} from './shape-points.js';
import {
  assetUsers,
  assetsOf,
  clipListOf,
  findNode,
  findParent,
  idsIn,
  isObject,
  keyframeIndex,
  keyframesOf,
  locateAnimation,
  locateClip,
  locateTextAnimation,
  locateEffect,
  locateHolder,
  holderAt,
  holdersOf,
  instancesOf,
  effectsIds,
  replaceEffects,
  locateNode,
  locateScene,
  locateTransition,
  placedByTime,
  replaceAnimation,
  replaceAssets,
  replaceTextAnimation,
  replaceClipList,
  replaceList,
  replaceNode,
  replaceScenes,
  replaceTransitionList,
  sceneIds,
  scenesOf,
  subtreeIds,
  transitionListOf,
  type AnimationLocation,
  type ClipOwner,
  type HolderAddress,
  idOf,
  type ListAddress,
  type DocumentObject,
  type NodeLocation,
  type TextAnimationLocation,
  type EffectLocation,
  type ValidationFinding,
} from './document.js';
import { EditorError } from './errors.js';

/**
 * A document with the command applied, not yet validated, and what the edit
 * did. The inverse is read from the concrete document the command was applied
 * to, never from the parser alone. An entry may prepare it while building the
 * candidate, or build it when asked; `executeCommand` — which the public
 * `applyCommand` wraps — asks through `invert` only once the document
 * validated, and discards the candidate and any prepared inverse when it does
 * not (D39.5).
 */
export interface DocumentEdit {
  readonly document: DocumentObject;
  readonly invert: () => Command;
  /** The IDs this command created, in the order of D39.4. */
  readonly createdIds: readonly string[];
  /** The IDs this command removed, with the whole subtree (D39.4). */
  readonly removedIds: readonly string[];
  /**
   * Reads the errors of a failed validation of `document` and returns the
   * failure they mean for this command, or `null` for `invalid-result`. Only
   * `RemoveAsset` has one: the uses of the removed asset (D40.4).
   */
  readonly refine?: (errors: readonly ValidationFinding[]) => EditorError | null;
}

/** How one command type reads its fields and edits a document. */
export interface CommandDefinition<C extends Command> {
  readonly parse: (value: unknown) => C;
  /**
   * The edited document, or `null` when the command changes no value (D30.9,
   * rule 7; D38.9). Throws an `EditorError` when the command cannot apply.
   */
  readonly edit: (document: DocumentObject, command: C) => DocumentEdit | null;
}

type Definitions = {
  readonly [T in Command['type']]: CommandDefinition<Extract<Command, { type: T }>>;
};

/** One coordinate of a node of a validated document, which the schema guarantees is an integer. */
function coordinate(position: DocumentObject, axis: 'x' | 'y', nodeId: string): number {
  const value: unknown = position[axis];
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    throw new EditorError(
      'unsupported-node',
      `The node \`${nodeId}\` has no numeric position.${axis}.`,
    );
  }
  return value;
}

function unknownNode(nodeId: string): EditorError {
  return new EditorError('unknown-node', `The document has no node \`${nodeId}\`.`);
}

/** The node with that ID and where it lives, or `unknown-node`. */
function located(document: DocumentObject, nodeId: string): NodeLocation {
  const location = locateNode(document, nodeId);
  if (location === null) throw unknownNode(nodeId);
  return location;
}

/**
 * The edit of one node's field (D30.4): find the node, let `change` rebuild it
 * or report that nothing changes, and put the new node in its place.
 */
function onNode(
  document: DocumentObject,
  nodeId: string,
  change: (
    node: DocumentObject,
  ) => { readonly node: DocumentObject; readonly inverse: Command } | null,
): DocumentEdit | null {
  const node = findNode(document, nodeId);
  if (node === null) throw unknownNode(nodeId);
  const edit = change(node);
  if (edit === null) return null;
  const inverse = edit.inverse;
  return {
    document: replaceNode(document, nodeId, edit.node),
    invert: () => inverse,
    createdIds: [],
    removedIds: [],
  };
}

/**
 * The edit of one audio clip's fields (D52.6): find the clip, let `change`
 * rebuild it or report that nothing changes, and put the new clip in its place.
 */
function onClip(
  document: DocumentObject,
  clipId: string,
  change: (
    clip: DocumentObject,
  ) => { readonly clip: DocumentObject; readonly inverse: Command } | null,
): DocumentEdit | null {
  const found = locateClip(document, clipId);
  if (found === null) {
    throw new EditorError('unknown-clip', `The document has no audio clip \`${clipId}\`.`);
  }
  const edit = change(found.clip);
  if (edit === null) return null;
  const inverse = edit.inverse;
  const clips = clipListOf(document, found.owner).map((clip, at) =>
    at === found.index ? edit.clip : clip,
  );
  return {
    document: replaceClipList(document, found.owner, clips),
    invert: () => inverse,
    createdIds: [],
    removedIds: [],
  };
}

/**
 * Refuses, before anything changes, every ID a command would add that the
 * document already uses — whatever the entity (D16.3) — or that the command
 * would add twice. The colliding IDs are the details, sorted (D39.3).
 */
function refuseTaken(document: DocumentObject, ids: readonly string[]): void {
  const present = idsIn(document);
  const seen = new Set<string>();
  const colliding = new Set<string>();
  for (const id of ids) {
    if (present.has(id) || seen.has(id)) colliding.add(id);
    seen.add(id);
  }
  if (colliding.size > 0) {
    throw new EditorError(
      'id-in-use',
      'The document already uses an ID that the command would add.',
      [...colliding].sort(),
    );
  }
}

/** The list with `node` inserted at `index`. */
function inserted(list: readonly unknown[], index: number, node: unknown): readonly unknown[] {
  return [...list.slice(0, index), node, ...list.slice(index)];
}

function outOfRange(index: number, last: number, what: string): EditorError {
  return new EditorError(
    'index-out-of-range',
    `The index ${String(index)} is outside ${what}, which takes 0 to ${String(last)}.`,
  );
}

/**
 * A node's animations renamed after their owner: `<owner>-a-<property>` (D39.3),
 * its text animations `<owner>-t<i>` by their index (D69), and its effects as
 * `renamedEffects` names them (D71).
 */
function renamedAnimations(owner: DocumentObject, ownerId: string): DocumentObject {
  let renamed = owner;
  const animations = owner['animations'];
  if (Array.isArray(animations)) {
    renamed = {
      ...renamed,
      animations: (animations as readonly unknown[]).map((animation) =>
        isObject(animation)
          ? { ...animation, id: `${ownerId}-a-${String(animation['property'])}` }
          : animation,
      ),
    };
  }
  const textAnimations = owner['textAnimations'];
  if (Array.isArray(textAnimations)) {
    renamed = {
      ...renamed,
      textAnimations: (textAnimations as readonly unknown[]).map((animation, index) =>
        isObject(animation) ? { ...animation, id: `${ownerId}-t${String(index)}` } : animation,
      ),
    };
  }
  return renamedEffects(renamed, ownerId);
}

/**
 * An owner's effects renamed after it (D71): the effect at index i is
 * `<owner>-e<i>`, and each of its animations that effect's ID followed by
 * `-a-<parameter>`, in the manner of D39.3.
 */
function renamedEffects(owner: DocumentObject, ownerId: string): DocumentObject {
  const effects = owner['effects'];
  if (!Array.isArray(effects)) return owner;
  return {
    ...owner,
    effects: (effects as readonly unknown[]).map((effect, index) =>
      isObject(effect)
        ? renamedAnimations(
            { ...effect, id: `${ownerId}-e${String(index)}` },
            `${ownerId}-e${String(index)}`,
          )
        : effect,
    ),
  };
}

/**
 * The copy of a subtree under the IDs D39.3 derives from `newNodeId`: the root
 * is `N`, the child at index i is `N-c<i>`, and each animation is its owner's ID
 * followed by `-a-<property>`. Only the `id` fields change; texts, HTML, and
 * every other value are copied as they are. Spreading keeps every key in place.
 */
function duplicated(source: DocumentObject, newNodeId: string): DocumentObject {
  const copy = copyNode(source);
  const root = renamedAnimations({ ...copy, id: newNodeId }, newNodeId);
  const children = root['children'];
  if (!Array.isArray(children)) return deepFreeze(root);
  return deepFreeze({
    ...root,
    children: (children as readonly unknown[]).map((child, at) => {
      if (!isObject(child)) return child;
      const childId = `${newNodeId}-c${String(at)}`;
      return renamedAnimations({ ...child, id: childId }, childId);
    }),
  });
}

/** The number a node holds in `field`, or `unsupported-node` (D30.8). */
function numberField(node: DocumentObject, field: string, nodeId: string): number {
  const value: unknown = node[field];
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    throw new EditorError('unsupported-node', `The node \`${nodeId}\` has no ${field}.`);
  }
  return value;
}

/**
 * The edit of `SetNodeSize` on a text (D83.10): numbers set a `fixed` frame,
 * `null` sets `{ kind: "none" }`, and the inverse states the old frame, `null`
 * for none. The range of the sides is the document's (D15), as for any size.
 */
function textFrameEdit(
  node: DocumentObject,
  command: SetNodeSizeCommand,
): { readonly node: DocumentObject; readonly inverse: Command } | null {
  const frame = node['frame'];
  if (!isObject(frame)) {
    throw new EditorError('unsupported-node', `The node \`${command.nodeId}\` has no frame.`);
  }
  const previous =
    frame['kind'] === 'fixed'
      ? {
          width: numberField(frame, 'width', command.nodeId),
          height: numberField(frame, 'height', command.nodeId),
        }
      : { width: null, height: null };
  if (previous.width === command.width && previous.height === command.height) return null;
  return {
    node: {
      ...node,
      frame:
        command.width === null || command.height === null
          ? { kind: 'none' }
          : { kind: 'fixed', width: command.width, height: command.height },
    },
    inverse: parseSetNodeSize({ ...command, ...previous }),
  };
}

/** The point `{x, y}` a node holds in `field`, or `unsupported-node` (D63.4). */
function pointField(
  node: DocumentObject,
  field: string,
  nodeId: string,
): { readonly x: number; readonly y: number } {
  const value = node[field];
  if (!isObject(value)) {
    throw new EditorError('unsupported-node', `The node \`${nodeId}\` has no ${field}.`);
  }
  return { x: numberField(value, 'x', nodeId), y: numberField(value, 'y', nodeId) };
}

/** The string a node holds in `field`, or `unsupported-node` (D30.8). */
function stringField(node: DocumentObject, field: string, nodeId: string): string {
  const value: unknown = node[field];
  if (typeof value !== 'string') {
    throw new EditorError('unsupported-node', `The node \`${nodeId}\` has no ${field}.`);
  }
  return value;
}

/** Where an asset with that ID is in `assets`, looked up there alone (D40.2), or `null`. */
function locateAsset(
  document: DocumentObject,
  assetId: string,
): { readonly asset: DocumentObject; readonly index: number } | null {
  const assets = assetsOf(document);
  const index = assets.findIndex((asset) => isObject(asset) && asset['id'] === assetId);
  const asset = assets[index];
  return isObject(asset) ? { asset, index } : null;
}

function unknownAsset(assetId: string): EditorError {
  return new EditorError('unknown-asset', `The document declares no asset \`${assetId}\`.`);
}

/** Checks that an asset exists in `assets` and is of the type the field expects (D40.2). */
/** Refuses a node of another type than `type` with `unsupported-node` (D30.8). */
/** The node types that blend, take a mask, and take a matte (D75, D76). */
const COMPOSITED_TYPES: readonly string[] = Object.freeze([
  'image',
  'video',
  'text',
  'captions',
  'shape',
  'group',
  'instance',
]);

function requireType(node: DocumentObject, types: readonly string[], nodeId: string): void {
  if (!types.includes(String(node['type']))) {
    throw new EditorError(
      'unsupported-node',
      `The node \`${nodeId}\` is of type ${String(node['type'])}, not ${types.join(' or ')}.`,
    );
  }
}

/**
 * One edit of the points of a shape's geometry (D96.5): the shape's polygon or
 * path changed by `change`, undone by `SetShapeGeometry` with the geometry it
 * had; no history when the geometry stays the same.
 */
function editShapePoints(
  document: DocumentObject,
  nodeId: string,
  change: (geometry: ShapeGeometry) => ShapeGeometry,
): DocumentEdit | null {
  return onNode(document, nodeId, (node) => {
    requireType(node, ['shape'], nodeId);
    // The document is valid, so a shape's geometry is one of D73.
    const geometry = node['geometry'] as ShapeGeometry;
    const edited = change(geometry);
    if (sameData(geometry, edited)) return null;
    return {
      node: { ...node, geometry: edited },
      inverse: parseSetShapeGeometry({
        type: 'SetShapeGeometry',
        nodeId,
        geometry: geometry as unknown as DocumentObject,
      }),
    };
  });
}

function requireAsset(
  document: DocumentObject,
  assetId: string,
  type: string | readonly string[],
): void {
  const found = locateAsset(document, assetId);
  if (found === null) throw unknownAsset(assetId);
  const types: readonly string[] = typeof type === 'string' ? [type] : type;
  if (!types.includes(found.asset['type'] as string)) {
    throw new EditorError(
      'asset-type-mismatch',
      `The asset \`${assetId}\` is of type ${String(found.asset['type'])}, not ${types.join(' or ')}.`,
    );
  }
}

/** The effect with that ID and where it lives, or `unknown-effect` (D71). */
function locatedEffect(document: DocumentObject, effectId: string): EffectLocation {
  const location = locateEffect(document, effectId);
  if (location === null) {
    throw new EditorError('unknown-effect', `The document has no effect \`${effectId}\`.`);
  }
  return location;
}

/** The node types that take effects (D71). */
const EFFECT_OWNERS = ['image', 'video', 'text', 'captions', 'group', 'shape', 'instance'] as const;

/** The animation with that ID, or `unknown-animation` (D41.2). */
function locatedTextAnimation(
  document: DocumentObject,
  textAnimationId: string,
): TextAnimationLocation {
  const location = locateTextAnimation(document, textAnimationId);
  if (location === null) {
    throw new EditorError(
      'unknown-animation',
      `The document has no text animation \`${textAnimationId}\`.`,
    );
  }
  return location;
}

function locatedAnimation(document: DocumentObject, animationId: string): AnimationLocation {
  const location = locateAnimation(document, animationId);
  if (location === null) {
    throw new EditorError('unknown-animation', `The document has no animation \`${animationId}\`.`);
  }
  return location;
}

/**
 * What `AddAnimation` adds to (D41.1, D85.8): the node with that ID, or else
 * the audio clip, IDs being one namespace (D16.3), with how to put it back
 * rebuilt; neither is `unknown-node`. Which rows a clip takes is the schema's.
 */
function animationHolder(
  document: DocumentObject,
  nodeId: string,
): {
  readonly owner: DocumentObject;
  readonly put: (owner: DocumentObject) => DocumentObject;
} {
  const node = locateNode(document, nodeId);
  if (node !== null) {
    return { owner: node.node, put: (owner) => replaceNode(document, nodeId, owner) };
  }
  const found = locateClip(document, nodeId);
  if (found === null) {
    throw new EditorError('unknown-node', `The document has no node or audio clip \`${nodeId}\`.`);
  }
  return {
    owner: found.clip,
    put: (owner) =>
      replaceClipList(
        document,
        found.owner,
        clipListOf(document, found.owner).map((clip, at) => (at === found.index ? owner : clip)),
      ),
  };
}

/** The animation at `location`, which must animate `property` (D41.5). */
function requireProperty(location: AnimationLocation, animationId: string, property: string): void {
  const actual: unknown = location.animation['property'];
  if (actual !== property) {
    throw new EditorError(
      'animation-property-mismatch',
      `The animation \`${animationId}\` animates ${String(actual)}, not ${property}.`,
    );
  }
}

function unknownKeyframe(animationId: string, timeUs: number): EditorError {
  return new EditorError(
    'unknown-keyframe',
    `The animation \`${animationId}\` has no keyframe at ${String(timeUs)} µs.`,
  );
}

function keyframeExists(animationId: string, timeUs: number): EditorError {
  return new EditorError(
    'keyframe-exists',
    `The animation \`${animationId}\` already has a keyframe at ${String(timeUs)} µs.`,
  );
}

/** The document with the animation at `location` holding `keyframes` instead. */
function withKeyframes(
  document: DocumentObject,
  location: AnimationLocation,
  keyframes: readonly unknown[],
): DocumentObject {
  return replaceAnimation(document, location, { ...location.animation, keyframes });
}

/** How a typed keyframe command reads and writes its value (D41.3). */
interface KeyframeValue {
  /** Whether the stored value already is the command's, compared after the normalisation. */
  readonly equals: (stored: unknown) => boolean;
  /** The stored value with the command's written into it, its keys in their order. */
  readonly merged: (stored: unknown) => unknown;
  /** The value of a keyframe the command inserts. */
  readonly fresh: unknown;
  /** The same command with the stored value: the inverse of a replacement. */
  readonly previous: (stored: unknown) => Command;
}

/** The object value `{ x, y }` of a position or scale keyframe (D41.3). */
function pairValue(
  pair: { readonly x: number; readonly y: number },
  previous: (stored: { readonly x: number; readonly y: number }) => Command,
): KeyframeValue {
  const read = (stored: unknown): { x: unknown; y: unknown } =>
    isObject(stored) ? { x: stored['x'], y: stored['y'] } : { x: undefined, y: undefined };
  return {
    equals: (stored) => {
      const { x, y } = read(stored);
      return x === pair.x && y === pair.y;
    },
    // The stored object is spread and x and y written into it, so a stored
    // `{ y, x }` stays `{ y, x }`; the parsed `{ x, y }` is never written (D41.3).
    merged: (stored) =>
      isObject(stored) ? { ...stored, x: pair.x, y: pair.y } : { x: pair.x, y: pair.y },
    fresh: { x: pair.x, y: pair.y },
    previous: (stored) => {
      const { x, y } = read(stored);
      return previous({ x: Number(x), y: Number(y) });
    },
  };
}

/**
 * A keyframe of a position animation with a zero `inTangent` and `outTangent`
 * after its easing where it has none (D94.1): a keyframe a caller gives without
 * them, as before schema 0.32, lies on a straight segment. A keyframe that has
 * either keeps it, and its keys their places.
 */
function withTangents(keyframe: DocumentObject): DocumentObject {
  if (Object.hasOwn(keyframe, 'inTangent') && Object.hasOwn(keyframe, 'outTangent')) {
    return keyframe;
  }
  const entries = Object.entries(keyframe);
  const easingAt = entries.findIndex(([key]) => key === 'easing');
  const missing = (['inTangent', 'outTangent'] as const)
    .filter((key) => !Object.hasOwn(keyframe, key))
    .map((key): [string, unknown] => [key, { x: 0, y: 0 }]);
  const at = easingAt < 0 ? entries.length : easingAt + 1;
  return Object.fromEntries([...entries.slice(0, at), ...missing, ...entries.slice(at)]);
}

/**
 * A position animation with `orientToPath: false` after its property where it
 * has none, and every keyframe with its tangents (D94.1): an animation a caller
 * gives as before schema 0.32 follows straight segments and does not turn.
 */
function withPath(animation: DocumentObject): DocumentObject {
  if (animation['property'] !== 'position') return animation;
  const entries = Object.entries(animation).map(([key, child]): [string, unknown] => [
    key,
    key === 'keyframes' && Array.isArray(child)
      ? (child as readonly unknown[]).map((keyframe) =>
          isObject(keyframe) ? withTangents(keyframe) : keyframe,
        )
      : child,
  ]);
  if (Object.hasOwn(animation, 'orientToPath')) return Object.fromEntries(entries);
  const propertyAt = entries.findIndex(([key]) => key === 'property');
  const at = propertyAt < 0 ? entries.length : propertyAt + 1;
  return Object.fromEntries([
    ...entries.slice(0, at),
    ['orientToPath', false],
    ...entries.slice(at),
  ]);
}

/**
 * A Custom HTML node with `assetIds: []` after its `fontAssetIds` where it has
 * none, and the children of a group so in turn (D94.3): an element a caller
 * gives as before schema 0.33 lists no assets.
 */
function withAssetList(node: DocumentObject): DocumentObject {
  if (node['type'] === 'group' && Array.isArray(node['children'])) {
    return {
      ...node,
      children: (node['children'] as readonly unknown[]).map((child) =>
        isObject(child) ? withAssetList(child) : child,
      ),
    };
  }
  if (node['type'] !== 'custom-html' || Object.hasOwn(node, 'assetIds')) return node;
  const entries = Object.entries(node);
  const fontsAt = entries.findIndex(([key]) => key === 'fontAssetIds');
  const at = fontsAt < 0 ? entries.length : fontsAt + 1;
  return Object.fromEntries([...entries.slice(0, at), ['assetIds', []], ...entries.slice(at)]);
}

/**
 * The easing a keyframe inserted at `timeUs` takes (D67.7): a copy of that of
 * the keyframe before it, whose segment it splits, or linear before the first.
 */
function inheritedEasing(keyframes: readonly unknown[], timeUs: number): unknown {
  let easing: unknown = { kind: 'linear' };
  for (const keyframe of keyframes) {
    if (!isObject(keyframe) || typeof keyframe['timeUs'] !== 'number') continue;
    if (keyframe['timeUs'] >= timeUs) break;
    easing = keyframe['easing'];
  }
  return isObject(easing) ? copyNode(easing) : easing;
}

/**
 * Sets, or inserts, the keyframe at `timeUs` of an animation of `property`
 * (D41.1). A replacement spreads the stored keyframe and merges into its value,
 * its easing untouched; an insertion writes a new `{ timeUs, value, easing }` at
 * the place its time gives it, eased as the keyframe before it (D67.7).
 */
function setKeyframe(
  document: DocumentObject,
  animationId: string,
  property: string,
  timeUs: number,
  value: KeyframeValue,
): DocumentEdit | null {
  const location = locatedAnimation(document, animationId);
  requireProperty(location, animationId, property);
  const keyframes = keyframesOf(location.animation);
  const at = keyframeIndex(keyframes, timeUs);
  const stored = keyframes[at];
  if (isObject(stored)) {
    const previous = stored['value'];
    if (value.equals(previous)) return null;
    const replaced = { ...stored, value: value.merged(previous) };
    return {
      document: withKeyframes(
        document,
        location,
        keyframes.map((keyframe, index) => (index === at ? replaced : keyframe)),
      ),
      invert: () => value.previous(previous),
      createdIds: [],
      removedIds: [],
    };
  }
  const created = { timeUs, value: value.fresh, easing: inheritedEasing(keyframes, timeUs) };
  // A keyframe a command creates on a path has zero tangents (D94.1).
  const inserted = property === 'position' ? withTangents(created) : created;
  return {
    document: withKeyframes(document, location, placedByTime(keyframes, inserted, timeUs)),
    invert: () => parseRemoveKeyframe({ type: 'RemoveKeyframe', animationId, timeUs }),
    createdIds: [],
    removedIds: [],
  };
}

/** The scene with that ID and its index, or `unknown-scene` (D54.5). */
/** The scene or the definition with that ID and its address, or `unknown-scene` (D76). */
function locatedHolder(
  document: DocumentObject,
  holderId: string,
): NonNullable<ReturnType<typeof locateHolder>> {
  const found = locateHolder(document, holderId);
  if (found === null) {
    throw new EditorError(
      'unknown-scene',
      `The document has no scene or definition \`${holderId}\`.`,
    );
  }
  return found;
}

function locatedScene(
  document: DocumentObject,
  sceneId: string,
): { readonly scene: DocumentObject; readonly index: number } {
  const found = locateScene(document, sceneId);
  if (found === null) {
    throw new EditorError('unknown-scene', `The document has no scene \`${sceneId}\`.`);
  }
  return found;
}

/**
 * The document with `scenes` and its `durationUs` changed by `deltaUs`, so that
 * it stays the sum of the scenes' durations (D49.3, D54.2). A document whose
 * duration is not a number is left for the validation to refuse.
 */
function withScenes(
  document: DocumentObject,
  scenes: readonly unknown[],
  deltaUs: number,
): DocumentObject {
  const durationUs: unknown = document['durationUs'];
  const edited = replaceScenes(document, scenes);
  return typeof durationUs === 'number' ? { ...edited, durationUs: durationUs + deltaUs } : edited;
}

/** The duration a scene states, or 0 when it states none; the validation judges the rest. */
function sceneDuration(scene: DocumentObject): number {
  const durationUs: unknown = scene['durationUs'];
  return typeof durationUs === 'number' ? durationUs : 0;
}

/**
 * The copy of a scene under the IDs D54.5 derives from `newSceneId`, in the
 * manner of D39.3: the scene is `S`, the node at index i is `S-n<i>`, a child of
 * that node at index j is `S-n<i>-c<j>`, each animation is its owner's ID
 * followed by `-a-<property>`, an effect at index e of the scene or of a node
 * is its owner's ID followed by `-e<e>` and its animations that ID followed by
 * `-a-<parameter>` (D71), and the clip at index k is `S-k<k>`. Only the `id`
 * fields change.
 */
function duplicatedScene(source: DocumentObject, newSceneId: string): DocumentObject {
  const copy = copyNode(source);
  const nodes = copy['nodes'];
  const clips = copy['clips'];
  const transitions = copy['transitions'];
  // The new ID of every node of the scene, so that a clip transition names the copies (D56.6).
  const renamed = new Map<unknown, string>();
  if (Array.isArray(nodes)) {
    (nodes as readonly unknown[]).forEach((node, at) => {
      if (!isObject(node)) return;
      const nodeId = `${newSceneId}-n${String(at)}`;
      renamed.set(node['id'], nodeId);
      const children = node['children'];
      if (!Array.isArray(children)) return;
      (children as readonly unknown[]).forEach((child, index) => {
        if (isObject(child)) renamed.set(child['id'], `${nodeId}-c${String(index)}`);
      });
    });
  }
  return deepFreeze({
    ...renamedEffects(copy, newSceneId),
    id: newSceneId,
    ...(Array.isArray(nodes)
      ? {
          nodes: (nodes as readonly unknown[]).map((node, at) =>
            isObject(node) ? duplicated(node, `${newSceneId}-n${String(at)}`) : node,
          ),
        }
      : {}),
    ...(Array.isArray(clips)
      ? {
          clips: (clips as readonly unknown[]).map((clip, at) =>
            isObject(clip) ? { ...clip, id: `${newSceneId}-k${String(at)}` } : clip,
          ),
        }
      : {}),
    ...(Array.isArray(transitions)
      ? {
          transitions: (transitions as readonly unknown[]).map((transition, at) =>
            isObject(transition)
              ? {
                  ...transition,
                  id: `${newSceneId}-t${String(at)}`,
                  fromNodeId: renamed.get(transition['fromNodeId']) ?? transition['fromNodeId'],
                  toNodeId: renamed.get(transition['toNodeId']) ?? transition['toNodeId'],
                }
              : transition,
          ),
        }
      : {}),
  });
}

/** The transition with that ID and where it lives, or `unknown-transition` (D56.6). */
function locatedTransition(
  document: DocumentObject,
  transitionId: string,
): NonNullable<ReturnType<typeof locateTransition>> {
  const found = locateTransition(document, transitionId);
  if (found === null) {
    throw new EditorError(
      'unknown-transition',
      `The document has no transition \`${transitionId}\`.`,
    );
  }
  return found;
}

/**
 * The document with the composition's `durationUs` changed by `deltaUs`, so that
 * it stays the sum of the scenes' durations less the scene transitions' (D56.2).
 * A document whose duration is not a number is left for the validation to refuse.
 */
function withDuration(document: DocumentObject, deltaUs: number): DocumentObject {
  const durationUs: unknown = document['durationUs'];
  return typeof durationUs === 'number'
    ? { ...document, durationUs: durationUs + deltaUs }
    : document;
}

/** The duration a transition states, or 0 when it states none; the validation judges the rest. */
function transitionDuration(transition: DocumentObject): number {
  const durationUs: unknown = transition['durationUs'];
  return typeof durationUs === 'number' ? durationUs : 0;
}

/** The ID a transition being added carries, as the IDs it creates (D39.4). */
function transitionIds(transition: DocumentObject): string[] {
  const id: unknown = transition['id'];
  return typeof id === 'string' ? [id] : [];
}

/**
 * A clip of a timeline command (D55.1): a node, the list that holds it, and
 * its place there, or an audio clip in its list. `list` is a key of the list,
 * equal for two clips of the same list; `put` writes the list back.
 */
interface TimelineClip {
  readonly kind: 'node' | 'audio';
  readonly clip: DocumentObject;
  readonly items: readonly unknown[];
  readonly index: number;
  readonly list: string;
  readonly put: (document: DocumentObject, items: readonly unknown[]) => DocumentObject;
}

function nodeClip(
  node: DocumentObject,
  items: readonly unknown[],
  index: number,
  address: ListAddress,
): TimelineClip {
  return {
    kind: 'node',
    clip: node,
    items,
    index,
    list: `nodes:${address.holder.holder}:${String(address.holder.index)}:${String(address.groupIndex)}`,
    put: (document, edited) => replaceList(document, address, edited),
  };
}

function audioClip(
  clip: DocumentObject,
  items: readonly unknown[],
  index: number,
  owner: ClipOwner,
): TimelineClip {
  return {
    kind: 'audio',
    clip,
    items,
    index,
    list: `clips:${owner === null ? 'composition' : `${owner.holder}:${String(owner.index)}`}`,
    put: (document, edited) => replaceClipList(document, owner, edited),
  };
}

/** The node or audio clip with that ID — a node first, IDs being one namespace — or `unknown-clip` (D55.1). */
function locatedClip(document: DocumentObject, clipId: string): TimelineClip {
  const node = locateNode(document, clipId);
  if (node !== null) return nodeClip(node.node, node.list, node.index, node.address);
  const found = locateClip(document, clipId);
  if (found !== null) {
    return audioClip(found.clip, clipListOf(document, found.owner), found.index, found.owner);
  }
  throw new EditorError('unknown-clip', `The document has no node or audio clip \`${clipId}\`.`);
}

/** The document with `clip` in the place of the located one. */
function withClip(
  document: DocumentObject,
  found: TimelineClip,
  clip: DocumentObject,
): DocumentObject {
  return found.put(
    document,
    found.items.map((item, at) => (at === found.index ? clip : item)),
  );
}

/** Whether a clip plays a source and so has `sourceStartUs`: a video node or an audio clip (D55.1). */
function hasSource(found: TimelineClip): boolean {
  return found.kind === 'audio' || found.clip['type'] === 'video';
}

/** The lifetime and the time map of a clip that plays a source (D82.1). */
function timingOf(clip: DocumentObject, clipId: string): ClipTiming {
  const speed = clip['speed'];
  const reverse = clip['reverse'];
  if (!isObject(speed) || typeof reverse !== 'boolean') {
    throw new EditorError('unsupported-node', `The node \`${clipId}\` has no time map.`);
  }
  return {
    startUs: numberField(clip, 'startUs', clipId),
    durationUs: numberField(clip, 'durationUs', clipId),
    sourceStartUs: numberField(clip, 'sourceStartUs', clipId),
    sourceStartRemainder: numberField(clip, 'sourceStartRemainder', clipId),
    speed: { num: numberField(speed, 'num', clipId), den: numberField(speed, 'den', clipId) },
    reverse,
  };
}

/**
 * The source fields of a clip whose map is advanced by `deltaUs` of scene time
 * (D82.2): its exact source start moved by `deltaUs · speed`, the remainder
 * carrying what a microsecond cannot hold. A map advanced below 0 is
 * `source-range-exceeded` (D55.6).
 */
function advancedSource(
  clip: DocumentObject,
  clipId: string,
  deltaUs: number,
): { readonly sourceStartUs: number; readonly sourceStartRemainder: number } {
  const advanced = advanceClipSource(timingOf(clip, clipId), deltaUs);
  if (advanced.sourceStartUs < 0) {
    throw new EditorError(
      'source-range-exceeded',
      'The command would make a node or clip start before its source (D55.6).',
      [`${clipId}: would start ${String(-advanced.sourceStartUs)} µs before its source`],
    );
  }
  return advanced;
}

/** The clip of `SetClipSpeed` or `SetClipReverse`: a video node or an audio clip, or `unsupported-node` (D82.9). */
function mappedClip(document: DocumentObject, clipId: string): TimelineClip {
  const found = locatedClip(document, clipId);
  if (!hasSource(found)) {
    throw new EditorError(
      'unsupported-node',
      `The node \`${clipId}\` is neither a video nor an audio clip; only those have a speed and a direction (D82.9).`,
    );
  }
  return found;
}

function speedInvalid(clipId: string, message: string): EditorError {
  return new EditorError('speed-invalid', message, [clipId]);
}

/**
 * The duration that plays the same source span at speed `next` as `timing`
 * does at its own: `⌈durationUs · old / new⌉`, kept when either speed is 0
 * (D82.9). One past the safe integers is `invalid-result`.
 */
function coveringDuration(timing: ClipTiming, next: Speed, clipId: string): number {
  const { speed: old, durationUs } = timing;
  if (old.num === 0 || next.num === 0) return durationUs;
  const numerator = BigInt(durationUs) * BigInt(old.num) * BigInt(next.den);
  const denominator = BigInt(old.den) * BigInt(next.num);
  const covering = (numerator + denominator - 1n) / denominator;
  if (covering > BigInt(Number.MAX_SAFE_INTEGER)) {
    throw new EditorError(
      'invalid-result',
      `The clip \`${clipId}\` would last past the largest time at that speed (D82.9).`,
    );
  }
  return Number(covering);
}

/** Refuses a group, whose children have lifetimes of their own (D55.4). */
function refuseGroup(found: TimelineClip, clipId: string): void {
  if (found.kind === 'node' && found.clip['type'] === 'group') {
    throw new EditorError(
      'unsupported-node',
      `The node \`${clipId}\` is a group; its children have their own lifetimes, so it is not split or joined (D55.4).`,
    );
  }
}

/**
 * Every word of a captions node moved by `deltaUs`, as its keyframes are: the
 * words are in scene time and are content of the clip (D55.3, D57.5). Any
 * other node is returned as it is.
 */
function shiftedWords(node: DocumentObject, deltaUs: number): DocumentObject {
  const words: unknown = node['words'];
  if (node['type'] !== 'captions' || !Array.isArray(words)) return node;
  return {
    ...node,
    words: (words as readonly unknown[]).map((word) => {
      if (!isObject(word)) return word;
      const startUs: unknown = word['startUs'];
      return typeof startUs === 'number' ? { ...word, startUs: startUs + deltaUs } : word;
    }),
  };
}

/**
 * Every keyframe of an owner's animations, and the scene time of every accent of
 * its text animations, moved by `deltaUs`; every key keeps its place (D55.3, D69).
 */
function shiftedAnimations(owner: DocumentObject, deltaUs: number): DocumentObject {
  return shiftedEffects(shiftedKeyframes(shiftedAccents(owner, deltaUs), deltaUs), deltaUs);
}

/** Every keyframe of the animations of an owner's effects moved by `deltaUs` (D55.3, D71). */
function shiftedEffects(owner: DocumentObject, deltaUs: number): DocumentObject {
  const effects: unknown = owner['effects'];
  if (!Array.isArray(effects)) return owner;
  return {
    ...owner,
    effects: (effects as readonly unknown[]).map((effect) =>
      isObject(effect) ? shiftedKeyframes(effect, deltaUs) : effect,
    ),
  };
}

/** The accents of a text node's text animations moved by `deltaUs` (D69). */
function shiftedAccents(owner: DocumentObject, deltaUs: number): DocumentObject {
  const textAnimations: unknown = owner['textAnimations'];
  if (!Array.isArray(textAnimations)) return owner;
  return {
    ...owner,
    textAnimations: (textAnimations as readonly unknown[]).map((animation) => {
      if (!isObject(animation)) return animation;
      const phase: unknown = animation['phase'];
      if (!isObject(phase) || phase['kind'] !== 'accent') return animation;
      const startUs: unknown = phase['startUs'];
      return typeof startUs === 'number'
        ? { ...animation, phase: { ...phase, startUs: startUs + deltaUs } }
        : animation;
    }),
  };
}

/** Every keyframe of an owner's animations moved by `deltaUs` (D55.3). */
function shiftedKeyframes(owner: DocumentObject, deltaUs: number): DocumentObject {
  const animations: unknown = owner['animations'];
  if (!Array.isArray(animations)) return owner;
  return {
    ...owner,
    animations: (animations as readonly unknown[]).map((animation) =>
      isObject(animation)
        ? {
            ...animation,
            keyframes: keyframesOf(animation).map((keyframe) => {
              if (!isObject(keyframe)) return keyframe;
              const timeUs: unknown = keyframe['timeUs'];
              return typeof timeUs === 'number'
                ? { ...keyframe, timeUs: timeUs + deltaUs }
                : keyframe;
            }),
          }
        : animation,
    ),
  };
}

/**
 * The smallest number of whole microseconds that is a whole number of samples
 * at 48 kHz (D52.5, D53): 125 µs are 6 samples. A sound split at a multiple of
 * it from its start is heard sample for sample like the whole (D55.4).
 */
const SAMPLE_GRID_US = 125;

/** Whether a clip is heard: an audio clip, or a video node above volume 0 (D52.4). */
function isHeard(found: TimelineClip): boolean {
  if (found.kind === 'audio') return true;
  const volume: unknown = found.clip['volume'];
  return found.clip['type'] === 'video' && typeof volume === 'number' && volume > 0;
}

function outsideClip(clipId: string, what: string): EditorError {
  return new EditorError('time-outside-clip', `${what} of the clip \`${clipId}\` (D55.4).`);
}

/**
 * The two halves of a clip cut at `atUs` (D49.1, D55.4): the first keeps its ID
 * and start, the second is a copy under `newClipId` that starts at `atUs`,
 * with a source advanced by the same amount and its animations renamed after
 * it (D39.3). A sound is cut only where both halves are heard exactly as the
 * whole; otherwise `split-not-exact`. Every key keeps its place (D30.7).
 */
function splitHalves(
  found: TimelineClip,
  atUs: number,
  newClipId: string,
  clipId: string,
): { readonly first: DocumentObject; readonly second: DocumentObject } {
  const clip = found.clip;
  const startUs = numberField(clip, 'startUs', clipId);
  const durationUs = numberField(clip, 'durationUs', clipId);
  // A subtraction, never the sum, which need not be a safe integer (D42.2).
  const offsetUs = atUs - startUs;
  if (!(offsetUs > 0 && offsetUs < durationUs)) {
    throw outsideClip(
      clipId,
      `The time ${String(atUs)} µs does not lie strictly inside the lifetime`,
    );
  }
  if (isHeard(found) && offsetUs % SAMPLE_GRID_US !== 0) {
    const below = atUs - (offsetUs % SAMPLE_GRID_US);
    throw new EditorError(
      'split-not-exact',
      `The clip \`${clipId}\` is heard, and a split ${String(offsetUs)} µs after its start is not a whole number of samples; split it at a multiple of ${String(SAMPLE_GRID_US)} µs from its start, such as ${String(below)} or ${String(below + SAMPLE_GRID_US)} µs (D55.4).`,
    );
  }
  const restUs = durationUs - offsetUs;
  // Each half keeps the map of the whole (D82.2): forwards the second half reads on from
  // the cut, reversed the first half reads on from the end of the second.
  const reversed = hasSource(found) && clip['reverse'] === true;
  const source = hasSource(found) && !reversed ? advancedSource(clip, clipId, offsetUs) : {};
  const firstSource = reversed ? advancedSource(clip, clipId, restUs) : {};
  // A sound's fades: the first half ends without a fade-out, the second starts without a
  // fade-in, and a cut inside a fade of a sound that is heard is refused (D55.4, D85.8).
  const faded = found.kind === 'audio' || (clip['type'] === 'video' && 'fadeInUs' in clip);
  if (faded && isHeard(found)) {
    const fadeInUs = numberField(clip, 'fadeInUs', clipId);
    const fadeOutUs = numberField(clip, 'fadeOutUs', clipId);
    if (fadeInUs > offsetUs || fadeOutUs > restUs) {
      throw new EditorError(
        'split-not-exact',
        `The time ${String(atUs)} µs lies inside a fade of the clip \`${clipId}\`; split it outside its fades (D55.4).`,
      );
    }
  }
  const firstFade = faded ? { fadeOutUs: 0 } : {};
  const secondFade = faded ? { fadeInUs: 0 } : {};
  if (found.kind === 'audio') {
    return {
      first: { ...clip, durationUs: offsetUs, ...firstSource, ...firstFade },
      // Its animations are copied under the second half's ID (D85.8).
      second: deepFreeze(
        renamedAnimations(
          {
            ...copyNode(clip),
            id: newClipId,
            startUs: atUs,
            durationUs: restUs,
            ...source,
            ...secondFade,
          },
          newClipId,
        ),
      ),
    };
  }
  if (phasesOf(clip).includes('out')) {
    throw new EditorError(
      'split-not-exact',
      `The text \`${clipId}\` has a text animation of phase out, which would end at the cut in the first half; change or remove it first (D69).`,
    );
  }
  return {
    first: { ...clip, durationUs: offsetUs, ...firstSource, ...firstFade },
    second: deepFreeze(
      renamedAnimations(
        entrancesAt(
          {
            ...copyNode(clip),
            id: newClipId,
            startUs: atUs,
            durationUs: restUs,
            ...source,
            ...secondFade,
          },
          startUs,
        ),
        newClipId,
      ),
    ),
  };
}

/**
 * The second half a `SplitClip` of `clipId` at `atUs` would make under
 * `newClipId` (D55.4, D82.2), by the same rules and with the same refusals:
 * `freezeFrame` adds it as the freeze frame it inserts, with the animations a
 * split copies (D82.9). Internal to the package.
 */
export function splitSecondHalf(
  document: DocumentObject,
  clipId: string,
  atUs: number,
  newClipId: string,
): DocumentObject {
  const found = locatedClip(document, clipId);
  refuseGroup(found, clipId);
  return splitHalves(found, atUs, newClipId, clipId).second;
}

/** The phase kinds of a node's text animations, in their order (D69). */
function phasesOf(node: DocumentObject): readonly unknown[] {
  const textAnimations: unknown = node['textAnimations'];
  if (!Array.isArray(textAnimations)) return [];
  return (textAnimations as readonly unknown[]).map((animation) =>
    isObject(animation) && isObject(animation['phase']) ? animation['phase']['kind'] : undefined,
  );
}

/**
 * A node's text animations of phase in as accents at `startUs`, the scene time
 * they started at: the second half of a split plays them exactly as the whole
 * did (D55.3, D69). Every key keeps its place.
 */
function entrancesAt(node: DocumentObject, startUs: number): DocumentObject {
  const textAnimations: unknown = node['textAnimations'];
  if (!Array.isArray(textAnimations)) return node;
  return {
    ...node,
    textAnimations: (textAnimations as readonly unknown[]).map((animation) =>
      isObject(animation) && isObject(animation['phase']) && animation['phase']['kind'] === 'in'
        ? { ...animation, phase: { kind: 'accent', startUs } }
        : animation,
    ),
  };
}

/** The IDs a clip holds: a node's subtree (D39.4), or the audio clip's own and its animations' (D85.8). */
function clipIds(clip: DocumentObject): readonly string[] {
  return subtreeIds(clip);
}

// The type argument makes the literal itself a `Definitions`: a missing entry and
// an entry for a type outside the union both fail compilation.
const DEFINITIONS = deepFreeze<Definitions>({
  SetNodePosition: {
    parse: parseSetNodePosition,
    edit: (document, command) =>
      onNode(document, command.nodeId, (node) => {
        const position = node['position'];
        if (!isObject(position)) {
          throw new EditorError(
            'unsupported-node',
            `The node \`${command.nodeId}\` has no position; it cannot be moved.`,
          );
        }
        const previous: CommandPosition = {
          x: coordinate(position, 'x', command.nodeId),
          y: coordinate(position, 'y', command.nodeId),
        };
        if (previous.x === command.position.x && previous.y === command.position.y) return null;
        return {
          // Spreading the originals keeps every existing field in its place (D30.7).
          node: {
            ...node,
            position: { ...position, x: command.position.x, y: command.position.y },
          },
          inverse: parseSetNodePosition({ ...command, position: previous }),
        };
      }),
  },
  SetNodeOpacity: {
    parse: parseSetNodeOpacity,
    edit: (document, command) =>
      onNode(document, command.nodeId, (node) => {
        const opacity: unknown = node['opacity'];
        if (typeof opacity !== 'number' || !Number.isFinite(opacity)) {
          throw new EditorError(
            'unsupported-node',
            `The node \`${command.nodeId}\` has no opacity; it cannot be faded.`,
          );
        }
        if (opacity === command.opacity) return null;
        return {
          node: { ...node, opacity: command.opacity },
          inverse: parseSetNodeOpacity({ ...command, opacity }),
        };
      }),
  },
  SetTextContent: {
    parse: parseSetTextContent,
    edit: (document, command) =>
      onNode(document, command.nodeId, (node) => {
        const text: unknown = node['text'];
        if (typeof text !== 'string') {
          throw new EditorError(
            'unsupported-node',
            `The node \`${command.nodeId}\` is not a text node; it has no text to replace.`,
          );
        }
        if (text === command.text) return null;
        return {
          node: { ...node, text: command.text },
          inverse: parseSetTextContent({ ...command, text }),
        };
      }),
  },
  AddNode: {
    parse: parseAddNode,
    edit(document, command) {
      const parent = findParent(document, command.parentId);
      if (parent.kind === 'unknown') {
        throw new EditorError(
          'unknown-parent',
          `The document has no scene or node \`${command.parentId}\`.`,
        );
      }
      if (parent.kind === 'no-children') {
        throw new EditorError(
          'unsupported-node',
          `The node \`${command.parentId}\` has no children; it cannot take a node.`,
        );
      }
      if (command.index > parent.list.length) {
        throw outOfRange(command.index, parent.list.length, `\`${command.parentId}\``);
      }
      // The IDs are read before the schema has seen the node, only where they are
      // well formed; the full validation judges everything else (D39.3).
      const createdIds = subtreeIds(command.node);
      refuseTaken(document, createdIds);
      return {
        document: replaceList(
          document,
          parent.address,
          inserted(parent.list, command.index, withAssetList(command.node)),
        ),
        // The node validated by now, so its `id` is an ID of the document's form.
        invert: () => parseRemoveNode({ type: 'RemoveNode', nodeId: command.node['id'] }),
        createdIds,
        removedIds: [],
      };
    },
  },
  RemoveNode: {
    parse: parseRemoveNode,
    edit(document, command) {
      const location = located(document, command.nodeId);
      // The snapshot is a frozen copy of the subtree as the document holds it now,
      // with every animation of the node and of its children (D39.5).
      const inverse = parseAddNode({
        type: 'AddNode',
        parentId: location.parentId,
        index: location.index,
        node: location.node,
      });
      return {
        document: replaceList(
          document,
          location.address,
          location.list.filter((_, at) => at !== location.index),
        ),
        invert: () => inverse,
        createdIds: [],
        removedIds: subtreeIds(location.node),
      };
    },
  },
  DuplicateNode: {
    parse: parseDuplicateNode,
    edit(document, command) {
      const location = located(document, command.nodeId);
      const copy = duplicated(location.node, command.newNodeId);
      const createdIds = subtreeIds(copy);
      refuseTaken(document, createdIds);
      return {
        // Directly after the source: the layer right above it (D39.2).
        document: replaceList(
          document,
          location.address,
          inserted(location.list, location.index + 1, copy),
        ),
        invert: () => parseRemoveNode({ type: 'RemoveNode', nodeId: command.newNodeId }),
        createdIds,
        removedIds: [],
      };
    },
  },
  ReorderNode: {
    parse: parseReorderNode,
    edit(document, command) {
      const location = located(document, command.nodeId);
      const last = location.list.length - 1;
      if (command.index > last) {
        throw outOfRange(command.index, last, `the list of \`${command.nodeId}\``);
      }
      if (command.index === location.index) return null;
      const without = location.list.filter((_, at) => at !== location.index);
      return {
        // The node itself moves, the same object (D30.7).
        document: replaceList(
          document,
          location.address,
          inserted(without, command.index, location.node),
        ),
        invert: () =>
          parseReorderNode({ type: 'ReorderNode', nodeId: command.nodeId, index: location.index }),
        createdIds: [],
        removedIds: [],
      };
    },
  },
  SetNodeScale: {
    parse: parseSetNodeScale,
    edit: (document, command) =>
      onNode(document, command.nodeId, (node) => {
        const scale = node['scale'];
        if (!isObject(scale)) {
          throw new EditorError('unsupported-node', `The node \`${command.nodeId}\` has no scale.`);
        }
        const previous = {
          x: numberField(scale, 'x', command.nodeId),
          y: numberField(scale, 'y', command.nodeId),
        };
        if (previous.x === command.scale.x && previous.y === command.scale.y) return null;
        return {
          node: { ...node, scale: { ...scale, x: command.scale.x, y: command.scale.y } },
          inverse: parseSetNodeScale({ ...command, scale: previous }),
        };
      }),
  },
  SetNodeSize: {
    parse: parseSetNodeSize,
    edit: (document, command) =>
      onNode(document, command.nodeId, (node) => {
        // The size of a text is its frame; `null` removes it (D83.10).
        if (node['type'] === 'text') return textFrameEdit(node, command);
        if (command.width === null || command.height === null) {
          throw new EditorError(
            'invalid-argument',
            `Only a text takes a size of \`null\`, which removes its frame; \`${command.nodeId}\` is not a text.`,
          );
        }
        const width = numberField(node, 'width', command.nodeId);
        const height = numberField(node, 'height', command.nodeId);
        if (width === command.width && height === command.height) return null;
        return {
          node: { ...node, width: command.width, height: command.height },
          inverse: parseSetNodeSize({ ...command, width, height }),
        };
      }),
  },
  SetNodeColor: {
    parse: parseSetNodeColor,
    edit: (document, command) =>
      onNode(document, command.nodeId, (node) => {
        const color = stringField(node, 'color', command.nodeId);
        // The parser lowercased the colour: the comparison is after it (D40.1).
        if (color === command.color) return null;
        return {
          node: { ...node, color: command.color },
          inverse: parseSetNodeColor({ ...command, color }),
        };
      }),
  },
  SetTextFontSize: {
    parse: parseSetTextFontSize,
    edit: (document, command) =>
      onNode(document, command.nodeId, (node) => {
        const fontSize = numberField(node, 'fontSize', command.nodeId);
        if (fontSize === command.fontSize) return null;
        return {
          node: { ...node, fontSize: command.fontSize },
          inverse: parseSetTextFontSize({ ...command, fontSize }),
        };
      }),
  },
  SetTextFont: {
    parse: parseSetTextFont,
    edit: (document, command) =>
      onNode(document, command.nodeId, (node) => {
        const fontAssetId = stringField(node, 'fontAssetId', command.nodeId);
        requireAsset(document, command.fontAssetId, 'font');
        if (fontAssetId === command.fontAssetId) return null;
        return {
          node: { ...node, fontAssetId: command.fontAssetId },
          inverse: parseSetTextFont({ ...command, fontAssetId }),
        };
      }),
  },
  SetImageAsset: {
    parse: parseSetImageAsset,
    edit: (document, command) =>
      onNode(document, command.nodeId, (node) => {
        // A video has an asset too, of another type and through its own command (D50.6).
        requireType(node, ['image'], command.nodeId);
        const assetId = stringField(node, 'assetId', command.nodeId);
        // An image node shows an image, or an SVG drawing as an image (D74).
        requireAsset(document, command.assetId, ['image', 'svg']);
        if (assetId === command.assetId) return null;
        return {
          node: { ...node, assetId: command.assetId },
          inverse: parseSetImageAsset({ ...command, assetId }),
        };
      }),
  },
  AddAsset: {
    parse: parseAddAsset,
    edit(document, command) {
      const assets = assetsOf(document);
      if (command.index > assets.length) {
        throw outOfRange(command.index, assets.length, 'the assets');
      }
      const createdIds = [command.asset.id];
      refuseTaken(document, createdIds);
      return {
        document: replaceAssets(document, inserted(assets, command.index, command.asset)),
        invert: () => parseRemoveAsset({ type: 'RemoveAsset', assetId: command.asset.id }),
        createdIds,
        removedIds: [],
      };
    },
  },
  RemoveAsset: {
    parse: parseRemoveAsset,
    edit(document, command) {
      const found = locateAsset(document, command.assetId);
      if (found === null) throw unknownAsset(command.assetId);
      // A frozen copy of the asset at its index, so undo restores the same bytes (D40.3).
      const inverse = parseAddAsset({ type: 'AddAsset', asset: found.asset, index: found.index });
      const candidate = replaceAssets(
        document,
        assetsOf(document).filter((_, at) => at !== found.index),
      );
      return {
        document: candidate,
        invert: () => inverse,
        createdIds: [],
        removedIds: [command.assetId],
        // The validator finds every use; no list of reference fields here (D40.4).
        refine(errors) {
          const users = assetUsers(candidate, errors, command.assetId);
          if (users === null) return null;
          return new EditorError(
            'asset-in-use',
            `The asset \`${command.assetId}\` is still used; nothing was removed.`,
            users,
          );
        },
      };
    },
  },
  AddAnimation: {
    parse: parseAddAnimation,
    edit(document, command) {
      const holder = animationHolder(document, command.nodeId);
      const animations: unknown = holder.owner['animations'];
      // Whether a node has animations is read from the node (D30.8).
      if (!Array.isArray(animations)) {
        throw new EditorError(
          'unsupported-node',
          `The node \`${command.nodeId}\` has no animations.`,
        );
      }
      const list = animations as readonly unknown[];
      if (command.index > list.length) {
        throw outOfRange(command.index, list.length, `the animations of \`${command.nodeId}\``);
      }
      // The ID and the property are read only where they are strings; every other
      // malformation is the validator's (D41.3).
      const id: unknown = command.animation['id'];
      const createdIds = typeof id === 'string' ? [id] : [];
      refuseTaken(document, createdIds);
      const property: unknown = command.animation['property'];
      const existing = list.find(
        (animation) =>
          typeof property === 'string' && isObject(animation) && animation['property'] === property,
      );
      if (isObject(existing)) {
        throw new EditorError(
          'duplicate-animation-target',
          `The node \`${command.nodeId}\` animates ${String(property)} already.`,
          [String(existing['id'])],
        );
      }
      return {
        document: holder.put({
          ...holder.owner,
          animations: inserted(list, command.index, withPath(command.animation)),
        }),
        // The animation validated by now, so its `id` is an ID of the document's form.
        invert: () => parseRemoveAnimation({ type: 'RemoveAnimation', animationId: id }),
        createdIds,
        removedIds: [],
      };
    },
  },
  RemoveAnimation: {
    parse: parseRemoveAnimation,
    edit(document, command) {
      const location = locatedAnimation(document, command.animationId);
      // A frozen copy of the whole animation at its node and index (D41.1).
      const inverse = parseAddAnimation({
        type: 'AddAnimation',
        nodeId: location.ownerId,
        index: location.index,
        animation: location.animation,
      });
      return {
        document: replaceAnimation(document, location, null),
        invert: () => inverse,
        createdIds: [],
        removedIds: [command.animationId],
      };
    },
  },
  SetOpacityKeyframe: {
    parse: parseSetOpacityKeyframe,
    edit: (document, command) =>
      setKeyframe(document, command.animationId, 'opacity', command.timeUs, {
        equals: (stored) => stored === command.opacity,
        merged: () => command.opacity,
        fresh: command.opacity,
        previous: (stored) => parseSetOpacityKeyframe({ ...command, opacity: stored }),
      }),
  },
  SetPositionKeyframe: {
    parse: parseSetPositionKeyframe,
    edit: (document, command) =>
      setKeyframe(
        document,
        command.animationId,
        'position',
        command.timeUs,
        pairValue(command.offset, (offset) => parseSetPositionKeyframe({ ...command, offset })),
      ),
  },
  SetKeyframeTangents: {
    parse: parseSetKeyframeTangents,
    edit(document, command) {
      const location = locatedAnimation(document, command.animationId);
      requireProperty(location, command.animationId, 'position');
      const keyframes = keyframesOf(location.animation);
      const at = keyframeIndex(keyframes, command.timeUs);
      const keyframe = keyframes[at];
      if (!isObject(keyframe)) throw unknownKeyframe(command.animationId, command.timeUs);
      const pointOf = (key: 'inTangent' | 'outTangent'): { x: number; y: number } => {
        const point = keyframe[key];
        return isObject(point)
          ? { x: Number(point['x']), y: Number(point['y']) }
          : { x: Number.NaN, y: Number.NaN };
      };
      const inTangent = pointOf('inTangent');
      const outTangent = pointOf('outTangent');
      const same = (a: { x: number; y: number }, b: { readonly x: number; readonly y: number }) =>
        a.x === b.x && a.y === b.y;
      if (same(inTangent, command.inTangent) && same(outTangent, command.outTangent)) return null;
      const inverse = parseSetKeyframeTangents({ ...command, inTangent, outTangent });
      return {
        // The keys keep their places; the value and the easing their identity (D94.1).
        document: withKeyframes(
          document,
          location,
          keyframes.map((stored, index) =>
            index === at
              ? { ...keyframe, inTangent: command.inTangent, outTangent: command.outTangent }
              : stored,
          ),
        ),
        invert: () => inverse,
        createdIds: [],
        removedIds: [],
      };
    },
  },
  SetPositionOrient: {
    parse: parseSetPositionOrient,
    edit(document, command) {
      const location = locatedAnimation(document, command.animationId);
      requireProperty(location, command.animationId, 'position');
      const stored: unknown = location.animation['orientToPath'];
      if (stored === command.orientToPath) return null;
      return {
        document: replaceAnimation(document, location, {
          ...location.animation,
          orientToPath: command.orientToPath,
        }),
        invert: () => parseSetPositionOrient({ ...command, orientToPath: stored === true }),
        createdIds: [],
        removedIds: [],
      };
    },
  },
  SetScaleKeyframe: {
    parse: parseSetScaleKeyframe,
    edit: (document, command) =>
      setKeyframe(
        document,
        command.animationId,
        'scale',
        command.timeUs,
        pairValue(command.factor, (factor) => parseSetScaleKeyframe({ ...command, factor })),
      ),
  },
  AddKeyframe: {
    parse: parseAddKeyframe,
    edit(document, command) {
      const location = locatedAnimation(document, command.animationId);
      const timeUs = Number(command.keyframe['timeUs']);
      const keyframes = keyframesOf(location.animation);
      if (keyframeIndex(keyframes, timeUs) >= 0) throw keyframeExists(command.animationId, timeUs);
      // A keyframe given without tangents lies on straight segments (D94.1).
      const keyframe =
        location.animation['property'] === 'position'
          ? withTangents(command.keyframe)
          : command.keyframe;
      return {
        document: withKeyframes(document, location, placedByTime(keyframes, keyframe, timeUs)),
        invert: () =>
          parseRemoveKeyframe({ type: 'RemoveKeyframe', animationId: command.animationId, timeUs }),
        createdIds: [],
        removedIds: [],
      };
    },
  },
  RemoveKeyframe: {
    parse: parseRemoveKeyframe,
    edit(document, command) {
      const location = locatedAnimation(document, command.animationId);
      const keyframes = keyframesOf(location.animation);
      const at = keyframeIndex(keyframes, command.timeUs);
      if (at < 0) throw unknownKeyframe(command.animationId, command.timeUs);
      // The minimum is the schema's, read for the animation's property (D41.4).
      const minimum = keyframeMinimum(compositionSchema, String(location.animation['property']));
      if (keyframes.length - 1 < minimum) {
        throw new EditorError(
          'too-few-keyframes',
          `The animation \`${command.animationId}\` would keep fewer than ${String(minimum)} keyframes; remove the animation instead.`,
          [command.animationId],
        );
      }
      // The exact keyframe, whatever the order of its keys, restores it (D41.3).
      const inverse = parseAddKeyframe({
        type: 'AddKeyframe',
        animationId: command.animationId,
        keyframe: keyframes[at],
      });
      return {
        document: withKeyframes(
          document,
          location,
          keyframes.filter((_, index) => index !== at),
        ),
        invert: () => inverse,
        createdIds: [],
        removedIds: [],
      };
    },
  },
  MoveKeyframe: {
    parse: parseMoveKeyframe,
    edit(document, command) {
      const location = locatedAnimation(document, command.animationId);
      const keyframes = keyframesOf(location.animation);
      const at = keyframeIndex(keyframes, command.timeUs);
      const keyframe = keyframes[at];
      if (!isObject(keyframe)) throw unknownKeyframe(command.animationId, command.timeUs);
      if (command.toTimeUs === command.timeUs) return null;
      if (keyframeIndex(keyframes, command.toTimeUs) >= 0) {
        throw keyframeExists(command.animationId, command.toTimeUs);
      }
      // A new keyframe object with its keys in their order; its value keeps its identity.
      const moved = { ...keyframe, timeUs: command.toTimeUs };
      const rest = keyframes.filter((_, index) => index !== at);
      return {
        document: withKeyframes(document, location, placedByTime(rest, moved, command.toTimeUs)),
        invert: () =>
          parseMoveKeyframe({
            type: 'MoveKeyframe',
            animationId: command.animationId,
            timeUs: command.toTimeUs,
            toTimeUs: command.timeUs,
          }),
        createdIds: [],
        removedIds: [],
      };
    },
  },
  SetKeyframeEasing: {
    parse: parseSetKeyframeEasing,
    edit(document, command) {
      const location = locatedAnimation(document, command.animationId);
      const keyframes = keyframesOf(location.animation);
      const at = keyframeIndex(keyframes, command.timeUs);
      const keyframe = keyframes[at];
      if (!isObject(keyframe)) throw unknownKeyframe(command.animationId, command.timeUs);
      const easing: unknown = keyframe['easing'];
      if (isObject(easing) && sameData(easing, command.easing)) return null;
      // A frozen copy of the easing as it was, so undo restores the same bytes (D30).
      const inverse = parseSetKeyframeEasing({ ...command, easing });
      return {
        document: withKeyframes(
          document,
          location,
          keyframes.map((stored, index) =>
            index === at ? { ...keyframe, easing: command.easing } : stored,
          ),
        ),
        invert: () => inverse,
        createdIds: [],
        removedIds: [],
      };
    },
  },
  SetKeyframeValue: {
    parse: parseSetKeyframeValue,
    edit(document, command) {
      const location = locatedAnimation(document, command.animationId);
      const property: unknown = location.animation['property'];
      const generic = GENERIC_KEYFRAME_PROPERTIES.find((row) => row === property);
      if (generic === undefined) {
        throw new EditorError(
          'use-typed-command',
          `The animation \`${command.animationId}\` animates ${String(property)}, whose keyframes are set by its own command.`,
        );
      }
      const value = normalizedKeyframeValue(generic, command.value);
      return setKeyframe(document, command.animationId, generic, command.timeUs, {
        equals: (stored) => sameData(stored, value),
        // An object is spread over the stored one, so its keys keep their order (D41.3).
        merged: (stored) => (isObject(stored) && isObject(value) ? { ...stored, ...value } : value),
        fresh: value,
        previous: (stored) =>
          parseSetKeyframeValue({ ...command, value: stored as KeyframeValueData }),
      });
    },
  },
  SetNodeLifetime: {
    parse: parseSetNodeLifetime,
    edit: (document, command) =>
      onNode(document, command.nodeId, (node) => {
        // Read from the node (D30.8): every node of schema 0.2 has both fields.
        const startUs = numberField(node, 'startUs', command.nodeId);
        const durationUs = numberField(node, 'durationUs', command.nodeId);
        if (startUs === command.startUs && durationUs === command.durationUs) return null;
        return {
          // The two keys keep their places, and every other value its identity (D42.10).
          node: { ...node, startUs: command.startUs, durationUs: command.durationUs },
          inverse: parseSetNodeLifetime({ ...command, startUs, durationUs }),
        };
      }),
  },
  SetNodeFit: {
    parse: parseSetNodeFit,
    edit: (document, command) =>
      onNode(document, command.nodeId, (node) => {
        requireType(node, ['image', 'video', 'instance'], command.nodeId);
        const fit = stringField(node, 'fit', command.nodeId);
        if (fit === command.fit) return null;
        return {
          node: { ...node, fit: command.fit },
          inverse: parseSetNodeFit({ ...command, fit }),
        };
      }),
  },
  SetNodeFocus: {
    parse: parseSetNodeFocus,
    edit: (document, command) =>
      onNode(document, command.nodeId, (node) => {
        requireType(node, ['image', 'video'], command.nodeId);
        const focus = pointField(node, 'focus', command.nodeId);
        if (focus.x === command.focus.x && focus.y === command.focus.y) return null;
        return {
          // `focus` keeps its place, and every other value its identity (D42.10).
          node: { ...node, focus: command.focus },
          inverse: parseSetNodeFocus({ ...command, focus }),
        };
      }),
  },
  SetNodeRotation: {
    parse: parseSetNodeRotation,
    edit: (document, command) =>
      onNode(document, command.nodeId, (node) => {
        const rotation = numberField(node, 'rotation', command.nodeId);
        if (rotation === command.rotation) return null;
        return {
          node: { ...node, rotation: command.rotation },
          inverse: parseSetNodeRotation({ ...command, rotation }),
        };
      }),
  },
  SetNodeOrigin: {
    parse: parseSetNodeOrigin,
    edit: (document, command) =>
      onNode(document, command.nodeId, (node) => {
        const origin = pointField(node, 'origin', command.nodeId);
        if (origin.x === command.origin.x && origin.y === command.origin.y) return null;
        return {
          // The position is not touched: the origin moves nothing by itself (D68).
          node: { ...node, origin: command.origin },
          inverse: parseSetNodeOrigin({ ...command, origin }),
        };
      }),
  },
  SetNodeFlip: {
    parse: parseSetNodeFlip,
    edit: (document, command) =>
      onNode(document, command.nodeId, (node) => {
        const stored = node['flip'];
        if (
          !isObject(stored) ||
          typeof stored['x'] !== 'boolean' ||
          typeof stored['y'] !== 'boolean'
        ) {
          throw new EditorError('unsupported-node', `The node \`${command.nodeId}\` has no flip.`);
        }
        const flip = { x: stored['x'], y: stored['y'] };
        if (flip.x === command.flip.x && flip.y === command.flip.y) return null;
        return {
          // The box, the position, and the origin are not touched (D89.3).
          node: { ...node, flip: command.flip },
          inverse: parseSetNodeFlip({ ...command, flip }),
        };
      }),
  },
  SetNodeCorners: {
    parse: parseSetNodeCorners,
    edit: (document, command) =>
      onNode(document, command.nodeId, (node) => {
        const stored = node['corners'];
        const keys = ['topLeft', 'topRight', 'bottomRight', 'bottomLeft'] as const;
        const pointOf = (key: (typeof keys)[number]): { x: unknown; y: unknown } => {
          const point = isObject(stored) ? stored[key] : undefined;
          if (!isObject(point)) {
            throw new EditorError(
              'unsupported-node',
              `The node \`${command.nodeId}\` has no corners.`,
            );
          }
          return { x: point['x'], y: point['y'] };
        };
        const corners = {
          topLeft: pointOf('topLeft'),
          topRight: pointOf('topRight'),
          bottomRight: pointOf('bottomRight'),
          bottomLeft: pointOf('bottomLeft'),
        };
        const same = keys.every(
          (key) =>
            corners[key].x === command.corners[key].x && corners[key].y === command.corners[key].y,
        );
        if (same) return null;
        return {
          // The transform and the box are not touched (D91.1).
          node: { ...node, corners: command.corners },
          inverse: parseSetNodeCorners({ ...command, corners }),
        };
      }),
  },
  SetNodeCrop: {
    parse: parseSetNodeCrop,
    edit: (document, command) =>
      onNode(document, command.nodeId, (node) => {
        requireType(node, ['image', 'video'], command.nodeId);
        const stored = node['crop'];
        if (!isObject(stored)) {
          throw new EditorError('unsupported-node', `The node \`${command.nodeId}\` has no crop.`);
        }
        const crop = {
          top: numberField(stored, 'top', command.nodeId),
          right: numberField(stored, 'right', command.nodeId),
          bottom: numberField(stored, 'bottom', command.nodeId),
          left: numberField(stored, 'left', command.nodeId),
        };
        if (sameData(crop, command.crop)) return null;
        return {
          node: { ...node, crop: command.crop },
          inverse: parseSetNodeCrop({ ...command, crop }),
        };
      }),
  },
  SetNodeCornerRadius: {
    parse: parseSetNodeCornerRadius,
    edit: (document, command) =>
      onNode(document, command.nodeId, (node) => {
        requireType(node, ['image', 'video'], command.nodeId);
        const cornerRadius = numberField(node, 'cornerRadius', command.nodeId);
        if (cornerRadius === command.cornerRadius) return null;
        return {
          node: { ...node, cornerRadius: command.cornerRadius },
          inverse: parseSetNodeCornerRadius({ ...command, cornerRadius }),
        };
      }),
  },
  SetVideoAsset: {
    parse: parseSetVideoAsset,
    edit: (document, command) =>
      onNode(document, command.nodeId, (node) => {
        requireType(node, ['video'], command.nodeId);
        const assetId = stringField(node, 'assetId', command.nodeId);
        requireAsset(document, command.assetId, 'video');
        if (assetId === command.assetId) return null;
        // An element's input holds the asset of a bound video: the binding is named first (D104.6).
        const bound = assetIdBindings(document, command.nodeId, 'asset');
        if (bound.length > 0) {
          throw new EditorError(
            'binding-in-use',
            `The video node \`${command.nodeId}\` shows the asset of an input of its element; give an instance another value with SetInstanceInput, or replace the definition with ReplaceDefinition (D77, D104.6).`,
            bound,
          );
        }
        // The alpha was made for the frames of the asset it leaves (D99.8).
        const alpha: unknown = node['alpha'];
        if (isObject(alpha) && alpha['kind'] !== 'none') {
          throw new EditorError(
            'video-alpha-invalid',
            `The video node \`${command.nodeId}\` has an alpha, made for the asset it shows; set its alpha to none with SetVideoAlpha first, and the new alpha after, in the same transaction (D99.8).`,
            [command.nodeId],
          );
        }
        return {
          node: { ...node, assetId: command.assetId },
          inverse: parseSetVideoAsset({ ...command, assetId }),
        };
      }),
  },
  SetVideoAlpha: {
    parse: parseSetVideoAlpha,
    edit: (document, command) =>
      onNode(document, command.nodeId, (node) => {
        requireType(node, ['video'], command.nodeId);
        // The asset must exist and be a video; the validation judges the rest (D99.8).
        const named: unknown = command.alpha['assetId'];
        if (command.alpha['kind'] === 'video' && typeof named === 'string') {
          requireAsset(document, named, 'video');
        }
        const alpha: unknown = node['alpha'];
        if (sameData(alpha, command.alpha)) return null;
        return {
          node: { ...node, alpha: command.alpha },
          inverse: parseSetVideoAlpha({ ...command, alpha }),
        };
      }),
  },
  SetVideoSource: {
    parse: parseSetVideoSource,
    edit: (document, command) =>
      onNode(document, command.nodeId, (node) => {
        requireType(node, ['video'], command.nodeId);
        const sourceStartUs = numberField(node, 'sourceStartUs', command.nodeId);
        if (sourceStartUs === command.sourceStartUs) return null;
        return {
          node: { ...node, sourceStartUs: command.sourceStartUs },
          inverse: parseSetVideoSource({ ...command, sourceStartUs }),
        };
      }),
  },
  SetVideoVolume: {
    parse: parseSetVideoVolume,
    edit: (document, command) =>
      onNode(document, command.nodeId, (node) => {
        requireType(node, ['video'], command.nodeId);
        const volume = numberField(node, 'volume', command.nodeId);
        if (volume === command.volume) return null;
        return {
          node: { ...node, volume: command.volume },
          inverse: parseSetVideoVolume({ ...command, volume }),
        };
      }),
  },
  AddAudioClip: {
    parse: parseAddAudioClip,
    edit(document, command) {
      const clips = clipListOf(document, null);
      if (command.index > clips.length) {
        throw outOfRange(command.index, clips.length, 'the clips');
      }
      // The ID is read only where it is a string; every other malformation is the validator's.
      const id: unknown = command.clip['id'];
      // The clip and its animations (D85.8).
      const createdIds = subtreeIds(command.clip);
      refuseTaken(document, createdIds);
      return {
        document: replaceClipList(document, null, inserted(clips, command.index, command.clip)),
        // The clip validated by now, so its `id` is an ID of the document's form.
        invert: () => parseRemoveAudioClip({ type: 'RemoveAudioClip', clipId: id }),
        createdIds,
        removedIds: [],
      };
    },
  },
  RemoveAudioClip: {
    parse: parseRemoveAudioClip,
    edit(document, command) {
      const found = locateClip(document, command.clipId);
      if (found === null) {
        throw new EditorError(
          'unknown-clip',
          `The document has no audio clip \`${command.clipId}\`.`,
        );
      }
      // A frozen copy of the whole clip at its index in its own list, so undo restores
      // the same bytes in the same place (D54.5).
      const scene = found.owner === null ? null : holderAt(document, found.owner);
      const inverse =
        found.owner === null || !isObject(scene)
          ? parseAddAudioClip({ type: 'AddAudioClip', index: found.index, clip: found.clip })
          : parseAddSceneAudioClip({
              type: 'AddSceneAudioClip',
              sceneId: scene['id'],
              index: found.index,
              clip: found.clip,
            });
      return {
        document: replaceClipList(
          document,
          found.owner,
          clipListOf(document, found.owner).filter((_, at) => at !== found.index),
        ),
        invert: () => inverse,
        createdIds: [],
        removedIds: subtreeIds(found.clip),
      };
    },
  },
  SetClipVolume: {
    parse: parseSetClipVolume,
    edit: (document, command) =>
      onClip(document, command.clipId, (clip) => {
        const volume = numberField(clip, 'volume', command.clipId);
        if (volume === command.volume) return null;
        return {
          clip: { ...clip, volume: command.volume },
          inverse: parseSetClipVolume({ ...command, volume }),
        };
      }),
  },
  SetClipFades: {
    parse: parseSetClipFades,
    edit(document, command) {
      // The fades of an audio clip or of a video node, a node looked up first (D85.8).
      const faded = (
        holder: DocumentObject,
      ): { readonly faded: DocumentObject; readonly inverse: Command } | null => {
        const fadeInUs = numberField(holder, 'fadeInUs', command.clipId);
        const fadeOutUs = numberField(holder, 'fadeOutUs', command.clipId);
        if (fadeInUs === command.fadeInUs && fadeOutUs === command.fadeOutUs) return null;
        return {
          faded: { ...holder, fadeInUs: command.fadeInUs, fadeOutUs: command.fadeOutUs },
          inverse: parseSetClipFades({ ...command, fadeInUs, fadeOutUs }),
        };
      };
      if (findNode(document, command.clipId) !== null) {
        return onNode(document, command.clipId, (node) => {
          requireType(node, ['video'], command.clipId);
          const edit = faded(node);
          return edit === null ? null : { node: edit.faded, inverse: edit.inverse };
        });
      }
      if (locateClip(document, command.clipId) === null) {
        throw new EditorError(
          'unknown-clip',
          `The document has no audio clip or video node \`${command.clipId}\`.`,
        );
      }
      return onClip(document, command.clipId, (clip) => {
        const edit = faded(clip);
        return edit === null ? null : { clip: edit.faded, inverse: edit.inverse };
      });
    },
  },
  SetClipSource: {
    parse: parseSetClipSource,
    edit: (document, command) =>
      onClip(document, command.clipId, (clip) => {
        const assetId = stringField(clip, 'assetId', command.clipId);
        const sourceStartUs = numberField(clip, 'sourceStartUs', command.clipId);
        requireAsset(document, command.assetId, 'audio');
        if (assetId === command.assetId && sourceStartUs === command.sourceStartUs) return null;
        return {
          clip: { ...clip, assetId: command.assetId, sourceStartUs: command.sourceStartUs },
          inverse: parseSetClipSource({ ...command, assetId, sourceStartUs }),
        };
      }),
  },
  AddScene: {
    parse: parseAddScene,
    edit(document, command) {
      const scenes = scenesOf(document);
      if (command.index > scenes.length) {
        throw outOfRange(command.index, scenes.length, 'the scenes');
      }
      const createdIds = sceneIds(command.scene);
      refuseTaken(document, createdIds);
      const id: unknown = command.scene['id'];
      return {
        document: withScenes(
          document,
          inserted(scenes, command.index, command.scene),
          sceneDuration(command.scene),
        ),
        // The scene validated by now, so its `id` is an ID of the document's form.
        invert: () => parseRemoveScene({ type: 'RemoveScene', sceneId: id }),
        createdIds,
        removedIds: [],
      };
    },
  },
  RemoveScene: {
    parse: parseRemoveScene,
    edit(document, command) {
      const found = locatedScene(document, command.sceneId);
      const scenes = scenesOf(document);
      if (scenes.length === 1) {
        throw new EditorError(
          'last-scene',
          `The scene \`${command.sceneId}\` is the only scene; a composition has at least one (D49.3).`,
        );
      }
      // A frozen copy of the whole scene at its index, so undo restores the same bytes (D30).
      const inverse = parseAddScene({ type: 'AddScene', index: found.index, scene: found.scene });
      return {
        document: withScenes(
          document,
          scenes.filter((_, at) => at !== found.index),
          -sceneDuration(found.scene),
        ),
        invert: () => inverse,
        createdIds: [],
        removedIds: sceneIds(found.scene),
      };
    },
  },
  DuplicateScene: {
    parse: parseDuplicateScene,
    edit(document, command) {
      const found = locatedScene(document, command.sceneId);
      const copy = duplicatedScene(found.scene, command.newSceneId);
      const createdIds = sceneIds(copy);
      refuseTaken(document, createdIds);
      return {
        // Directly after the source (D54.5).
        document: withScenes(
          document,
          inserted(scenesOf(document), found.index + 1, copy),
          sceneDuration(copy),
        ),
        invert: () => parseRemoveScene({ type: 'RemoveScene', sceneId: command.newSceneId }),
        createdIds,
        removedIds: [],
      };
    },
  },
  ReorderScene: {
    parse: parseReorderScene,
    edit(document, command) {
      const found = locatedScene(document, command.sceneId);
      const scenes = scenesOf(document);
      const last = scenes.length - 1;
      if (command.index > last) throw outOfRange(command.index, last, 'the scenes');
      if (command.index === found.index) return null;
      const without = scenes.filter((_, at) => at !== found.index);
      return {
        // The scene itself moves, the same object (D30.7); the sum of durations stays.
        document: replaceScenes(document, inserted(without, command.index, found.scene)),
        invert: () =>
          parseReorderScene({
            type: 'ReorderScene',
            sceneId: command.sceneId,
            index: found.index,
          }),
        createdIds: [],
        removedIds: [],
      };
    },
  },
  SetSceneDuration: {
    parse: parseSetSceneDuration,
    edit(document, command) {
      const found = locatedScene(document, command.sceneId);
      const durationUs = numberField(found.scene, 'durationUs', command.sceneId);
      if (durationUs === command.durationUs) return null;
      const scenes = scenesOf(document).map((scene, at) =>
        at === found.index ? { ...found.scene, durationUs: command.durationUs } : scene,
      );
      return {
        document: withScenes(document, scenes, command.durationUs - durationUs),
        invert: () => parseSetSceneDuration({ ...command, durationUs }),
        createdIds: [],
        removedIds: [],
      };
    },
  },
  MoveNodeToScene: {
    parse: parseMoveNodeToScene,
    edit(document, command) {
      const location = located(document, command.nodeId);
      if (location.address.groupIndex !== null) {
        throw new EditorError(
          'unsupported-node',
          `The node \`${command.nodeId}\` is a child of a group; it moves with its group (D49.3).`,
        );
      }
      if (location.address.holder.holder !== 'scenes') {
        throw new EditorError(
          'unsupported-node',
          `The node \`${command.nodeId}\` lies in a definition; only a node of a scene moves to a scene (D76).`,
        );
      }
      const target = locatedScene(document, command.sceneId);
      const from = location.address.holder.index;
      const source = scenesOf(document)[from];
      const sourceId = isObject(source) ? source['id'] : undefined;
      const inverse = (): Command =>
        parseMoveNodeToScene({
          type: 'MoveNodeToScene',
          nodeId: command.nodeId,
          sceneId: sourceId,
          index: location.index,
        });
      const targetNodes = target.index === from ? location.list : listOf(target.scene);
      const last = target.index === from ? targetNodes.length - 1 : targetNodes.length;
      if (command.index > last) {
        throw outOfRange(command.index, last, `the nodes of \`${command.sceneId}\``);
      }
      if (target.index === from) {
        if (command.index === location.index) return null;
        const without = location.list.filter((_, at) => at !== location.index);
        return {
          document: replaceList(
            document,
            location.address,
            inserted(without, command.index, location.node),
          ),
          invert: inverse,
          createdIds: [],
          removedIds: [],
        };
      }
      // The node itself moves, the same object, with its scene times (D49.3, D30.7).
      const scenes = scenesOf(document).map((scene, at) => {
        if (!isObject(scene)) return scene;
        if (at === from) {
          return { ...scene, nodes: location.list.filter((_, index) => index !== location.index) };
        }
        if (at === target.index) {
          return { ...scene, nodes: inserted(targetNodes, command.index, location.node) };
        }
        return scene;
      });
      return {
        document: replaceScenes(document, scenes),
        invert: inverse,
        createdIds: [],
        removedIds: [],
      };
    },
  },
  AddSceneAudioClip: {
    parse: parseAddSceneAudioClip,
    edit(document, command) {
      // The scene or the definition with that ID: a definition holds clips too (D76).
      const owner = locatedHolder(document, command.sceneId).address;
      const clips = clipListOf(document, owner);
      if (command.index > clips.length) {
        throw outOfRange(command.index, clips.length, `the clips of \`${command.sceneId}\``);
      }
      const id: unknown = command.clip['id'];
      // The clip and its animations (D85.8).
      const createdIds = subtreeIds(command.clip);
      refuseTaken(document, createdIds);
      return {
        document: replaceClipList(document, owner, inserted(clips, command.index, command.clip)),
        invert: () => parseRemoveAudioClip({ type: 'RemoveAudioClip', clipId: id }),
        createdIds,
        removedIds: [],
      };
    },
  },
  MoveClip: {
    parse: parseMoveClip,
    edit(document, command) {
      const found = locatedClip(document, command.clipId);
      const startUs = numberField(found.clip, 'startUs', command.clipId);
      if (startUs === command.startUs) return null;
      const deltaUs = command.startUs - startUs;
      let clip: DocumentObject = { ...found.clip, startUs: command.startUs };
      if (found.kind === 'node') {
        // The content moves with the clip: its keyframes and words, and a group's children
        // with theirs (D55.3, D57.5).
        clip = shiftedWords(shiftedAnimations(clip, deltaUs), deltaUs);
        const children: unknown = clip['children'];
        if (Array.isArray(children)) {
          clip = {
            ...clip,
            children: (children as readonly unknown[]).map((child) => {
              if (!isObject(child)) return child;
              const childStart = numberField(child, 'startUs', String(child['id']));
              return shiftedAnimations({ ...child, startUs: childStart + deltaUs }, deltaUs);
            }),
          };
        }
      } else {
        // An audio clip's volume keyframes move with it (D85.8).
        clip = shiftedAnimations(clip, deltaUs);
      }
      return {
        document: withClip(document, found, clip),
        invert: () => parseMoveClip({ ...command, startUs }),
        createdIds: [],
        removedIds: [],
      };
    },
  },
  TrimClipStart: {
    parse: parseTrimClipStart,
    edit(document, command) {
      const found = locatedClip(document, command.clipId);
      const startUs = numberField(found.clip, 'startUs', command.clipId);
      const durationUs = numberField(found.clip, 'durationUs', command.clipId);
      if (startUs === command.startUs) return null;
      const deltaUs = command.startUs - startUs;
      if (deltaUs >= durationUs) {
        throw outsideClip(
          command.clipId,
          `A start at ${String(command.startUs)} µs leaves no duration`,
        );
      }
      let clip: DocumentObject = {
        ...found.clip,
        startUs: command.startUs,
        durationUs: durationUs - deltaUs,
      };
      // Forwards the map advances by the trim; reversed it is unchanged, since the start
      // of the lifetime shows the end of the range (D82.2).
      if (hasSource(found) && found.clip['reverse'] !== true) {
        clip = { ...clip, ...advancedSource(found.clip, command.clipId, deltaUs) };
      }
      return {
        document: withClip(document, found, clip),
        invert: () => parseTrimClipStart({ ...command, startUs }),
        createdIds: [],
        removedIds: [],
      };
    },
  },
  TrimClipEnd: {
    parse: parseTrimClipEnd,
    edit(document, command) {
      const found = locatedClip(document, command.clipId);
      const startUs = numberField(found.clip, 'startUs', command.clipId);
      const durationUs = numberField(found.clip, 'durationUs', command.clipId);
      const newDurationUs = command.endUs - startUs;
      if (newDurationUs <= 0) {
        throw outsideClip(
          command.clipId,
          `An end at ${String(command.endUs)} µs leaves no duration`,
        );
      }
      if (newDurationUs === durationUs) return null;
      // The inverse names the old end, which must itself be a time (D55.2).
      if (durationUs > Number.MAX_SAFE_INTEGER - startUs) {
        throw outsideClip(command.clipId, 'The end lies past the largest time and cannot be named');
      }
      const endUs = startUs + durationUs;
      // Reversed, the end of the lifetime shows the start of the range: the map advances by
      // the opposite of the change (D82.2).
      const source =
        hasSource(found) && found.clip['reverse'] === true
          ? advancedSource(found.clip, command.clipId, durationUs - newDurationUs)
          : {};
      return {
        document: withClip(document, found, {
          ...found.clip,
          durationUs: newDurationUs,
          ...source,
        }),
        invert: () => parseTrimClipEnd({ ...command, endUs }),
        createdIds: [],
        removedIds: [],
      };
    },
  },
  SplitClip: {
    parse: parseSplitClip,
    edit(document, command) {
      const found = locatedClip(document, command.clipId);
      refuseGroup(found, command.clipId);
      const { first, second } = splitHalves(found, command.atUs, command.newClipId, command.clipId);
      const createdIds = clipIds(second);
      refuseTaken(document, createdIds);
      const items = found.items.map((item, at) => (at === found.index ? first : item));
      return {
        // The second half directly after the first: the layer right above it (D55.4).
        document: found.put(document, inserted(items, found.index + 1, second)),
        invert: () =>
          parseJoinClips({
            type: 'JoinClips',
            clipId: command.clipId,
            nextClipId: command.newClipId,
          }),
        createdIds,
        removedIds: [],
      };
    },
  },
  JoinClips: {
    parse: parseJoinClips,
    edit(document, command) {
      const found = locatedClip(document, command.clipId);
      const next = locatedClip(document, command.nextClipId);
      refuseGroup(found, command.clipId);
      const notJoinable = (why: string): EditorError =>
        new EditorError('clips-not-joinable', `The clip \`${command.nextClipId}\` ${why} (D55.5).`);
      if (next.list !== found.list || next.index !== found.index + 1) {
        throw notJoinable(`is not directly after \`${command.clipId}\` in the same list`);
      }
      const startUs = numberField(found.clip, 'startUs', command.clipId);
      const durationUs = numberField(found.clip, 'durationUs', command.clipId);
      const nextStartUs = numberField(next.clip, 'startUs', command.nextClipId);
      const nextDurationUs = numberField(next.clip, 'durationUs', command.nextClipId);
      if (nextStartUs - startUs !== durationUs) {
        throw notJoinable(`does not start where \`${command.clipId}\` ends`);
      }
      // A reversed clip's map is that of its second half, which a split leaves unchanged (D82.2).
      const reversed = hasSource(found) && found.clip['reverse'] === true;
      const joined: DocumentObject = {
        ...found.clip,
        durationUs: durationUs + nextDurationUs,
        ...(reversed
          ? {
              sourceStartUs: next.clip['sourceStartUs'],
              sourceStartRemainder: next.clip['sourceStartRemainder'],
            }
          : {}),
        // The second's fade-out, of an audio clip or a video's sound (D85.8).
        ...(found.kind === 'audio' || (found.clip['type'] === 'video' && 'fadeOutUs' in found.clip)
          ? { fadeOutUs: numberField(next.clip, 'fadeOutUs', command.nextClipId) }
          : {}),
      };
      // Joined only when splitting the joined clip again gives both clips back,
      // byte for byte: then the inverse restores the document exactly (D55.5).
      let halves: ReturnType<typeof splitHalves>;
      try {
        halves = splitHalves(
          { ...found, clip: joined },
          nextStartUs,
          command.nextClipId,
          command.clipId,
        );
      } catch (reason) {
        if (reason instanceof EditorError)
          throw notJoinable(`cannot be split off again: ${reason.message}`);
        throw reason;
      }
      if (
        JSON.stringify(halves.first) !== JSON.stringify(found.clip) ||
        JSON.stringify(halves.second) !== JSON.stringify(next.clip)
      ) {
        throw notJoinable(`is not what a split of the joined clip would make`);
      }
      const items = found.items
        .filter((_, at) => at !== next.index)
        .map((item, at) => (at === found.index ? joined : item));
      return {
        document: found.put(document, items),
        invert: () =>
          parseSplitClip({
            type: 'SplitClip',
            clipId: command.clipId,
            atUs: nextStartUs,
            newClipId: command.nextClipId,
          }),
        createdIds: [],
        removedIds: clipIds(next.clip),
      };
    },
  },
  SetClipSpeed: {
    parse: parseSetClipSpeed,
    edit(document, command) {
      const found = mappedClip(document, command.clipId);
      const timing = timingOf(found.clip, command.clipId);
      const speed = command.speed;
      if (speed.num === 0 && found.kind === 'audio') {
        throw speedInvalid(
          command.clipId,
          `The audio clip \`${command.clipId}\` cannot be frozen: x0 is a freeze frame of a video, and silence is a gap, not a clip (D82.3).`,
        );
      }
      if (speed.num === 0 && timing.reverse) {
        throw speedInvalid(
          command.clipId,
          `The clip \`${command.clipId}\` is reversed, and a freeze frame has no direction: set reverse to false first (D82.3).`,
        );
      }
      const durationUs = command.durationUs ?? coveringDuration(timing, speed, command.clipId);
      // The remainder keeps its fraction of a microsecond in units of the new den, rounded down.
      const sourceStartRemainder =
        command.sourceStartRemainder ??
        Number(
          (BigInt(timing.sourceStartRemainder) * BigInt(speed.den)) / BigInt(timing.speed.den),
        );
      if (sourceStartRemainder >= speed.den) {
        throw speedInvalid(
          command.clipId,
          `The remainder ${String(sourceStartRemainder)} is not below the denominator ${String(speed.den)} of the speed (D82.1).`,
        );
      }
      if (
        speed.num === timing.speed.num &&
        speed.den === timing.speed.den &&
        durationUs === timing.durationUs &&
        sourceStartRemainder === timing.sourceStartRemainder
      ) {
        return null;
      }
      return {
        // Every key keeps its place; the start, the source start, and the direction stay (D82.9).
        document: withClip(document, found, {
          ...found.clip,
          durationUs,
          sourceStartRemainder,
          speed: { num: speed.num, den: speed.den },
        }),
        invert: () =>
          parseSetClipSpeed({
            type: 'SetClipSpeed',
            clipId: command.clipId,
            speed: timing.speed,
            durationUs: timing.durationUs,
            sourceStartRemainder: timing.sourceStartRemainder,
          }),
        createdIds: [],
        removedIds: [],
      };
    },
  },
  SetClipReverse: {
    parse: parseSetClipReverse,
    edit(document, command) {
      const found = mappedClip(document, command.clipId);
      const timing = timingOf(found.clip, command.clipId);
      if (timing.reverse === command.reverse) return null;
      if (timing.speed.num === 0) {
        throw speedInvalid(
          command.clipId,
          `The clip \`${command.clipId}\` is a freeze frame, which has no direction; give it a speed first (D82.3).`,
        );
      }
      return {
        // The same fields show the same source range in either direction (D82.1).
        document: withClip(document, found, { ...found.clip, reverse: command.reverse }),
        invert: () => parseSetClipReverse({ ...command, reverse: timing.reverse }),
        createdIds: [],
        removedIds: [],
      };
    },
  },
  AddSceneTransition: {
    parse: parseAddSceneTransition,
    edit(document, command) {
      const transitions = transitionListOf(document, null);
      if (command.index > transitions.length) {
        throw outOfRange(command.index, transitions.length, 'the scene transitions');
      }
      const createdIds = transitionIds(command.transition);
      refuseTaken(document, createdIds);
      const id: unknown = command.transition['id'];
      return {
        // The incoming scene starts earlier by the transition's duration (D49.3, D56.2).
        document: withDuration(
          replaceTransitionList(
            document,
            null,
            inserted(transitions, command.index, command.transition),
          ),
          -transitionDuration(command.transition),
        ),
        // The transition validated by now, so its `id` is an ID of the document's form.
        invert: () => parseRemoveTransition({ type: 'RemoveTransition', transitionId: id }),
        createdIds,
        removedIds: [],
      };
    },
  },
  AddClipTransition: {
    parse: parseAddClipTransition,
    edit(document, command) {
      // The scene or the definition with that ID: a definition holds clips too (D76).
      const owner = locatedHolder(document, command.sceneId).address;
      const transitions = transitionListOf(document, owner);
      if (command.index > transitions.length) {
        throw outOfRange(
          command.index,
          transitions.length,
          `the transitions of \`${command.sceneId}\``,
        );
      }
      const createdIds = transitionIds(command.transition);
      refuseTaken(document, createdIds);
      const id: unknown = command.transition['id'];
      return {
        document: replaceTransitionList(
          document,
          owner,
          inserted(transitions, command.index, command.transition),
        ),
        invert: () => parseRemoveTransition({ type: 'RemoveTransition', transitionId: id }),
        createdIds,
        removedIds: [],
      };
    },
  },
  RemoveTransition: {
    parse: parseRemoveTransition,
    edit(document, command) {
      const found = locatedTransition(document, command.transitionId);
      const scene = found.owner === null ? null : holderAt(document, found.owner);
      // A frozen copy of the whole transition at its index in its own list, so undo
      // restores the same bytes in the same place (D30, D56.6).
      const inverse =
        found.owner === null || !isObject(scene)
          ? parseAddSceneTransition({
              type: 'AddSceneTransition',
              index: found.index,
              transition: found.transition,
            })
          : parseAddClipTransition({
              type: 'AddClipTransition',
              sceneId: scene['id'],
              index: found.index,
              transition: found.transition,
            });
      const removed = replaceTransitionList(
        document,
        found.owner,
        transitionListOf(document, found.owner).filter((_, at) => at !== found.index),
      );
      return {
        document:
          found.owner === null
            ? withDuration(removed, transitionDuration(found.transition))
            : removed,
        invert: () => inverse,
        createdIds: [],
        removedIds: [command.transitionId],
      };
    },
  },
  SetTransitionDuration: {
    parse: parseSetTransitionDuration,
    edit(document, command) {
      const found = locatedTransition(document, command.transitionId);
      const durationUs = numberField(found.transition, 'durationUs', command.transitionId);
      if (durationUs === command.durationUs) return null;
      const deltaUs = command.durationUs - durationUs;
      const transitions = transitionListOf(document, found.owner).map((transition, at) =>
        at === found.index ? { ...found.transition, durationUs: command.durationUs } : transition,
      );
      let edited = replaceTransitionList(document, found.owner, transitions);
      if (found.owner === null) {
        // Every later scene starts earlier by the change (D49.3, D56.2).
        edited = withDuration(edited, -deltaUs);
      } else {
        // The outgoing clip ends durationUs after the incoming one starts (D49.4, D56.6).
        const fromId = stringField(found.transition, 'fromNodeId', command.transitionId);
        const from = findNode(edited, fromId);
        if (from === null) throw unknownNode(fromId);
        const fromDuration = numberField(from, 'durationUs', fromId);
        edited = replaceNode(edited, fromId, { ...from, durationUs: fromDuration + deltaUs });
      }
      return {
        document: edited,
        invert: () => parseSetTransitionDuration({ ...command, durationUs }),
        createdIds: [],
        removedIds: [],
      };
    },
  },
  SetTransitionEffect: {
    parse: parseSetTransitionEffect,
    edit(document, command) {
      const found = locatedTransition(document, command.transitionId);
      const effect: unknown = found.transition['effect'];
      if (isObject(effect) && sameData(effect, command.effect)) return null;
      // A frozen copy of the effect as it was, so undo restores the same bytes (D30).
      const inverse = parseSetTransitionEffect({
        type: 'SetTransitionEffect',
        transitionId: command.transitionId,
        effect,
      });
      const transitions = transitionListOf(document, found.owner).map((transition, at) =>
        at === found.index ? { ...found.transition, effect: command.effect } : transition,
      );
      return {
        document: replaceTransitionList(document, found.owner, transitions),
        invert: () => inverse,
        createdIds: [],
        removedIds: [],
      };
    },
  },
  SetTransitionEasing: {
    parse: parseSetTransitionEasing,
    edit(document, command) {
      const found = locatedTransition(document, command.transitionId);
      const easing: unknown = found.transition['easing'];
      if (isObject(easing) && sameData(easing, command.easing)) return null;
      // A frozen copy of the easing as it was, so undo restores the same bytes (D30).
      const inverse = parseSetTransitionEasing({ ...command, easing });
      const transitions = transitionListOf(document, found.owner).map((transition, at) =>
        at === found.index ? { ...found.transition, easing: command.easing } : transition,
      );
      return {
        document: replaceTransitionList(document, found.owner, transitions),
        invert: () => inverse,
        createdIds: [],
        removedIds: [],
      };
    },
  },
  SetCaptionWords: {
    parse: parseSetCaptionWords,
    edit: (document, command) =>
      onNode(document, command.nodeId, (node) => {
        requireType(node, ['captions'], command.nodeId);
        const words = wordsOf(node);
        if (sameData(words, command.words)) return null;
        return {
          node: { ...node, words: command.words },
          // A frozen copy of the words as they were, so undo restores the same bytes (D30).
          inverse: parseSetCaptionWords({ type: 'SetCaptionWords', nodeId: command.nodeId, words }),
        };
      }),
  },
  SetCaptionWord: {
    parse: parseSetCaptionWord,
    edit: (document, command) =>
      onNode(document, command.nodeId, (node) => {
        requireType(node, ['captions'], command.nodeId);
        const words = wordsOf(node);
        const word = words[command.index];
        if (word === undefined) {
          throw outOfRange(command.index, words.length - 1, `the words of \`${command.nodeId}\``);
        }
        if (sameData(word, command.word)) return null;
        return {
          node: {
            ...node,
            words: words.map((item, at) => (at === command.index ? command.word : item)),
          },
          inverse: parseSetCaptionWord({ ...command, word }),
        };
      }),
  },
  SetCaptionPageStarts: {
    parse: parseSetCaptionPageStarts,
    edit: (document, command) =>
      onNode(document, command.nodeId, (node) => {
        requireType(node, ['captions'], command.nodeId);
        const words = wordsOf(node);
        const last = command.indices.at(-1);
        if (last !== undefined && last >= words.length) {
          throw outOfRange(last, words.length - 1, `the words of \`${command.nodeId}\``);
        }
        // The words that start a page now, which the inverse names again (D30, D102).
        const indices = words.flatMap((word, at) =>
          isObject(word) && word['pageStart'] === true ? [at] : [],
        );
        if (sameData(indices, command.indices)) return null;
        const starts = new Set(command.indices);
        return {
          node: {
            ...node,
            words: words.map((word, at) =>
              isObject(word) ? { ...word, pageStart: starts.has(at) } : word,
            ),
          },
          inverse: parseSetCaptionPageStarts({ ...command, indices }),
        };
      }),
  },
  SetCaptionStyle: {
    parse: parseSetCaptionStyle,
    edit: (document, command) =>
      onNode(document, command.nodeId, (node) => {
        requireType(node, ['captions'], command.nodeId);
        const style: unknown = node['style'];
        if (sameData(style, command.style)) return null;
        return {
          node: { ...node, style: command.style },
          inverse: parseSetCaptionStyle({ ...command, style }),
        };
      }),
  },
  SetTextStyle: {
    parse: parseSetTextStyle,
    edit: (document, command) =>
      onNode(document, command.nodeId, (node) => {
        requireType(node, ['text'], command.nodeId);
        const style: unknown = node['style'];
        if (sameData(style, command.style)) return null;
        return {
          node: { ...node, style: command.style },
          inverse: parseSetTextStyle({ ...command, style }),
        };
      }),
  },
  SetTextNumber: {
    parse: parseSetTextNumber,
    edit: (document, command) =>
      onNode(document, command.nodeId, (node) => {
        requireType(node, ['text'], command.nodeId);
        const number: unknown = node['number'];
        const text: unknown = node['text'];
        if (!isObject(number) || typeof text !== 'string') {
          throw new EditorError(
            'unsupported-node',
            `The text \`${command.nodeId}\` has no number to set.`,
          );
        }
        const stored = storedTextNumber(command.number);
        if (sameData(number, stored) && text === command.text) return null;
        return {
          // The text shows the number in place of its text, which is '' (D91.2).
          node: { ...node, text: command.text, number: stored },
          inverse: parseSetTextNumber({
            type: 'SetTextNumber',
            nodeId: command.nodeId,
            number: textNumberArgument(number as TextNumber),
            text,
          }),
        };
      }),
  },
  SetShapeGeometry: {
    parse: parseSetShapeGeometry,
    edit: (document, command) =>
      onNode(document, command.nodeId, (node) => {
        requireType(node, ['shape'], command.nodeId);
        const geometry: unknown = node['geometry'];
        if (sameData(geometry, command.geometry)) return null;
        return {
          node: { ...node, geometry: command.geometry },
          inverse: parseSetShapeGeometry({ ...command, geometry }),
        };
      }),
  },
  SetShapeFill: {
    parse: parseSetShapeFill,
    edit: (document, command) =>
      onNode(document, command.nodeId, (node) => {
        requireType(node, ['shape'], command.nodeId);
        const fill: unknown = node['fill'];
        if (sameData(fill, command.fill)) return null;
        return {
          node: { ...node, fill: command.fill },
          inverse: parseSetShapeFill({ ...command, fill }),
        };
      }),
  },
  SetShapeStroke: {
    parse: parseSetShapeStroke,
    edit: (document, command) =>
      onNode(document, command.nodeId, (node) => {
        requireType(node, ['shape'], command.nodeId);
        const stroke: unknown = node['stroke'];
        if (sameData(stroke, command.stroke)) return null;
        return {
          node: { ...node, stroke: command.stroke },
          inverse: parseSetShapeStroke({ ...command, stroke }),
        };
      }),
  },
  SetShapeTrim: {
    parse: parseSetShapeTrim,
    edit: (document, command) =>
      onNode(document, command.nodeId, (node) => {
        requireType(node, ['shape'], command.nodeId);
        const stored = node['trim'];
        if (!isObject(stored)) {
          throw new EditorError('unsupported-node', `The node \`${command.nodeId}\` has no trim.`);
        }
        const trim = {
          start: numberField(stored, 'start', command.nodeId),
          end: numberField(stored, 'end', command.nodeId),
        };
        if (sameData(trim, command.trim)) return null;
        return {
          node: { ...node, trim: command.trim },
          inverse: parseSetShapeTrim({ ...command, trim }),
        };
      }),
  },
  MoveShapePoint: {
    parse: parseMoveShapePoint,
    edit: (document, command) =>
      editShapePoints(document, command.nodeId, (geometry) =>
        moveShapePoint(geometry, command.nodeId, command.index, command.part, command),
      ),
  },
  InsertShapePoint: {
    parse: parseInsertShapePoint,
    edit: (document, command) =>
      editShapePoints(document, command.nodeId, (geometry) =>
        insertShapePoint(geometry, command.nodeId, command.segment, command.at),
      ),
  },
  DeleteShapePoint: {
    parse: parseDeleteShapePoint,
    edit: (document, command) =>
      editShapePoints(document, command.nodeId, (geometry) =>
        deleteShapePoint(geometry, command.nodeId, command.index),
      ),
  },
  SetShapeSegmentCurve: {
    parse: parseSetShapeSegmentCurve,
    edit: (document, command) =>
      editShapePoints(document, command.nodeId, (geometry) =>
        setShapeSegmentCurve(geometry, command.nodeId, command.segment, command.curve),
      ),
  },
  SetBlendMode: {
    parse: parseSetBlendMode,
    edit: (document, command) =>
      onNode(document, command.nodeId, (node) => {
        requireType(node, COMPOSITED_TYPES, command.nodeId);
        const blendMode = stringField(node, 'blendMode', command.nodeId);
        if (blendMode === command.blendMode) return null;
        return {
          node: { ...node, blendMode: command.blendMode },
          inverse: parseSetBlendMode({ ...command, blendMode }),
        };
      }),
  },
  SetNodeMask: {
    parse: parseSetNodeMask,
    edit: (document, command) =>
      onNode(document, command.nodeId, (node) => {
        requireType(node, COMPOSITED_TYPES, command.nodeId);
        const mask: unknown = node['mask'];
        if (sameData(mask, command.mask)) return null;
        return {
          node: { ...node, mask: command.mask },
          inverse: parseSetNodeMask({ ...command, mask }),
        };
      }),
  },
  SetNodeMatte: {
    parse: parseSetNodeMatte,
    edit: (document, command) =>
      onNode(document, command.nodeId, (node) => {
        requireType(node, COMPOSITED_TYPES, command.nodeId);
        const matte: unknown = node['matte'];
        if (sameData(matte, command.matte)) return null;
        return {
          node: { ...node, matte: command.matte },
          inverse: parseSetNodeMatte({ ...command, matte }),
        };
      }),
  },
  AddTextAnimation: {
    parse: parseAddTextAnimation,
    edit(document, command) {
      const location = locateNode(document, command.nodeId);
      if (location === null) throw unknownNode(command.nodeId);
      requireType(location.node, ['text'], command.nodeId);
      const textAnimations: unknown = location.node['textAnimations'];
      if (!Array.isArray(textAnimations)) {
        throw new EditorError(
          'unsupported-node',
          `The node \`${command.nodeId}\` has no text animations.`,
        );
      }
      const list = textAnimations as readonly unknown[];
      if (command.index > list.length) {
        throw outOfRange(
          command.index,
          list.length,
          `the text animations of \`${command.nodeId}\``,
        );
      }
      // The ID is read only where it is a string; every other malformation is the
      // validator's (D41.3).
      const id: unknown = command.animation['id'];
      const createdIds = typeof id === 'string' ? [id] : [];
      refuseTaken(document, createdIds);
      return {
        document: replaceNode(document, command.nodeId, {
          ...location.node,
          textAnimations: inserted(list, command.index, command.animation),
        }),
        // The animation validated by now, so its `id` is an ID of the document's form.
        invert: () =>
          parseRemoveTextAnimation({ type: 'RemoveTextAnimation', textAnimationId: id }),
        createdIds,
        removedIds: [],
      };
    },
  },
  RemoveTextAnimation: {
    parse: parseRemoveTextAnimation,
    edit(document, command) {
      const location = locatedTextAnimation(document, command.textAnimationId);
      // A frozen copy of the whole text animation at its node and index.
      const inverse = parseAddTextAnimation({
        type: 'AddTextAnimation',
        nodeId: location.ownerId,
        index: location.index,
        animation: location.animation,
      });
      return {
        document: replaceTextAnimation(document, location, null),
        invert: () => inverse,
        createdIds: [],
        removedIds: [command.textAnimationId],
      };
    },
  },
  SetTextAnimation: {
    parse: parseSetTextAnimation,
    edit(document, command) {
      const id: unknown = command.animation['id'];
      const location = locatedTextAnimation(document, typeof id === 'string' ? id : '');
      if (sameData(location.animation, command.animation)) return null;
      const inverse = parseSetTextAnimation({
        type: 'SetTextAnimation',
        animation: location.animation,
      });
      return {
        document: replaceTextAnimation(document, location, command.animation),
        invert: () => inverse,
        createdIds: [],
        removedIds: [],
      };
    },
  },
  SetCaptionHighlight: {
    parse: parseSetCaptionHighlight,
    edit: (document, command) =>
      onNode(document, command.nodeId, (node) => {
        requireType(node, ['captions'], command.nodeId);
        const style = captionStyleOf(node);
        const highlight: unknown = style['highlight'];
        if (sameData(highlight, command.highlight)) return null;
        return {
          // The highlight keeps its place in the style (D30.7).
          node: { ...node, style: { ...style, highlight: command.highlight } },
          inverse: parseSetCaptionHighlight({ ...command, highlight }),
        };
      }),
  },
  SetCaptionPageAnimation: {
    parse: parseSetCaptionPageAnimation,
    edit: (document, command) =>
      onNode(document, command.nodeId, (node) => {
        requireType(node, ['captions'], command.nodeId);
        const style = captionStyleOf(node);
        const key = command.phase === 'in' ? 'pageIn' : 'pageOut';
        const animation: unknown = style[key];
        if (sameData(animation, command.animation)) return null;
        return {
          node: { ...node, style: { ...style, [key]: command.animation } },
          inverse: parseSetCaptionPageAnimation({ ...command, animation }),
        };
      }),
  },
  AddEffect: {
    parse: parseAddEffect,
    edit(document, command) {
      // A scene or a node: IDs are unique across the document (D16).
      const scene = locateScene(document, command.ownerId);
      let owner: { owner: DocumentObject; ownerId: string; sceneIndex: number | null };
      if (scene !== null) {
        owner = { owner: scene.scene, ownerId: command.ownerId, sceneIndex: scene.index };
      } else {
        const location = locateNode(document, command.ownerId);
        if (location === null) {
          throw new EditorError(
            'unknown-node',
            `The document has no node or scene \`${command.ownerId}\`.`,
          );
        }
        requireType(location.node, EFFECT_OWNERS, command.ownerId);
        owner = { owner: location.node, ownerId: command.ownerId, sceneIndex: null };
      }
      const effects: unknown = owner.owner['effects'];
      if (!Array.isArray(effects)) {
        throw new EditorError('unsupported-node', `\`${command.ownerId}\` has no effects.`);
      }
      const list = effects as readonly unknown[];
      if (command.index > list.length) {
        throw outOfRange(command.index, list.length, `the effects of \`${command.ownerId}\``);
      }
      // The IDs are read only where they are strings; every other malformation is the
      // validator's (D41.3).
      const createdIds = effectsIds({ effects: [command.effect] });
      refuseTaken(document, createdIds);
      const id: unknown = command.effect['id'];
      return {
        document: replaceEffects(document, owner, inserted(list, command.index, command.effect)),
        // The effect validated by now, so its `id` is an ID of the document's form.
        invert: () => parseRemoveEffect({ type: 'RemoveEffect', effectId: id }),
        createdIds,
        removedIds: [],
      };
    },
  },
  RemoveEffect: {
    parse: parseRemoveEffect,
    edit(document, command) {
      const location = locatedEffect(document, command.effectId);
      // A frozen copy of the whole effect at its owner and index.
      const inverse = parseAddEffect({
        type: 'AddEffect',
        ownerId: location.ownerId,
        index: location.index,
        effect: location.effect,
      });
      return {
        document: replaceEffects(
          document,
          location,
          location.effects.filter((_, at) => at !== location.index),
        ),
        invert: () => inverse,
        createdIds: [],
        removedIds: effectsIds({ effects: [location.effect] }),
      };
    },
  },
  ReorderEffect: {
    parse: parseReorderEffect,
    edit(document, command) {
      const location = locatedEffect(document, command.effectId);
      const last = location.effects.length - 1;
      if (command.index > last) {
        throw outOfRange(command.index, last, `the effects of \`${location.ownerId}\``);
      }
      if (command.index === location.index) return null;
      const without = location.effects.filter((_, at) => at !== location.index);
      const inverse = parseReorderEffect({
        type: 'ReorderEffect',
        effectId: command.effectId,
        index: location.index,
      });
      return {
        document: replaceEffects(
          document,
          location,
          inserted(without, command.index, location.effect),
        ),
        invert: () => inverse,
        createdIds: [],
        removedIds: [],
      };
    },
  },
  SetEffect: {
    parse: parseSetEffect,
    edit(document, command) {
      const id: unknown = command.effect['id'];
      const location = locatedEffect(document, typeof id === 'string' ? id : '');
      if (sameData(location.effect, command.effect)) return null;
      // The IDs of animations the new effect adds, and of those it drops (D16).
      const before = effectsIds({ effects: [location.effect] });
      const after = effectsIds({ effects: [command.effect] });
      const createdIds = after.filter((item) => !before.includes(item));
      refuseTaken(document, createdIds);
      const inverse = parseSetEffect({ type: 'SetEffect', effect: location.effect });
      return {
        document: replaceEffects(
          document,
          location,
          location.effects.map((item, at) => (at === location.index ? command.effect : item)),
        ),
        invert: () => inverse,
        createdIds,
        removedIds: before.filter((item) => !after.includes(item)),
      };
    },
  },
  SetSafeArea: {
    parse: parseSetSafeArea,
    edit(document, command) {
      const safeArea: unknown = document['safeArea'];
      if (sameData(safeArea, command.safeArea)) return null;
      const inverse = parseSetSafeArea({ type: 'SetSafeArea', safeArea });
      return {
        // The safe area keeps its place in the document (D30.7).
        document: { ...document, safeArea: command.safeArea },
        invert: () => inverse,
        createdIds: [],
        removedIds: [],
      };
    },
  },
  SetCompositionClear: {
    parse: parseSetCompositionClear,
    edit(document, command) {
      const clear: unknown = document['clear'];
      // The same value is no edit (D38.9).
      if (clear === command.clear) return null;
      const inverse = parseSetCompositionClear({ type: 'SetCompositionClear', clear });
      return {
        // The clear keeps its place in the document (D30.7).
        document: { ...document, clear: command.clear },
        invert: () => inverse,
        createdIds: [],
        removedIds: [],
      };
    },
  },
  AddTemplateInput: {
    parse: parseAddTemplateInput,
    edit(document, command) {
      const template = templateOf(document);
      const inputs = templateList(template, 'inputs');
      if (command.index > inputs.length) {
        throw outOfRange(command.index, inputs.length, "the template's inputs");
      }
      const id: unknown = command.input['id'];
      const createdIds = typeof id === 'string' ? [id] : [];
      refuseTaken(document, createdIds);
      return {
        document: withTemplate(document, {
          ...template,
          inputs: inserted(inputs, command.index, command.input),
        }),
        // The input validated by now, so its `id` is an ID of the document's form.
        invert: () => parseRemoveTemplateInput({ type: 'RemoveTemplateInput', inputId: id }),
        createdIds,
        removedIds: [],
      };
    },
  },
  RemoveTemplateInput: {
    parse: parseRemoveTemplateInput,
    edit(document, command) {
      const template = templateOf(document);
      const inputs = templateList(template, 'inputs');
      const index = inputs.findIndex((input) => isObject(input) && input['id'] === command.inputId);
      const input = inputs[index];
      if (!isObject(input)) throw unknownInput(command.inputId);
      // A frozen copy of the input at its index, so undo restores the same bytes (D30).
      const inverse = parseAddTemplateInput({ type: 'AddTemplateInput', index, input });
      return {
        document: withTemplate(document, {
          ...template,
          inputs: inputs.filter((_, at) => at !== index),
        }),
        invert: () => inverse,
        createdIds: [],
        removedIds: [command.inputId],
        // Its bindings and placeholders name it no longer (D58.6).
        refine(errors) {
          const users = bindingsAt(document, errors, ['unresolved-input-reference']);
          if (users.length === 0) return null;
          return new EditorError(
            'input-in-use',
            `The input \`${command.inputId}\` is still bound; remove its bindings first, in the same transaction (D58.6).`,
            users,
          );
        },
      };
    },
  },
  SetTemplateInput: {
    parse: parseSetTemplateInput,
    edit(document, command) {
      const template = templateOf(document);
      const inputs = templateList(template, 'inputs');
      const index = inputs.findIndex((input) => isObject(input) && input['id'] === command.inputId);
      const input = inputs[index];
      if (!isObject(input)) throw unknownInput(command.inputId);
      // The tool's schema cannot state it, so the bus judges it as it judges the document.
      if (command.input['id'] !== command.inputId) {
        throw new EditorError(
          'invalid-result',
          '`input.id` must be `inputId`: an input keeps its ID; remove it and add another to rename it (D58.6).',
          [`/template/inputs/${String(index)}/id`],
        );
      }
      if (sameData(input, command.input)) return null;
      const inverse = parseSetTemplateInput({ ...command, input });
      // Every property and asset bound to the input takes its new default (D58.3).
      const fallback: unknown = command.input['default'];
      let edited: DocumentObject = withTemplate(document, {
        ...template,
        inputs: inputs.map((item, at) => (at === index ? command.input : item)),
      });
      for (const binding of templateList(template, 'bindings')) {
        if (!isObject(binding) || binding['inputId'] !== command.inputId) continue;
        if (binding['kind'] === 'property') {
          const nodeId = binding['nodeId'];
          const property = binding['property'];
          if (typeof nodeId !== 'string' || typeof property !== 'string') continue;
          const node = findNode(edited, nodeId);
          if (node !== null)
            edited = replaceNode(edited, nodeId, { ...node, [property]: fallback });
        } else if (binding['kind'] === 'parameter') {
          // The value of the parameter of a Custom HTML element; its key and type stay (D78).
          const nodeId = binding['nodeId'];
          const key = binding['key'];
          if (typeof nodeId !== 'string' || typeof key !== 'string') continue;
          const node = findNode(edited, nodeId);
          const parameters: unknown = node?.['parameters'];
          if (node === null || !Array.isArray(parameters)) continue;
          edited = replaceNode(edited, nodeId, {
            ...node,
            parameters: (parameters as unknown[]).map((item) =>
              isObject(item) && item['key'] === key ? { ...item, value: fallback } : item,
            ),
          });
        } else if (binding['kind'] === 'words') {
          // The words of a captions node hold the list's items, field by field (D77).
          const nodeId = binding['nodeId'];
          if (typeof nodeId !== 'string' || !Array.isArray(fallback)) continue;
          const node = findNode(edited, nodeId);
          if (node === null) continue;
          // An item is a list of { key, type, value }, one for each field of the list.
          const words = (fallback as unknown[]).map((item) => {
            const fields = new Map<unknown, unknown>(
              (Array.isArray(item) ? (item as unknown[]) : []).map((field) =>
                isObject(field) ? [field['key'], field['value']] : [null, null],
              ),
            );
            return {
              text: fields.get('text'),
              startUs: fields.get('startUs'),
              durationUs: fields.get('durationUs'),
              // A page starts where the item says so, and nowhere when the list has no such field (D102).
              pageStart: fields.get('pageStart') === true,
            };
          });
          edited = replaceNode(edited, nodeId, { ...node, words });
        } else if (binding['kind'] === 'asset') {
          const assetId = binding['assetId'];
          if (typeof assetId !== 'string') continue;
          edited = replaceAssets(
            edited,
            assetsOf(edited).map((asset) =>
              isObject(asset) && asset['id'] === assetId
                ? { ...asset, contentHash: fallback }
                : asset,
            ),
          );
        }
      }
      return { document: edited, invert: () => inverse, createdIds: [], removedIds: [] };
    },
  },
  AddTemplateBinding: {
    parse: parseAddTemplateBinding,
    edit(document, command) {
      const template = templateOf(document);
      const bindings = templateList(template, 'bindings');
      if (command.index > bindings.length) {
        throw outOfRange(command.index, bindings.length, "the template's bindings");
      }
      const id: unknown = command.binding['id'];
      const createdIds = typeof id === 'string' ? [id] : [];
      refuseTaken(document, createdIds);
      return {
        document: withTemplate(document, {
          ...template,
          bindings: inserted(bindings, command.index, command.binding),
        }),
        invert: () => parseRemoveTemplateBinding({ type: 'RemoveTemplateBinding', bindingId: id }),
        createdIds,
        removedIds: [],
      };
    },
  },
  RemoveTemplateBinding: {
    parse: parseRemoveTemplateBinding,
    edit(document, command) {
      const template = templateOf(document);
      const bindings = templateList(template, 'bindings');
      const index = bindings.findIndex(
        (binding) => isObject(binding) && binding['id'] === command.bindingId,
      );
      const binding = bindings[index];
      if (!isObject(binding)) {
        throw new EditorError(
          'unknown-binding',
          `The template has no binding \`${command.bindingId}\`.`,
        );
      }
      const inverse = parseAddTemplateBinding({ type: 'AddTemplateBinding', index, binding });
      return {
        document: withTemplate(document, {
          ...template,
          bindings: bindings.filter((_, at) => at !== index),
        }),
        invert: () => inverse,
        createdIds: [],
        removedIds: [command.bindingId],
      };
    },
  },
  AddTemplateCondition: {
    parse: parseAddTemplateCondition,
    edit(document, command) {
      const template = templateOf(document);
      const conditions = templateList(template, 'conditions');
      if (command.index > conditions.length) {
        throw outOfRange(command.index, conditions.length, "the template's conditions");
      }
      const id: unknown = command.condition['id'];
      const createdIds = typeof id === 'string' ? [id] : [];
      refuseTaken(document, createdIds);
      return {
        document: withTemplate(document, {
          ...template,
          conditions: inserted(conditions, command.index, command.condition),
        }),
        // The condition validated by now, so its `id` is an ID of the document's form.
        invert: () =>
          parseRemoveTemplateCondition({ type: 'RemoveTemplateCondition', conditionId: id }),
        createdIds,
        removedIds: [],
      };
    },
  },
  RemoveTemplateCondition: {
    parse: parseRemoveTemplateCondition,
    edit(document, command) {
      const template = templateOf(document);
      const conditions = templateList(template, 'conditions');
      const index = conditions.findIndex(
        (entry) => isObject(entry) && entry['id'] === command.conditionId,
      );
      const entry = conditions[index];
      if (!isObject(entry)) {
        throw new EditorError(
          'unknown-condition',
          `The template has no condition \`${command.conditionId}\`.`,
        );
      }
      // A frozen copy of the condition at its index, so undo restores the same bytes (D30).
      const inverse = parseAddTemplateCondition({
        type: 'AddTemplateCondition',
        index,
        condition: entry,
      });
      return {
        document: withTemplate(document, {
          ...template,
          conditions: conditions.filter((_, at) => at !== index),
        }),
        invert: () => inverse,
        createdIds: [],
        removedIds: [command.conditionId],
      };
    },
  },
  AddTemplateRepeat: {
    parse: parseAddTemplateRepeat,
    edit(document, command) {
      const template = templateOf(document);
      const repeats = templateList(template, 'repeats');
      if (command.index > repeats.length) {
        throw outOfRange(command.index, repeats.length, "the template's repeats");
      }
      const id: unknown = command.repeat['id'];
      const createdIds = typeof id === 'string' ? [id] : [];
      refuseTaken(document, createdIds);
      return {
        document: withTemplate(document, {
          ...template,
          repeats: inserted(repeats, command.index, command.repeat),
        }),
        // The repeat validated by now, so its `id` is an ID of the document's form.
        invert: () => parseRemoveTemplateRepeat({ type: 'RemoveTemplateRepeat', repeatId: id }),
        createdIds,
        removedIds: [],
      };
    },
  },
  RemoveTemplateRepeat: {
    parse: parseRemoveTemplateRepeat,
    edit(document, command) {
      const template = templateOf(document);
      const repeats = templateList(template, 'repeats');
      const index = repeats.findIndex(
        (entry) => isObject(entry) && entry['id'] === command.repeatId,
      );
      const entry = repeats[index];
      if (!isObject(entry)) {
        throw new EditorError(
          'unknown-repeat',
          `The template has no repeat \`${command.repeatId}\`.`,
        );
      }
      // A frozen copy of the repeat at its index, so undo restores the same bytes (D30).
      const inverse = parseAddTemplateRepeat({ type: 'AddTemplateRepeat', index, repeat: entry });
      return {
        document: withTemplate(document, {
          ...template,
          repeats: repeats.filter((_, at) => at !== index),
        }),
        invert: () => inverse,
        createdIds: [],
        removedIds: [command.repeatId],
      };
    },
  },
  AddDefinition: {
    parse: parseAddDefinition,
    edit(document, command) {
      const definitions = holdersOf(document, 'definitions');
      if (command.index > definitions.length) {
        throw outOfRange(command.index, definitions.length, 'the definitions');
      }
      // A definition carries IDs as a scene does: its own, its nodes', clips', and transitions'.
      const createdIds = sceneIds(command.definition);
      refuseTaken(document, createdIds);
      const id: unknown = command.definition['id'];
      return {
        document: withDefinitions(
          document,
          inserted(definitions, command.index, command.definition),
        ),
        // The definition validated by now, so its `id` is an ID of the document's form.
        invert: () => parseRemoveDefinition({ type: 'RemoveDefinition', definitionId: id }),
        createdIds,
        removedIds: [],
      };
    },
  },
  RemoveDefinition: {
    parse: parseRemoveDefinition,
    edit(document, command) {
      const found = locatedDefinition(document, command.definitionId);
      const users = instancesOf(document, command.definitionId);
      if (users.length > 0) {
        throw new EditorError(
          'definition-in-use',
          `The definition \`${command.definitionId}\` is placed by an instance; remove or expand the instances first, in the same transaction (D76).`,
          users,
        );
      }
      // A frozen copy of the whole definition at its index, so undo restores the same bytes (D30).
      const inverse = parseAddDefinition({
        type: 'AddDefinition',
        index: found.index,
        definition: found.definition,
      });
      return {
        document: withDefinitions(
          document,
          holdersOf(document, 'definitions').filter((_, at) => at !== found.index),
        ),
        invert: () => inverse,
        createdIds: [],
        removedIds: sceneIds(found.definition),
      };
    },
  },
  ConvertToDefinition: {
    parse: parseConvertToDefinition,
    edit(document, command) {
      const from = located(document, command.fromNodeId);
      const to = located(document, command.toNodeId);
      for (const location of [from, to]) {
        if (location.address.groupIndex !== null) {
          throw new EditorError(
            'unsupported-node',
            `The node \`${idOf(location.node)}\` is a child of a group; convert the group instead (D76).`,
          );
        }
      }
      if (to.list !== from.list || to.index < from.index) {
        throw new EditorError(
          'unsupported-node',
          `The node \`${command.toNodeId}\` must be a sibling of \`${command.fromNodeId}\` at or above it (D76).`,
        );
      }
      const definitions = holdersOf(document, 'definitions');
      if (command.index > definitions.length) {
        throw outOfRange(command.index, definitions.length, 'the definitions');
      }
      refuseTaken(document, [command.definitionId, command.instanceId]);
      const frame = frameOf(document, from.address.holder);
      // The nodes keep their times: the instance shows the definition from its start,
      // over the whole holder, at the holder's canvas size (D76).
      const definition = plainDefinition(
        command.definitionId,
        frame,
        from.list.slice(from.index, to.index + 1),
      );
      const instance = plainInstance(command.instanceId, command.definitionId, frame);
      const list = [...from.list.slice(0, from.index), instance, ...from.list.slice(to.index + 1)];
      // The list first: a holder that is a definition keeps its index until the insertion.
      const edited = replaceList(document, from.address, list);
      return {
        document: withDefinitions(
          edited,
          inserted(holdersOf(edited, 'definitions'), command.index, definition),
        ),
        invert: () =>
          parseExpandInstance({ type: 'ExpandInstance', instanceId: command.instanceId }),
        createdIds: [command.definitionId, command.instanceId],
        removedIds: [],
      };
    },
  },
  ExpandInstance: {
    parse: parseExpandInstance,
    edit(document, command) {
      const location = located(document, command.instanceId);
      const instance = location.node;
      if (instance['type'] !== 'instance') {
        throw new EditorError(
          'unsupported-node',
          `The node \`${command.instanceId}\` is not an instance (D76).`,
        );
      }
      const definitionId = instance['definitionId'];
      const found = locatedDefinition(
        document,
        typeof definitionId === 'string' ? definitionId : '',
      );
      const frame = frameOf(document, location.address.holder);
      const nodes = listOf(found.definition);
      const first = nodes[0];
      const last = nodes.at(-1);
      const plain =
        sameData(instance, plainInstance(command.instanceId, found.id, frame)) &&
        sameData(found.definition, plainDefinition(found.id, frame, nodes));
      if (!plain || !isObject(first) || !isObject(last)) {
        throw new EditorError(
          'instance-not-expandable',
          `The instance \`${command.instanceId}\` does not show its definition as its nodes placed directly would: it must fill the canvas of its holder from time 0 over the holder's whole duration, untransformed, without effects or input values, and its definition must hold nodes and no clips, transitions, source hash, or template (D76, D77).`,
        );
      }
      const users = instancesOf(document, found.id);
      if (users.length > 1) {
        throw new EditorError(
          'instance-not-expandable',
          `The definition \`${found.id}\` is placed by other instances too; it stays while they place it (D76).`,
          users.filter((user) => user !== command.instanceId),
        );
      }
      const list = [
        ...location.list.slice(0, location.index),
        ...nodes,
        ...location.list.slice(location.index + 1),
      ];
      const edited = replaceList(document, location.address, list);
      const inverse = parseConvertToDefinition({
        type: 'ConvertToDefinition',
        fromNodeId: first['id'],
        toNodeId: last['id'],
        definitionId: found.id,
        instanceId: command.instanceId,
        index: found.index,
      });
      return {
        document: withDefinitions(
          edited,
          holdersOf(edited, 'definitions').filter((_, at) => at !== found.index),
        ),
        invert: () => inverse,
        createdIds: [],
        removedIds: [found.id, command.instanceId],
      };
    },
  },
  SetInstanceInput: {
    parse: parseSetInstanceInput,
    edit(document, command) {
      const element = locatedElement(document, command.instanceId);
      const inputId: unknown = command.input['inputId'];
      // The tool's schema cannot state it, so the bus judges it as it judges the document.
      if (typeof inputId !== 'string') {
        throw new EditorError(
          'invalid-result',
          '`input.inputId` must be the ID of an input of the definition (D77).',
        );
      }
      element.refuseUnknown(inputId);
      // An asset value names an asset of the document of the input's type (D104.1, D104.6).
      const declared = element.input(inputId);
      const named: unknown = command.input['value'];
      if (
        command.input['type'] === 'asset' &&
        declared['type'] === 'asset' &&
        typeof named === 'string' &&
        typeof declared['assetType'] === 'string'
      ) {
        requireAsset(document, named, declared['assetType']);
      }
      const values = element.values;
      const index = values.findIndex((value) => isObject(value) && value['inputId'] === inputId);
      const old = values[index];
      if (isObject(old) && sameData(old, command.input)) return null;
      // The values stay sorted by input ID: a new one goes where its ID falls (D77).
      const at =
        index >= 0
          ? index
          : values.filter((value) => isObject(value) && String(value['inputId']) < inputId).length;
      const inputs = isObject(old)
        ? values.map((value, i) => (i === index ? command.input : value))
        : [...values.slice(0, at), command.input, ...values.slice(at)];
      const inverse = isObject(old)
        ? parseSetInstanceInput({ ...command, input: old })
        : parseClearInstanceInput({
            type: 'ClearInstanceInput',
            instanceId: command.instanceId,
            inputId,
          });
      return {
        document: replaceNode(document, command.instanceId, { ...element.instance, inputs }),
        invert: () => inverse,
        createdIds: [],
        removedIds: [],
      };
    },
  },
  ClearInstanceInput: {
    parse: parseClearInstanceInput,
    edit(document, command) {
      const element = locatedElement(document, command.instanceId);
      element.refuseUnknown(command.inputId);
      const values = element.values;
      const index = values.findIndex(
        (value) => isObject(value) && value['inputId'] === command.inputId,
      );
      const old = values[index];
      // An input without a value already takes its default: nothing changes (D30.9).
      if (!isObject(old)) return null;
      const inverse = parseSetInstanceInput({
        type: 'SetInstanceInput',
        instanceId: command.instanceId,
        input: old,
      });
      return {
        document: replaceNode(document, command.instanceId, {
          ...element.instance,
          inputs: values.filter((_, i) => i !== index),
        }),
        invert: () => inverse,
        createdIds: [],
        removedIds: [],
      };
    },
  },
  ReplaceDefinition: {
    parse: parseReplaceDefinition,
    edit(document, command) {
      const found = locatedDefinition(document, command.definitionId);
      // The tool's schema cannot state it, so the bus judges it as it judges the document.
      if (command.definition['id'] !== command.definitionId) {
        throw new EditorError(
          'invalid-result',
          '`definition.id` must be `definitionId`: a definition keeps its ID (D77).',
          [`/definitions/${String(found.index)}/id`],
        );
      }
      if (sameData(found.definition, command.definition)) return null;
      const before = idsIn(found.definition);
      const after = idsIn(command.definition);
      const createdIds = [...after].filter((id) => !before.has(id));
      refuseTaken(document, createdIds);
      const inverse = parseReplaceDefinition({ ...command, definition: found.definition });
      return {
        document: withDefinitions(
          document,
          holdersOf(document, 'definitions').map((definition, at) =>
            at === found.index ? command.definition : definition,
          ),
        ),
        invert: () => inverse,
        createdIds,
        removedIds: [...before].filter((id) => !after.has(id)),
      };
    },
  },
  SetCustomHtml: {
    parse: parseSetCustomHtml,
    edit: (document, command) =>
      onNode(document, command.nodeId, (node) => {
        requireType(node, ['custom-html'], command.nodeId);
        const before = {
          html: node['html'],
          fontAssetIds: node['fontAssetIds'],
          assetIds: node['assetIds'],
          parameters: node['parameters'],
        };
        const after = {
          html: command.html,
          fontAssetIds: command.fontAssetIds,
          assetIds: command.assetIds,
          parameters: command.parameters,
        };
        if (sameData(before, after)) return null;
        return {
          node: { ...node, ...after },
          // A frozen copy of the fields as they were, so undo restores the same bytes (D30).
          inverse: parseSetCustomHtml({ type: 'SetCustomHtml', nodeId: command.nodeId, ...before }),
        };
      }),
  },
});

/** The document with `definitions` in place of its definitions (D76); everything else keeps its identity. */
function withDefinitions(
  document: DocumentObject,
  definitions: readonly unknown[],
): DocumentObject {
  return { ...document, definitions };
}

/** The definition with that ID and its index, or `unknown-definition` (D76). */
function locatedDefinition(
  document: DocumentObject,
  definitionId: string,
): { readonly definition: DocumentObject; readonly id: string; readonly index: number } {
  const definitions = holdersOf(document, 'definitions');
  const index = definitions.findIndex(
    (definition) => isObject(definition) && definition['id'] === definitionId,
  );
  const definition = definitions[index];
  if (!isObject(definition)) {
    throw new EditorError(
      'unknown-definition',
      `The document has no definition \`${definitionId}\`.`,
    );
  }
  return { definition, id: definitionId, index };
}

/** The canvas and the duration of a scene or a definition: a scene's canvas is the composition's (D76). */
interface Frame {
  readonly width: number;
  readonly height: number;
  readonly durationUs: number;
}

function frameOf(document: DocumentObject, address: HolderAddress): Frame {
  const holder = holderAt(document, address);
  if (!isObject(holder)) throw new EditorError('unknown-scene', 'The node lies in no holder.');
  const canvas = address.holder === 'scenes' ? document : holder;
  const id = idOf(holder);
  return {
    width: numberField(canvas, 'width', id),
    height: numberField(canvas, 'height', id),
    durationUs: numberField(holder, 'durationUs', id),
  };
}

/**
 * The instance that shows a definition of the frame's canvas exactly as its
 * nodes placed directly: over the whole holder from time 0, at the canvas size,
 * untransformed, without effects, in the schema's field order (D76).
 */
function plainInstance(instanceId: string, definitionId: string, frame: Frame): DocumentObject {
  return {
    id: instanceId,
    type: 'instance',
    startUs: 0,
    durationUs: frame.durationUs,
    position: { x: 0, y: 0 },
    scale: { x: 1, y: 1 },
    rotation: 0,
    origin: { x: 0, y: 0 },
    flip: { x: false, y: false },
    corners: {
      topLeft: { x: 0, y: 0 },
      topRight: { x: 0, y: 0 },
      bottomRight: { x: 0, y: 0 },
      bottomLeft: { x: 0, y: 0 },
    },
    opacity: 1,
    animations: [],
    definitionId,
    inputs: [],
    sourceStartUs: 0,
    width: frame.width,
    height: frame.height,
    fit: 'fill',
    effects: [],
    mask: { kind: 'none' },
    matte: { kind: 'none' },
    blendMode: 'normal',
  };
}

/**
 * The definition of the frame's canvas and duration that holds those nodes
 * and nothing else: no clips, no transitions, no source hash, no template, in
 * the schema's field order (D76, D77).
 */
function plainDefinition(
  definitionId: string,
  frame: Frame,
  nodes: readonly unknown[],
): DocumentObject {
  return {
    id: definitionId,
    sourceHash: '',
    width: frame.width,
    height: frame.height,
    durationUs: frame.durationUs,
    nodes,
    clips: [],
    transitions: [],
    template: { inputs: [], bindings: [], conditions: [], repeats: [] },
  };
}

/** An instance node, its values, and a check that an input ID names an input of its definition (D77). */
interface ElementLocation {
  readonly instance: DocumentObject;
  readonly values: readonly unknown[];
  refuseUnknown(inputId: string): void;
  /** The input with that ID as the template declares it, or an empty object. */
  input(inputId: string): DocumentObject;
}

function locatedElement(document: DocumentObject, instanceId: string): ElementLocation {
  const instance = located(document, instanceId).node;
  if (instance['type'] !== 'instance') {
    throw new EditorError(
      'unsupported-node',
      `The node \`${instanceId}\` is not an instance (D77).`,
    );
  }
  const definitionId = instance['definitionId'];
  const found = locatedDefinition(document, typeof definitionId === 'string' ? definitionId : '');
  const inputs = templateList(templateOf(found.definition), 'inputs');
  const values: unknown = instance['inputs'];
  return {
    instance,
    values: Array.isArray(values) ? (values as readonly unknown[]) : [],
    input(inputId) {
      const found = inputs.find((input) => isObject(input) && input['id'] === inputId);
      return isObject(found) ? found : {};
    },
    refuseUnknown(inputId) {
      if (!inputs.some((input) => isObject(input) && input['id'] === inputId)) {
        throw new EditorError(
          'unknown-input',
          `The definition \`${found.id}\` of the instance \`${instanceId}\` has no input \`${inputId}\` (D77).`,
        );
      }
    },
  };
}

/**
 * The IDs of the bindings `asset-id` of the definitions that write an input
 * into `slot` of the node `nodeId`, sorted (D104.1). A node ID is unique in a
 * document, so only the definition that holds the node can bind it.
 */
function assetIdBindings(
  document: DocumentObject,
  nodeId: string,
  slot: 'asset' | 'alpha',
): readonly string[] {
  return holdersOf(document, 'definitions')
    .flatMap((definition) =>
      isObject(definition) ? templateList(templateOf(definition), 'bindings') : [],
    )
    .flatMap((binding) =>
      isObject(binding) &&
      binding['kind'] === 'asset-id' &&
      binding['targetId'] === nodeId &&
      binding['slot'] === slot &&
      typeof binding['id'] === 'string'
        ? [binding['id']]
        : [],
    )
    .sort();
}

/** The template section of a document (D58, D59): its inputs, bindings, conditions, and repeats. */
function templateOf(document: DocumentObject): DocumentObject {
  const template: unknown = document['template'];
  return isObject(template) ? template : { inputs: [], bindings: [], conditions: [], repeats: [] };
}

/** One list of a template section, in its order. */
function templateList(
  template: DocumentObject,
  key: 'inputs' | 'bindings' | 'conditions' | 'repeats',
): readonly unknown[] {
  const list: unknown = template[key];
  return Array.isArray(list) ? (list as readonly unknown[]) : [];
}

/** The document with `template` as its template section; every key keeps its place (D30.7). */
function withTemplate(document: DocumentObject, template: DocumentObject): DocumentObject {
  return { ...document, template };
}

function unknownInput(inputId: string): EditorError {
  return new EditorError('unknown-input', `The template has no input \`${inputId}\`.`);
}

/**
 * The IDs of the bindings, conditions, and repeats whose validation errors
 * have one of `codes`, sorted, read from the paths of the errors under
 * `/template/<list>/<index>` of the document they belong to (D58.6, D59.6).
 */
export function bindingsAt(
  document: object,
  errors: readonly ValidationFinding[],
  codes: readonly string[],
): readonly string[] {
  const template = templateOf(document as DocumentObject);
  const ids = new Set<string>();
  for (const { code, path } of errors) {
    if (!codes.includes(code)) continue;
    // `/template/<list>/<i>…`, or `/definitions/<k>/template/<list>/<i>…` (D77).
    const inDefinition = path.startsWith('/definitions/');
    const tokens = path.split('/').slice(inDefinition ? 2 : 0);
    const list = tokens[2];
    if (
      tokens[1] !== 'template' ||
      (list !== 'bindings' && list !== 'conditions' && list !== 'repeats')
    ) {
      continue;
    }
    const owner: unknown = inDefinition
      ? holdersOf(document, 'definitions')[Number(path.split('/')[2])]
      : document;
    if (!isObject(owner)) continue;
    const entry = templateList(inDefinition ? templateOf(owner) : template, list)[
      Number(tokens[3])
    ];
    if (isObject(entry) && typeof entry['id'] === 'string') ids.add(entry['id']);
  }
  return [...ids].sort();
}

/** The style of a captions node, as the document holds it (D57, D70). */
function captionStyleOf(node: DocumentObject): DocumentObject {
  const style: unknown = node['style'];
  return isObject(style) ? style : {};
}

/** The words of a captions node, as the document holds them (D57). */
function wordsOf(node: DocumentObject): readonly unknown[] {
  const words: unknown = node['words'];
  return Array.isArray(words) ? (words as readonly unknown[]) : [];
}

/** Whether two values hold the same data, key order included, so that no edit is an edit (D30.9). */
function sameData(a: unknown, b: unknown): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

/** The nodes of a scene, as the document holds them. */
function listOf(scene: DocumentObject): readonly unknown[] {
  const nodes: unknown = scene['nodes'];
  return Array.isArray(nodes) ? (nodes as readonly unknown[]) : [];
}

/**
 * Every command type this build knows: the keys of the registry, in the order
 * its entries are written, so the list cannot omit or add a type the table does
 * not have (D38.1). The keys are the members of `Command['type']` exactly, which
 * the type of the table guarantees, hence the assertion. The list is frozen: a
 * caller that pushed a name onto it would make `parseCommand` accept a type the
 * build does not know (D31.8).
 */
export const COMMAND_TYPES: readonly Command['type'][] = Object.freeze(
  Object.keys(DEFINITIONS) as Command['type'][],
);

function isKnown(type: string): type is Command['type'] {
  return COMMAND_TYPES.some((known) => known === type);
}

/** The entry of one command, typed by that command (the table's type pairs them). */
function definitionOf<C extends Command>(command: C): CommandDefinition<C> {
  return DEFINITIONS[command.type] as unknown as CommandDefinition<C>;
}

/**
 * The single entry into a typed command (D30.3). Rejects a payload that is not
 * an object, a type it does not know, and fields that are not exactly those of
 * that command; normalises what the command normalises and freezes the result,
 * so a caller that keeps the object cannot reach into the history afterwards.
 * Parsing an already-parsed command returns an equal command.
 */
export function parseCommand(value: unknown): Command {
  if (!isPlainObject(value)) {
    throw new EditorError('invalid-argument', 'A command is not an object.');
  }
  const type: unknown = value['type'];
  if (typeof type !== 'string') {
    throw new EditorError('invalid-argument', 'A command has no string `type`.');
  }
  if (!isKnown(type)) {
    throw new EditorError('unknown-command', `This build knows no command \`${type}\`.`);
  }
  return DEFINITIONS[type].parse(value);
}

/** Applies a parsed command to a document through its entry. */
export function editDocument(document: DocumentObject, command: Command): DocumentEdit | null {
  return definitionOf(command).edit(document, command);
}
