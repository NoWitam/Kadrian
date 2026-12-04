/**
 * The alpha of a video node at the bus (D99.8): `SetVideoAlpha`, its check
 * against the media facts of both assets, `SetVideoAsset` on a node with
 * alpha, and every command that carries or refuses the alpha. The facts are
 * given here by hand: the video of `everyType` lasts 3 s.
 */
import type { ValidatedComposition } from '@kadrion/schema';
import { describe, expect, it } from 'vitest';

import {
  applyCommand,
  createCommandBus,
  describeDocument,
  freezeFrame,
  type Command,
  type MediaFactsLookup,
} from '../src/index.js';

import { codeOf, errorOf, everyType, json, validated, VIDEO_ASSET, VIDEO_NODE } from './support.js';

const hash = (digit: string): string => `sha256:${digit.repeat(64)}`;
const ALPHA_ASSET = Object.freeze({ id: 'asset-alpha', type: 'video', contentHash: hash('a') });
const SHORT_ASSET = Object.freeze({ id: 'asset-short', type: 'video', contentHash: hash('b') });
const UNKNOWN_ASSET = Object.freeze({ id: 'asset-unknown', type: 'video', contentHash: hash('d') });
const CLIP_ASSET = Object.freeze({ id: 'asset-clip', type: 'video', contentHash: hash('e') });
const CLIP_ALPHA_ASSET = Object.freeze({
  id: 'asset-clip-alpha',
  type: 'video',
  contentHash: hash('f'),
});

const DURATIONS: Readonly<Record<string, number>> = {
  [VIDEO_ASSET.contentHash]: 3_000_000,
  [ALPHA_ASSET.contentHash]: 3_000_000,
  [SHORT_ASSET.contentHash]: 2_999_999,
  [CLIP_ASSET.contentHash]: 2_000_000,
  [CLIP_ALPHA_ASSET.contentHash]: 2_000_000,
};
const FACTS: MediaFactsLookup = (contentHash) => {
  const durationUs = DURATIONS[contentHash];
  return durationUs === undefined ? null : { type: 'video', durationUs };
};
const withFacts = { mediaFacts: FACTS };

const NONE = Object.freeze({ kind: 'none' });
const ALPHA = Object.freeze({ kind: 'video', assetId: ALPHA_ASSET.id });
const VIDEO = VIDEO_NODE.id;

interface Draft {
  assets: unknown[];
  scenes: { nodes: Record<string, unknown>[] }[];
}

/** `everyType` with the assets of this file, its video node without alpha. */
function plain(): ValidatedComposition {
  const draft = structuredClone(everyType()) as unknown as Draft;
  draft.assets.push(ALPHA_ASSET, SHORT_ASSET, UNKNOWN_ASSET, CLIP_ASSET, CLIP_ALPHA_ASSET);
  return validated(draft);
}

/** The same with the alpha on its video node, as a document a host loaded. */
function withAlpha(fields: Record<string, unknown> = {}): ValidatedComposition {
  const draft = structuredClone(plain()) as unknown as Draft;
  const video = draft.scenes[0]?.nodes.find((node) => node['id'] === VIDEO);
  if (video === undefined) throw new Error('No video node.');
  Object.assign(video, { alpha: ALPHA }, fields);
  return validated(draft);
}

function videoOf(document: unknown, id: string = VIDEO): Record<string, unknown> {
  const nodes = (document as Draft).scenes[0]?.nodes ?? [];
  const found = nodes.find((node) => node['id'] === id);
  if (found === undefined) throw new Error(`No node ${id}.`);
  return found;
}

const setAlpha = (alpha: unknown, nodeId: string = VIDEO): Command =>
  ({ type: 'SetVideoAlpha', nodeId, alpha }) as Command;

describe('SetVideoAlpha (D99.8)', () => {
  it('sets the alpha as the document stores it, with the inverse that restores the value before', () => {
    const document = plain();
    const result = applyCommand(document, setAlpha(ALPHA), withFacts);
    expect(videoOf(result.document)['alpha']).toEqual(ALPHA);
    expect(result.inverse).toEqual(setAlpha(NONE));
    expect(result.createdIds).toEqual([]);
    const restored = applyCommand(result.document, result.inverse as Command, withFacts);
    expect(json(restored.document)).toBe(json(document));
    expect(restored.inverse).toEqual(setAlpha(ALPHA));
  });

  it('changes nothing, and writes no inverse, for the alpha the node has', () => {
    const document = withAlpha();
    for (const [from, alpha] of [
      [document, ALPHA],
      [plain(), NONE],
    ] as const) {
      const result = applyCommand(from, setAlpha({ ...alpha }));
      expect(result.document).toBe(from);
      expect(result.inverse).toBeNull();
    }
  });

  it('takes the asset of the picture itself as the alpha', () => {
    const own = { kind: 'video', assetId: VIDEO_ASSET.id };
    const result = applyCommand(plain(), setAlpha(own), withFacts);
    expect(videoOf(result.document)['alpha']).toEqual(own);
  });

  it('is undone and redone as one step each', () => {
    const bus = createCommandBus(plain(), withFacts);
    const before = json(bus.getDocument());
    bus.dispatch(setAlpha(ALPHA));
    const after = json(bus.getDocument());
    expect(videoOf(bus.getDocument())['alpha']).toEqual(ALPHA);
    bus.undo();
    expect(json(bus.getDocument())).toBe(before);
    expect(bus.canUndo()).toBe(false);
    bus.redo();
    expect(json(bus.getDocument())).toBe(after);
    expect(bus.canRedo()).toBe(false);
  });

  it('refuses what is no command, a node that is no video, an unknown asset, and an asset that is no video', () => {
    const document = plain();
    const code = (command: unknown): string =>
      codeOf(() => applyCommand(document, command as Command, withFacts));
    expect(code({ type: 'SetVideoAlpha', nodeId: VIDEO })).toBe('invalid-argument');
    expect(code({ type: 'SetVideoAlpha', nodeId: VIDEO, alpha: 'none' })).toBe('invalid-argument');
    expect(code({ type: 'SetVideoAlpha', nodeId: VIDEO, alpha: ALPHA, mode: 'luma' })).toBe(
      'invalid-argument',
    );
    expect(code(setAlpha(ALPHA, 'node-none'))).toBe('unknown-node');
    expect(code(setAlpha(ALPHA, 'node-image'))).toBe('unsupported-node');
    expect(code(setAlpha(NONE, 'node-image'))).toBe('unsupported-node');
    expect(code(setAlpha({ kind: 'video', assetId: 'asset-none' }))).toBe('unknown-asset');
    expect(code(setAlpha({ kind: 'video', assetId: 'asset-image' }))).toBe('asset-type-mismatch');
  });

  it('leaves an alpha that is not one of the schema to the validation of the result', () => {
    const document = plain();
    for (const alpha of [
      { kind: 'image', assetId: ALPHA_ASSET.id },
      { kind: 'video' },
      { kind: 'video', assetId: ALPHA_ASSET.id, mode: 'luma' },
      { kind: 'none', assetId: ALPHA_ASSET.id },
      {},
    ]) {
      expect(
        codeOf(() => applyCommand(document, setAlpha(alpha), withFacts)),
        JSON.stringify(alpha),
      ).toBe('invalid-result');
    }
  });
});

describe('the media facts of an alpha at the bus (D49.6, D99.8)', () => {
  it('needs the facts of both assets, and names the node', () => {
    const document = plain();
    for (const options of [{}, { mediaFacts: () => null }]) {
      const error = errorOf(() => applyCommand(document, setAlpha(ALPHA), options));
      expect(error.code).toBe('media-facts-missing');
      expect(error.details).toEqual([VIDEO]);
    }
    const unknown = errorOf(() =>
      applyCommand(document, setAlpha({ kind: 'video', assetId: UNKNOWN_ASSET.id }), withFacts),
    );
    expect(unknown.code).toBe('media-facts-missing');
    // The facts of the alpha alone are not enough either.
    const alphaOnly: MediaFactsLookup = (contentHash) =>
      contentHash === ALPHA_ASSET.contentHash ? { type: 'video', durationUs: 3_000_000 } : null;
    expect(codeOf(() => applyCommand(document, setAlpha(ALPHA), { mediaFacts: alphaOnly }))).toBe(
      'media-facts-missing',
    );
    // Facts of another type are no facts of a video.
    const sound: MediaFactsLookup = (contentHash) =>
      contentHash === ALPHA_ASSET.contentHash
        ? { type: 'audio', durationUs: 3_000_000 }
        : FACTS(contentHash);
    expect(codeOf(() => applyCommand(document, setAlpha(ALPHA), { mediaFacts: sound }))).toBe(
      'media-facts-missing',
    );
  });

  it('refuses an alpha that does not last as long as the picture, by one microsecond, as video-alpha-invalid', () => {
    const document = plain();
    const error = errorOf(() =>
      applyCommand(document, setAlpha({ kind: 'video', assetId: SHORT_ASSET.id }), withFacts),
    );
    expect(error.code).toBe('video-alpha-invalid');
    expect(error.details).toEqual([`${VIDEO}: a picture of 3000000 µs and an alpha of 2999999 µs`]);
  });

  it('needs no facts to clear an alpha, and none for a pair the document holds already', () => {
    const document = withAlpha();
    expect(videoOf(applyCommand(document, setAlpha(NONE)).document)['alpha']).toEqual(NONE);
    // A pair the document holds was judged when it came.
    const copy = applyCommand(
      document,
      { type: 'SetNodeOpacity', nodeId: VIDEO, opacity: 0.5 },
      {},
    );
    expect(videoOf(copy.document)['alpha']).toEqual(ALPHA);
  });

  it('checks a video node with alpha that add_node brings', () => {
    const document = plain();
    const node = (alpha: unknown) => ({ ...VIDEO_NODE, id: 'node-video-2', alpha });
    const add = (alpha: unknown, options = withFacts): string =>
      codeOf(() =>
        applyCommand(
          document,
          { type: 'AddNode', parentId: 'scene-main', index: 0, node: node(alpha) },
          options,
        ),
      );
    expect(add(ALPHA)).toBe('did not throw');
    expect(add({ kind: 'video', assetId: SHORT_ASSET.id })).toBe('video-alpha-invalid');
    expect(add({ kind: 'video', assetId: UNKNOWN_ASSET.id })).toBe('media-facts-missing');
    expect(add({ kind: 'video', assetId: 'asset-image' })).toBe('invalid-result');
    expect(add({ kind: 'video', assetId: 'asset-none' })).toBe('invalid-result');
  });
});

describe('SetVideoAsset on a node with alpha (D50.7, D99.8)', () => {
  const setAsset = (assetId: string): Command => ({
    type: 'SetVideoAsset',
    nodeId: VIDEO,
    assetId,
  });

  it('is refused with video-alpha-invalid, naming the node, and changes nothing for the asset it has', () => {
    const document = withAlpha();
    const error = errorOf(() => applyCommand(document, setAsset(CLIP_ASSET.id), withFacts));
    expect(error.code).toBe('video-alpha-invalid');
    expect(error.details).toEqual([VIDEO]);
    expect(codeOf(() => applyCommand(document, setAsset('asset-none'), withFacts))).toBe(
      'unknown-asset',
    );
    expect(codeOf(() => applyCommand(document, setAsset('asset-image'), withFacts))).toBe(
      'asset-type-mismatch',
    );
    const same = applyCommand(document, setAsset(VIDEO_ASSET.id), withFacts);
    expect(same.document).toBe(document);
    expect(same.inverse).toBeNull();
  });

  it('gives the node another video and another alpha in one transaction, undone as one step', () => {
    const bus = createCommandBus(withAlpha(), withFacts);
    const before = json(bus.getDocument());
    const newAlpha = { kind: 'video', assetId: CLIP_ALPHA_ASSET.id };
    bus.dispatchTransaction([setAlpha(NONE), setAsset(CLIP_ASSET.id), setAlpha(newAlpha)]);
    const video = videoOf(bus.getDocument());
    expect(video['assetId']).toBe(CLIP_ASSET.id);
    expect(video['alpha']).toEqual(newAlpha);
    bus.undo();
    expect(json(bus.getDocument())).toBe(before);
    expect(bus.canUndo()).toBe(false);
    bus.redo();
    expect(videoOf(bus.getDocument())['alpha']).toEqual(newAlpha);
  });

  it('refuses the whole transaction when the new alpha does not fit the new video', () => {
    const bus = createCommandBus(withAlpha(), withFacts);
    const before = bus.getDocument();
    expect(
      codeOf(() =>
        bus.dispatchTransaction([setAlpha(NONE), setAsset(CLIP_ASSET.id), setAlpha(ALPHA)]),
      ),
    ).toBe('video-alpha-invalid');
    expect(bus.getDocument()).toBe(before);
    expect(bus.canUndo()).toBe(false);
  });
});

describe('the commands that carry the alpha (D99.8)', () => {
  /** A video node with alpha of 1 s from source time 1 s: room on both sides. */
  const clip = (): ValidatedComposition => withAlpha({ sourceStartUs: 1_000_000 });

  it('SplitClip: both halves keep the alpha, and JoinClips makes the whole again', () => {
    const document = clip();
    const split = applyCommand(
      document,
      { type: 'SplitClip', clipId: VIDEO, atUs: 400_000, newClipId: 'node-video-b' },
      withFacts,
    );
    expect(videoOf(split.document)['alpha']).toEqual(ALPHA);
    expect(videoOf(split.document, 'node-video-b')['alpha']).toEqual(ALPHA);
    const joined = applyCommand(
      split.document,
      { type: 'JoinClips', clipId: VIDEO, nextClipId: 'node-video-b' },
      withFacts,
    );
    expect(json(joined.document)).toBe(json(document));
  });

  it('SplitClip of a pair the document holds needs the facts of the alpha no more', () => {
    const pictureOnly: MediaFactsLookup = (contentHash) =>
      contentHash === VIDEO_ASSET.contentHash ? FACTS(contentHash) : null;
    const split = applyCommand(
      clip(),
      { type: 'SplitClip', clipId: VIDEO, atUs: 400_000, newClipId: 'node-video-b' },
      { mediaFacts: pictureOnly },
    );
    expect(videoOf(split.document, 'node-video-b')['alpha']).toEqual(ALPHA);
  });

  it.each(['overwrite', 'insert'] as const)(
    'a freeze frame (%s): every piece keeps the alpha, one undo',
    (mode) => {
      const bus = createCommandBus(clip(), withFacts);
      const before = json(bus.getDocument());
      const { createdIds } = bus.dispatchTransaction(
        freezeFrame(bus.getDocument(), {
          clipId: VIDEO,
          atUs: 400_000,
          holdUs: 200_000,
          mode,
          newClipIds: ['node-freeze', 'node-after'],
        }),
      );
      expect([...createdIds].sort()).toEqual(['node-after', 'node-freeze']);
      for (const id of [VIDEO, 'node-freeze', 'node-after']) {
        expect(videoOf(bus.getDocument(), id)['alpha'], id).toEqual(ALPHA);
      }
      expect(videoOf(bus.getDocument(), 'node-freeze')['speed']).toEqual({ num: 0, den: 1 });
      bus.undo();
      expect(json(bus.getDocument())).toBe(before);
    },
  );

  it('JoinClips: clips with different alphas are clips-not-joinable', () => {
    const split = applyCommand(
      clip(),
      { type: 'SplitClip', clipId: VIDEO, atUs: 400_000, newClipId: 'node-video-b' },
      withFacts,
    ).document;
    const join: Command = { type: 'JoinClips', clipId: VIDEO, nextClipId: 'node-video-b' };
    for (const alpha of [NONE, { kind: 'video', assetId: VIDEO_ASSET.id }]) {
      const other = applyCommand(split, setAlpha(alpha, 'node-video-b'), withFacts).document;
      expect(
        codeOf(() => applyCommand(other, join, withFacts)),
        JSON.stringify(alpha),
      ).toBe('clips-not-joinable');
    }
    const first = applyCommand(split, setAlpha(NONE), withFacts).document;
    expect(codeOf(() => applyCommand(first, join, withFacts))).toBe('clips-not-joinable');
  });

  it.each<[string, Command, Record<string, unknown>]>([
    [
      'TrimClipStart',
      { type: 'TrimClipStart', clipId: VIDEO, startUs: 250_000 },
      { startUs: 250_000, durationUs: 750_000, sourceStartUs: 1_250_000 },
    ],
    [
      'TrimClipEnd',
      { type: 'TrimClipEnd', clipId: VIDEO, endUs: 600_000 },
      { startUs: 0, durationUs: 600_000, sourceStartUs: 1_000_000 },
    ],
    [
      'SetClipSpeed',
      { type: 'SetClipSpeed', clipId: VIDEO, speed: 'x2' } as unknown as Command,
      { speed: { num: 2, den: 1 } },
    ],
    ['SetClipReverse', { type: 'SetClipReverse', clipId: VIDEO, reverse: true }, { reverse: true }],
    [
      'SetVideoSource',
      { type: 'SetVideoSource', nodeId: VIDEO, sourceStartUs: 1_500_000 },
      { sourceStartUs: 1_500_000 },
    ],
  ])('%s keeps the alpha, and its undo restores the document', (_, command, fields) => {
    const document = clip();
    const result = applyCommand(document, command, withFacts);
    const video = videoOf(result.document);
    expect(video['alpha']).toEqual(ALPHA);
    for (const [field, value] of Object.entries(fields)) expect(video[field], field).toEqual(value);
    const restored = applyCommand(result.document, result.inverse as Command, withFacts);
    expect(json(restored.document)).toBe(json(document));
  });

  it('DuplicateNode copies the alpha', () => {
    const document = clip();
    const result = applyCommand(
      document,
      { type: 'DuplicateNode', nodeId: VIDEO, newNodeId: 'node-video-copy' },
      withFacts,
    );
    expect(result.createdIds).toEqual(['node-video-copy']);
    expect(videoOf(result.document, 'node-video-copy')['alpha']).toEqual(ALPHA);
    expect(videoOf(result.document)['alpha']).toEqual(ALPHA);
  });

  it('RemoveAsset: an alpha asset in use is asset-in-use, naming the video node', () => {
    const bus = createCommandBus(withAlpha(), withFacts);
    const before = bus.getDocument();
    const error = errorOf(() => bus.dispatch({ type: 'RemoveAsset', assetId: ALPHA_ASSET.id }));
    expect(error.code).toBe('asset-in-use');
    expect(error.details).toEqual([VIDEO]);
    expect(bus.getDocument()).toBe(before);
    // Cleared, the asset has no user, and the removal is undone with it.
    bus.dispatchTransaction([setAlpha(NONE), { type: 'RemoveAsset', assetId: ALPHA_ASSET.id }]);
    expect(videoOf(bus.getDocument())['alpha']).toEqual(NONE);
    bus.undo();
    expect(bus.getDocument()).toEqual(before);
  });

  it('RemoveAsset: an asset that is the picture and the alpha of one node names it once', () => {
    const own = applyCommand(
      plain(),
      setAlpha({ kind: 'video', assetId: VIDEO_ASSET.id }),
      withFacts,
    );
    const error = errorOf(() =>
      applyCommand(own.document, { type: 'RemoveAsset', assetId: VIDEO_ASSET.id }),
    );
    expect(error.code).toBe('asset-in-use');
    expect(error.details).toEqual([VIDEO]);
  });
});

describe('describeDocument and the alpha (D46.3, D99.8)', () => {
  it('states the alpha of a video node as the document stores it, after its asset', () => {
    const fieldsOf = (document: ValidatedComposition): Record<string, unknown> => {
      const description = describeDocument(document) as unknown as {
        scenes: { nodes: { id: string; fields: Record<string, unknown> }[] }[];
      };
      const found = description.scenes[0]?.nodes.find(({ id }) => id === VIDEO);
      if (found === undefined) throw new Error('No video node.');
      return found.fields;
    };
    expect(fieldsOf(plain())['alpha']).toEqual(NONE);
    const fields = fieldsOf(withAlpha());
    expect(fields['alpha']).toEqual(ALPHA);
    const names = Object.keys(fields);
    expect(names.indexOf('alpha')).toBe(names.indexOf('assetId') + 1);
  });
});
