/**
 * Finding a node in a composition and rebuilding the document around a new
 * version of it (D30.7). The document is treated as the JSON value it is: the
 * intermediate result of an edit is not a `Composition` and is not claimed to
 * be one — `applyCommand` hands it to `validateComposition`, which derives the
 * type again (D30.6).
 *
 * Only the path from the root to the edited node is rebuilt; every untouched
 * subtree, and every array that does not contain the node, stays the same
 * object. Objects are rebuilt by spreading the original, so a field that
 * already exists keeps its place and the key order of the input survives.
 */

/**
 * A JSON object of the document: a node, an animation, a keyframe, a clip, a
 * scene, an asset, or any other object of the composition, read as a bag of
 * unknown fields. A command carries one as a deep-frozen copy; its shape is
 * the schema's, checked by the full validation, not restated here (D39.1, D60).
 */
export type DocumentObject = Readonly<Record<string, unknown>>;

export function isObject(value: unknown): value is DocumentObject {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * Any object read as a bag of unknown fields. Every document object is one;
 * `Composition` is a branded type that carries no index signature, so the view
 * is stated here once instead of at each use.
 */
export function fieldsOf(value: object): DocumentObject {
  return value as DocumentObject;
}

/** An array of unknown items, or `null`. `Array.isArray` alone widens to `any[]`. */
function asArray(value: unknown): readonly unknown[] | null {
  return Array.isArray(value) ? (value as readonly unknown[]) : null;
}

function objectsIn(value: unknown): readonly DocumentObject[] {
  return (asArray(value) ?? []).filter(isObject);
}

/**
 * The two lists of the document whose items hold nodes (D76): its scenes, and
 * its definitions, the nested compositions an instance places. A node, a clip,
 * or a transition is looked up in the scenes first, then in the definitions;
 * IDs are unique across the document (D16.3), so the order decides nothing.
 */
export type HolderKind = 'scenes' | 'definitions';

const HOLDER_KINDS: readonly HolderKind[] = ['scenes', 'definitions'];

/** A scene or a definition: the list it is in and its index there (D76). */
export interface HolderAddress {
  readonly holder: HolderKind;
  readonly index: number;
}

/** The items of one list of holders, in their order. */
export function holdersOf(document: object, holder: HolderKind): readonly unknown[] {
  return asArray(fieldsOf(document)[holder]) ?? [];
}

/** Every scene, then every definition, with its address. */
function everyHolder(
  document: object,
): readonly { readonly value: DocumentObject; readonly address: HolderAddress }[] {
  return HOLDER_KINDS.flatMap((holder) =>
    holdersOf(document, holder).flatMap((value, index) =>
      isObject(value) ? [{ value, address: { holder, index } }] : [],
    ),
  );
}

/** The scene or definition at that address, or `undefined`. */
export function holderAt(document: object, address: HolderAddress): unknown {
  return holdersOf(document, address.holder)[address.index];
}

/** The scene or the definition with that ID and its address, or `null` (D76). */
export function locateHolder(
  document: object,
  holderId: string,
): { readonly value: DocumentObject; readonly address: HolderAddress } | null {
  return everyHolder(document).find(({ value }) => value['id'] === holderId) ?? null;
}

/**
 * The document with `value` in place of the scene or definition at `address`;
 * everything else keeps its identity (D30.7).
 */
export function replaceHolder(
  document: object,
  address: HolderAddress,
  value: DocumentObject,
): DocumentObject {
  const root = fieldsOf(document);
  const holders = holdersOf(root, address.holder);
  return {
    ...root,
    [address.holder]: holders.map((item, at) => (at === address.index ? value : item)),
  };
}

/** The node with that ID, searched scene by scene, then definition by definition, and into every group (D16, D76). */
export function findNode(document: object, nodeId: string): DocumentObject | null {
  for (const { value: scene } of everyHolder(document)) {
    for (const node of objectsIn(scene['nodes'])) {
      if (node['id'] === nodeId) return node;
      for (const child of objectsIn(node['children'])) {
        if (child['id'] === nodeId) return child;
      }
    }
  }
  return null;
}

/** The list with `replacement` in the place of the node with that ID, or `null` when absent. */
function replaceInList(
  nodes: readonly unknown[] | null,
  nodeId: string,
  replacement: DocumentObject,
): readonly unknown[] | null {
  if (nodes === null) return null;
  const at = nodes.findIndex((node) => isObject(node) && node['id'] === nodeId);
  if (at < 0) return null;
  // Every other element stays the same object; only this one is exchanged.
  return nodes.map((node, index) => (index === at ? replacement : node));
}

/** Whether a rebuilt list holds a different object anywhere; identity decides, not equality. */
function differs(rebuilt: readonly unknown[], original: readonly unknown[]): boolean {
  return rebuilt.some((item, at) => item !== original[at]);
}

/**
 * Where a list of nodes lives: the `nodes` of a scene or a definition (D76), or
 * the `children` of a group in it (D16.4). Groups do not nest, so two indexes
 * suffice.
 */
export interface ListAddress {
  readonly holder: HolderAddress;
  /** The index of the group in the holder's `nodes`, or `null` for the holder's own list. */
  readonly groupIndex: number | null;
}

/** A node, the list that holds it, and its place there. */
export interface NodeLocation {
  readonly node: DocumentObject;
  readonly address: ListAddress;
  /** The ID of the list's owner: the scene, the definition, or the group. */
  readonly parentId: string;
  readonly list: readonly unknown[];
  readonly index: number;
}

export function idOf(value: DocumentObject): string {
  const id = value['id'];
  return typeof id === 'string' ? id : '';
}

/** The node with that ID and where it lives, searched as `findNode` searches. */
export function locateNode(document: object, nodeId: string): NodeLocation | null {
  for (const { value: scene, address: holder } of everyHolder(document)) {
    const nodes = asArray(scene['nodes']) ?? [];
    for (const [index, node] of nodes.entries()) {
      if (!isObject(node)) continue;
      if (node['id'] === nodeId) {
        const address = { holder, groupIndex: null };
        return { node, address, parentId: idOf(scene), list: nodes, index };
      }
      const children = asArray(node['children']) ?? [];
      for (const [childIndex, child] of children.entries()) {
        if (isObject(child) && child['id'] === nodeId) {
          const address = { holder, groupIndex: index };
          return { node: child, address, parentId: idOf(node), list: children, index: childIndex };
        }
      }
    }
  }
  return null;
}

/** A list that can take nodes: the scene or definition with that ID, or a node with a `children` array. */
export type ParentLookup =
  | { readonly kind: 'list'; readonly address: ListAddress; readonly list: readonly unknown[] }
  | { readonly kind: 'no-children' }
  | { readonly kind: 'unknown' };

export function findParent(document: object, parentId: string): ParentLookup {
  const holder = locateHolder(document, parentId);
  if (holder !== null) {
    const address = { holder: holder.address, groupIndex: null };
    return { kind: 'list', address, list: asArray(holder.value['nodes']) ?? [] };
  }
  const location = locateNode(document, parentId);
  if (location === null) return { kind: 'unknown' };
  const children = asArray(location.node['children']);
  // Whether a node takes children is read from the node, not from its type (D30.8).
  if (children === null || location.address.groupIndex !== null) return { kind: 'no-children' };
  const address = { holder: location.address.holder, groupIndex: location.index };
  return { kind: 'list', address, list: children };
}

/**
 * The document with the list at `address` replaced by `list`. Every ancestor on
 * the path — the root, `scenes` or `definitions`, the holder, and for a group
 * its list and the group — is a new object; everything else keeps its identity
 * (D30.7).
 */
export function replaceList(
  document: object,
  address: ListAddress,
  list: readonly unknown[],
): DocumentObject {
  const root = fieldsOf(document);
  const scene = holderAt(root, address.holder);
  if (!isObject(scene)) return root;
  let nodes: readonly unknown[] = list;
  if (address.groupIndex !== null) {
    const sceneNodes = asArray(scene['nodes']) ?? [];
    const group = sceneNodes[address.groupIndex];
    if (!isObject(group)) return root;
    const at = address.groupIndex;
    nodes = sceneNodes.map((node, index) => (index === at ? { ...group, children: list } : node));
  }
  return replaceHolder(root, address.holder, { ...scene, nodes });
}

/** Every string `id` anywhere in the document, whatever the entity (D16.3). */
export function idsIn(value: unknown, into: Set<string> = new Set()): Set<string> {
  if (Array.isArray(value)) {
    for (const item of value as readonly unknown[]) idsIn(item, into);
  } else if (isObject(value)) {
    for (const [name, child] of Object.entries(value)) {
      if (name === 'id' && typeof child === 'string') into.add(child);
      else idsIn(child, into);
    }
  }
  return into;
}

/**
 * The IDs a node's subtree carries, in the order D39.4 fixes: the node IDs in
 * preorder (the node, then its children in array order), then the animation IDs
 * grouped by owner in that same preorder, each owner's in array order. Reads
 * only a string `id` of the node, of the items of `children`, and of the items
 * of `animations`, then of `textAnimations` (D69), and only where those are arrays of objects: any other shape
 * is left to the full validation (D39.3).
 */
export function subtreeIds(node: DocumentObject): readonly string[] {
  const owners = [node, ...objectsIn(node['children'])];
  const nodeIds = owners.map((owner) => owner['id']);
  const animationIds = owners.flatMap((owner) =>
    objectsIn(owner['animations']).map((animation) => animation['id']),
  );
  // The text animations of D69 follow, grouped by owner in the same order.
  const textAnimationIds = owners.flatMap((owner) =>
    objectsIn(owner['textAnimations']).map((animation) => animation['id']),
  );
  // Then the effects of D71, each followed by its animations, grouped by owner.
  const effectIds = owners.flatMap((owner) => effectsIds(owner));
  return [...nodeIds, ...animationIds, ...textAnimationIds, ...effectIds].filter(
    (id): id is string => typeof id === 'string',
  );
}

/** The IDs of an owner's effects, each followed by those of its animations, in their order (D71). */
export function effectsIds(owner: DocumentObject): readonly string[] {
  return objectsIn(owner['effects'])
    .flatMap((effect) => [
      effect['id'],
      ...objectsIn(effect['animations']).map((animation) => animation['id']),
    ])
    .filter((id): id is string => typeof id === 'string');
}

/** Where an effect lives (D71): a node, or a scene, its list, and its index there. */
export interface EffectLocation {
  readonly effect: DocumentObject;
  /** The node or the scene that holds it. */
  readonly owner: DocumentObject;
  readonly ownerId: string;
  /** The index of the scene that holds it, or `null` for a node. */
  readonly sceneIndex: number | null;
  readonly effects: readonly unknown[];
  readonly index: number;
}

/** The effect with that ID, looked up in every scene, its nodes, and their children (D71), then in the nodes of every definition (D76), or `null`. */
export function locateEffect(document: object, effectId: string): EffectLocation | null {
  const find = (owner: DocumentObject, sceneIndex: number | null): EffectLocation | null => {
    const effects = asArray(owner['effects']);
    if (effects === null) return null;
    const index = effects.findIndex((effect) => isObject(effect) && effect['id'] === effectId);
    const effect = effects[index];
    if (!isObject(effect)) return null;
    return { effect, owner, ownerId: idOf(owner), sceneIndex, effects, index };
  };
  for (const { value: scene, address } of everyHolder(document)) {
    // A definition has no effects of its own (D76).
    const own = address.holder === 'scenes' ? find(scene, address.index) : null;
    if (own !== null) return own;
    for (const node of objectsIn(scene['nodes'])) {
      for (const owner of [node, ...objectsIn(node['children'])]) {
        const found = find(owner, null);
        if (found !== null) return found;
      }
    }
  }
  return null;
}

/**
 * The document with `effects` in place of the effects of a node or a scene
 * (D71); every other value keeps its identity (D30.7).
 */
export function replaceEffects(
  document: object,
  owner: {
    readonly owner: DocumentObject;
    readonly ownerId: string;
    readonly sceneIndex: number | null;
  },
  effects: readonly unknown[],
): DocumentObject {
  if (owner.sceneIndex === null) {
    return replaceNode(document, owner.ownerId, { ...owner.owner, effects });
  }
  const at = owner.sceneIndex;
  return replaceScenes(
    document,
    scenesOf(document).map((scene, index) => (index === at ? { ...owner.owner, effects } : scene)),
  );
}

/**
 * The document with `replacement` in the place of the node with that ID, or
 * the document itself when it has no such node.
 */
export function replaceNode(
  document: object,
  nodeId: string,
  replacement: DocumentObject,
): DocumentObject {
  let root = fieldsOf(document);
  for (const holder of HOLDER_KINDS) root = replaceNodeIn(root, holder, nodeId, replacement);
  return root;
}

function replaceNodeIn(
  root: DocumentObject,
  holder: HolderKind,
  nodeId: string,
  replacement: DocumentObject,
): DocumentObject {
  const scenes = asArray(root[holder]);
  if (scenes === null) return root;
  const edited = scenes.map((scene) => {
    if (!isObject(scene)) return scene;
    const nodes = asArray(scene['nodes']);
    if (nodes === null) return scene;
    const top = replaceInList(nodes, nodeId, replacement);
    if (top !== null) return { ...scene, nodes: top };
    const withChildren = nodes.map((node) => {
      if (!isObject(node)) return node;
      const children = replaceInList(asArray(node['children']), nodeId, replacement);
      return children === null ? node : { ...node, children };
    });
    return differs(withChildren, nodes) ? { ...scene, nodes: withChildren } : scene;
  });
  return differs(edited, scenes) ? { ...root, [holder]: edited } : root;
}

/** The document's assets, in their order. */
export function assetsOf(document: object): readonly unknown[] {
  return asArray(fieldsOf(document)['assets']) ?? [];
}

/** The document with `assets` in place of its assets; everything else keeps its identity (D30.7). */
export function replaceAssets(document: object, assets: readonly unknown[]): DocumentObject {
  return { ...fieldsOf(document), assets };
}

/** The document's audio clips, in their order (D52). */
export function clipsOf(document: object): readonly unknown[] {
  return asArray(fieldsOf(document)['clips']) ?? [];
}

/** The document's scenes, in their order (D54). */
export function scenesOf(document: object): readonly unknown[] {
  return asArray(fieldsOf(document)['scenes']) ?? [];
}

/** The document with `scenes` in place of its scenes; everything else keeps its identity (D30.7). */
export function replaceScenes(document: object, scenes: readonly unknown[]): DocumentObject {
  return { ...fieldsOf(document), scenes };
}

/** The scene with that ID and its index in `scenes`, or `null` (D54.5). */
export function locateScene(
  document: object,
  sceneId: string,
): { readonly scene: DocumentObject; readonly index: number } | null {
  const scenes = scenesOf(document);
  const index = scenes.findIndex((scene) => isObject(scene) && scene['id'] === sceneId);
  const scene = scenes[index];
  return isObject(scene) ? { scene, index } : null;
}

/**
 * The IDs a scene carries, in the order of D39.4 carried to scenes (D54.5): the
 * scene's own, then the IDs of each node's subtree in the order of its list,
 * then the IDs of its clips, then those of its transitions (D56.6). Reads only
 * where the shapes are arrays of objects.
 */
export function sceneIds(scene: DocumentObject): readonly string[] {
  const own = typeof scene['id'] === 'string' ? [scene['id']] : [];
  const nodes = objectsIn(scene['nodes']).flatMap(subtreeIds);
  const clips = objectsIn(scene['clips'])
    .map((clip) => clip['id'])
    .filter((id): id is string => typeof id === 'string');
  const transitions = objectsIn(scene['transitions'])
    .map((transition) => transition['id'])
    .filter((id): id is string => typeof id === 'string');
  // The scene's own effects, each followed by its animations (D71).
  return [...own, ...nodes, ...clips, ...transitions, ...effectsIds(scene)];
}

/**
 * Where a list of transitions lives (D56.1): the composition's, for scene
 * transitions, or the scene or definition at that address, for clip
 * transitions (D76).
 */
export type TransitionOwner = HolderAddress | null;

/** The transitions of an owner, in their order. */
export function transitionListOf(document: object, owner: TransitionOwner): readonly unknown[] {
  if (owner === null) return asArray(fieldsOf(document)['transitions']) ?? [];
  const scene = holderAt(document, owner);
  return isObject(scene) ? (asArray(scene['transitions']) ?? []) : [];
}

/** The document with `transitions` in place of the transitions of an owner; everything else keeps its identity. */
export function replaceTransitionList(
  document: object,
  owner: TransitionOwner,
  transitions: readonly unknown[],
): DocumentObject {
  if (owner === null) return { ...fieldsOf(document), transitions };
  const scene = holderAt(document, owner);
  return isObject(scene)
    ? replaceHolder(document, owner, { ...scene, transitions })
    : fieldsOf(document);
}

/** A transition with its owner and its index in the owner's list (D56.6). */
export interface TransitionLocation {
  readonly transition: DocumentObject;
  readonly owner: TransitionOwner;
  readonly index: number;
}

/** The scene or clip transition with that ID, or `null` (D56.6). */
export function locateTransition(
  document: object,
  transitionId: string,
): TransitionLocation | null {
  const owners: TransitionOwner[] = [null, ...everyHolder(document).map(({ address }) => address)];
  for (const owner of owners) {
    const list = transitionListOf(document, owner);
    const index = list.findIndex((item) => isObject(item) && item['id'] === transitionId);
    const transition = list[index];
    if (isObject(transition)) return { transition, owner, index };
  }
  return null;
}

/** Where a list of audio clips lives: the composition's, or the scene or definition at that address (D54.1, D76). */
export type ClipOwner = HolderAddress | null;

/** The audio clips of an owner, in their order. */
export function clipListOf(document: object, owner: ClipOwner): readonly unknown[] {
  if (owner === null) return clipsOf(document);
  const scene = holderAt(document, owner);
  return isObject(scene) ? (asArray(scene['clips']) ?? []) : [];
}

/** The document with `clips` in place of the clips of an owner; everything else keeps its identity. */
export function replaceClipList(
  document: object,
  owner: ClipOwner,
  clips: readonly unknown[],
): DocumentObject {
  if (owner === null) return replaceClips(document, clips);
  const scene = holderAt(document, owner);
  return isObject(scene) ? replaceHolder(document, owner, { ...scene, clips }) : fieldsOf(document);
}

/** The document with `clips` in place of its clips; everything else keeps its identity (D30.7). */
export function replaceClips(document: object, clips: readonly unknown[]): DocumentObject {
  return { ...fieldsOf(document), clips };
}

/**
 * The audio clip with that ID, the list that holds it, and its index there, or
 * `null` (D52.6): the composition's clips first, then each scene's (D54.1),
 * then each definition's (D76).
 */
export function locateClip(
  document: object,
  clipId: string,
): {
  readonly clip: DocumentObject;
  readonly index: number;
  readonly owner: ClipOwner;
} | null {
  const owners: ClipOwner[] = [null, ...everyHolder(document).map(({ address }) => address)];
  for (const owner of owners) {
    const clips = clipListOf(document, owner);
    const index = clips.findIndex((clip) => isObject(clip) && clip['id'] === clipId);
    const clip = clips[index];
    if (isObject(clip)) return { clip, index, owner };
  }
  return null;
}

/** The reference tokens of an RFC 6901 JSON Pointer, or `null` when it is not one. */
function tokensOf(path: string): string[] | null {
  if (!path.startsWith('/')) return null;
  return path
    .slice(1)
    .split('/')
    .map((token) => token.replaceAll('~1', '/').replaceAll('~0', '~'));
}

/** The object that holds the field a pointer names, and the field's value, or `null`. */
function fieldAt(document: object, path: string): { owner: DocumentObject; value: unknown } | null {
  const tokens = tokensOf(path);
  const name = tokens?.at(-1);
  if (tokens === null || name === undefined) return null;
  let current: unknown = document;
  for (const token of tokens.slice(0, -1)) {
    if (Array.isArray(current)) current = (current as readonly unknown[])[Number(token)];
    else if (isObject(current) && Object.prototype.hasOwnProperty.call(current, token)) {
      current = current[token];
    } else return null;
  }
  if (!isObject(current) || !Object.prototype.hasOwnProperty.call(current, name)) return null;
  return { owner: current, value: current[name] };
}

/** The structured part of a validation error that this module reads: its code and its path. */
export interface ValidationFinding {
  readonly code: string;
  readonly path: string;
}

/** The path of an asset value of an instance, below the instance node (D104.1). */
const INSTANCE_VALUE = /\/inputs\/\d+\/value$/;

/** The path of the default of an asset input, below the definition (D104.1). */
const ELEMENT_DEFAULT = /\/template\/inputs\/\d+\/default$/;

/**
 * The users of an asset that a document no longer declares, read from the
 * validation of that document alone (D40.4): each error of the code
 * `unresolved-asset-reference` whose path holds `assetId` names a user, the
 * object that holds the field, by its `id`. Returns the users' IDs, each once and
 * sorted, when every error is such a use; `null` when any error is something
 * else, or a use whose holder has no ID. Knows no field name but `alpha`, whose
 * user is the video node that holds it (D99.8), and the asset values of an
 * element: a value's user is its instance, a default's its definition
 * (D104.1). A reference field the validator checks is found whatever it is
 * called.
 */
export function assetUsers(
  document: object,
  errors: readonly ValidationFinding[],
  assetId: string,
): readonly string[] | null {
  const users = new Set<string>();
  for (const { code, path } of errors) {
    if (code !== 'unresolved-asset-reference') return null;
    const field = fieldAt(document, path);
    if (field?.value !== assetId) return null;
    // The alpha of a video node holds its asset one object below the node (D99.8);
    // an instance's value and an element's default two below (D104.1).
    const holder = path.endsWith('/alpha/assetId')
      ? fieldAt(document, path.slice(0, -'/assetId'.length))?.owner
      : INSTANCE_VALUE.test(path)
        ? fieldAt(document, path.replace(INSTANCE_VALUE, '/id'))?.owner
        : ELEMENT_DEFAULT.test(path)
          ? fieldAt(document, path.replace(ELEMENT_DEFAULT, '/id'))?.owner
          : field.owner;
    const user = holder?.['id'];
    if (typeof user !== 'string') return null;
    users.add(user);
  }
  return users.size === 0 ? null : [...users].sort();
}

/**
 * An animation, the node or audio clip that holds it, and its place in that
 * holder's `animations`. `clip` is where an audio clip holder lives, `null`
 * for a node (D85.8).
 */
export interface AnimationLocation {
  readonly animation: DocumentObject;
  readonly owner: DocumentObject;
  readonly ownerId: string;
  readonly animations: readonly unknown[];
  readonly index: number;
  readonly clip: { readonly owner: ClipOwner; readonly index: number } | null;
}

/** The animation with that ID in the `animations` of `owner`, or `null`. */
function animationIn(
  owner: DocumentObject,
  animationId: string,
  clip: AnimationLocation['clip'],
): AnimationLocation | null {
  const animations = asArray(owner['animations']);
  if (animations === null) return null;
  const index = animations.findIndex(
    (animation) => isObject(animation) && animation['id'] === animationId,
  );
  const animation = animations[index];
  if (!isObject(animation)) return null;
  return { animation, owner, ownerId: idOf(owner), animations, index, clip };
}

/**
 * The animation with that ID, looked up in the `animations` of the nodes —
 * those of the scenes and definitions and of the groups' children (D41.2,
 * D76) — then in those of the audio clips of the composition, the scenes, and
 * the definitions (D85.8), or `null`.
 */
export function locateAnimation(document: object, animationId: string): AnimationLocation | null {
  for (const { value: scene } of everyHolder(document)) {
    for (const node of objectsIn(scene['nodes'])) {
      for (const owner of [node, ...objectsIn(node['children'])]) {
        const found = animationIn(owner, animationId, null);
        if (found !== null) return found;
      }
    }
  }
  const owners: ClipOwner[] = [null, ...everyHolder(document).map(({ address }) => address)];
  for (const owner of owners) {
    const clips = clipListOf(document, owner);
    for (const [index, clip] of clips.entries()) {
      if (!isObject(clip)) continue;
      const found = animationIn(clip, animationId, { owner, index });
      if (found !== null) return found;
    }
  }
  return null;
}

/** A text animation, the text node that holds it, and its place in that node's `textAnimations` (D69). */
export interface TextAnimationLocation {
  readonly animation: DocumentObject;
  readonly owner: DocumentObject;
  readonly ownerId: string;
  readonly textAnimations: readonly unknown[];
  readonly index: number;
}

/**
 * The text animation with that ID, looked up in the `textAnimations` of the
 * nodes of the scenes and definitions and of the groups' children (D69, D76),
 * or `null`.
 */
export function locateTextAnimation(
  document: object,
  textAnimationId: string,
): TextAnimationLocation | null {
  for (const { value: scene } of everyHolder(document)) {
    for (const node of objectsIn(scene['nodes'])) {
      for (const owner of [node, ...objectsIn(node['children'])]) {
        const textAnimations = asArray(owner['textAnimations']);
        if (textAnimations === null) continue;
        const index = textAnimations.findIndex(
          (animation) => isObject(animation) && animation['id'] === textAnimationId,
        );
        const animation = textAnimations[index];
        if (isObject(animation)) {
          return { animation, owner, ownerId: idOf(owner), textAnimations, index };
        }
      }
    }
  }
  return null;
}

/**
 * The document with `animation` in the place of the text animation at
 * `location`, or without it when `animation` is `null` (D69).
 */
export function replaceTextAnimation(
  document: object,
  location: TextAnimationLocation,
  animation: DocumentObject | null,
): DocumentObject {
  const textAnimations =
    animation === null
      ? location.textAnimations.filter((_, at) => at !== location.index)
      : location.textAnimations.map((item, at) => (at === location.index ? animation : item));
  return replaceNode(document, location.ownerId, { ...location.owner, textAnimations });
}

/** The keyframes of an animation, as the document holds them. */
export function keyframesOf(animation: DocumentObject): readonly unknown[] {
  return asArray(animation['keyframes']) ?? [];
}

/** Where the keyframe at `timeUs` is, or -1. */
export function keyframeIndex(keyframes: readonly unknown[], timeUs: number): number {
  return keyframes.findIndex((keyframe) => isObject(keyframe) && keyframe['timeUs'] === timeUs);
}

/**
 * The keyframes with `keyframe` placed by its time: before the first keyframe
 * with a later time, or last (D41.2). The array order follows from the times.
 */
export function placedByTime(
  keyframes: readonly unknown[],
  keyframe: unknown,
  timeUs: number,
): readonly unknown[] {
  const later = keyframes.findIndex(
    (other) => isObject(other) && typeof other['timeUs'] === 'number' && other['timeUs'] > timeUs,
  );
  const at = later < 0 ? keyframes.length : later;
  return [...keyframes.slice(0, at), keyframe, ...keyframes.slice(at)];
}

/**
 * The document with `animation` in the place of the animation at `location`, or
 * without it when `animation` is `null`, in a node or in an audio clip (D85.8).
 * The path to it is rebuilt; everything else keeps its identity (D30.7).
 */
export function replaceAnimation(
  document: object,
  location: AnimationLocation,
  animation: DocumentObject | null,
): DocumentObject {
  const animations =
    animation === null
      ? location.animations.filter((_, at) => at !== location.index)
      : location.animations.map((item, at) => (at === location.index ? animation : item));
  const owner = { ...location.owner, animations };
  const { clip } = location;
  if (clip === null) return replaceNode(document, location.ownerId, owner);
  const clips = clipListOf(document, clip.owner).map((item, at) =>
    at === clip.index ? owner : item,
  );
  return replaceClipList(document, clip.owner, clips);
}

/**
 * The node a validation error's path points into (D75):
 * `/scenes/<k>/nodes/<i>…` or `/scenes/<k>/nodes/<i>/children/<j>…`, the same
 * under `/definitions/<k>` (D76), or `undefined`.
 */
export function nodeAt(document: object, path: string): unknown {
  const tokens = path.split('/').slice(1);
  const holder = tokens[0];
  if ((holder !== 'scenes' && holder !== 'definitions') || tokens[2] !== 'nodes') return undefined;
  const scene = holdersOf(document, holder)[Number(tokens[1])];
  if (!isObject(scene) || !Array.isArray(scene['nodes'])) return undefined;
  const node: unknown = scene['nodes'][Number(tokens[3])];
  if (tokens[4] !== 'children' || !isObject(node) || !Array.isArray(node['children'])) return node;
  return node['children'][Number(tokens[5])];
}

/**
 * The transition a validation error's path points into (D56.7):
 * `/transitions/<i>…`, `/scenes/<k>/transitions/<i>…`, or
 * `/definitions/<k>/transitions/<i>…` (D76), or `undefined`.
 */
export function transitionAt(document: object, path: string): unknown {
  const tokens = path.split('/').slice(1);
  if (tokens[0] === 'transitions') {
    return transitionListOf(document, null)[Number(tokens[1])];
  }
  const holder = tokens[0];
  if ((holder === 'scenes' || holder === 'definitions') && tokens[2] === 'transitions') {
    return transitionListOf(document, { holder, index: Number(tokens[1]) })[Number(tokens[3])];
  }
  return undefined;
}

/**
 * The IDs of the instance nodes that place the definition with that ID, in the
 * scenes and in the definitions, in document order (D76). An instance is never
 * a child of a group, so the lists of the holders are all there is to read.
 */
export function instancesOf(document: object, definitionId: string): readonly string[] {
  return everyHolder(document).flatMap(({ value }) =>
    objectsIn(value['nodes']).flatMap((node) =>
      node['type'] === 'instance' && node['definitionId'] === definitionId ? [idOf(node)] : [],
    ),
  );
}
