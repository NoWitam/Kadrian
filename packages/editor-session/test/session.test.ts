/**
 * The host facade (D44) against a recording Player: what the session asks the
 * Player to do for each change of the bus, and the events it reports. The
 * Player itself — `update` in the same page, at the time it shows — is tested
 * in `packages/player/test/player.test.ts`.
 */
import type { Command } from '@kadrion/editor-sdk';
import { validateComposition, type ValidatedComposition } from '@kadrion/schema';
import {
  PlayerError,
  type Player,
  type PlayerAssetRequest,
  type PlayerAssetResolver,
  type PlayerListener,
  type PlayerState,
  type PlayerAudioFacts,
  type PlayerImageFacts,
  type PlayerVideoFacts,
} from '@kadrion/player';
import {
  comparisonComposition,
  referenceComposition,
  templateComposition,
  VIDEO_FIXTURE,
  videoComposition,
} from '@kadrion/test-fixtures';
import { describe, expect, it } from 'vitest';

import { createEditorSession, type SessionEvent } from '../src/index.js';

const TITLE = 'node-title';

function move(x: number, y: number): Command {
  return { type: 'SetNodePosition', nodeId: TITLE, position: { x, y } };
}

interface Call {
  readonly method: 'load' | 'update';
  readonly document: unknown;
  readonly resolveAsset: PlayerAssetResolver;
  readonly settle: (error?: PlayerError) => void;
}

/**
 * A Player that records `load` and `update` and settles each only when the test
 * says so; `auto` settles every call at once. It keeps the state a real Player
 * would: no time after a failure.
 */
function recordingPlayer(
  auto = true,
  videoFacts: Readonly<Record<string, PlayerVideoFacts | PlayerError>> = {},
  audioFacts: Readonly<Record<string, PlayerAudioFacts | PlayerError>> = {},
  imageFacts: Readonly<Record<string, PlayerImageFacts | PlayerError>> = {},
) {
  const calls: Call[] = [];
  const prepared: PlayerAssetRequest[] = [];
  const listeners = new Set<PlayerListener>();
  let state: PlayerState = Object.freeze({
    status: 'empty',
    timeUs: null,
    runtimeHash: 'sha256:test',
    error: null,
    playRange: null,
  });
  let destroyed = false;
  const set = (next: Partial<PlayerState>): void => {
    state = Object.freeze({ ...state, ...next });
    for (const listener of [...listeners]) listener(state);
  };
  const call =
    (method: Call['method']) =>
    (document: unknown, resolveAsset: PlayerAssetResolver): Promise<void> =>
      new Promise<void>((resolve, reject) => {
        set({ status: 'loading' });
        const settle = (error?: PlayerError): void => {
          if (error === undefined) {
            set({ status: 'ready', timeUs: method === 'load' ? 0 : state.timeUs, error: null });
            resolve();
          } else {
            set({ status: 'error', timeUs: null, error });
            reject(error);
          }
        };
        calls.push({ method, document, resolveAsset, settle });
        if (auto) settle();
      });
  const player: Player = {
    load: call('load'),
    update: call('update'),
    seek: (timeUs) => {
      set({ status: 'ready', timeUs });
      return Promise.resolve();
    },
    play: () => {
      set({ status: 'playing' });
    },
    pause: () => {
      set({ status: 'ready' });
    },
    setPlayRange: (playRange) => {
      set({ playRange });
    },
    getState: () => state,
    prepareVideo(asset) {
      prepared.push(asset);
      const facts = videoFacts[asset.contentHash];
      if (facts instanceof PlayerError) return Promise.reject(facts);
      if (facts === undefined) {
        return Promise.reject(new PlayerError('asset-missing', `No bytes for ${asset.id}.`));
      }
      return Promise.resolve(facts);
    },
    prepareAudio(asset) {
      const facts = audioFacts[asset.contentHash];
      if (facts instanceof PlayerError) return Promise.reject(facts);
      if (facts === undefined) {
        return Promise.reject(new PlayerError('audio-unsupported', 'No Web Audio here.'));
      }
      return Promise.resolve(facts);
    },
    prepareImage(asset) {
      prepared.push(asset);
      const facts = imageFacts[asset.contentHash];
      if (facts instanceof PlayerError) return Promise.reject(facts);
      if (facts === undefined) {
        return Promise.reject(new PlayerError('asset-missing', `No bytes for ${asset.id}.`));
      }
      return Promise.resolve(facts);
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    destroy() {
      destroyed = true;
    },
  };
  return { player, calls, prepared, listeners, isDestroyed: () => destroyed };
}

const resolveAsset: PlayerAssetResolver = () => null;

async function session(auto = true, historyLimit?: number) {
  const recording = recordingPlayer(auto);
  const events: SessionEvent[] = [];
  const failures: unknown[] = [];
  const started = createEditorSession({
    document: referenceComposition,
    player: recording.player,
    resolveAsset,
    ...(historyLimit === undefined ? {} : { historyLimit }),
    onListenerError: (error) => failures.push(error),
  });
  if (!auto) recording.calls[0]?.settle();
  const editor = await started;
  editor.subscribe((event) => events.push(event));
  return { ...recording, editor, events, failures };
}

const brief = (event: SessionEvent): string => {
  switch (event.type) {
    case 'document':
      return `document ${event.change.kind}`;
    case 'history': {
      const { undoDepth, redoDepth } = event.history;
      return `history ${String(undoDepth)}/${String(redoDepth)}`;
    }
    case 'playback':
      return `playback ${event.state.status} ${String(event.state.timeUs)}`;
    case 'error':
      return `error ${event.error.code}`;
  }
};

describe('createEditorSession (D44)', () => {
  it('loads the document once, with the host resolver, and shows frame 0', async () => {
    const { calls, editor } = await session();
    expect(calls.map(({ method }) => method)).toEqual(['load']);
    expect(calls[0]?.document).toBe(editor.bus.getDocument());
    expect(calls[0]?.resolveAsset).toBe(resolveAsset);
    expect(editor.getPlaybackState()).toMatchObject({ status: 'ready', timeUs: 0 });
    expect(editor.getHistory()).toEqual({
      canUndo: false,
      canRedo: false,
      undoDepth: 0,
      redoDepth: 0,
    });
  });

  it('refuses an invalid document and destroys the Player', async () => {
    const { player, isDestroyed, calls } = recordingPlayer();
    await expect(
      createEditorSession({ document: { schemaVersion: '0.2' }, player, resolveAsset }),
    ).rejects.toMatchObject({ code: 'invalid-document' });
    expect(calls).toEqual([]);
    expect(isDestroyed()).toBe(true);
  });

  it('rejects with the error of a failed load and destroys the Player', async () => {
    const { player, isDestroyed, calls } = recordingPlayer(false);
    const started = createEditorSession({ document: referenceComposition, player, resolveAsset });
    calls[0]?.settle(new PlayerError('asset-missing', 'missing'));
    await expect(started).rejects.toMatchObject({ code: 'asset-missing' });
    expect(isDestroyed()).toBe(true);
  });
});

describe('edits reach the preview (D44)', () => {
  it('updates the Player with every committed document, through the one bus', async () => {
    const { calls, editor, events } = await session();
    editor.bus.dispatch(move(1, 1));
    await editor.settled();
    editor.bus.undo();
    await editor.settled();
    expect(calls.map(({ method }) => method)).toEqual(['load', 'update', 'update']);
    expect(calls[2]?.document).toBe(editor.bus.getDocument());
    expect(events.map(brief)).toEqual([
      'document dispatch',
      'history 1/0',
      'playback loading 0',
      'playback ready 0',
      'document undo',
      'history 0/1',
      'playback loading 0',
      'playback ready 0',
    ]);
  });

  it('sends only the latest document of edits made while an update runs', async () => {
    const { calls, editor } = await session(false);
    editor.bus.dispatch(move(1, 1));
    editor.bus.dispatch(move(2, 2));
    editor.bus.dispatch(move(3, 3));
    expect(calls.map(({ method }) => method)).toEqual(['load', 'update']);
    const first = calls[1]?.document;
    calls[1]?.settle();
    await Promise.resolve();
    await Promise.resolve();
    expect(calls).toHaveLength(3);
    calls[2]?.settle();
    await editor.settled();
    expect(calls).toHaveLength(3);
    expect(first).not.toBe(editor.bus.getDocument());
    expect(calls[2]?.document).toBe(editor.bus.getDocument());
  });

  it('reports a failed update, keeps the edit, and loads the next document', async () => {
    const { calls, editor, events } = await session(false);
    editor.bus.dispatch(move(1, 1));
    calls[1]?.settle(new PlayerError('asset-missing', 'missing'));
    await editor.settled();
    expect(events.map(brief)).toContain('error asset-missing');
    expect(editor.bus.canUndo()).toBe(true);
    editor.bus.undo();
    expect(calls.map(({ method }) => method)).toEqual(['load', 'update', 'load']);
    calls[2]?.settle();
    await editor.settled();
    expect(editor.getPlaybackState()).toMatchObject({ status: 'ready', timeUs: 0 });
  });

  it('sends nothing for a no-op', async () => {
    const { calls, editor, events } = await session();
    const { x, y } = (
      editor.bus.getDocument().scenes[0]?.nodes.find((node) => node.id === TITLE) as unknown as {
        position: { x: number; y: number };
      }
    ).position;
    editor.bus.dispatch(move(x, y));
    await editor.settled();
    expect(calls).toHaveLength(1);
    expect(events).toEqual([]);
  });
});

describe('a template is previewed with its defaults (D58.4)', () => {
  const titleOf = (document: unknown): unknown =>
    (document as { scenes: { nodes: { id: string; text?: string }[] }[] }).scenes[0]?.nodes.find(
      ({ id }) => id === 'card-title',
    )?.text;

  it('loads and updates the Player with the instantiation, while the bus holds the template', async () => {
    const { player, calls } = recordingPlayer();
    const editor = await createEditorSession({
      document: templateComposition,
      player,
      resolveAsset,
    });
    expect(titleOf(editor.bus.getDocument())).toBe('{{name}} dd {{rank}}');
    expect(titleOf(calls[0]?.document)).toBe('Kadrion dd 1');
    expect(calls[0]?.document).toMatchObject({
      template: { inputs: [], bindings: [], conditions: [], repeats: [] },
    });

    const name = editor.bus.getDocument().template.inputs[0];
    editor.bus.dispatch({
      type: 'SetTemplateInput',
      inputId: 'name',
      input: { ...name, default: 'Ada' },
    });
    await editor.settled();
    expect(calls.map(({ method }) => method)).toEqual(['load', 'update']);
    expect(titleOf(calls[1]?.document)).toBe('Ada dd 1');
    expect(titleOf(editor.bus.getDocument())).toBe('{{name}} dd {{rank}}');
  });

  it('sends a document that is no template as it is', async () => {
    const { calls, editor } = await session();
    expect(calls[0]?.document).toBe(editor.bus.getDocument());
  });
});

describe('the events (D44)', () => {
  it('reports history only when it changed, with the depths within the limit', async () => {
    const { editor, events } = await session(true, 1);
    editor.bus.dispatch(move(1, 1));
    editor.bus.dispatch(move(2, 2));
    editor.bus.undo();
    await editor.settled();
    expect(events.filter((event) => event.type !== 'playback').map(brief)).toEqual([
      'document dispatch',
      'history 1/0',
      'document dispatch',
      'document undo',
      'history 0/1',
    ]);
    expect(editor.getHistory()).toEqual({
      canUndo: false,
      canRedo: true,
      undoDepth: 0,
      redoDepth: 1,
    });
  });

  it('reports playback from the Player, and passes seek, play, and pause through', async () => {
    const { editor, events } = await session();
    await editor.seek(2_500_000);
    editor.play();
    editor.pause();
    expect(events.map(brief)).toEqual([
      'playback ready 2500000',
      'playback playing 2500000',
      'playback ready 2500000',
    ]);
    expect(events.every((event) => Object.isFrozen(event))).toBe(true);
  });

  it('passes the play range through and reports it with playback (D61.2)', async () => {
    const { editor, events } = await session();
    const range = { startUs: 1_000_000, endUs: 2_000_000, loop: true };
    editor.setPlayRange(range);
    expect(editor.getPlaybackState().playRange).toEqual(range);
    editor.setPlayRange(null);
    expect(
      events.map((event) => (event.type === 'playback' ? event.state.playRange : event.type)),
    ).toEqual([range, null]);
  });

  it('gives what a listener threw to the handler, and tells the other listeners all the same', async () => {
    const { editor, events, failures } = await session();
    const boom = new Error('listener');
    editor.subscribe(() => {
      throw boom;
    });
    const later: string[] = [];
    editor.subscribe((event) => later.push(brief(event)));
    editor.bus.dispatch(move(1, 1));
    await editor.settled();
    expect(failures.length).toBeGreaterThan(0);
    expect(failures.every((failure) => failure === boom)).toBe(true);
    expect(later).toEqual(events.slice(0, later.length).map(brief));
  });

  it('needs a handler before subscribe', async () => {
    const { player } = recordingPlayer();
    const editor = await createEditorSession({
      document: referenceComposition,
      player,
      resolveAsset,
    });
    expect(() => editor.subscribe(() => undefined)).toThrow(
      expect.objectContaining({ code: 'invalid-options' }) as Error,
    );
    editor.destroy();
  });
});

describe('destroy', () => {
  it('stops every event and destroys the Player', async () => {
    const { editor, events, isDestroyed, listeners } = await session(false);
    editor.bus.dispatch(move(1, 1));
    events.length = 0;
    editor.destroy();
    editor.bus.dispatch(move(2, 2));
    expect(events).toEqual([]);
    expect(listeners.size).toBe(0);
    expect(isDestroyed()).toBe(true);
  });
});

describe('media facts from verified bytes (D49.6, D51.5)', () => {
  const fixtureFacts: PlayerVideoFacts = Object.freeze({
    type: 'video',
    durationUs: VIDEO_FIXTURE.sourceDurationUs,
    width: VIDEO_FIXTURE.width,
    height: VIDEO_FIXTURE.height,
    frames: VIDEO_FIXTURE.frames,
  });
  const CLIP = 'sha256:' + 'c'.repeat(64);
  const clipFacts: PlayerVideoFacts = Object.freeze({
    ...fixtureFacts,
    durationUs: 500_000,
    frames: 13,
  });

  async function videoSession(facts: Readonly<Record<string, PlayerVideoFacts | PlayerError>>) {
    const recording = recordingPlayer(true, facts);
    const editor = await createEditorSession({
      document: videoComposition,
      player: recording.player,
      resolveAsset,
      onListenerError: () => undefined,
    });
    return { ...recording, editor };
  }

  it('reads the facts of every video a node shows, through the Player, before the load', async () => {
    const { editor, prepared, calls } = await videoSession({
      [VIDEO_FIXTURE.contentHash]: fixtureFacts,
    });
    expect(prepared).toEqual([
      { id: VIDEO_FIXTURE.id, type: 'video', contentHash: VIDEO_FIXTURE.contentHash },
    ]);
    expect(calls.map(({ method }) => method)).toEqual(['load']);
    expect(editor.bus.mediaFactsOf(VIDEO_FIXTURE.contentHash)).toEqual({
      type: 'video',
      durationUs: 3_000_000,
    });
  });

  it('lets the bus refuse a source range past the video, and accept one inside it', async () => {
    const { editor } = await videoSession({ [VIDEO_FIXTURE.contentHash]: fixtureFacts });
    expect(() =>
      editor.bus.dispatch({
        type: 'SetVideoSource',
        nodeId: 'node-video-full',
        sourceStartUs: 1_500_000,
      }),
    ).toThrow(expect.objectContaining({ code: 'source-range-exceeded' }));
    editor.bus.dispatch({
      type: 'SetVideoSource',
      nodeId: 'node-video-full',
      sourceStartUs: 1_000_000,
    });
    await editor.settled();
  });

  it('reads the facts of a new video on request, so the bus can check a node that shows it', async () => {
    const { editor, prepared } = await videoSession({
      [VIDEO_FIXTURE.contentHash]: fixtureFacts,
      [CLIP]: clipFacts,
    });
    const clip = { id: 'asset-clip', type: 'video', contentHash: CLIP } as const;
    editor.bus.dispatch({ type: 'AddAsset', asset: clip, index: 0 });
    const show = {
      type: 'SetVideoAsset',
      nodeId: 'node-video-full',
      assetId: 'asset-clip',
    } as const;
    expect(() => editor.bus.dispatch(show)).toThrow(
      expect.objectContaining({ code: 'media-facts-missing' }),
    );
    await expect(editor.readMediaFacts(clip)).resolves.toEqual({
      type: 'video',
      durationUs: 500_000,
    });
    // Read once: a second request is answered from the facts already read.
    await editor.readMediaFacts(clip);
    expect(prepared.filter(({ contentHash }) => contentHash === CLIP)).toHaveLength(1);
    expect(() => editor.bus.dispatch(show)).toThrow(
      expect.objectContaining({ code: 'source-range-exceeded' }),
    );
    editor.bus.dispatch({
      type: 'SetNodeLifetime',
      nodeId: 'node-video-full',
      startUs: 0,
      durationUs: 500_000,
    });
    editor.bus.dispatch(show);
    expect(editor.bus.mediaFactsOf(CLIP)).toEqual({ type: 'video', durationUs: 500_000 });
  });

  /** `videoComposition` with a second video asset as the alpha of `node-video-full`, or declared alone. */
  function withAlphaAsset(named: boolean): ValidatedComposition {
    const draft = structuredClone(videoComposition) as {
      assets: unknown[];
      scenes: { nodes: { id: string; alpha?: unknown }[] }[];
    };
    draft.assets.push({ id: 'asset-matte', type: 'video', contentHash: CLIP });
    const node = draft.scenes[0]?.nodes.find(({ id }) => id === 'node-video-full');
    if (node === undefined) throw new Error('No node-video-full.');
    if (named) node.alpha = { kind: 'video', assetId: 'asset-matte' };
    const result = validateComposition(draft);
    if (!result.ok) throw new Error(JSON.stringify(result.errors));
    return result.composition;
  }
  const matteFacts: PlayerVideoFacts = fixtureFacts;
  const MATTE = { kind: 'video', assetId: 'asset-matte' } as const;

  it('reads the facts of the alpha of a video node before the load, so a cleared alpha is undone (D99.8)', async () => {
    const recording = recordingPlayer(true, {
      [VIDEO_FIXTURE.contentHash]: fixtureFacts,
      [CLIP]: matteFacts,
    });
    const document = withAlphaAsset(true);
    const editor = await createEditorSession({
      document,
      player: recording.player,
      resolveAsset,
      onListenerError: () => undefined,
    });
    expect(recording.prepared.map(({ id }) => id).sort()).toEqual([
      'asset-matte',
      VIDEO_FIXTURE.id,
    ]);
    expect(recording.calls.map(({ method }) => method)).toEqual(['load']);
    // Without sound: the alpha asset's is never heard (D99.1).
    expect(editor.bus.mediaFactsOf(CLIP)).toEqual({
      type: 'video',
      durationUs: VIDEO_FIXTURE.sourceDurationUs,
    });
    editor.bus.dispatch({
      type: 'SetVideoAlpha',
      nodeId: 'node-video-full',
      alpha: { kind: 'none' },
    });
    // The pair is new to the document again: the bus judges it by the facts read at the load.
    editor.bus.undo();
    expect(JSON.stringify(editor.bus.getDocument())).toBe(JSON.stringify(document));
    editor.bus.redo();
    await editor.settled();
  });

  it('refuses, on an undo, an alpha whose facts say it does not last as long as its picture (D99.8)', async () => {
    const recording = recordingPlayer(true, {
      [VIDEO_FIXTURE.contentHash]: fixtureFacts,
      [CLIP]: clipFacts,
    });
    const editor = await createEditorSession({
      document: withAlphaAsset(true),
      player: recording.player,
      resolveAsset,
      onListenerError: () => undefined,
    });
    editor.bus.dispatch({
      type: 'SetVideoAlpha',
      nodeId: 'node-video-full',
      alpha: { kind: 'none' },
    });
    expect(() => editor.bus.undo()).toThrow(
      expect.objectContaining({ code: 'video-alpha-invalid' }),
    );
  });

  it('rejects when the alpha of a node cannot be read, and destroys the Player', async () => {
    const recording = recordingPlayer(true, { [VIDEO_FIXTURE.contentHash]: fixtureFacts });
    await expect(
      createEditorSession({
        document: withAlphaAsset(true),
        player: recording.player,
        resolveAsset,
      }),
    ).rejects.toMatchObject({ code: 'asset-missing' });
    expect(recording.calls.map(({ method }) => method)).not.toContain('load');
    expect(recording.isDestroyed()).toBe(true);
  });

  it('reads no facts of a video that no node names, until the host asks (D99.8)', async () => {
    const recording = recordingPlayer(true, {
      [VIDEO_FIXTURE.contentHash]: fixtureFacts,
      [CLIP]: matteFacts,
    });
    const editor = await createEditorSession({
      document: withAlphaAsset(false),
      player: recording.player,
      resolveAsset,
      onListenerError: () => undefined,
    });
    expect(recording.prepared.map(({ id }) => id)).toEqual([VIDEO_FIXTURE.id]);
    const set = { type: 'SetVideoAlpha', nodeId: 'node-video-full', alpha: MATTE } as const;
    expect(() => editor.bus.dispatch(set)).toThrow(
      expect.objectContaining({ code: 'media-facts-missing' }),
    );
    await editor.readMediaFacts({ id: 'asset-matte', type: 'video', contentHash: CLIP });
    editor.bus.dispatch(set);
    editor.bus.undo();
    editor.bus.redo();
    await editor.settled();
  });

  it('reads the size of an image through the Player, once, and the bus reports it (D62)', async () => {
    const recording = recordingPlayer(
      true,
      { [VIDEO_FIXTURE.contentHash]: fixtureFacts },
      {},
      { [CLIP]: { width: 640, height: 480 } },
    );
    const editor = await createEditorSession({
      document: videoComposition,
      player: recording.player,
      resolveAsset,
    });
    const image = { id: 'asset-photo', type: 'image', contentHash: CLIP } as const;
    await expect(editor.readMediaFacts(image)).resolves.toEqual({
      type: 'image',
      width: 640,
      height: 480,
    });
    await editor.readMediaFacts(image);
    expect(recording.prepared.filter(({ contentHash }) => contentHash === CLIP)).toEqual([image]);
    expect(editor.bus.mediaFactsOf(CLIP)).toEqual({ type: 'image', width: 640, height: 480 });
    // The bus checks nothing with it: an image has no source range.
    editor.bus.dispatch({ type: 'AddAsset', asset: image, index: 0 });
  });

  it('rejects with the Player error of an image it cannot read (D62)', async () => {
    const recording = recordingPlayer(
      true,
      { [VIDEO_FIXTURE.contentHash]: fixtureFacts },
      {},
      {
        [CLIP]: new PlayerError('image-invalid', 'The bytes are not a PNG file.', [], {
          id: 'asset-photo',
          contentHash: CLIP,
        }),
      },
    );
    const editor = await createEditorSession({
      document: videoComposition,
      player: recording.player,
      resolveAsset,
    });
    await expect(
      editor.readMediaFacts({ id: 'asset-photo', type: 'image', contentHash: CLIP }),
    ).rejects.toMatchObject({ code: 'image-invalid', asset: { id: 'asset-photo' } });
    expect(editor.bus.mediaFactsOf(CLIP)).toBeNull();
  });

  it('has no facts for fonts, and refuses what is not an asset', async () => {
    const { editor } = await videoSession({ [VIDEO_FIXTURE.contentHash]: fixtureFacts });
    await expect(
      editor.readMediaFacts({ id: 'asset-font', type: 'font', contentHash: CLIP }),
    ).resolves.toBeNull();
    await expect(editor.readMediaFacts({} as PlayerAssetRequest)).rejects.toMatchObject({
      code: 'invalid-options',
    });
  });

  it('fails to start, and destroys the Player, when a video cannot be verified or read', async () => {
    const recording = recordingPlayer(true, {
      [VIDEO_FIXTURE.contentHash]: new PlayerError('video-unsupported', 'not H.264'),
    });
    await expect(
      createEditorSession({ document: videoComposition, player: recording.player, resolveAsset }),
    ).rejects.toMatchObject({ code: 'video-unsupported' });
    expect(recording.isDestroyed()).toBe(true);
    expect(recording.calls).toEqual([]);
  });

  it('reads the facts of every video a definition places, by the values of its instances (D104.6)', async () => {
    const comparison = comparisonComposition as ValidatedComposition;
    const videos = comparison.assets.filter(({ type }) => type === 'video');
    const recording = recordingPlayer(
      true,
      Object.fromEntries(videos.map(({ contentHash }) => [contentHash, fixtureFacts])),
    );
    const editor = await createEditorSession({
      document: comparison,
      player: recording.player,
      resolveAsset,
      onListenerError: () => undefined,
    });
    // No scene holds a video, and asset-video-sound is named by a value of cmp-d alone.
    expect([...new Set(recording.prepared.map(({ id }) => id))].sort()).toEqual(
      videos.map(({ id }) => id).sort(),
    );
    // A value that gives a placement another video read at the load needs nothing more.
    editor.bus.dispatch({
      type: 'SetInstanceInput',
      instanceId: 'cmp-a',
      input: { inputId: 'left', type: 'asset', value: 'asset-video-sound' },
    });
    editor.bus.undo();
    expect(JSON.stringify(editor.bus.getDocument())).toBe(JSON.stringify(comparison));
    await editor.settled();
  });
});
