/**
 * Video in the Player (D51). A video asset is delivered by the host as a
 * `Blob` (or as bytes), verified against its `contentHash` with an incremental
 * SHA-256 before anything reads it, and read by the container reader of
 * `container.ts` (Mediabunny, D79). Its media facts give the source duration of D50.3, and every
 * sampled source range is checked against it before the first frame (D49.6).
 * For each frame the Player asks for, the source frame of every active video
 * node is chosen by the rule of `@kadrion/schema` (D49.5), decoded by the
 * browser's own decoder (WebCodecs) in the host window, never in the render
 * page, converted to RGB exactly as the Producer's FFmpeg converts it
 * (`yuv.ts`), turned as its container's display matrix asks, by the same
 * function as the Producer (D81), and handed to the page as a PNG (D50.4). Decoding
 * starts at the last IDR sample before the frame every time (D79.5), so the
 * pixels of a frame do not depend on the frames shown before it; the planes of
 * every sampled frame of that run are kept in a cache bounded by bytes, so
 * frames shown backwards decode each group of pictures once (D82.4). A video
 * that a definition places is a video of its own in every placement (D104.3,
 * amending D51.4): named by its path, its range cut to what its instances
 * show, at the source time of its node at the time of its holder; the PNG
 * frames kept for a repeated seek are kept by that path, and the planes of
 * the cache stay keyed by content hash, so a source that two placements show
 * is decoded once.
 */
import {
  holdsIdr,
  mediaTypeFits,
  mergeVideoAlpha,
  orientedSize,
  videoAlphaReasons,
  type AssetRequest,
} from '@kadrion/renderer-dom';
import {
  placedVideos,
  placedVideoSourceRange,
  sourceDurationUs,
  clipFrameIndex,
  sourceRangeFits,
  videoSceneTimeUs,
  type ValidatedComposition,
  type VideoNode,
} from '@kadrion/schema';

import { readVideoTrack, type VideoTrack } from './container.js';
import { shownLuma, shownRgb, type AlphaPlane, type ConvertJob } from './convert.js';
import { PlayerError, withAsset } from './errors.js';
import { Sha256 } from './sha256.js';

/** A video delivered as a `Blob`: the host's file, never read whole into memory (D51.2). */
export interface PlayerVideoBlob {
  readonly blob: Blob;
  readonly mediaType: string;
}

/** What the Player knows of a verified video's bytes: the media facts of D49.6. */
export interface PlayerVideoFacts {
  readonly type: 'video';
  /** The source duration of D50.3, in microseconds. */
  readonly durationUs: number;
  /** The size of the picture as it is shown, after the rotation of its container (D81). */
  readonly width: number;
  readonly height: number;
  /** The number of frames of the first video track. */
  readonly frames: number;
}

/** A video whose bytes have their `contentHash` (D14), not read yet. */
export interface VerifiedBlob {
  readonly id: string;
  readonly contentHash: string;
  readonly mediaType: string;
  readonly blob: Blob;
}

/** A verified video that was read: its track and its facts. */
export interface VerifiedVideo extends VerifiedBlob {
  readonly track: VideoTrack;
  readonly facts: PlayerVideoFacts;
}

/**
 * The frame of one video node, as the page receives it (D50.4): `nodeId` is
 * the node's ID, which for a video a definition places is its path (D104.3).
 */
export interface VideoFrameMessage {
  readonly nodeId: string;
  readonly mediaType: 'image/png';
  readonly bytes: ArrayBuffer;
}

/** How many bytes of a `Blob` are hashed at once. */
const HASH_CHUNK = 4 * 1024 * 1024;

/** A `Blob` of any realm: a resolver may run in another window than the Player. */
export function isBlob(value: unknown): value is Blob {
  const tag = Object.prototype.toString.call(value);
  return tag === '[object Blob]' || tag === '[object File]';
}

function isBytes(value: unknown): value is Uint8Array {
  return Object.prototype.toString.call(value) === '[object Uint8Array]';
}

function messageOf(reason: unknown): string {
  return reason instanceof Error ? reason.message : String(reason);
}

/** The SHA-256 of a `Blob`, chunk by chunk (D51.2). */
export async function blobSha256(blob: Blob): Promise<string> {
  const hash = new Sha256();
  for (let offset = 0; offset < blob.size; offset += HASH_CHUNK) {
    hash.update(new Uint8Array(await blob.slice(offset, offset + HASH_CHUNK).arrayBuffer()));
  }
  return hash.digest();
}

/** The Blob constructor of the Player's window, or of this realm. */
type BlobConstructor = new (parts: BlobPart[], options?: BlobPropertyBag) => Blob;

/**
 * Asks the resolver for one video asset, once, with a frozen request, accepts
 * a `Blob` or bytes with a `video/…` media type, and verifies the SHA-256. A
 * missing asset, a failing resolver, anything else, or a mismatch is a typed
 * error. Nothing of the file is read but its hash.
 */
export async function verifyVideo(
  asset: AssetRequest,
  resolve: (request: AssetRequest) => unknown,
  BlobOf: BlobConstructor,
): Promise<VerifiedBlob> {
  const { id, type, contentHash } = asset;
  let given: unknown;
  try {
    given = await resolve(Object.freeze({ id, type, contentHash }));
  } catch (reason) {
    throw new PlayerError('asset-missing', `The resolver failed for "${id}": ${messageOf(reason)}`);
  }
  if (given === null || given === undefined) {
    throw new PlayerError('asset-missing', `The host has no bytes for "${id}".`);
  }
  const { blob, bytes, mediaType } = given as Partial<Record<string, unknown>>;
  const delivered =
    isBlob(blob) && bytes === undefined
      ? blob
      : isBytes(bytes) && blob === undefined
        ? bytes
        : null;
  if (delivered === null || typeof mediaType !== 'string' || !mediaTypeFits('video', mediaType)) {
    throw new PlayerError(
      'asset-invalid',
      `The video "${id}" needs a Blob or bytes and a media type of the form video/….`,
    );
  }
  // Bytes become a Blob of their own copy; a Blob cannot change after it was made.
  const source = isBlob(delivered)
    ? delivered
    : new BlobOf([Uint8Array.prototype.slice.call(delivered)]);
  const actual = await blobSha256(source);
  if (actual !== contentHash) {
    throw new PlayerError(
      'asset-hash-mismatch',
      `The bytes of "${id}" have ${actual}, not ${contentHash}.`,
    );
  }
  return { id, contentHash, mediaType, blob: source };
}

/**
 * Reads the primary video track of a verified video (D51.3, D79) and its
 * facts; a file the reader refuses is `video-unsupported`, every reason of
 * D79.4 in its details.
 */
export async function readVideo(verified: VerifiedBlob): Promise<VerifiedVideo> {
  const { id } = verified;
  let track: VideoTrack;
  try {
    track = await readVideoTrack(verified.blob);
  } catch (reason) {
    if (reason instanceof PlayerError) {
      throw new PlayerError(reason.code, `The video "${id}": ${reason.message}`, reason.details);
    }
    throw new PlayerError(
      'video-unsupported',
      `The video "${id}" cannot be read: ${messageOf(reason)}`,
    );
  }
  const shown = orientedSize(track.width, track.height, track.orientation);
  return {
    ...verified,
    track,
    facts: Object.freeze({
      type: 'video',
      durationUs: sourceDurationUs(track.timestamps, track.lastDuration, track.timeBase),
      width: shown.width,
      height: shown.height,
      frames: track.timestamps.length,
    }),
  };
}

/**
 * The video nodes of a composition, group children included, in document
 * order, and every video a definition places, once per placement, named by its
 * path (`placedVideos`, D104.3).
 */
export function videoNodes(composition: ValidatedComposition): VideoNode[] {
  return placedVideos(composition).map(({ node }) => node);
}

/**
 * Every sampled source range of the document inside its video (D49.6), before
 * the first frame: `source-range-exceeded` names the node, or the path of a
 * placed video, the range, and the duration, as the Producer does (D50.5,
 * D104.3).
 */
export function checkSourceRanges(
  composition: ValidatedComposition,
  videos: ReadonlyMap<string, VerifiedVideo>,
): void {
  const hashes = new Map(composition.assets.map((asset) => [asset.id, asset.contentHash]));
  for (const placed of placedVideos(composition)) {
    const { node } = placed;
    const video = videos.get(hashes.get(node.assetId) ?? '');
    const contentHash = hashes.get(node.assetId) ?? '';
    if (video === undefined) {
      throw new PlayerError('asset-missing', `The video "${node.assetId}" was not resolved.`, [], {
        id: node.assetId,
        contentHash,
      });
    }
    const duration = video.facts.durationUs;
    // The lifetime cut to its scene (D49.6, D54.3), and for a video a definition places,
    // to what each instance around it shows (D104.3).
    const range = placedVideoSourceRange(placed);
    if (range !== null && !sourceRangeFits(range, duration)) {
      throw new PlayerError(
        'source-range-exceeded',
        `${node.id}: samples ${String(range.startUs)} to ${String(range.startUs + range.durationUs)} µs of a source of ${String(duration)} µs (D49.6).`,
        [],
        { id: node.assetId, contentHash },
      );
    }
  }
}

/** The ID of the alpha asset of a node, or `null` for a node without alpha (D99.1). */
export function alphaAssetOf(node: VideoNode): string | null {
  return node.alpha.kind === 'video' ? node.alpha.assetId : null;
}

/**
 * The alpha asset of every node with alpha fits the asset of its picture
 * (D99.3), before the first frame, on a load and on every update: each
 * distinct pair once, in document order, judged by the function the Producer
 * judges with, from the facts the Player's reader gave. A pair that does not
 * fit is `video-alpha-invalid`, with every reason and the alpha asset, in the
 * words of the Producer.
 */
export function checkVideoPairs(
  composition: ValidatedComposition,
  videos: ReadonlyMap<string, VerifiedVideo>,
): void {
  const hashes = new Map(composition.assets.map((asset) => [asset.id, asset.contentHash]));
  const judged = new Set<string>();
  for (const { node } of placedVideos(composition)) {
    const alphaId = alphaAssetOf(node);
    if (alphaId === null || judged.has(`${node.assetId}\n${alphaId}`)) continue;
    judged.add(`${node.assetId}\n${alphaId}`);
    const contentHash = hashes.get(alphaId) ?? '';
    const picture = videos.get(hashes.get(node.assetId) ?? '');
    const alpha = videos.get(contentHash);
    if (picture === undefined || alpha === undefined) {
      throw new PlayerError('asset-missing', `The video "${alphaId}" was not resolved.`, [], {
        id: alphaId,
        contentHash,
      });
    }
    const reasons = videoAlphaReasons(picture.track, {
      width: alpha.track.width,
      height: alpha.track.height,
      orientation: alpha.track.orientation,
      timeBase: alpha.track.timeBase,
      timestamps: alpha.track.timestamps,
      lastDuration: alpha.track.lastDuration,
      // The flag of the bitstream, which the Producer reads from a decoded frame (D79.3, D99.2).
      fullRange: alpha.track.colour.fullRange,
    });
    if (reasons.length > 0) {
      throw new PlayerError(
        'video-alpha-invalid',
        `${node.id}: the alpha "${alphaId}" (${contentHash}) does not fit the picture "${node.assetId}": ${reasons.join(', ')} (D99.3).`,
        reasons,
        { id: alphaId, contentHash },
      );
    }
  }
}

// --- decoding in the host window ------------------------------------------

/** The part of WebCodecs the Player uses, from the host window (D51.4). */
interface Codecs {
  readonly VideoDecoder: {
    new (init: {
      output: (frame: VideoFrame) => void;
      error: (error: DOMException) => void;
    }): VideoDecoder;
    isConfigSupported(config: VideoDecoderConfig): Promise<VideoDecoderSupport>;
  };
  readonly EncodedVideoChunk: new (init: EncodedVideoChunkInit) => EncodedVideoChunk;
  readonly CompressionStream: new (format: CompressionFormat) => CompressionStream;
}

export function codecsOf(view: Window): Codecs {
  const scope = view as unknown as Partial<Codecs>;
  const global = globalThis as unknown as Partial<Codecs>;
  const { VideoDecoder, EncodedVideoChunk } = scope;
  const CompressionStream = scope.CompressionStream ?? global.CompressionStream;
  if (VideoDecoder === undefined || EncodedVideoChunk === undefined) {
    throw new PlayerError(
      'video-unsupported',
      'The host window has no WebCodecs decoder; the Player needs one in a secure context (D51.4).',
    );
  }
  if (CompressionStream === undefined) {
    throw new PlayerError('video-unsupported', 'The host window has no CompressionStream (D51.4).');
  }
  return { VideoDecoder, EncodedVideoChunk, CompressionStream };
}

/** The decoder configuration of a track: software decoding, so pixels never depend on a GPU. */
export function configOf(track: VideoTrack): VideoDecoderConfig {
  return {
    codec: track.codec,
    description: track.description,
    codedWidth: track.width,
    codedHeight: track.height,
    hardwareAcceleration: 'prefer-software',
  };
}

/** Whether the host window decodes every video, before the first frame (D51.4). */
export async function checkDecodable(view: Window, videos: Iterable<VerifiedVideo>): Promise<void> {
  const codecs = codecsOf(view);
  for (const video of videos) {
    let supported: boolean;
    try {
      supported =
        (await codecs.VideoDecoder.isConfigSupported(configOf(video.track))).supported === true;
    } catch {
      supported = false;
    }
    if (!supported) {
      throw new PlayerError(
        'video-unsupported',
        `The browser cannot decode ${video.track.codec} at ${String(video.track.width)}x${String(video.track.height)} (${video.contentHash}).`,
        [],
        { id: video.id, contentHash: video.contentHash },
      );
    }
  }
}

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n += 1) {
    let c = n;
    for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(parts: readonly Uint8Array[]): number {
  let crc = 0xffffffff;
  for (const part of parts) {
    for (const byte of part) crc = (CRC_TABLE[(crc ^ byte) & 0xff] as number) ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

async function deflate(codecs: Codecs, bytes: Uint8Array): Promise<Uint8Array> {
  const stream = new Blob([bytes.slice()])
    .stream()
    .pipeThrough(new codecs.CompressionStream('deflate'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

/**
 * A PNG of packed RGB, colour type 2, or, with four `channels`, of straight
 * RGBA, colour type 6, which only a node with alpha gets (D99.6): one IHDR,
 * one IDAT of filter-0 rows, zlib by the browser.
 */
export async function encodePng(
  codecs: Pick<Codecs, 'CompressionStream'>,
  width: number,
  height: number,
  rgb: Uint8Array,
  channels: 3 | 4 = 3,
): Promise<Uint8Array> {
  const stride = width * channels;
  const rows = new Uint8Array((stride + 1) * height);
  for (let y = 0; y < height; y += 1) {
    rows.set(rgb.subarray(y * stride, (y + 1) * stride), y * (stride + 1) + 1);
  }
  const data = await deflate(codecs as Codecs, rows);
  const chunk = (type: string, body: Uint8Array): Uint8Array => {
    const out = new Uint8Array(12 + body.length);
    const view = new DataView(out.buffer);
    view.setUint32(0, body.length);
    for (let at = 0; at < 4; at += 1) out[4 + at] = type.charCodeAt(at);
    out.set(body, 8);
    view.setUint32(8 + body.length, crc32([out.subarray(4, 8 + body.length)]));
    return out;
  };
  const header = new Uint8Array(13);
  const head = new DataView(header.buffer);
  head.setUint32(0, width);
  head.setUint32(4, height);
  header.set([8, channels === 4 ? 6 : 2, 0, 0, 0], 8);
  const parts = [
    new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', header),
    chunk('IDAT', data),
    chunk('IEND', new Uint8Array(0)),
  ];
  const png = new Uint8Array(parts.reduce((total, part) => total + part.length, 0));
  let at = 0;
  for (const part of parts) {
    png.set(part, at);
    at += part.length;
  }
  return png;
}

export function undecodable(video: VerifiedVideo, message: string): PlayerError {
  return new PlayerError('video-undecodable', `The video ${video.contentHash}: ${message}`);
}

/**
 * The decode index of the last sync sample at or before `target` whose bytes
 * hold an IDR picture (D79.5), and those bytes; a sync sample that is only a
 * recovery point is passed over for the one before it.
 */
export async function idrBefore(
  video: VerifiedVideo,
  target: number,
): Promise<{ start: number; first: Uint8Array }> {
  const { track } = video;
  for (let start = target; start >= 0; start -= 1) {
    if (track.samples[start]?.sync !== true) continue;
    for await (const bytes of track.readSamples(start, start)) {
      if (holdsIdr(track.description, bytes)) return { start, first: bytes };
    }
  }
  throw undecodable(video, `no IDR picture precedes sample ${String(target)}.`);
}

/** The decoded planes of one frame (I420), as the decoder laid them out (D82.4). */
export interface DecodedPlanes {
  readonly data: Uint8Array;
  readonly layout: readonly { readonly offset: number; readonly stride: number }[];
}

/** For decode index `d` of a track, the presentation index of its frame. */
const presentationOf = new WeakMap<VideoTrack, readonly number[]>();

export function presentationIndices(track: VideoTrack): readonly number[] {
  const known = presentationOf.get(track);
  if (known !== undefined) return known;
  const indices = new Array<number>(track.presentation.length).fill(-1);
  track.presentation.forEach((decode, presentation) => {
    indices[decode] = presentation;
  });
  presentationOf.set(track, indices);
  return indices;
}

/**
 * The planes of a decoded frame of a video, copied as the decoder laid them
 * out (D51.4): the frame must be I420 at the track's coded size. The frame is
 * not closed here.
 */
export async function copyPlanes(
  video: VerifiedVideo,
  frame: VideoFrame,
  at: number,
): Promise<DecodedPlanes> {
  const { track } = video;
  const rect = frame.visibleRect;
  if (rect === null || rect.width !== track.width || rect.height !== track.height) {
    throw undecodable(
      video,
      `frame ${String(at)} is not ${String(track.width)}x${String(track.height)}.`,
    );
  }
  if (frame.format !== 'I420') {
    throw undecodable(video, `frame ${String(at)} is ${String(frame.format)}, not I420.`);
  }
  // The decoded planes, which are FFmpeg's to the bit (H.264 decoding is exact), kept
  // for FFmpeg's own conversion of them (D51.4): never the browser's colour conversion.
  const data = new Uint8Array(frame.allocationSize({ rect }));
  const layout = await frame.copyTo(data, { rect });
  if (layout.length < 3) throw undecodable(video, `frame ${String(at)} has no three planes.`);
  return { data, layout: layout.map(({ offset, stride }) => ({ offset, stride })) };
}

/**
 * Decodes the run of frame `index` (D51.4, D82.4): a new decoder, every
 * sample from the IDR sample before it in decode order up to its own sample,
 * then a flush. The planes of every frame of the run that `wanted` names, the
 * frame `index` always, are copied as the decoder gives them, and every frame
 * is closed at once; while they hold more than `budget` bytes, the frames of
 * the lowest presentation index other than `index` are let go, so a run longer
 * than the budget is decoded again in parts. The planes are of the coded size,
 * before the orientation of D81.
 */
async function decodeRun(
  codecs: Codecs,
  video: VerifiedVideo,
  index: number,
  wanted: (index: number) => boolean,
  budget: number,
): Promise<Map<number, DecodedPlanes>> {
  const { track } = video;
  const target = track.presentation[index];
  if (target === undefined) throw undecodable(video, `there is no frame ${String(index)}.`);
  const presentation = presentationIndices(track);
  const kept = new Map<number, DecodedPlanes>();
  const copies: Promise<void>[] = [];
  let bytes = 0;
  let failure: unknown = null;
  const keep = async (frame: VideoFrame, at: number): Promise<void> => {
    try {
      const { data, layout } = await copyPlanes(video, frame, at);
      kept.set(at, { data, layout });
      bytes += data.length;
      while (bytes > budget) {
        let lowest: number | null = null;
        for (const key of kept.keys()) {
          if (key !== index && (lowest === null || key < lowest)) lowest = key;
        }
        if (lowest === null) break;
        bytes -= kept.get(lowest)?.data.length ?? 0;
        kept.delete(lowest);
      }
    } catch (reason) {
      failure ??=
        reason instanceof PlayerError
          ? reason
          : undecodable(video, `frame ${String(at)} cannot be read: ${messageOf(reason)}`);
    } finally {
      frame.close();
    }
  };
  const decoder = new codecs.VideoDecoder({
    output: (frame) => {
      const at = presentation[frame.timestamp] ?? -1;
      if (at !== index && (at < 0 || !wanted(at))) {
        frame.close();
        return;
      }
      copies.push(keep(frame, at));
    },
    error: (error) => {
      failure = error;
    },
  });
  try {
    const { start, first } = await idrBefore(video, target);
    decoder.configure(configOf(track));
    decoder.decode(new codecs.EncodedVideoChunk({ type: 'key', timestamp: start, data: first }));
    if (start < target) {
      let at = start + 1;
      for await (const data of track.readSamples(start + 1, target)) {
        decoder.decode(new codecs.EncodedVideoChunk({ type: 'delta', timestamp: at, data }));
        at += 1;
      }
    }
    await decoder.flush();
  } catch (reason) {
    failure ??= reason;
  } finally {
    if (decoder.state !== 'closed') decoder.close();
  }
  await Promise.all(copies);
  if (failure !== null || !kept.has(index)) {
    if (failure instanceof PlayerError) throw failure;
    throw undecodable(
      video,
      failure === null ? `the decoder gave no frame ${String(index)}.` : messageOf(failure),
    );
  }
  return kept;
}

/** The conversion job of decoded planes of a video (D51.4, D87.2). */
export function jobOf(video: VerifiedVideo, planes: DecodedPlanes): ConvertJob {
  const { track } = video;
  return {
    width: track.width,
    height: track.height,
    matrix: track.colour.matrix,
    fullRange: track.colour.fullRange,
    orientation: track.orientation,
    data: planes.data,
    layout: planes.layout,
  };
}

/**
 * The luma plane of decoded planes of an alpha asset, for the job of a
 * worker (D99.6): the rows of the Y plane in a buffer of their own, which
 * the job transfers.
 */
export function alphaPlaneOf(video: VerifiedVideo, planes: DecodedPlanes): AlphaPlane {
  const { track } = video;
  const [y] = planes.layout;
  if (y === undefined) throw new RangeError('A frame has no luma plane.');
  return {
    width: track.width,
    height: track.height,
    orientation: track.orientation,
    data: planes.data.slice(y.offset, y.offset + y.stride * track.height),
    stride: y.stride,
  };
}

/** The bytes the run cache of a Player holds at most (D82.4): 256 MiB. */
export const RUN_CACHE_BYTES = 256 * 1024 * 1024;

/** The frames of one decode run, by presentation index, and their size. */
interface Run {
  readonly video: string;
  readonly frames: ReadonlyMap<number, DecodedPlanes>;
  readonly bytes: number;
}

/**
 * The cache of decode runs (D82.4): the planes of the frames of each run, by
 * video and presentation index, within a budget of bytes; the run used least
 * recently is let go first. A frame found here is converted and encoded as a
 * frame decoded afresh; decoding is exact, so its PNG is the same.
 */
export class RunCache {
  readonly budget: number;
  /** The runs, the one used least recently first. */
  private readonly runs = new Map<number, Run>();
  /** The run that holds each frame, by `${video} ${index}`. */
  private readonly frames = new Map<string, number>();
  private next = 0;
  private held = 0;

  constructor(budget: number = RUN_CACHE_BYTES) {
    this.budget = budget;
  }

  /** The bytes of planes held now, never above the budget. */
  get bytes(): number {
    return this.held;
  }

  /** The planes of frame `index` of a video, or `undefined`; its run becomes the most recent. */
  get(video: string, index: number): DecodedPlanes | undefined {
    const id = this.frames.get(`${video} ${String(index)}`);
    const run = id === undefined ? undefined : this.runs.get(id);
    if (id === undefined || run === undefined) return undefined;
    this.runs.delete(id);
    this.runs.set(id, run);
    return run.frames.get(index);
  }

  /**
   * Keeps the frames of a run that no other run holds (decoding is exact, so a
   * frame decoded twice is the same), letting go of the runs used least
   * recently until they fit.
   */
  put(video: string, decoded: ReadonlyMap<number, DecodedPlanes>): void {
    const frames = new Map<number, DecodedPlanes>();
    let bytes = 0;
    for (const [index, planes] of decoded) {
      if (this.frames.has(`${video} ${String(index)}`)) continue;
      frames.set(index, planes);
      bytes += planes.data.length;
    }
    if (frames.size === 0 || bytes > this.budget) return;
    for (const [id, run] of this.runs) {
      if (this.held + bytes <= this.budget) break;
      this.drop(id, run);
    }
    const id = this.next;
    this.next += 1;
    for (const index of frames.keys()) this.frames.set(`${video} ${String(index)}`, id);
    this.runs.set(id, { video, frames, bytes });
    this.held += bytes;
  }

  private drop(id: number, run: Run): void {
    this.runs.delete(id);
    this.held -= run.bytes;
    for (const index of run.frames.keys()) {
      const key = `${run.video} ${String(index)}`;
      if (this.frames.get(key) === id) this.frames.delete(key);
    }
  }
}

/** The source frames of a document's video nodes, one instant at a time (D51.4). */
export interface VideoFrameSource {
  framesAt(composition: ValidatedComposition, timeUs: number): Promise<VideoFrameMessage[]>;
}

/** How many PNG frames of each video are kept, so that a repeated frame is not decoded twice. */
const KEPT_FRAMES = 4;

/**
 * The frames of each video that a composition samples, as ranges of
 * presentation indices: the sampled source range of every node (D49.6), cut
 * to its scene, and of every placement of a video a definition places, cut to
 * what its instances show (D104.3). A run keeps only these frames (D82.4).
 */
function sampledFrames(
  composition: ValidatedComposition,
  videos: ReadonlyMap<string, VerifiedVideo>,
): Map<string, (readonly [number, number])[]> {
  const hashes = new Map(composition.assets.map((asset) => [asset.id, asset.contentHash]));
  const ranges = new Map<string, (readonly [number, number])[]>();
  for (const { node, shown } of placedVideos(composition)) {
    const contentHash = hashes.get(node.assetId) ?? '';
    const video = videos.get(contentHash);
    // The lifetime in the time of its holder, cut to the part its scene shows: the scene's
    // duration for a video of the scene, what every instance around it shows for a placed
    // one (D49.6, D54.3, D104.3); the index is monotonic in time (D101).
    const startUs = Math.max(node.startUs, shown.fromUs);
    const endUs = Math.min(node.startUs + node.durationUs, shown.toUs);
    if (video === undefined || startUs >= endUs) continue;
    const { timestamps, timeBase } = video.track;
    const [a, b] = [startUs, endUs - 1].map((at) =>
      clipFrameIndex(timestamps, timeBase, node, at),
    ) as [number, number];
    const [first, last] = a <= b ? [a, b] : [b, a];
    // The alpha asset of the node is read at the same indices (D99.4).
    const alphaId = alphaAssetOf(node);
    for (const hash of alphaId === null
      ? [contentHash]
      : [contentHash, hashes.get(alphaId) ?? '']) {
      const list = ranges.get(hash) ?? [];
      list.push([first, last]);
      ranges.set(hash, list);
    }
  }
  return ranges;
}

/**
 * The decoders of the host window over the verified videos. It keeps the
 * planes of the frames of each decode run in `runs`, the Player's cache
 * bounded by bytes (D82.4), which outlives a load or an update, and the PNG of
 * the last few frames of each video by index; a frame converted from the
 * cache, or decoded again, gives the same bytes, so neither cache changes a
 * pixel. The frame of a node with alpha is the picture and the luma of the
 * same index of its alpha asset, both from the cache of runs by their own
 * content hash, each turned by its own matrix and merged into straight RGBA
 * by the function the Producer merges with, in a PNG of colour type 6 (D99.4,
 * D99.6). The PNG frames are kept by the node's ID, the path of a video a
 * definition places (D104.3), so placements of one source at other times do
 * not let go of each other's frames; a source shows the same picture and alpha
 * in a node for the life of this source, which a load or an update makes
 * anew, and the planes behind them stay keyed by content hash, so two
 * placements of one source decode it once.
 */
export function createVideoFrameSource(
  view: Window,
  videos: ReadonlyMap<string, VerifiedVideo>,
  runs: RunCache,
): VideoFrameSource {
  /** By the node's ID: its path for a video a definition places (D104.3). */
  const kept = new Map<string, Map<number, Uint8Array>>();
  const sampled = new WeakMap<ValidatedComposition, Map<string, (readonly [number, number])[]>>();
  type Ranges = ReadonlyMap<string, readonly (readonly [number, number])[]>;
  /** The planes of frame `index` of a video: from the cache of runs, or of a new run (D82.4). */
  const planesOf = async (
    codecs: Codecs,
    video: VerifiedVideo,
    index: number,
    ranges: Ranges,
  ): Promise<DecodedPlanes> => {
    let planes = runs.get(video.contentHash, index);
    if (planes === undefined) {
      const own = ranges.get(video.contentHash) ?? [];
      const wanted = (at: number): boolean =>
        own.some(([first, last]) => at >= first && at <= last);
      const run = await decodeRun(codecs, video, index, wanted, runs.budget);
      planes = run.get(index);
      runs.put(video.contentHash, run);
    }
    if (planes === undefined)
      throw undecodable(video, `the decoder gave no frame ${String(index)}.`);
    return planes;
  };
  const pngOf = async (
    codecs: Codecs,
    nodeId: string,
    video: VerifiedVideo,
    alpha: VerifiedVideo | null,
    index: number,
    ranges: Ranges,
  ): Promise<Uint8Array> => {
    const frames = kept.get(nodeId) ?? new Map<number, Uint8Array>();
    kept.set(nodeId, frames);
    const found = frames.get(index);
    if (found !== undefined) return found;
    const planes = await planesOf(codecs, video, index, ranges);
    // After the conversion of colour, as the Producer turns its frames (D81).
    let shown: { width: number; height: number; rgb: Uint8Array };
    try {
      shown = shownRgb(jobOf(video, planes));
    } catch (reason) {
      throw undecodable(video, messageOf(reason));
    }
    let png: Uint8Array;
    if (alpha === null) {
      png = await encodePng(codecs, shown.width, shown.height, shown.rgb);
    } else {
      let rgba: Uint8Array;
      try {
        // The alpha asset names itself in what fails of it (D61.4).
        const matte = await planesOf(codecs, alpha, index, ranges);
        rgba = mergeVideoAlpha(shown.rgb, shownLuma(jobOf(alpha, matte)).luma);
      } catch (reason) {
        const failure =
          reason instanceof PlayerError ? reason : undecodable(alpha, messageOf(reason));
        throw withAsset(failure, { id: alpha.id, contentHash: alpha.contentHash });
      }
      png = await encodePng(codecs, shown.width, shown.height, rgba, 4);
    }
    frames.set(index, png);
    if (frames.size > KEPT_FRAMES) frames.delete(frames.keys().next().value as number);
    return png;
  };
  return {
    async framesAt(composition, timeUs) {
      // Each video at the time of its scene, while its scene is evaluated (D54.3); a placed
      // one at the time of its holder, while every instance around it shows it (D104.3).
      const nodes = placedVideos(composition).flatMap((placed) => {
        const sceneTimeUs = videoSceneTimeUs(placed, timeUs);
        return sceneTimeUs === null ? [] : [{ node: placed.node, sceneTimeUs }];
      });
      if (nodes.length === 0) return [];
      const codecs = codecsOf(view);
      const hashes = new Map(composition.assets.map((asset) => [asset.id, asset.contentHash]));
      const ranges = sampled.get(composition) ?? sampledFrames(composition, videos);
      sampled.set(composition, ranges);
      const frames: VideoFrameMessage[] = [];
      for (const { node, sceneTimeUs } of nodes) {
        const contentHash = hashes.get(node.assetId) ?? '';
        const video = videos.get(contentHash);
        const asset = { id: node.assetId, contentHash };
        if (video === undefined) {
          throw new PlayerError(
            'asset-missing',
            `The video "${node.assetId}" was not resolved.`,
            [],
            asset,
          );
        }
        const alphaId = alphaAssetOf(node);
        const alphaHash = alphaId === null ? '' : (hashes.get(alphaId) ?? '');
        const alpha = alphaId === null ? null : videos.get(alphaHash);
        if (alphaId !== null && alpha === undefined) {
          throw new PlayerError('asset-missing', `The video "${alphaId}" was not resolved.`, [], {
            id: alphaId,
            contentHash: alphaHash,
          });
        }
        // One index, from the picture's timestamps, for the picture and its alpha (D99.4).
        const { timestamps, timeBase } = video.track;
        const index = clipFrameIndex(timestamps, timeBase, node, sceneTimeUs);
        let png: Uint8Array;
        try {
          png = await pngOf(
            codecs,
            node.id,
            video,
            alpha === null || alpha === undefined ? null : { ...alpha, id: alphaId ?? alpha.id },
            index,
            ranges,
          );
        } catch (reason) {
          throw reason instanceof PlayerError ? withAsset(reason, asset) : reason;
        }
        frames.push({ nodeId: node.id, mediaType: 'image/png', bytes: png.slice().buffer });
      }
      return frames;
    },
  };
}
