/**
 * The host facade (D44): one document, the one command bus over it, and a
 * Player that shows it. Every edit goes through the bus (D09, D30.9); the
 * session only watches it, brings each new document to the preview with
 * `Player.update`, and reports what changed through one table of events. It
 * keeps no domain rule of its own and reads no clock: the playback time it
 * reports is the Player's (D20.2). The media facts the bus checks (D49.6) come
 * from the bytes the Player verified, by content hash (D51.5): never from the
 * document, never from the host's word.
 */
import {
  createCommandBus,
  type BusChange,
  type CommandBus,
  type MediaFacts,
} from '@kadrion/editor-sdk';
import {
  PlayerError,
  type Player,
  type PlayerAssetRequest,
  type PlayerAssetResolver,
  type PlayerPlayRange,
  type PlayerState,
} from '@kadrion/player';
import {
  isTemplate,
  placedVideos,
  type ValidatedComposition,
  type VideoNode,
} from '@kadrion/schema';
import { instantiateTemplate } from '@kadrion/schema/template';

/** The history the bus reaches after a change (D38.7, D44). */
export interface SessionHistory {
  readonly canUndo: boolean;
  readonly canRedo: boolean;
  readonly undoDepth: number;
  readonly redoDepth: number;
}

/**
 * Every event a host receives, one table for all features (D44):
 *
 * - `document`: the bus committed a change; delivered synchronously, after the commit.
 * - `history`: what undo and redo reach changed; right after its `document` event.
 * - `playback`: the Player's state changed (status, time, error, play range); its
 *   status says when playback is `waiting` for a frame or its sound and when a
 *   play has `ended`, and an error of an asset names it (D61).
 * - `error`: the preview could not show a document; the bus holds it all the same.
 */
export type SessionEvent =
  | { readonly type: 'document'; readonly change: BusChange }
  | { readonly type: 'history'; readonly history: SessionHistory }
  | { readonly type: 'playback'; readonly state: PlayerState }
  | { readonly type: 'error'; readonly error: PlayerError };

export type SessionListener = (event: SessionEvent) => void;

/** Receives what a listener threw. It must not throw itself (as D38.8). */
export type SessionListenerErrorHandler = (error: unknown, event: SessionEvent) => void;

export interface EditorSessionOptions {
  /** The document to start from; the bus validates it. */
  readonly document: unknown;
  /**
   * A Player that is not loaded yet, created with `onListenerError`. The
   * session owns it from now on: it loads it, updates it, and destroys it.
   */
  readonly player: Player;
  /** Asked for the bytes of an asset the Player has not verified yet (D14, D44). */
  readonly resolveAsset: PlayerAssetResolver;
  /** As the option of the bus (D38.7). */
  readonly historyLimit?: number;
  /** Required before `subscribe`: where the errors of listeners go. */
  readonly onListenerError?: SessionListenerErrorHandler;
}

export interface EditorSession {
  /**
   * The one command bus over the document; UI and AI edit through it. A change
   * committed here reaches the preview without anything else to call.
   */
  readonly bus: CommandBus;
  seek(timeUs: number): Promise<void>;
  play(): void;
  pause(): void;
  /** Bounds playback to `range`, or to the whole document with `null`, as the Player does (D61.2). */
  setPlayRange(range: PlayerPlayRange | null): void;
  getPlaybackState(): PlayerState;
  getHistory(): SessionHistory;
  /**
   * Resolves once the preview has tried to show the bus's current document;
   * what failed was reported as an `error` event.
   */
  settled(): Promise<void>;
  /**
   * Reads the media facts of an asset from its verified bytes (D49.6, D51.5):
   * for a video, the Player resolves and verifies it, reads its track, and the
   * bus knows its source duration from then on, so commands that sample it are
   * checked, and the length of its sound, `null` when it has none (D53); for
   * a sound, the Player decodes it and the bus knows its length (D53); for an
   * image, the Player resolves and verifies it and reads its size from its
   * header, without a decode, as the Producer reads it (D62):
   * `image-unsupported` for a media type other than PNG, JPEG, or WebP, and
   * `image-invalid` for bytes that are not a whole file of theirs. Call it
   * before dispatching a command that makes a node show a video, or a clip or
   * node hear a source, that the document did not use yet, and before placing
   * an image whose size the host needs. For an SVG asset, the sanitiser reads
   * its natural size and its view box, or refuses it with `svg-refused`
   * (D74.6). Fonts, data, and scripts have no facts and resolve with `null`
   * (D94.3).
   */
  readMediaFacts(asset: PlayerAssetRequest): Promise<MediaFacts | null>;
  /** Calls `listener` with every event until the returned function is called. */
  subscribe(listener: SessionListener): () => void;
  /** Stops listening and destroys the Player. */
  destroy(): void;
}

const historyOf = (bus: CommandBus, change: BusChange | null): SessionHistory =>
  Object.freeze({
    canUndo: bus.canUndo(),
    canRedo: bus.canRedo(),
    undoDepth: change?.undoDepth ?? 0,
    redoDepth: change?.redoDepth ?? 0,
  });

const sameHistory = (a: SessionHistory, b: SessionHistory): boolean =>
  a.canUndo === b.canUndo &&
  a.canRedo === b.canRedo &&
  a.undoDepth === b.undoDepth &&
  a.redoDepth === b.redoDepth;

/**
 * The video nodes a document places, group children included: those of its
 * scenes, and those of the definitions its instances place, at any depth,
 * with the assets their values give them (D104.3, D104.6), which the bus
 * checks by the same walk.
 */
function videoNodes(document: ValidatedComposition): VideoNode[] {
  return placedVideos(document).map(({ node }) => node);
}

/**
 * Creates the bus over `document`, reads the media facts of every video it
 * places, as a picture or as an alpha, a placement of a definition included
 * (D51.5, D99.8, D104.6), loads it into the Player, and resolves with the session
 * once frame 0 is shown. A document the bus refuses throws its `EditorError`;
 * a video that cannot be verified or read, or a failed load, rejects with the
 * `PlayerError`, and the Player is destroyed either way.
 */
export async function createEditorSession(options: EditorSessionOptions): Promise<EditorSession> {
  const { player, resolveAsset, onListenerError } = options;
  const listeners = new Set<{ readonly listener: SessionListener }>();
  let destroyed = false;

  const emit = (event: SessionEvent): void => {
    if (destroyed) return;
    const frozen = Object.freeze(event);
    for (const { listener } of [...listeners]) {
      try {
        listener(frozen);
      } catch (reason) {
        try {
          onListenerError?.(reason, frozen);
        } catch {
          // The handler broke its contract; the session carries on (as D38.8).
        }
      }
    }
  };

  /** The facts of verified bytes, by content hash; the bus reads them synchronously. */
  const facts = new Map<string, MediaFacts>();
  /**
   * The length of a video's sound (D53): `null` when the browser finds none to
   * decode, as the Producer refuses it, or `undefined` when this window cannot
   * decode sound at all, so the facts leave it out.
   */
  const soundOf = async (asset: PlayerAssetRequest): Promise<number | null | undefined> => {
    try {
      return (await player.prepareAudio(asset, resolveAsset)).durationUs;
    } catch (reason) {
      const code = (reason as { code?: unknown } | null)?.code;
      if (code === 'audio-invalid') return null;
      if (code === 'audio-unsupported') return undefined;
      throw reason;
    }
  };
  /** The facts of a video, with its sound when `sound` asks for it and it was not read yet. */
  const readVideo = async (asset: PlayerAssetRequest, sound: boolean): Promise<MediaFacts> => {
    const known = facts.get(asset.contentHash);
    if (known?.type === 'video' && (!sound || known.audioDurationUs !== undefined)) return known;
    const durationUs =
      (known === undefined || known.type === 'image' || known.type === 'svg'
        ? undefined
        : known.durationUs) ?? (await player.prepareVideo(asset, resolveAsset)).durationUs;
    const audioDurationUs = sound ? await soundOf(asset) : undefined;
    const read: MediaFacts = Object.freeze(
      audioDurationUs === undefined
        ? { type: 'video', durationUs }
        : { type: 'video', durationUs, audioDurationUs },
    );
    facts.set(asset.contentHash, read);
    return read;
  };
  const readAudio = async (asset: PlayerAssetRequest): Promise<MediaFacts> => {
    const known = facts.get(asset.contentHash);
    if (known?.type === 'audio') return known;
    const { durationUs } = await player.prepareAudio(asset, resolveAsset);
    const read: MediaFacts = Object.freeze({ type: 'audio', durationUs });
    facts.set(asset.contentHash, read);
    return read;
  };

  const readImage = async (asset: PlayerAssetRequest): Promise<MediaFacts> => {
    const known = facts.get(asset.contentHash);
    if (known?.type === 'image') return known;
    const { width, height } = await player.prepareImage(asset, resolveAsset);
    const read: MediaFacts = Object.freeze({ type: 'image', width, height });
    facts.set(asset.contentHash, read);
    return read;
  };
  /** The natural size and the view box of an SVG asset, read by the sanitiser (D74.6). */
  const readSvgFacts = async (asset: PlayerAssetRequest): Promise<MediaFacts> => {
    const known = facts.get(asset.contentHash);
    if (known?.type === 'svg') return known;
    const { width, height, viewBox } = await player.prepareImage(asset, resolveAsset);
    if (viewBox === undefined) {
      throw new PlayerError('svg-refused', `The SVG "${asset.id}" has no view box.`);
    }
    const read: MediaFacts = Object.freeze({
      type: 'svg',
      width,
      height,
      viewBox: Object.freeze({ ...viewBox }),
    });
    facts.set(asset.contentHash, read);
    return read;
  };

  let bus: CommandBus;
  let stopPlayer: () => void;
  try {
    bus = createCommandBus(options.document, {
      mediaFacts: (contentHash) => facts.get(contentHash) ?? null,
      ...(options.historyLimit === undefined ? {} : { historyLimit: options.historyLimit }),
      // The session's own listener catches everything; another one reports here.
      onListenerError: (reason, change) => {
        onListenerError?.(reason, Object.freeze({ type: 'document', change }));
      },
    });
    stopPlayer = player.subscribe((state) => {
      emit({ type: 'playback', state });
    });
    const initial = bus.getDocument();
    const nodes = videoNodes(initial);
    // The picture of every video node and, for a node with alpha, its alpha
    // asset: the bus judges a pair by the facts of both (D99.8), so an undo
    // that brings back the alpha of a loaded document finds them.
    const shown = new Set(
      nodes.flatMap(({ assetId, alpha }) =>
        alpha.kind === 'video' ? [assetId, alpha.assetId] : [assetId],
      ),
    );
    for (const asset of initial.assets) {
      if (asset.type === 'video' && shown.has(asset.id)) await readVideo(asset, false);
    }
    await player.load(previewOf(initial), resolveAsset);
    // The sounds the document hears, after the load: a Player with sound decoded them for it (D53).
    const heard = new Set(nodes.filter(({ volume }) => volume > 0).map(({ assetId }) => assetId));
    // The composition's clips and every scene's (D54.1).
    const clipped = new Set(
      [...initial.clips, ...initial.scenes.flatMap((scene) => scene.clips)]
        .filter(({ volume }) => volume > 0)
        .map(({ assetId }) => assetId),
    );
    for (const asset of initial.assets) {
      if (asset.type === 'video' && heard.has(asset.id)) await readVideo(asset, true);
      if (asset.type === 'audio' && clipped.has(asset.id)) {
        try {
          await readAudio(asset);
        } catch (reason) {
          // A window that cannot decode sound starts all the same; the bus then knows no sound.
          if ((reason as { code?: unknown } | null)?.code !== 'audio-unsupported') throw reason;
        }
      }
    }
  } catch (reason) {
    destroyed = true;
    player.destroy();
    throw reason;
  }

  let history = historyOf(bus, null);
  /** The document the preview was last asked to show. */
  let shown: ValidatedComposition = bus.getDocument();
  let running = false;
  /** The latest run of `sync`; settled when the preview caught up. */
  let syncing: Promise<void> = Promise.resolve();

  /**
   * Brings the preview to the bus's document, one update at a time; edits
   * committed meanwhile are coalesced into the next one, so only the latest
   * document is sent. A Player that holds no document after a failure is
   * loaded again instead, from frame 0.
   */
  const sync = async (): Promise<void> => {
    running = true;
    try {
      while (!destroyed && shown !== bus.getDocument()) {
        const target = bus.getDocument();
        shown = target;
        try {
          const preview = previewOf(target);
          if (player.getState().timeUs === null) await player.load(preview, resolveAsset);
          else await player.update(preview, resolveAsset);
        } catch (reason) {
          // After destroy, the Player rejects with `destroyed` and `emit` reports nothing.
          emit({
            type: 'error',
            error:
              reason instanceof PlayerError
                ? reason
                : new PlayerError(
                    'page-error',
                    reason instanceof Error ? reason.message : String(reason),
                  ),
          });
        }
      }
    } finally {
      // Cleared in the step that found nothing left to send, with no await in
      // between: a change committed after it starts a new run.
      running = false;
    }
  };

  const stopBus = bus.subscribe((change) => {
    emit({ type: 'document', change });
    const next = historyOf(bus, change);
    if (!sameHistory(history, next)) {
      history = next;
      emit({ type: 'history', history });
    }
    if (!running) syncing = sync();
  });

  return Object.freeze<EditorSession>({
    bus,
    seek: (timeUs) => player.seek(timeUs),
    play: () => {
      player.play();
    },
    pause: () => {
      player.pause();
    },
    setPlayRange: (range) => {
      player.setPlayRange(range);
    },
    getPlaybackState: () => player.getState(),
    getHistory: () => history,
    settled: () => syncing,
    async readMediaFacts(asset) {
      if (destroyed) throw new PlayerError('destroyed', 'The session was destroyed.');
      const type = (asset as Partial<PlayerAssetRequest> | null)?.type;
      if (type === 'video') return readVideo(asset, true);
      if (type === 'audio') return readAudio(asset);
      if (type === 'image') return readImage(asset);
      if (type === 'svg') return readSvgFacts(asset);
      if (type === 'font' || type === 'data' || type === 'script') return null;
      throw new PlayerError(
        'invalid-options',
        'readMediaFacts needs an asset { id, type, contentHash }.',
      );
    },
    subscribe(listener) {
      if (onListenerError === undefined) {
        throw new PlayerError(
          'invalid-options',
          'subscribe needs the option onListenerError, where the errors of listeners go (D44).',
        );
      }
      const entry = { listener };
      listeners.add(entry);
      return () => {
        listeners.delete(entry);
      };
    },
    destroy() {
      if (destroyed) return;
      destroyed = true;
      listeners.clear();
      stopBus();
      stopPlayer();
      player.destroy();
    },
  });
}

/**
 * What the preview shows of a document (D58.4): the document itself, or, for a
 * template, its instantiation with the defaults, which no Player refuses. A
 * template's bound targets hold their defaults (D58.3), so the preview differs
 * from the document only in the texts of its placeholders.
 */
function previewOf(document: ValidatedComposition): ValidatedComposition {
  if (!isTemplate(document)) return document;
  const result = instantiateTemplate(document, {});
  if (result.ok) return result.composition;
  throw new PlayerError(
    'invalid-document',
    'The template does not instantiate with its defaults (D58.4).',
    result.errors.map(({ path, message }) => `${path}: ${message}`),
  );
}
