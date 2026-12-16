/**
 * The frames of the video nodes while a film plays (D87.1). Each active video
 * node that is not reversed gets a stream (`stream.ts`) whose frames the pool
 * of workers converts (`pool.ts`), and gives the page its frame as an
 * `ImageBitmap`; a reversed clip (D82.4) keeps the path of D51 and gives image
 * bytes, as a sought frame does. A node with alpha that is not reversed has a
 * second stream over its alpha asset, asked for the same indices, and one job
 * of a worker takes the planes of the picture and the luma plane of the alpha
 * and gives a bitmap whose alpha is that luma (D99.6). The bitmap of the
 * frame a node shows is held until the node shows another, so the message
 * carries a copy of it (the page receives a structured clone), and every
 * message has exactly one frame per active node (D50.4). A seek, a pause, or an update ends every
 * stream (`close`); the next playing frame starts them again. Neither the
 * frames kept for seeks nor the runs of D82.4 are read or filled here. The
 * streams are keyed by the node's ID, which for a video a definition places is
 * its path, so every placement plays from a stream of its own at the source
 * time of its holder (D104.3, amending D87.1).
 */
import {
  frameToTimeUs,
  placedVideos,
  clipFrameIndex,
  timeUsToFrame,
  videoSceneTimeUs,
  type PlacedVideo,
  type ValidatedComposition,
} from '@kadrion/schema';

import type { AlphaPlane } from './convert.js';
import { PlayerError, withAsset, type PlayerErrorAsset } from './errors.js';
import { PoolClosed, type ConversionPool } from './pool.js';
import { STREAM_AHEAD, StreamSuperseded, VideoStream, type StreamCodecs } from './stream.js';
import {
  alphaAssetOf,
  alphaPlaneOf,
  jobOf,
  undecodable,
  type DecodedPlanes,
  type VerifiedVideo,
  type VideoFrameMessage,
  type VideoFrameSource,
} from './video.js';

/** The frame of a playing video node, as the page receives it (D87.3). */
export interface VideoBitmapMessage {
  readonly nodeId: string;
  readonly bitmap: ImageBitmap;
}

/** One entry of `videoFrames` in protocol version 3. */
export type VideoFrameEntry = VideoFrameMessage | VideoBitmapMessage;

/** The frames of a playing film, one instant at a time. */
export interface PlaybackFrameSource {
  framesAt(composition: ValidatedComposition, timeUs: number): Promise<VideoFrameEntry[]>;
  /** Ends every stream: after a seek, a pause, or an update of the document. */
  close(): void;
}

/** The bitmaps of one playing node: of one stream, or of the two of a node with alpha. */
interface FrameReader {
  /** The bitmap of presentation index `index`, held until a later one is asked for. */
  frame(index: number): Promise<ImageBitmap>;
  close(): void;
}

interface Streamed {
  readonly reader: FrameReader;
  /** The content hash of the picture, and of the alpha after a space for a node with alpha. */
  readonly key: string;
  /** The film's time of the frame asked for last, which `upcoming` counts from. */
  timeUs: number;
  placed: PlacedVideo;
}

/** A bitmap of a node with alpha, merged ahead of the clock or when it asks. */
interface Merged {
  readonly promise: Promise<ImageBitmap>;
  /** A stream let go of a plane before the job was sent: nothing was used up, so it is made again. */
  lost: boolean;
  /** Let go before its job ended: the bitmap is closed when it comes. */
  dropped: boolean;
}

/**
 * The bitmaps of a node with alpha (D99.6): two streams, one over each asset,
 * asked for the same indices, whose frames stay planes until one job of a
 * worker takes the planes of the picture and the luma plane of the alpha.
 * The jobs of the frames the clock asks for next are sent as both streams
 * give their frames, so a bitmap is as far ahead as that of an opaque node.
 * Either stream starts again by itself (the two assets have IDR pictures of
 * their own); what was merged stays, and what was not is merged when the
 * clock asks.
 */
function pairedReader(
  streams: {
    readonly picture: VideoStream<DecodedPlanes>;
    readonly alpha: VideoStream<AlphaPlane>;
  },
  video: VerifiedVideo,
  alphaAsset: PlayerErrorAsset,
  pool: ConversionPool,
  upcoming: () => readonly number[],
): FrameReader {
  const { picture, alpha } = streams;
  const merged = new Map<number, Merged>();
  const drop = (entry: Merged): void => {
    entry.dropped = true;
    void entry.promise.then(
      (bitmap) => {
        bitmap.close();
      },
      () => undefined,
    );
  };
  const mergeOf = (
    at: number,
    planes: Promise<DecodedPlanes>,
    matte: Promise<AlphaPlane>,
  ): Merged => {
    let sent = false;
    const entry: Merged = {
      lost: false,
      dropped: false,
      promise: Promise.all([planes, matte])
        .then(([given, luma]) => {
          sent = true;
          return pool.convert({ ...jobOf(video, given), alpha: luma });
        })
        .catch((reason: unknown) => {
          if (!sent && reason instanceof StreamSuperseded) entry.lost = true;
          // As for an opaque node: a pool that refuses the job ends the frame, not the film (D87.2).
          if (reason instanceof PoolClosed) throw new StreamSuperseded();
          if (reason instanceof PlayerError || reason instanceof StreamSuperseded) throw reason;
          throw undecodable(
            video,
            `frame ${String(at)} cannot be converted: ${reason instanceof Error ? reason.message : String(reason)}`,
          );
        }),
    };
    // A bitmap nobody awaits any more is no unhandled rejection.
    entry.promise.catch(() => undefined);
    return entry;
  };
  /** What fails of the alpha asset names the alpha asset (D61.4). */
  const ofAlpha = <T>(promise: Promise<T>): Promise<T> =>
    promise.catch((reason: unknown) => {
      throw reason instanceof PlayerError ? withAsset(reason, alphaAsset) : reason;
    });
  return {
    async frame(index) {
      for (const [at, entry] of merged) {
        if (at < index) {
          merged.delete(at);
          drop(entry);
        }
      }
      // Both streams move to the frame, each from its own IDR picture.
      const [planes, matte] = await Promise.all([
        picture.frame(index),
        ofAlpha(alpha.frame(index)),
      ]);
      let entry = merged.get(index);
      if (entry === undefined || entry.lost) {
        entry = mergeOf(index, Promise.resolve(planes), Promise.resolve(matte));
        merged.set(index, entry);
      }
      const ahead = [...new Set(upcoming().filter((at) => at > index))]
        .sort((a, b) => a - b)
        .slice(0, picture.ahead);
      for (const at of ahead) {
        if (merged.get(at)?.lost === false) continue;
        const [next, nextMatte] = [picture.peek(at), alpha.peek(at)];
        if (next !== undefined && nextMatte !== undefined) {
          merged.set(at, mergeOf(at, next, ofAlpha(nextMatte)));
        }
      }
      return entry.promise;
    },
    close() {
      picture.close();
      alpha.close();
      for (const entry of merged.values()) drop(entry);
      merged.clear();
    },
  };
}

/** The presentation index a placed video node shows at the film's time `timeUs`, or `null`. */
function indexAt(placed: PlacedVideo, video: VerifiedVideo, timeUs: number): number | null {
  const sceneTimeUs = videoSceneTimeUs(placed, timeUs);
  if (sceneTimeUs === null) return null;
  const { timestamps, timeBase } = video.track;
  return clipFrameIndex(timestamps, timeBase, placed.node, sceneTimeUs);
}

/**
 * The frame source of a playing film over the verified videos: streams whose
 * frames the pool converts, and `fallback` (the path of D51) for reversed
 * clips.
 */
export function createPlaybackFrameSource(
  codecs: StreamCodecs,
  videos: ReadonlyMap<string, VerifiedVideo>,
  pool: ConversionPool,
  fallback: VideoFrameSource,
): PlaybackFrameSource {
  /** By the node's ID: its path for a video a definition places (D104.3). */
  const streams = new Map<string, Streamed>();
  const close = (): void => {
    for (const { reader } of streams.values()) reader.close();
    streams.clear();
  };
  const streamOf = (
    composition: ValidatedComposition,
    placed: PlacedVideo,
    video: VerifiedVideo,
    alpha: { readonly video: VerifiedVideo; readonly asset: PlayerErrorAsset } | null,
  ): Streamed => {
    const key =
      alpha === null ? video.contentHash : `${video.contentHash} ${alpha.video.contentHash}`;
    const known = streams.get(placed.node.id);
    if (known !== undefined && known.key === key) {
      known.placed = placed;
      return known;
    }
    known?.reader.close();
    const { fps, durationUs } = composition;
    // The source frames of the next film frames, by the rule of D49.5 through the time map of D82.
    const upcoming = (): number[] => {
      const frame = timeUsToFrame(entry.timeUs, fps);
      const next: number[] = [];
      for (let ahead = 1; ahead <= STREAM_AHEAD; ahead += 1) {
        const timeUs = frameToTimeUs(frame + ahead, fps);
        if (timeUs >= durationUs) break;
        const index = indexAt(entry.placed, video, timeUs);
        if (index !== null) next.push(index);
      }
      return next;
    };
    let reader: FrameReader;
    if (alpha === null) {
      reader = new VideoStream<ImageBitmap>({
        codecs,
        video,
        upcoming,
        // A pool that refuses the job ends the stream's frame, not the film: the Player
        // shows it by the path of D51 and says once that the workers are gone (D87.2).
        convert: (planes) =>
          pool.convert(jobOf(video, planes)).catch((reason: unknown) => {
            throw reason instanceof PoolClosed ? new StreamSuperseded() : reason;
          }),
        release: (bitmap) => {
          bitmap.close();
        },
      });
    } else {
      // The frames of both streams stay planes: one job of a worker takes both (D99.6).
      const matte = alpha.video;
      reader = pairedReader(
        {
          picture: new VideoStream<DecodedPlanes>({
            codecs,
            video,
            upcoming,
            convert: (planes) => Promise.resolve(planes),
            release: () => undefined,
          }),
          // One index for both, from the picture's timestamps (D99.4).
          alpha: new VideoStream<AlphaPlane>({
            codecs,
            video: matte,
            upcoming,
            convert: (planes) => Promise.resolve(alphaPlaneOf(matte, planes)),
            release: () => undefined,
          }),
        },
        video,
        alpha.asset,
        pool,
        upcoming,
      );
    }
    const entry: Streamed = { key, timeUs: 0, placed, reader };
    streams.set(placed.node.id, entry);
    return entry;
  };
  return {
    close,
    async framesAt(composition, timeUs) {
      const hashes = new Map(composition.assets.map((asset) => [asset.id, asset.contentHash]));
      const active = placedVideos(composition).flatMap((placed) => {
        const contentHash = hashes.get(placed.node.assetId) ?? '';
        const video = videos.get(contentHash);
        const asset = { id: placed.node.assetId, contentHash };
        if (videoSceneTimeUs(placed, timeUs) === null) return [];
        if (video === undefined) {
          throw new PlayerError(
            'asset-missing',
            `The video "${placed.node.assetId}" was not resolved.`,
            [],
            asset,
          );
        }
        // The alpha asset of a playing node with alpha, for its second stream (D99.6).
        const alphaId = alphaAssetOf(placed.node);
        let alpha: { video: VerifiedVideo; asset: PlayerErrorAsset } | null = null;
        if (alphaId !== null && !placed.node.reverse) {
          const alphaAsset = { id: alphaId, contentHash: hashes.get(alphaId) ?? '' };
          const matte = videos.get(alphaAsset.contentHash);
          if (matte === undefined) {
            throw new PlayerError(
              'asset-missing',
              `The video "${alphaId}" was not resolved.`,
              [],
              alphaAsset,
            );
          }
          alpha = { video: { ...matte, id: alphaId }, asset: alphaAsset };
        }
        return [{ placed, video, asset, alpha }];
      });
      // A node that is no longer active, or no longer in the document, lets go of its stream.
      const shown = new Set(active.map(({ placed }) => placed.node.id));
      for (const [nodeId, { reader }] of streams) {
        if (!shown.has(nodeId)) {
          reader.close();
          streams.delete(nodeId);
        }
      }
      // A reversed clip keeps the path of a sought frame, with alpha or without (D82.4, D87.1).
      const sought = active.some(({ placed }) => placed.node.reverse)
        ? await fallback.framesAt(composition, timeUs)
        : [];
      const entries: VideoFrameEntry[] = [];
      for (const { placed, video, asset, alpha } of active) {
        const { node } = placed;
        if (node.reverse) {
          const frame = sought.find(({ nodeId }) => nodeId === node.id);
          if (frame === undefined) {
            throw new PlayerError(
              'video-undecodable',
              `No frame of ${node.id} at ${String(timeUs)} µs.`,
            );
          }
          entries.push(frame);
          continue;
        }
        const index = indexAt(placed, video, timeUs);
        if (index === null) continue;
        const streamed = streamOf(composition, placed, video, alpha);
        streamed.timeUs = timeUs;
        try {
          entries.push({ nodeId: node.id, bitmap: await streamed.reader.frame(index) });
        } catch (reason) {
          throw reason instanceof PlayerError ? withAsset(reason, asset) : reason;
        }
      }
      return entries;
    },
  };
}
