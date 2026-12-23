/**
 * The render manifest (specification §8, D28.7): what makes "pinned"
 * observable. It holds no wall-clock value, so the manifest of a render is as
 * reproducible as its frames.
 */
import { createHash } from 'node:crypto';

import type { Clear } from '@kadrion/schema';

import type { EnvironmentManifest } from './environment.js';

/**
 * 2 since PR-07: `environment.network` (D28.9) and the export manifest (D29.9);
 * 3 since PR-28a: `video` (D50.5).
 */
export const MANIFEST_VERSION = 3;

/**
 * The version of the manifests of a segmented render (D47.8): segments, audio,
 * export, and still. 3 since PR-25a, 4 since PR-28a (`video`, D50.5), 5 since
 * PR-29 (the sounds of the mix, D52.5), 6 since PR-86 (`capture` of an export and a
 * range job, D88.2), 7 since PR-90 (`clear` of a still, a range job, and an export,
 * D89.2); a render of frames keeps `MANIFEST_VERSION`.
 */
export const EXPORT_MANIFEST_VERSION = 7;

/**
 * The capture of the frames of an export and of a range job (D88.1, D88.2):
 * Chromium's faster PNG compression. Their manifests name it, and a join
 * refuses parts that name another.
 */
export type ManifestCapture = 'fast';

/**
 * What the page of a still, a range job, or an export cleared to (D89.2): the
 * document's clear for a PNG or a WebP still, and `white` for a JPEG still and
 * every video job, which render a copy of the document with a white clear. A
 * join refuses parts that name another.
 */
export type ManifestClear = Clear;

/** `sha256:` and 64 lowercase hex digits of the bytes, the format of D14. */
export function sha256(bytes: Uint8Array | string): string {
  return `sha256:${createHash('sha256').update(bytes).digest('hex')}`;
}

/**
 * JSON with object keys sorted by UTF-16 code units, arrays in order, and no
 * whitespace; numbers and strings as `JSON.stringify` writes them. A validated
 * document holds only JSON values (D16), so this is total over it.
 */
export function canonicalJson(value: unknown): string {
  return canonicalJsonWith(value, () => undefined);
}

/**
 * `canonicalJson` that takes the text of an object from `textOf` where it gives
 * one (D92.7): the canonical JSON of that object, written before, so the result
 * is the same text.
 */
export function canonicalJsonWith(
  value: unknown,
  textOf: (value: object) => string | undefined,
): string {
  if (Array.isArray(value)) {
    return `[${value.map((item) => canonicalJsonWith(item, textOf)).join(',')}]`;
  }
  if (typeof value === 'object' && value !== null) {
    const known = textOf(value);
    if (known !== undefined) return known;
    const record = value as Readonly<Record<string, unknown>>;
    const entries = Object.keys(record)
      .sort()
      .map((key) => `${JSON.stringify(key)}:${canonicalJsonWith(record[key], textOf)}`);
    return `{${entries.join(',')}}`;
  }
  // `undefined` for a function, a symbol, or `undefined`, which no JSON document holds.
  const text = JSON.stringify(value) as string | undefined;
  if (text === undefined) throw new TypeError('A document holds JSON values only.');
  return text;
}

export interface ManifestAsset {
  readonly id: string;
  readonly type: string;
  readonly mediaType: string;
  readonly contentHash: string;
  /** The family a font is registered under (D22.6, D27.1). */
  readonly family?: string;
}

export interface ManifestFrame {
  readonly index: number;
  readonly timeUs: number;
  /** SHA-256 of the PNG bytes of the frame. */
  readonly sha256: string;
}

export interface RenderManifest {
  readonly manifestVersion: number;
  readonly compositionHash: string;
  readonly schemaVersion: string;
  readonly runtime: {
    readonly contentHash: string;
    readonly bundler: string;
    readonly compiler: string;
  };
  readonly chromium: {
    readonly playwrightCore: string;
    readonly revision: string;
    readonly expectedVersion: string;
    readonly reportedVersion: string;
    readonly channel: string;
    readonly args: readonly string[];
  };
  readonly environment: EnvironmentManifest;
  readonly assets: readonly ManifestAsset[];
  readonly preset: {
    readonly name: 'frames-png';
    readonly width: number;
    readonly height: number;
    readonly fps: number;
    readonly deviceScaleFactor: number;
  };
  readonly durationUs: number;
  /** Frames of the composition, not of this render (D13.2). */
  readonly frameCount: number;
  readonly frames: readonly ManifestFrame[];
  /**
   * What Custom HTML frames tried to load: blocked by the page policy and aborted
   * by the Producer, recorded without failing the render (D28.1).
   */
  readonly blockedRequests: readonly string[];
  /** How the frames of video nodes were decoded, or `null` without video nodes (D50.5). */
  readonly video: ManifestVideo | null;
  /** A render of frames runs no FFmpeg encoder; an export records it (D29.9). */
  readonly ffmpeg: null;
}

/** One video asset a node samples, as its picture or as its alpha (D99.5), with the media facts the run read from it (D49.6, D50.5). */
export interface ManifestVideoSource {
  readonly assetId: string;
  readonly contentHash: string;
  /** The size of the picture as it is shown, after the rotation of its container (D81). */
  readonly width: number;
  readonly height: number;
  readonly frames: number;
  /** `num/den` seconds per tick. */
  readonly timeBase: string;
  readonly sourceDurationUs: number;
}

/**
 * How the frames of the video nodes were made (D50.5): the pinned FFmpeg that
 * decoded them, its arguments with the path written as `<input>`, and every
 * source. `null` for a composition without video nodes.
 */
export interface ManifestVideo {
  readonly decoder: ManifestFfmpegBuild;
  readonly decodeArgs: readonly string[];
  /**
   * The arguments of a decode that starts at an IDR picture, with `<input>`
   * and `<start>`, present only when the job went back by a seek (D82.5); a
   * job that never did writes the bytes it wrote before.
   */
  readonly seekArgs?: readonly string[];
  /**
   * The arguments of the decode of the alpha of a node, its luma plane as it
   * was decoded, with `<input>`, present only for a document with a node with
   * alpha (D99.5); a document without one writes the bytes it wrote before.
   */
  readonly alphaDecodeArgs?: readonly string[];
  /**
   * The arguments of a decode of an alpha that starts at an IDR picture, with
   * `<input>` and `<start>`, present only when an alpha decoder of the job
   * started by a seek (D82.5, D99.5).
   */
  readonly alphaSeekArgs?: readonly string[];
  readonly sources: readonly ManifestVideoSource[];
}

/** The pinned FFmpeg a run verified (D29.1). */
export interface ManifestFfmpegBuild {
  readonly release: string;
  readonly asset: string;
  readonly url: string;
  readonly archiveSha256: string;
  readonly ffmpegSha256: string;
  readonly ffprobeSha256: string;
  readonly version: string;
  readonly configuration: string;
  readonly encoders: readonly string[];
}

/**
 * The pinned FFmpeg of an export and what each of its processes was asked to do
 * (D29.4, D47): the arguments of a segment, of the audio pass (`null` without
 * audio), and of the join, each with its paths written as placeholders.
 */
export interface ManifestFfmpeg extends ManifestFfmpegBuild {
  readonly segmentArgs: readonly string[];
  readonly audioArgs: readonly string[] | null;
  readonly joinArgs: readonly string[];
}

/** A fade of a sound, in samples from the first sample the output hears of it (D52.5). */
export interface ManifestFade {
  readonly startSample: number;
  readonly sampleCount: number;
}

/** One sound of the mix (D52.5): what is heard, where, from which sample of which source. */
export interface ManifestSound {
  /** `clip` for an audio clip, `video` for the sound of a video node. */
  readonly kind: 'clip' | 'video';
  /**
   * The clip's or the video node's ID; inside an instance its path (D76.3), so a
   * video a definition places is named in the same field (D104.3).
   */
  readonly id: string;
  readonly assetId: string;
  readonly assetHash: string;
  readonly volume: number;
  /** The output sample where it starts, and how many output samples hear it. */
  readonly startSample: number;
  readonly sampleCount: number;
  /** The sample of its source, at `sampleRate`, heard at `startSample`. */
  readonly sourceStartSample: number;
  readonly fadeIn: ManifestFade | null;
  readonly fadeOut: ManifestFade | null;
  /**
   * A sound at another speed or reversed (D82.6): its speed, its direction, and
   * the SHA-256 of the samples `stretchSound` computed, interleaved 32-bit
   * little-endian floats. Absent at speed 1 forwards, so the manifest of a
   * render without a mapped sound keeps its bytes and its version.
   */
  readonly stretch?: ManifestStretch;
  /**
   * A sound with a volume curve (D85.5): its keyframes placed on the grid from
   * its first sample, those that shape the samples heard (D85.4). Absent
   * without a curve, so the manifest of a render without one keeps its bytes
   * and its version.
   */
  readonly volumeKeys?: readonly ManifestVolumeKey[];
  /**
   * The SHA-256 of the envelope the curve multiplied the sound by, interleaved
   * 32-bit little-endian float stereo of its samples heard; with `volumeKeys`.
   */
  readonly envelopeSha256?: string;
}

/** A keyframe of a volume curve on the grid of the mix (D85.4). */
export interface ManifestVolumeKey {
  readonly sample: number;
  readonly value: number;
  readonly easing: { readonly kind: 'linear' } | { readonly kind: 'hold' };
}

/** What the manifest records of a mapped sound (D82.6). */
export interface ManifestStretch {
  readonly speed: { readonly num: number; readonly den: number };
  readonly reverse: boolean;
  readonly sha256: string;
}

/** The audio mix of D52.5, in samples at 48 kHz, and the intermediate it was encoded from (D47.4). */
export interface ManifestAudio {
  readonly sampleRate: number;
  readonly totalSamples: number;
  /** Every sound of the mix, in the order of the audio plan. */
  readonly sounds: readonly ManifestSound[];
  /** The samples of the range, from the composition's first: what the output holds. */
  readonly rangeStartSample: number;
  readonly rangeSampleCount: number;
  readonly channelLayout: string;
  readonly codec: string;
  readonly bitrate: string;
  /** The lossless intermediate of the audio pass: its codec, container, and SHA-256. */
  readonly intermediate: {
    readonly codec: string;
    readonly format: string;
    readonly sha256: string;
  };
}

/** A range of the grid, in microseconds and frames (D47.2). */
export interface ManifestRange {
  readonly fromUs: number;
  readonly toUs: number;
  readonly firstFrame: number;
  readonly frameCount: number;
}

/**
 * The grid a render's segments lie on, when it is not the composition's grid of
 * D47.1 (D80.2): its span, whose first frame starts segment 0 and whose end
 * ends the last segment, and the shortest last segment, under which the last
 * one is merged into the one before it. Absent, the grid is D47.1's. A grid of
 * spans is always named, with its spans (D92.2).
 */
export interface ManifestGrid extends ManifestRange {
  readonly minSegmentFrames: number;
  /**
   * The spans of a grid of spans, in order, the first at the grid's first
   * frame (D92.2). Absent without spans, so a manifest of D80 keeps its bytes.
   */
  readonly spans?: readonly ManifestSpan[];
}

/** A span of a grid of spans (D92.2): its start time, a frame time, and that frame. */
export interface ManifestSpan {
  readonly fromUs: number;
  readonly firstFrame: number;
}

/** One encoded segment (D47.3): its frames and the SHA-256 of its file. */
export interface ManifestSegment {
  readonly index: number;
  /** The span it lies in, on a grid of spans only (D92.2). */
  readonly span?: number;
  readonly firstFrame: number;
  readonly frameCount: number;
  /**
   * The key of the segment (D92.1), on a grid of spans only (D92.2): what
   * decides the bytes of its file, by which the join places a segment of
   * another document (D92.3).
   */
  readonly key?: string;
  /** The file's name, relative to the manifest's directory. */
  readonly file: string;
  readonly sha256: string;
}

/** The MP4 preset of D29.5, as an export and its segments record it. */
export interface ManifestMp4Preset {
  readonly name: 'mp4-1080p' | 'mp4-720p';
  readonly width: number;
  readonly height: number;
  readonly sourceWidth: number;
  readonly sourceHeight: number;
  readonly fps: number;
  readonly deviceScaleFactor: number;
  readonly videoGraph: string;
}

/** The one block that names the render environment (D29.9). */
export interface RenderIdentity {
  /** The digest of the declared pinned image (D26.2), or `null` when the run is not pinned. */
  readonly playwrightImageDigest: string | null;
  readonly playwrightVersion: string;
  readonly chromiumRevision: string;
  readonly ffmpegSha256: string;
  readonly ffprobeSha256: string;
  readonly ffmpegVersion: string;
  readonly ffmpegBuildConfiguration: string;
}

/** The identity of FFmpeg alone, for a pass that runs no browser (D47.4). */
export type FfmpegIdentityBlock = Pick<
  RenderIdentity,
  'ffmpegSha256' | 'ffprobeSha256' | 'ffmpegVersion' | 'ffmpegBuildConfiguration'
>;

/**
 * The manifest of a range of segments (D47.3, D47.8): the render manifest with
 * the preset, the segment length, the range, one entry per segment file, the
 * frames FFmpeg read, and the FFmpeg that encoded them.
 */
export interface SegmentsManifest extends Omit<RenderManifest, 'preset' | 'ffmpeg'> {
  readonly kind: 'segments';
  /** How the frames were captured (D88.2); their hashes are those of that capture. */
  readonly capture: ManifestCapture;
  /** What the page cleared to (D89.2): `white`, since a video has no alpha. */
  readonly clear: ManifestClear;
  readonly preset: ManifestMp4Preset;
  readonly segmentFrames: number;
  /** Only for a grid other than D47.1's (D80.2). */
  readonly grid?: ManifestGrid;
  readonly range: ManifestRange;
  readonly segments: readonly ManifestSegment[];
  readonly ffmpeg: ManifestFfmpegBuild & { readonly segmentArgs: readonly string[] };
  readonly identity: RenderIdentity;
}

/** The audio of a range, or `null` for a composition without an audio clip (D47.4). */
export interface ManifestAudioPass {
  readonly sampleRate: number;
  readonly totalSamples: number;
  readonly sounds: readonly ManifestSound[];
  readonly rangeStartSample: number;
  readonly rangeSampleCount: number;
  readonly channelLayout: string;
  readonly codec: string;
  readonly format: string;
  /** The intermediate's name, relative to the manifest's directory. */
  readonly file: string;
  readonly sha256: string;
}

/** The manifest of the audio pass (D47.4, D47.8). It needs no browser, so it names none. */
export interface AudioManifest {
  readonly manifestVersion: number;
  readonly kind: 'audio';
  readonly compositionHash: string;
  readonly schemaVersion: string;
  readonly durationUs: number;
  readonly frameCount: number;
  readonly fps: number;
  readonly range: ManifestRange;
  readonly audio: ManifestAudioPass | null;
  readonly ffmpeg: ManifestFfmpegBuild & { readonly audioArgs: readonly string[] | null };
  readonly identity: FfmpegIdentityBlock;
}

/**
 * The manifest of an MP4 (D29.9, D47.8): the render manifest with FFmpeg,
 * audio, identity, the range it holds, and the segments it was joined from. A
 * one-pass export and a join of the same segments write the same manifest.
 */
export interface ExportManifest extends Omit<RenderManifest, 'preset' | 'ffmpeg'> {
  readonly kind: 'export';
  /** How the frames were captured (D88.2); their hashes are those of that capture. */
  readonly capture: ManifestCapture;
  /** What the page cleared to (D89.2): `white`, since a video has no alpha. */
  readonly clear: ManifestClear;
  readonly preset: ManifestMp4Preset;
  readonly segmentFrames: number;
  /** Only for a grid other than D47.1's (D80.2). */
  readonly grid?: ManifestGrid;
  readonly range: ManifestRange;
  readonly segments: readonly Omit<ManifestSegment, 'file'>[];
  readonly ffmpeg: ManifestFfmpeg;
  readonly audio: ManifestAudio | null;
  readonly identity: RenderIdentity;
}

/** The manifest of a still frame (D47.7): the render manifest of its one frame, and the output. */
export interface StillManifest extends Omit<RenderManifest, 'preset' | 'ffmpeg'> {
  readonly kind: 'still';
  /**
   * What the page cleared to (D89.2): the document's clear for PNG and WebP,
   * which keep a transparent clear as alpha, and `white` for JPEG. The
   * `compositionHash` is the document's as given, whatever the page cleared to.
   */
  readonly clear: ManifestClear;
  readonly preset: {
    readonly name: 'still-png' | 'still-jpeg' | 'still-webp';
    readonly width: number;
    readonly height: number;
    readonly fps: number;
    readonly deviceScaleFactor: number;
  };
  readonly output: { readonly mediaType: string; readonly sha256: string };
  /** `null` for PNG, which is the captured bytes; else the FFmpeg that encoded them. */
  readonly ffmpeg: (ManifestFfmpegBuild & { readonly args: readonly string[] }) | null;
}
