/**
 * Where the scenes and nodes of a template lie, which repeat holds each, and
 * who uses each asset (D59): shared by the validation of a document and by
 * `instantiateTemplate`, so that both judge "inside a repeat" by one rule.
 */
import type { Composition, TemplateRepeat } from './types.js';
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

/** A scene, or a node with the scene and the group it lies in. */
export interface TemplateElement {
  readonly kind: 'scene' | 'node';
  readonly id: string;
  /** The scene the element is or lies in. */
  readonly sceneId: string;
  /** The group a child lies in, or `null` for a scene and a node of a scene. */
  readonly groupId: string | null;
}

export interface TemplateStructure {
  readonly elements: ReadonlyMap<string, TemplateElement>;
  /** The repeats by the ID of their target; the first of two for one target. */
  readonly repeatOf: ReadonlyMap<string, TemplateRepeat>;
  /**
   * The elements that use each asset: the node that shows it or writes with it,
   * the scene whose clip plays it, and `null` for a clip of the composition.
   */
  readonly assetUsers: ReadonlyMap<string, readonly (string | null)[]>;
  /** The element, then its group, then its scene: the elements it lies in, itself first. */
  chain(id: string): readonly string[];
  /** The repeat whose target is the element or an element it lies in, nearest first; or `null`. */
  repeatHolding(id: string): TemplateRepeat | null;
}

/** A node of the current version or of 0.9, whose images and videos have no focus (D63). */
type AnyNode =
  | Composition['scenes'][number]['nodes'][number]
  | Extract<Composition['scenes'][number]['nodes'][number], { type: 'group' }>['children'][number]
  | CompositionV09['scenes'][number]['nodes'][number]
  | Extract<
      CompositionV09['scenes'][number]['nodes'][number],
      { type: 'group' }
    >['children'][number]
  | CompositionV012['scenes'][number]['nodes'][number]
  | Extract<
      CompositionV012['scenes'][number]['nodes'][number],
      { type: 'group' }
    >['children'][number]
  | CompositionV013['scenes'][number]['nodes'][number]
  | Extract<
      CompositionV013['scenes'][number]['nodes'][number],
      { type: 'group' }
    >['children'][number]
  | CompositionV014['scenes'][number]['nodes'][number]
  | Extract<
      CompositionV014['scenes'][number]['nodes'][number],
      { type: 'group' }
    >['children'][number]
  | CompositionV015['scenes'][number]['nodes'][number]
  | Extract<
      CompositionV015['scenes'][number]['nodes'][number],
      { type: 'group' }
    >['children'][number]
  | CompositionV016['scenes'][number]['nodes'][number]
  | Extract<
      CompositionV016['scenes'][number]['nodes'][number],
      { type: 'group' }
    >['children'][number]
  | CompositionV017['scenes'][number]['nodes'][number]
  | Extract<
      CompositionV017['scenes'][number]['nodes'][number],
      { type: 'group' }
    >['children'][number]
  | CompositionV018['scenes'][number]['nodes'][number]
  | Extract<
      CompositionV018['scenes'][number]['nodes'][number],
      { type: 'group' }
    >['children'][number]
  | CompositionV019['scenes'][number]['nodes'][number]
  | Extract<
      CompositionV019['scenes'][number]['nodes'][number],
      { type: 'group' }
    >['children'][number]
  | CompositionV020['scenes'][number]['nodes'][number]
  | Extract<
      CompositionV020['scenes'][number]['nodes'][number],
      { type: 'group' }
    >['children'][number]
  | CompositionV021['scenes'][number]['nodes'][number]
  | Extract<
      CompositionV021['scenes'][number]['nodes'][number],
      { type: 'group' }
    >['children'][number]
  | CompositionV022['scenes'][number]['nodes'][number]
  | Extract<
      CompositionV022['scenes'][number]['nodes'][number],
      { type: 'group' }
    >['children'][number]
  | CompositionV023['scenes'][number]['nodes'][number]
  | Extract<
      CompositionV023['scenes'][number]['nodes'][number],
      { type: 'group' }
    >['children'][number]
  | CompositionV024['scenes'][number]['nodes'][number]
  | Extract<
      CompositionV024['scenes'][number]['nodes'][number],
      { type: 'group' }
    >['children'][number]
  | CompositionV025['scenes'][number]['nodes'][number]
  | Extract<
      CompositionV025['scenes'][number]['nodes'][number],
      { type: 'group' }
    >['children'][number]
  | CompositionV026['scenes'][number]['nodes'][number]
  | Extract<
      CompositionV026['scenes'][number]['nodes'][number],
      { type: 'group' }
    >['children'][number]
  | CompositionV027['scenes'][number]['nodes'][number]
  | Extract<
      CompositionV027['scenes'][number]['nodes'][number],
      { type: 'group' }
    >['children'][number]
  | CompositionV028['scenes'][number]['nodes'][number]
  | Extract<
      CompositionV028['scenes'][number]['nodes'][number],
      { type: 'group' }
    >['children'][number]
  | CompositionV029['scenes'][number]['nodes'][number]
  | Extract<
      CompositionV029['scenes'][number]['nodes'][number],
      { type: 'group' }
    >['children'][number]
  | CompositionV030['scenes'][number]['nodes'][number]
  | Extract<
      CompositionV030['scenes'][number]['nodes'][number],
      { type: 'group' }
    >['children'][number]
  | CompositionV031['scenes'][number]['nodes'][number]
  | Extract<
      CompositionV031['scenes'][number]['nodes'][number],
      { type: 'group' }
    >['children'][number]
  | CompositionV032['scenes'][number]['nodes'][number]
  | Extract<
      CompositionV032['scenes'][number]['nodes'][number],
      { type: 'group' }
    >['children'][number]
  | CompositionV033['scenes'][number]['nodes'][number]
  | Extract<
      CompositionV033['scenes'][number]['nodes'][number],
      { type: 'group' }
    >['children'][number]
  | CompositionV034['scenes'][number]['nodes'][number]
  | Extract<
      CompositionV034['scenes'][number]['nodes'][number],
      { type: 'group' }
    >['children'][number]
  | CompositionV035['scenes'][number]['nodes'][number]
  | Extract<
      CompositionV035['scenes'][number]['nodes'][number],
      { type: 'group' }
    >['children'][number]
  | CompositionV036['scenes'][number]['nodes'][number]
  | Extract<
      CompositionV036['scenes'][number]['nodes'][number],
      { type: 'group' }
    >['children'][number]
  | CompositionV037['scenes'][number]['nodes'][number]
  | Extract<
      CompositionV037['scenes'][number]['nodes'][number],
      { type: 'group' }
    >['children'][number]
  | CompositionV038['scenes'][number]['nodes'][number]
  | Extract<
      CompositionV038['scenes'][number]['nodes'][number],
      { type: 'group' }
    >['children'][number]
  | CompositionV039['scenes'][number]['nodes'][number]
  | Extract<
      CompositionV039['scenes'][number]['nodes'][number],
      { type: 'group' }
    >['children'][number];

/**
 * The assets a node uses: its picture or its font (D14), then the image of its
 * mask (D75); a Custom HTML element of 0.23 its fonts (D78).
 */
export function assetsOfNode(node: AnyNode): readonly string[] {
  const mask = 'mask' in node && node.mask.kind === 'image' ? [node.mask.assetId] : [];
  if (node.type === 'image' || node.type === 'video') return [node.assetId, ...mask];
  if (node.type === 'text' || node.type === 'captions') return [node.fontAssetId, ...mask];
  if (node.type === 'custom-html' && 'fontAssetIds' in node) return node.fontAssetIds;
  return mask;
}

/**
 * The structure of a composition of 0.9 or later; a document of 0.8 or
 * earlier, which has no repeats, has none.
 */
export function templateStructure(
  composition:
    | Composition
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
    | CompositionV015
    | CompositionV014
    | CompositionV013
    | CompositionV012
    | CompositionV011
    | CompositionV010
    | CompositionV09
    | CompositionV08,
): TemplateStructure {
  const elements = new Map<string, TemplateElement>();
  const assetUsers = new Map<string, (string | null)[]>();
  const use = (assetId: string, user: string | null): void => {
    const users = assetUsers.get(assetId) ?? [];
    users.push(user);
    assetUsers.set(assetId, users);
  };
  for (const scene of composition.scenes) {
    if (!elements.has(scene.id)) {
      elements.set(scene.id, { kind: 'scene', id: scene.id, sceneId: scene.id, groupId: null });
    }
    const visit = (node: AnyNode, groupId: string | null): void => {
      if (!elements.has(node.id)) {
        elements.set(node.id, { kind: 'node', id: node.id, sceneId: scene.id, groupId });
      }
      for (const assetId of assetsOfNode(node)) use(assetId, node.id);
      if (node.type === 'group') for (const child of node.children) visit(child, node.id);
    };
    for (const node of scene.nodes) visit(node, null);
    for (const clip of scene.clips) use(clip.assetId, scene.id);
  }
  for (const clip of composition.clips) use(clip.assetId, null);
  // What the definitions of 0.21 use is used by no element a template removes (D76).
  if ('definitions' in composition) {
    const visit = (node: AnyNode): void => {
      for (const assetId of assetsOfNode(node)) use(assetId, null);
      if (node.type === 'group') node.children.forEach(visit);
    };
    for (const definition of composition.definitions) {
      definition.nodes.forEach(visit);
      for (const clip of definition.clips) use(clip.assetId, null);
    }
  }
  const repeats: readonly TemplateRepeat[] =
    'repeats' in composition.template ? composition.template.repeats : [];
  const repeatOf = new Map<string, TemplateRepeat>();
  for (const repeat of repeats) {
    if (!repeatOf.has(repeat.targetId)) repeatOf.set(repeat.targetId, repeat);
  }
  const chain = (id: string): readonly string[] => {
    const element = elements.get(id);
    if (element === undefined) return [];
    if (element.kind === 'scene') return [id];
    return element.groupId === null
      ? [id, element.sceneId]
      : [id, element.groupId, element.sceneId];
  };
  return {
    elements,
    repeatOf,
    assetUsers,
    chain,
    repeatHolding(id) {
      for (const at of chain(id)) {
        const repeat = repeatOf.get(at);
        if (repeat !== undefined) return repeat;
      }
      return null;
    },
  };
}
