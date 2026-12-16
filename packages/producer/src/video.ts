/**
 * Video nodes in the Producer (D50.5). A video asset arrives through the
 * resolver as bytes or, read by path, as a file of the host's (D64); either is
 * verified first (D27.3, D64.1). Bytes get a private copy in a directory of
 * the Producer's own, because a container such as MP4 is read by seeking,
 * never from a pipe; a file is read where it is, and after each read of FFmpeg
 * the Producer checks that it is still the file verified (D64.3). The pinned
 * ffprobe reads the media facts of D49.6, every sampled source range is
 * checked against them before the first frame (D49.6), and for each frame the
 * source frame of every active video node is chosen by the rule of
 * `@kadrion/schema` (D49.5), decoded by the pinned FFmpeg, turned as the
 * display matrix of its container asks after the conversion to RGB, by the
 * same function as the Player (D81), and handed to the page as a PNG (D50.4).
 * A node with alpha names a pair (D99): its alpha asset is probed and checked
 * against the picture's asset before a page opens, a second process decodes
 * its luma plane at the same frame index, and the two frames, each turned by
 * its own matrix, are merged into a PNG of straight RGBA by the function both
 * hosts share (D99.4, D99.5). A decoder reads forward; to go back it seeks to the IDR picture before the
 * frame and keeps a window of the frames it read from there (D82.5). The
 * copies are removed when the frame loop ends. A video that a definition
 * places is a video of its own in every placement (D104.3, amending D50.5):
 * named by its path, its range cut to what its instances show, with decoders
 * of its own keyed by the path, at the source time of its node at the time of
 * its holder, `t + offsetUs`.
 *
 * The sound sources of the audio pass are given to FFmpeg by the same means
 * (`mediaFiles`, D52.5, D64): this module alone writes copies.
 */
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { crc32, deflate } from 'node:zlib';

import {
  mergeVideoAlpha,
  orientedSize,
  orientLuma,
  orientRgb,
  videoAlphaReasons,
} from '@kadrion/renderer-dom';
import {
  placedVideos,
  placedVideoSourceRange,
  sourceDurationUs,
  clipFrameIndex,
  sourceRangeFits,
  videoSceneTimeUs,
  type PlacedVideo,
  type ValidatedComposition,
  type VideoNode,
} from '@kadrion/schema';

import { ProducerError } from './errors.js';
import {
  FFMPEG_ARCHIVE_SHA256,
  FFMPEG_ASSET,
  FFMPEG_RELEASE,
  FFMPEG_URL,
  videoAlphaDecodeArgs,
  videoAlphaSeekArgs,
  videoDecodeArgs,
  videoSeekArgs,
  type FfmpegTools,
  type VideoDecoder,
  type VideoProbe,
} from './ffmpeg.js';
import type { ManifestVideo } from './manifest.js';
import { checkUnchanged, isPathAsset, type ProducerAsset } from './media-path.js';

/** The frame of one video node as the page receives it (D50.4). */
export interface NodeVideoFrame {
  readonly nodeId: string;
  readonly mediaType: 'image/png';
  readonly bytes: Uint8Array;
}

/** The decoders of one frame loop: the frames of an instant, then `close`. */
export interface VideoFrameSource {
  framesAt(timeUs: number): Promise<readonly NodeVideoFrame[]>;
  close(): Promise<void>;
}

/** The checked videos of a render; every frame loop opens its own decoders. */
export interface VideoLibrary {
  /** The facts of each video asset a node uses, by asset ID, for the manifest and the tests. */
  readonly probes: ReadonlyMap<string, VideoProbe>;
  /**
   * What the render manifest records of the decode (D50.5), read after the
   * frames: `seekArgs` only once a frame loop of this library has gone back
   * by a seek (D82.5), or started late or skipped ahead by one (D88.3, D97).
   */
  readonly manifest: ManifestVideo;
  open(options?: VideoOpenOptions): Promise<VideoFrameSource>;
}

/** How a frame loop opens its decoders. */
export interface VideoOpenOptions {
  /** The job's signal, which the scan for IDR pictures takes (D48.2, D88.3). */
  readonly signal?: AbortSignal;
}

/**
 * How many decoded frames a node keeps after it has gone back (D82.5): the
 * RGB of the frames from the IDR picture its decoder started at up to the
 * frame needed, the 64 last ones.
 */
export const DECODE_WINDOW_FRAMES = 64;

/**
 * The source frame from which a node's first decoder starts by a seek (D88.3),
 * and the distance ahead of its decoder from which a node skips ahead by one
 * (D97): four windows of `DECODE_WINDOW_FRAMES`, just above the default
 * distance of key pictures of libx264 (250). A constant of source frames,
 * never of a measured time.
 */
export const FIRST_SEEK_FRAMES = 256;

/**
 * The video nodes of a composition, groups included, in document order, and
 * every video a definition places, once per placement, named by its path
 * (`placedVideos`, D104.3).
 */
export function videoNodes(composition: ValidatedComposition): VideoNode[] {
  return placedVideos(composition).map(({ node }) => node);
}

/** `deflate` of node:zlib as a promise. */
const deflateAsync = promisify(deflate);

/**
 * A PNG of packed RGB, colour type 2, or, with four `channels`, of straight
 * RGBA, colour type 6, which only a node with alpha gets (D99.5): one IHDR,
 * one IDAT of filter-0 rows, deflated by node:zlib at level 6. The deflate
 * runs on libuv's thread pool, not on the main thread, so the frame loop can
 * drive the page meanwhile; it writes the bytes that `deflateSync` with the
 * same options writes.
 */
export async function encodePng(
  width: number,
  height: number,
  rgb: Uint8Array,
  channels: 3 | 4 = 3,
): Promise<Uint8Array> {
  const chunk = (type: string, data: Uint8Array): Buffer => {
    const head = Buffer.alloc(8);
    head.writeUInt32BE(data.length, 0);
    head.write(type, 4, 'latin1');
    const crc = Buffer.alloc(4);
    crc.writeUInt32BE(crc32(data, crc32(head.subarray(4))), 0);
    return Buffer.concat([head, data, crc]);
  };
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header.set([8, channels === 4 ? 6 : 2, 0, 0, 0], 8);
  const stride = width * channels;
  const rows = Buffer.alloc((stride + 1) * height);
  for (let row = 0; row < height; row += 1) {
    rows.set(rgb.subarray(row * stride, (row + 1) * stride), row * (stride + 1) + 1);
  }
  return new Uint8Array(
    Buffer.concat([
      Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
      chunk('IHDR', header),
      chunk('IDAT', await deflateAsync(rows, { level: 6 })),
      chunk('IEND', new Uint8Array(0)),
    ]),
  );
}

/** The file FFmpeg reads for each asset, by asset ID, until `remove` is called. */
export interface MediaFiles {
  readonly files: ReadonlyMap<string, string>;
  /** Checks that every file read by path is still the file verified (D64.3). */
  check(): Promise<void>;
  remove(): Promise<void>;
}

/**
 * The file FFmpeg reads for each asset: a file read by path is read where it
 * is (D64), and the bytes of any other asset get a private copy, mode `0600`,
 * in a new directory of the Producer's own (D50.5, D52.5), created only when
 * there is a copy to write. `remove` deletes that directory, and a failure
 * while writing deletes it at once.
 */
export async function mediaFiles(
  assets: readonly ProducerAsset[],
  prefix: string,
): Promise<MediaFiles> {
  const files = new Map<string, string>();
  const read = assets.filter(isPathAsset);
  for (const asset of read) files.set(asset.id, asset.path);
  const copied = assets.filter((asset) => !isPathAsset(asset));
  const check = (): Promise<void> => checkUnchanged(read);
  if (copied.length === 0) return { files, check, remove: () => Promise.resolve() };
  const directory = await mkdtemp(join(tmpdir(), `kadrion-${prefix}-`));
  const remove = (): Promise<void> => rm(directory, { recursive: true, force: true });
  try {
    for (const [at, asset] of assets.entries()) {
      if (isPathAsset(asset)) continue;
      const file = join(directory, `${prefix}-${String(at)}`);
      await writeFile(file, asset.bytes, { mode: 0o600, flag: 'wx' });
      files.set(asset.id, file);
    }
  } catch (reason) {
    await remove();
    throw reason;
  }
  return { files, check, remove };
}

/** The ID of the alpha asset of a node, or `null` for a node without alpha (D99.1). */
function alphaAssetOf(node: VideoNode): string | null {
  return node.alpha.kind === 'video' ? node.alpha.assetId : null;
}

/**
 * Probes every video asset a node uses, as its picture or as its alpha, checks
 * every sampled range (D49.6), and checks that the alpha asset of every node
 * with alpha fits its picture's asset (D99.3): `null` for a composition
 * without video nodes, which needs no FFmpeg. Everything here happens before
 * a page opens.
 */
export async function prepareVideos(
  composition: ValidatedComposition,
  assets: readonly ProducerAsset[],
  tools: FfmpegTools | null,
): Promise<VideoLibrary | null> {
  const nodes = videoNodes(composition);
  if (nodes.length === 0) return null;
  if (tools === null) {
    throw new ProducerError(
      'ffmpeg-missing',
      'The document has video nodes, which the pinned FFmpeg decodes, and no paths were given.',
    );
  }
  const alphas = new Set(nodes.map(alphaAssetOf).filter((id) => id !== null));
  const used = new Set([...nodes.map(({ assetId }) => assetId), ...alphas]);
  const videos = assets.filter(({ id, type }) => type === 'video' && used.has(id));
  const probes = new Map<string, VideoProbe>();
  /** Whether the first decoded frame of each alpha asset states full range (D99.2, D99.5). */
  const fullRange = new Map<string, boolean>();
  const media = await mediaFiles(videos, 'video');
  try {
    for (const [id, file] of media.files) {
      probes.set(id, await tools.probeVideo(file));
      if (alphas.has(id)) fullRange.set(id, (await tools.probeAlpha(file)).colorRange === 'pc');
    }
    // What ffprobe read is used only if every file is still the one verified (D64.3).
    await media.check();
  } finally {
    await media.remove();
  }
  const durations = new Map<string, number>();
  for (const [id, probe] of probes) {
    durations.set(id, sourceDurationUs(probe.timestamps, probe.lastDuration, probe.timeBase));
  }
  const placed = placedVideos(composition);
  for (const video of placed) {
    const { node } = video;
    const probe = probes.get(node.assetId);
    if (probe === undefined) {
      // Unreachable: validation checked that the asset exists and is a video.
      throw new ProducerError('asset-missing', `The video "${node.assetId}" was not resolved.`);
    }
    const duration = durations.get(node.assetId) ?? 0;
    // The lifetime cut to its scene (D49.6, D54.3), and for a video a definition places,
    // to what each instance around it shows; named by its path (D104.3).
    const range = placedVideoSourceRange(video);
    if (range !== null && !sourceRangeFits(range, duration)) {
      throw new ProducerError(
        'source-range-exceeded',
        `${node.id}: samples ${String(range.startUs)} to ${String(range.startUs + range.durationUs)} µs of a source of ${String(duration)} µs (D49.6).`,
      );
    }
  }
  // Every pair, once each, in document order: an alpha that does not fit is refused here (D99.3).
  const judged = new Set<string>();
  for (const { node } of placed) {
    const alphaId = alphaAssetOf(node);
    if (alphaId === null || judged.has(`${node.assetId}\n${alphaId}`)) continue;
    judged.add(`${node.assetId}\n${alphaId}`);
    const picture = probes.get(node.assetId);
    const alpha = probes.get(alphaId);
    if (picture === undefined || alpha === undefined) {
      // Unreachable: validation checked that both assets exist and are videos.
      throw new ProducerError('asset-missing', `The video "${alphaId}" was not resolved.`);
    }
    const reasons = videoAlphaReasons(picture, {
      ...alpha,
      fullRange: fullRange.get(alphaId) === true,
    });
    if (reasons.length > 0) {
      const contentHash = videos.find(({ id }) => id === alphaId)?.contentHash ?? '';
      throw new ProducerError(
        'video-alpha-invalid',
        `${node.id}: the alpha "${alphaId}" (${contentHash}) does not fit the picture "${node.assetId}": ${reasons.join(', ')} (D99.3).`,
        reasons,
        { id: alphaId, contentHash },
      );
    }
  }
  const { identity } = tools;
  const base: ManifestVideo = {
    decoder: {
      release: FFMPEG_RELEASE,
      asset: FFMPEG_ASSET,
      url: FFMPEG_URL,
      archiveSha256: FFMPEG_ARCHIVE_SHA256,
      ffmpegSha256: identity.ffmpegSha256,
      ffprobeSha256: identity.ffprobeSha256,
      version: identity.version,
      configuration: identity.configuration,
      encoders: identity.encoders,
    },
    decodeArgs: videoDecodeArgs('<input>'),
    sources: videos.map(({ id, contentHash }) => {
      const probe = probes.get(id);
      // The size of the picture as it is shown (D81).
      const shown =
        probe === undefined
          ? { width: 0, height: 0 }
          : orientedSize(probe.width, probe.height, probe.orientation);
      return {
        assetId: id,
        contentHash,
        width: shown.width,
        height: shown.height,
        frames: probe?.timestamps.length ?? 0,
        timeBase: `${String(probe?.timeBase.num)}/${String(probe?.timeBase.den)}`,
        sourceDurationUs: durations.get(id) ?? 0,
      };
    }),
  };
  // The IDR pictures of each video, read once for every frame loop, when one first goes back.
  const idrs = new Map<string, Promise<number[]>>();
  const sought = { picture: false, alpha: false };
  const seeking: Seeking = {
    idrTimestamps(assetId, file, signal) {
      const known = idrs.get(assetId) ?? tools.idrTimestamps(file, signal);
      idrs.set(assetId, known);
      return known;
    },
    sought(plane) {
      sought[plane] = true;
    },
  };
  return {
    probes,
    get manifest(): ManifestVideo {
      // Additive, so that a render that never goes back keeps its bytes (D82.5),
      // and so does a document without a node with alpha (D99.5).
      return {
        ...base,
        ...(sought.picture ? { seekArgs: videoSeekArgs('<input>', '<start>') } : {}),
        ...(alphas.size > 0 ? { alphaDecodeArgs: videoAlphaDecodeArgs('<input>') } : {}),
        ...(sought.alpha ? { alphaSeekArgs: videoAlphaSeekArgs('<input>', '<start>') } : {}),
      };
    },
    open: (options = {}) => openFrameSource(placed, videos, probes, tools, seeking, options),
  };
}

/** What the frame loops of one library share to go back (D82.5). */
interface Seeking {
  /** The presentation times of the IDR pictures of a video, read once (D79.5). */
  idrTimestamps(assetId: string, file: string, signal?: AbortSignal): Promise<number[]>;
  /** Records that a decoder of a picture, or of an alpha, started at an IDR picture by a seek. */
  sought(plane: 'picture' | 'alpha'): void;
}

/**
 * One running decode of one asset for one node: the picture of the node, or
 * the luma of its alpha, each with its own process, IDR pictures, and window
 * (D99.5).
 */
interface NodeStream {
  readonly plane: 'picture' | 'alpha';
  readonly assetId: string;
  readonly file: string;
  readonly probe: VideoProbe;
  decoder: VideoDecoder | null;
  /** The index of the frame the next `next()` returns. */
  position: number;
  /**
   * `null` until the stream first goes back; then the frames its decoder read
   * since it started, at most `DECODE_WINDOW_FRAMES`, by index (D82.5): RGB
   * of a picture, the luma plane of an alpha. A render that never goes back
   * keeps no more than before.
   */
  window: Map<number, Uint8Array> | null;
}

/** The decoders of one node, and the last frame it showed, as a PNG. */
interface NodeDecoder {
  readonly picture: NodeStream;
  /** `null` for a node without alpha (D99.1). */
  readonly alpha: NodeStream | null;
  last: { readonly index: number; readonly png: Uint8Array } | null;
}

/**
 * The presentation index of the last frame at or before frame `index` that
 * is an IDR picture (D79.5), by its presentation time; 0 when none is known.
 */
function idrFrameBefore(timestamps: readonly number[], idrs: readonly number[], index: number) {
  const time = timestamps[index] ?? 0;
  let idr: number | null = null;
  for (const at of idrs) if (at <= time) idr = at;
  if (idr === null) return 0;
  let low = 0;
  let high = index;
  while (low <= high) {
    const middle = low + Math.floor((high - low) / 2);
    const at = timestamps[middle] ?? 0;
    if (at === idr) return middle;
    if (at < idr) low = middle + 1;
    else high = middle - 1;
  }
  return 0;
}

/** The presentation time of a frame in whole microseconds, rounded down, or `null` below 0. */
function startUsOf(probe: VideoProbe, index: number): number | null {
  const ticks = BigInt(probe.timestamps[index] ?? 0);
  if (ticks < 0n) return null;
  const { num, den } = probe.timeBase;
  return Number((ticks * BigInt(num) * 1_000_000n) / BigInt(den));
}

async function openFrameSource(
  nodes: readonly PlacedVideo[],
  videos: readonly ProducerAsset[],
  probes: ReadonlyMap<string, VideoProbe>,
  tools: FfmpegTools,
  seeking: Seeking,
  options: VideoOpenOptions,
): Promise<VideoFrameSource> {
  const decoders = new Map<string, NodeDecoder>();
  const media = await mediaFiles(videos, 'video');
  const { files } = media;
  const streamOf = (plane: NodeStream['plane'], assetId: string): NodeStream => {
    const probe = probes.get(assetId);
    if (probe === undefined) throw new ProducerError('asset-missing', assetId);
    return {
      plane,
      assetId,
      file: files.get(assetId) ?? '',
      probe,
      decoder: null,
      position: 0,
      window: null,
    };
  };
  /**
   * Source frame `index` of a stream as it was decoded: packed RGB of a
   * picture, the luma plane of an alpha. It reads forward; to go back it
   * seeks to the IDR picture before the frame (D82.5), or starts again from
   * frame 0 when that picture is the first or none is known, and from then on
   * keeps a window of the frames it read, so a clip shown backwards decodes
   * each group of pictures once while the group is at most 64 frames. Its
   * first decoder starts the same way when the frame is at or beyond
   * `FIRST_SEEK_FRAMES`, and keeps no window (D88.3). A frame at least
   * `FIRST_SEEK_FRAMES` ahead of the decoder is reached by a seek to the IDR
   * picture before it when that picture is ahead of the decoder; the window
   * stays as it was (D97). Every frame loop reads so: an export, a range job,
   * `renderFrames`, and a still. The stream of an alpha follows the same
   * rules with the IDR pictures of its own asset (D99.5).
   */
  const read = async (stream: NodeStream, index: number): Promise<Uint8Array> => {
    const { probe, file, assetId } = stream;
    const kept = stream.window?.get(index);
    if (kept !== undefined) return kept;
    /** The IDR picture at or before the frame, or frame 0 (D82.5). */
    const idrBefore = async (): Promise<number> =>
      idrFrameBefore(
        probe.timestamps,
        await seeking.idrTimestamps(assetId, file, options.signal),
        index,
      );
    const decode = (startUs?: number): VideoDecoder =>
      stream.plane === 'picture'
        ? tools.decodeVideo(file, probe.width, probe.height, startUs)
        : tools.decodeAlpha(file, probe.width, probe.height, startUs);
    /** A decoder at source frame `start`: by a seek, or from frame 0 (D82.5). */
    const startAt = (start: number): void => {
      const startUs = start === 0 ? null : startUsOf(probe, start);
      if (startUs === null) {
        // Called as before for a start at frame 0: with no start at all.
        stream.decoder =
          stream.plane === 'picture'
            ? tools.decodeVideo(file, probe.width, probe.height)
            : tools.decodeAlpha(file, probe.width, probe.height);
        stream.position = 0;
      } else {
        stream.decoder = decode(startUs);
        stream.position = start;
        seeking.sought(stream.plane);
      }
    };
    if (stream.decoder === null) {
      // A late first frame starts by a seek; the window stays closed (D88.3).
      startAt(index >= FIRST_SEEK_FRAMES ? await idrBefore() : 0);
    } else if (index < stream.position) {
      stream.decoder.close();
      stream.decoder = null;
      stream.window = new Map();
      startAt(await idrBefore());
    } else if (index - stream.position >= FIRST_SEEK_FRAMES) {
      // Far ahead: a seek when the IDR picture before the frame is ahead (D97).
      const start = await idrBefore();
      if (start > stream.position) {
        stream.decoder.close();
        stream.decoder = null;
        startAt(start);
      }
    }
    const { decoder, window } = stream;
    if (decoder === null) throw new Error('A node has no decoder after its start.');
    let frame: Uint8Array | null = null;
    while (stream.position <= index) {
      const next = await decoder.next();
      if (next === null) {
        throw new ProducerError(
          'video-undecodable',
          `The video "${assetId}" decodes to ${String(stream.position)} frames, not ${String(probe.timestamps.length)}.`,
        );
      }
      if (window !== null) {
        window.set(stream.position, next);
        if (window.size > DECODE_WINDOW_FRAMES) {
          window.delete(window.keys().next().value as number);
        }
      }
      frame = next;
      stream.position += 1;
    }
    return frame ?? new Uint8Array(0);
  };
  /**
   * The PNG of source frame `index` of a node: its picture, turned as its
   * container asks after the conversion of colour, as the Player turns its
   * frames (D81), in a PNG of colour type 2; or, for a node with alpha, the
   * picture and the luma of the same index of its alpha asset, each turned by
   * its own matrix and merged into straight RGBA, in a PNG of colour type 6
   * (D99.4, D99.5).
   */
  const frameOf = async (node: VideoNode, index: number): Promise<Uint8Array> => {
    let state = decoders.get(node.id);
    if (state === undefined) {
      const alphaId = alphaAssetOf(node);
      state = {
        picture: streamOf('picture', node.assetId),
        alpha: alphaId === null ? null : streamOf('alpha', alphaId),
        last: null,
      };
      decoders.set(node.id, state);
    }
    if (state.last?.index === index) return state.last.png;
    const { picture, alpha } = state;
    const shown = orientedSize(
      picture.probe.width,
      picture.probe.height,
      picture.probe.orientation,
    );
    let png: Uint8Array;
    if (alpha === null) {
      const rgb = await read(picture, index);
      png = await encodePng(
        shown.width,
        shown.height,
        orientRgb(rgb, picture.probe.width, picture.probe.height, picture.probe.orientation),
      );
    } else {
      // The two processes decode side by side; one index serves both (D99.4).
      const [rgb, luma] = await Promise.all([read(picture, index), read(alpha, index)]);
      png = await encodePng(
        shown.width,
        shown.height,
        mergeVideoAlpha(
          orientRgb(rgb, picture.probe.width, picture.probe.height, picture.probe.orientation),
          orientLuma(luma, alpha.probe.width, alpha.probe.height, alpha.probe.orientation),
        ),
        4,
      );
    }
    state.last = { index, png };
    return png;
  };
  return {
    async framesAt(timeUs) {
      const frames: NodeVideoFrame[] = [];
      for (const placed of nodes) {
        // Each video at the time of its scene, while its scene is evaluated (D54.3).
        const sceneTimeUs = videoSceneTimeUs(placed, timeUs);
        if (sceneTimeUs === null) continue;
        const { node } = placed;
        const probe = probes.get(node.assetId);
        if (probe === undefined) throw new ProducerError('asset-missing', node.assetId);
        const index = clipFrameIndex(probe.timestamps, probe.timeBase, node, sceneTimeUs);
        frames.push({
          nodeId: node.id,
          mediaType: 'image/png',
          bytes: await frameOf(node, index),
        });
      }
      // No frame decoded from a file changed after its verification reaches the page (D64.3).
      if (frames.length > 0) await media.check();
      return frames;
    },
    async close() {
      for (const { picture, alpha } of decoders.values()) {
        picture.decoder?.close();
        alpha?.decoder?.close();
      }
      decoders.clear();
      await media.remove();
    },
  };
}
