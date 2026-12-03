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
 * A decoder reads forward; to go back it seeks to the IDR picture before the
 * frame and keeps a window of the frames it read from there (D82.5). The
 * copies are removed when the frame loop ends.
 *
 * The sound sources of the audio pass are given to FFmpeg by the same means
 * (`mediaFiles`, D52.5, D64): this module alone writes copies.
 */
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { crc32, deflateSync } from 'node:zlib';

import { orientedSize, orientRgb } from '@kadrion/renderer-dom';
import {
  placedVideos,
  sampledSourceRange,
  sourceDurationUs,
  sourceFrameIndex,
  sourceRangeFits,
  sourceTimeUs,
  videoSceneTimeUs,
  type PlacedVideo,
  type SceneNode,
  type ValidatedComposition,
  type VideoNode,
} from '@kadrion/schema';

import { ProducerError } from './errors.js';
import {
  FFMPEG_ARCHIVE_SHA256,
  FFMPEG_ASSET,
  FFMPEG_RELEASE,
  FFMPEG_URL,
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

/** The video nodes of a composition, groups included, in document order. */
export function videoNodes(composition: ValidatedComposition): VideoNode[] {
  const found: VideoNode[] = [];
  const visit = (node: SceneNode | VideoNode): void => {
    if (node.type === 'video') found.push(node);
    else if (node.type === 'group') node.children.forEach(visit);
  };
  for (const scene of composition.scenes) scene.nodes.forEach(visit);
  return found;
}

/** A PNG of packed RGB: one IHDR, one IDAT of filter-0 rows, deflated by node:zlib. */
export function encodePng(width: number, height: number, rgb: Uint8Array): Uint8Array {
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
  header.set([8, 2, 0, 0, 0], 8);
  const stride = width * 3;
  const rows = Buffer.alloc((stride + 1) * height);
  for (let row = 0; row < height; row += 1) {
    rows.set(rgb.subarray(row * stride, (row + 1) * stride), row * (stride + 1) + 1);
  }
  return new Uint8Array(
    Buffer.concat([
      Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
      chunk('IHDR', header),
      chunk('IDAT', deflateSync(rows, { level: 6 })),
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

/**
 * Probes every video asset a node uses and checks every sampled range (D49.6):
 * `null` for a composition without video nodes, which needs no FFmpeg.
 * Everything here happens before a page opens.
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
  const used = new Set(nodes.map(({ assetId }) => assetId));
  const videos = assets.filter(({ id, type }) => type === 'video' && used.has(id));
  const probes = new Map<string, VideoProbe>();
  const media = await mediaFiles(videos, 'video');
  try {
    for (const [id, file] of media.files) probes.set(id, await tools.probeVideo(file));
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
  for (const { node, scene } of placed) {
    const probe = probes.get(node.assetId);
    if (probe === undefined) {
      // Unreachable: validation checked that the asset exists and is a video.
      throw new ProducerError('asset-missing', `The video "${node.assetId}" was not resolved.`);
    }
    const duration = durations.get(node.assetId) ?? 0;
    // The lifetime cut to its scene (D49.6, D54.3).
    const range = sampledSourceRange(node, scene.durationUs);
    if (range !== null && !sourceRangeFits(range, duration)) {
      throw new ProducerError(
        'source-range-exceeded',
        `${node.id}: samples ${String(range.startUs)} to ${String(range.startUs + range.durationUs)} µs of a source of ${String(duration)} µs (D49.6).`,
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
  let sought = false;
  const seeking: Seeking = {
    idrTimestamps(assetId, file, signal) {
      const known = idrs.get(assetId) ?? tools.idrTimestamps(file, signal);
      idrs.set(assetId, known);
      return known;
    },
    sought() {
      sought = true;
    },
  };
  return {
    probes,
    get manifest(): ManifestVideo {
      // Additive, so that a render that never goes back keeps its bytes (D82.5).
      return sought ? { ...base, seekArgs: videoSeekArgs('<input>', '<start>') } : base;
    },
    open: (options = {}) => openFrameSource(placed, videos, probes, tools, seeking, options),
  };
}

/** What the frame loops of one library share to go back (D82.5). */
interface Seeking {
  /** The presentation times of the IDR pictures of a video, read once (D79.5). */
  idrTimestamps(assetId: string, file: string, signal?: AbortSignal): Promise<number[]>;
  /** Records that a decoder started at an IDR picture by a seek. */
  sought(): void;
}

/** A decoder of one node: where it is, the last frame it read, as a PNG, and its window. */
interface NodeDecoder {
  decoder: VideoDecoder | null;
  /** The index of the frame the next `next()` returns. */
  position: number;
  last: { readonly index: number; readonly png: Uint8Array } | null;
  /**
   * `null` until the node first goes back; then the RGB of the frames its
   * decoder read since it started, at most `DECODE_WINDOW_FRAMES`, by index
   * (D82.5). A render that never goes back keeps no more than before.
   */
  window: Map<number, Uint8Array> | null;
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
  /**
   * The PNG of source frame `index` of a node. It reads forward; to go back it
   * seeks to the IDR picture before the frame (D82.5), or starts again from
   * frame 0 when that picture is the first or none is known, and from then on
   * keeps a window of the frames it read, so a clip shown backwards decodes
   * each group of pictures once while the group is at most 64 frames. Its
   * first decoder starts the same way when the frame is at or beyond
   * `FIRST_SEEK_FRAMES`, and keeps no window (D88.3). A frame at least
   * `FIRST_SEEK_FRAMES` ahead of the decoder is reached by a seek to the IDR
   * picture before it when that picture is ahead of the decoder; the window
   * stays as it was (D97). Every frame loop reads so: an export, a range job,
   * `renderFrames`, and a still.
   */
  const frameOf = async (
    node: VideoNode,
    probe: VideoProbe,
    index: number,
  ): Promise<Uint8Array> => {
    const state = decoders.get(node.id) ?? {
      decoder: null,
      position: 0,
      last: null,
      window: null,
    };
    decoders.set(node.id, state);
    if (state.last?.index === index) return state.last.png;
    const file = files.get(node.assetId) ?? '';
    let rgb = state.window?.get(index) ?? null;
    if (rgb === null) {
      /** The IDR picture at or before the frame, or frame 0 (D82.5). */
      const idrBefore = async (): Promise<number> =>
        idrFrameBefore(
          probe.timestamps,
          await seeking.idrTimestamps(node.assetId, file, options.signal),
          index,
        );
      /** A decoder at source frame `start`: by a seek, or from frame 0 (D82.5). */
      const startAt = (start: number): void => {
        const startUs = start === 0 ? null : startUsOf(probe, start);
        if (startUs === null) {
          state.decoder = tools.decodeVideo(file, probe.width, probe.height);
          state.position = 0;
        } else {
          state.decoder = tools.decodeVideo(file, probe.width, probe.height, startUs);
          state.position = start;
          seeking.sought();
        }
      };
      if (state.decoder === null) {
        // A late first frame starts by a seek; the window stays closed (D88.3).
        startAt(index >= FIRST_SEEK_FRAMES ? await idrBefore() : 0);
      } else if (index < state.position) {
        state.decoder.close();
        state.decoder = null;
        state.window = new Map();
        startAt(await idrBefore());
      } else if (index - state.position >= FIRST_SEEK_FRAMES) {
        // Far ahead: a seek when the IDR picture before the frame is ahead (D97).
        const start = await idrBefore();
        if (start > state.position) {
          state.decoder.close();
          state.decoder = null;
          startAt(start);
        }
      }
      const { decoder, window } = state;
      if (decoder === null) throw new Error('A node has no decoder after its start.');
      while (state.position <= index) {
        const next = await decoder.next();
        if (next === null) {
          throw new ProducerError(
            'video-undecodable',
            `The video "${node.assetId}" decodes to ${String(state.position)} frames, not ${String(probe.timestamps.length)}.`,
          );
        }
        if (window !== null) {
          window.set(state.position, next);
          if (window.size > DECODE_WINDOW_FRAMES) {
            window.delete(window.keys().next().value as number);
          }
        }
        rgb = next;
        state.position += 1;
      }
    }
    // After the conversion of colour, as the Player turns its frames (D81).
    const shown = orientedSize(probe.width, probe.height, probe.orientation);
    const png = encodePng(
      shown.width,
      shown.height,
      orientRgb(rgb ?? new Uint8Array(0), probe.width, probe.height, probe.orientation),
    );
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
        const index = sourceFrameIndex(
          probe.timestamps,
          probe.timeBase,
          sourceTimeUs(node, sceneTimeUs),
        );
        frames.push({
          nodeId: node.id,
          mediaType: 'image/png',
          bytes: await frameOf(node, probe, index),
        });
      }
      // No frame decoded from a file changed after its verification reaches the page (D64.3).
      if (frames.length > 0) await media.check();
      return frames;
    },
    async close() {
      for (const { decoder } of decoders.values()) decoder?.close();
      decoders.clear();
      await media.remove();
    },
  };
}
