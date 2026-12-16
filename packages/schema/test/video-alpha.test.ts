/**
 * The alpha of a video node (D99.1): `{ kind: 'none' }`, or
 * `{ kind: 'video', assetId }` naming an asset of type `video`, right after
 * the node's `assetId`. A missing asset is `unresolved-asset-reference` and an
 * asset of another type `asset-type-mismatch`, both at `…/alpha/assetId`, as
 * for the picture; a key the schema does not name stays `unknown-field`. The
 * alpha excludes nothing, and the same asset as picture and as alpha is no
 * special case. A document of 0.35 migrates to no alpha on every video node.
 */
import { alphaComposition, videoComposition } from '@kadrion/test-fixtures';
import { describe, expect, it } from 'vitest';

import { videoNodeSchema } from '../src/composition-schema.js';
import { validateComposition } from '../src/index.js';
import { migrateComposition } from '../src/migrate.js';

interface DraftNode {
  id: string;
  type: string;
  assetId?: string;
  alpha?: unknown;
  children?: DraftNode[];
  [key: string]: unknown;
}

interface Draft {
  schemaVersion: string;
  assets: { id: string; type: string; contentHash: string }[];
  scenes: { nodes: DraftNode[] }[];
}

/** The first video node of the second reference composition, at `/scenes/0/nodes/1`. */
const NODE = '/scenes/0/nodes/1';
/** Its video in a group, at `/scenes/0/nodes/4/children/0`. */
const CHILD = '/scenes/0/nodes/4/children/0';

const ALPHA_ASSET = {
  id: 'asset-video-alpha',
  type: 'video',
  contentHash: `sha256:${'a'.repeat(64)}`,
};

/** The video composition with one more video asset, and its first video node changed. */
function withNode(change: (node: DraftNode, draft: Draft) => void): Draft {
  const draft = structuredClone(videoComposition) as Draft;
  draft.assets.push({ ...ALPHA_ASSET });
  const node = draft.scenes[0]?.nodes[1];
  if (node?.type !== 'video') throw new Error('No video node.');
  change(node, draft);
  return draft;
}

function errorsOf(document: unknown): { code: string; path: string }[] {
  const result = validateComposition(document);
  return result.ok ? [] : result.errors.map(({ code, path }) => ({ code, path }));
}

describe('the alpha of a video node (D99.1)', () => {
  it('stands right after the asset of the node in the schema, and is required', () => {
    const keys = Object.keys(videoNodeSchema.properties);
    expect(keys[keys.indexOf('assetId') + 1]).toBe('alpha');
    expect(videoNodeSchema.required).toContain('alpha');
  });

  it('accepts the reference composition of D99 and a node without alpha', () => {
    expect(errorsOf(alphaComposition)).toEqual([]);
    expect(errorsOf(videoComposition)).toEqual([]);
  });

  it('accepts a second video asset as the alpha, in a scene and in a group', () => {
    const draft = withNode((node, document) => {
      node.alpha = { kind: 'video', assetId: ALPHA_ASSET.id };
      const child = document.scenes[0]?.nodes[4]?.children?.[0];
      if (child?.type !== 'video') throw new Error('No video in the group.');
      child.alpha = { kind: 'video', assetId: ALPHA_ASSET.id };
    });
    expect(errorsOf(draft)).toEqual([]);
  });

  it('accepts the same asset as picture and as alpha: it is no special case', () => {
    expect(
      errorsOf(
        withNode((node) => {
          node.alpha = { kind: 'video', assetId: node.assetId };
        }),
      ),
    ).toEqual([]);
  });

  it('excludes nothing: the alpha stands with fit, focus, crop, a corner radius, effects, a mask, a blend mode, speed, reverse, and a freeze frame', () => {
    const draft = withNode((node) => {
      Object.assign(node, {
        alpha: { kind: 'video', assetId: ALPHA_ASSET.id },
        fit: 'cover',
        focus: { x: 250, y: 750 },
        crop: { top: 100, right: 0, bottom: 0, left: 100 },
        cornerRadius: 12,
        effects: [{ id: 'effect-blur', kind: 'blur', radius: 2, animations: [] }],
        mask: {
          kind: 'shape',
          x: 0,
          y: 0,
          width: 100,
          height: 100,
          geometry: { kind: 'ellipse' },
          inverted: false,
          feather: 2,
          animations: [],
        },
        blendMode: 'multiply',
        speed: { num: 1, den: 2 },
        reverse: true,
      });
    });
    expect(errorsOf(draft)).toEqual([]);
    const frozen = withNode((node) => {
      node.alpha = { kind: 'video', assetId: ALPHA_ASSET.id };
      node['speed'] = { num: 0, den: 1 };
    });
    expect(errorsOf(frozen)).toEqual([]);
  });

  it.each([
    [NODE, (draft: Draft) => draft.scenes[0]?.nodes[1]],
    [CHILD, (draft: Draft) => draft.scenes[0]?.nodes[4]?.children?.[0]],
  ])('reports an alpha asset that does not exist at %s/alpha/assetId', (path, find) => {
    const draft = withNode(() => undefined);
    const node = find(draft);
    if (node === undefined) throw new Error('No node.');
    node.alpha = { kind: 'video', assetId: 'asset-nowhere' };
    expect(errorsOf(draft)).toEqual([
      { code: 'unresolved-asset-reference', path: `${path}/alpha/assetId` },
    ]);
  });

  it.each([
    [NODE, (draft: Draft) => draft.scenes[0]?.nodes[1]],
    [CHILD, (draft: Draft) => draft.scenes[0]?.nodes[4]?.children?.[0]],
  ])('reports an alpha asset that is no video at %s/alpha/assetId', (path, find) => {
    const draft = withNode(() => undefined);
    const node = find(draft);
    if (node === undefined) throw new Error('No node.');
    // The image of the composition: an asset, but of another type.
    node.alpha = { kind: 'video', assetId: 'asset-image' };
    expect(errorsOf(draft)).toEqual([
      { code: 'asset-type-mismatch', path: `${path}/alpha/assetId` },
    ]);
  });

  it('reports the picture and the alpha each at its own path', () => {
    const draft = withNode((node) => {
      node.assetId = 'asset-image';
      node.alpha = { kind: 'video', assetId: 'asset-nowhere' };
    });
    expect(errorsOf(draft)).toEqual([
      { code: 'asset-type-mismatch', path: `${NODE}/assetId` },
      { code: 'unresolved-asset-reference', path: `${NODE}/alpha/assetId` },
    ]);
  });

  it.each([
    ['inverted', { kind: 'video', assetId: ALPHA_ASSET.id, inverted: true }],
    ['threshold', { kind: 'video', assetId: ALPHA_ASSET.id, threshold: 128 }],
    ['premultiplied', { kind: 'video', assetId: ALPHA_ASSET.id, premultiplied: false }],
    ['channel', { kind: 'video', assetId: ALPHA_ASSET.id, channel: 'luma' }],
    ['assetId', { kind: 'none', assetId: ALPHA_ASSET.id }],
  ])('refuses the key %s, which the schema does not name, as an unknown field', (key, alpha) => {
    const errors = errorsOf(
      withNode((node) => {
        node.alpha = alpha;
      }),
    );
    expect(errors).toContainEqual({ code: 'unknown-field', path: `${NODE}/alpha/${key}` });
  });

  it.each([
    ['a missing alpha', undefined, 'missing-field', `${NODE}/alpha`],
    ['null', null, 'invalid-type', `${NODE}/alpha`],
    ['an asset ID alone', 'asset-video-alpha', 'invalid-type', `${NODE}/alpha`],
    [
      'another kind',
      { kind: 'image', assetId: 'asset-image' },
      'invalid-value',
      `${NODE}/alpha/kind`,
    ],
    ['a video without its asset', { kind: 'video' }, 'missing-field', `${NODE}/alpha/assetId`],
    [
      'an asset ID that is no ID',
      { kind: 'video', assetId: 'not an id' },
      'invalid-value',
      `${NODE}/alpha/assetId`,
    ],
  ])('refuses %s', (_, alpha, code, path) => {
    const errors = errorsOf(
      withNode((node) => {
        if (alpha === undefined) delete node.alpha;
        else node.alpha = alpha;
      }),
    );
    expect(errors.map((error) => error.path)).toContain(path);
    expect(errors.find((error) => error.path === path)?.code).toBe(code);
  });

  it('gives no other node an alpha: an image with one has an unknown field', () => {
    const draft = structuredClone(videoComposition) as Draft;
    const image = draft.scenes[0]?.nodes[2];
    if (image?.type !== 'image') throw new Error('No image node.');
    image.alpha = { kind: 'none' };
    expect(errorsOf(draft)).toEqual([{ code: 'unknown-field', path: '/scenes/0/nodes/2/alpha' }]);
  });

  it('migrates a document of 0.35 to no alpha on every video node', () => {
    const draft = structuredClone(videoComposition) as Draft;
    draft.schemaVersion = '0.35';
    for (const node of draft.scenes[0]?.nodes ?? []) {
      for (const each of [node, ...(node.children ?? [])]) delete each.alpha;
    }
    const result = migrateComposition(draft);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.versions).toEqual(['0.35', '0.36', '0.37', '0.38', '0.39', '0.40']);
    expect(JSON.stringify(result.composition)).toBe(JSON.stringify(videoComposition));
  });

  it('refuses a document of 0.35 that carries an alpha: 0.35 did not name it', () => {
    const draft = structuredClone(videoComposition) as Draft;
    draft.schemaVersion = '0.35';
    const result = migrateComposition(draft);
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.version).toBe('0.35');
    expect(result.errors.map(({ code, path }) => ({ code, path }))).toContainEqual({
      code: 'unknown-field',
      path: `${NODE}/alpha`,
    });
  });
});
