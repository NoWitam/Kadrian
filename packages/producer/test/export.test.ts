/**
 * The MP4 export of D29 and D47 without a browser or FFmpeg: the pure parts of
 * `encode.ts` and `segments.ts`, the verification of `ffmpeg.ts` on a fake
 * host, and the export, its jobs, the join, and stills on a fake frame loop
 * and a fake FFmpeg with a fake disk. Expected arguments and sample counts are
 * written out by hand from D29 and D47, not derived from the implementation.
 */
import { createHash } from 'node:crypto';
import { appendFileSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import { Writable } from 'node:stream';

import { audioPlan } from '@kadrion/runtime';
import { volumeEnvelope } from '@kadrion/runtime/volume';
import {
  generateReferenceAssets,
  placedHtmlComposition,
  referenceComposition,
  scenesComposition,
  templateComposition,
} from '@kadrion/test-fixtures';
import { frameToTimeUs, validateComposition, type ValidatedComposition } from '@kadrion/schema';
import type { Browser } from 'playwright-core';
import { describe, expect, it } from 'vitest';

import {
  audioLayout,
  checkVideoCanvas,
  TIME_SCALE_PER_FRAME,
  FRAMES_IN_FLIGHT,
  FrameSink,
  MAX_VIDEO_SIDE,
  presetSize,
  receiptHashes,
  samplesAt,
  videoGraph,
  type StartTimer,
} from '../src/encode.js';
import { documentsProblem, type FrameDocument } from '../src/capture.js';
import { CHROMIUM_VERSION } from '../src/environment.js';
import {
  exportWith,
  joinPlan,
  joinSegmentsWith,
  keyedJoinPlan,
  renderAudioWith,
  renderSegmentsWith,
  type AudioRequest,
  type ExportDependencies,
  type ExportLoop,
  type ExportRequest,
  type JoinPart,
  type JoinRequest,
  type KeyedTarget,
  type SegmentsRequest,
} from '../src/export.js';
import {
  FFMPEG_CONFIGURATION,
  FFMPEG_SHA256,
  FFPROBE_SHA256,
  REQUIRED_ENCODERS,
  verifyFfmpeg,
  type AudioProbe,
  type EncoderProcess,
  type FfmpegHost,
  type FfmpegTools,
} from '../src/ffmpeg.js';
import {
  canonicalJson,
  sha256,
  type AudioManifest,
  type ExportManifest,
  type ManifestVideo,
  type RenderManifest,
  type SegmentsManifest,
} from '../src/manifest.js';
import { ProducerError } from '../src/errors.js';
import { estimatePlan } from '../src/estimate.js';
import type { ProgressEvent } from '../src/job.js';
import { customHtmlNodes, type FrameSequence } from '../src/render.js';
import { loadRuntimeBuild } from '../src/runtime.js';
import { measuredFontMetrics, segmentKeys, type SegmentKey } from '../src/segment-keys.js';
import {
  audioPassArgs,
  audioPassGraph,
  audioRangeOf,
  checkedMinSegmentFrames,
  checkedSegmentFrames,
  checkedStillFormat,
  concatList,
  DEFAULT_SEGMENT_FRAMES,
  frameRange,
  gridRange,
  gridSegments,
  isCompositionGrid,
  joinArgs,
  MAX_SEGMENT_FRAMES,
  rangeSegmentsOf,
  segmentArgs,
  segmentFileName,
  segmentGrid,
  segmentsOf,
  stillArgs,
} from '../src/segments.js';
import { renderStillWith, type StillDependencies, type StillRequest } from '../src/still.js';

function validated(input: unknown): ValidatedComposition {
  const result = validateComposition(input);
  if (!result.ok) throw new Error(JSON.stringify(result.errors));
  return result.composition;
}

function variant(edit: (draft: Record<string, unknown>) => void): unknown {
  const draft = structuredClone(referenceComposition) as Record<string, unknown>;
  edit(draft);
  return draft;
}

const reference = validated(referenceComposition);

/** The bound of a side of the canvas in schema 0.29 (D89.1). */
const MAX_CANVAS = 4224;

/** The reference composition on a canvas of `width` × `height`. */
function largeCanvas(width: number, height: number): unknown {
  return variant((draft) => Object.assign(draft, { width, height }));
}

/** The reference composition with an empty definition of `width` × `height`, placed nowhere. */
function withDefinition(
  width: number,
  height: number,
  base: unknown = referenceComposition,
): unknown {
  const draft = structuredClone(base) as Record<string, unknown>;
  draft.definitions = [
    {
      id: 'definition-large',
      sourceHash: '',
      width,
      height,
      durationUs: 1_000_000,
      nodes: [],
      clips: [],
      transitions: [],
      template: { inputs: [], bindings: [], conditions: [], repeats: [] },
    },
  ];
  return draft;
}

const hex = (bytes: Uint8Array): string => createHash('sha256').update(bytes).digest('hex');

describe('presets (D29.5)', () => {
  it('keeps 1080x1920 for 1080p and scales to 720x1280 for 720p', () => {
    expect(presetSize(reference, '1080p')).toEqual({ name: '1080p', width: 1080, height: 1920 });
    expect(presetSize(reference, '720p')).toEqual({ name: '720p', width: 720, height: 1280 });
  });

  it.each([
    ['an unknown name', reference, '480p'],
    ['a name from the prototype', reference, 'toString'],
    [
      'upscaling',
      validated(variant((d) => Object.assign(d, { width: 720, height: 1280 }))),
      '1080p',
    ],
    [
      'a fractional height',
      validated(variant((d) => Object.assign(d, { width: 1000, height: 1920 }))),
      '720p',
    ],
    [
      'an odd height',
      validated(variant((d) => Object.assign(d, { width: 1080, height: 1917 }))),
      '1080p',
    ],
  ])('refuses %s with preset-unsupported', (_, composition, name) => {
    expect(() => presetSize(composition, name)).toThrow(
      expect.objectContaining({ code: 'preset-unsupported' }),
    );
  });

  it('writes the video graphs of D29.5', () => {
    expect(videoGraph(presetSize(reference, '1080p'))).toBe(
      '[0:v]scale=1080:1920:flags=lanczos:out_color_matrix=bt709:out_range=tv,setsar=1,format=yuv420p[v]',
    );
    expect(videoGraph(presetSize(reference, '720p'))).toBe(
      '[0:v]scale=720:1280:flags=lanczos:out_color_matrix=bt709:out_range=tv,setsar=1,format=yuv420p[v]',
    );
  });
});

describe('samples at 48 kHz (D29.6)', () => {
  it.each([
    [0, 0],
    [10, 0], // 0.48
    [11, 1], // 0.528
    [20_822, 999], // 999.456
    [20_823, 1000], // 999.504
    [20_833, 1000], // 999.984
    [2_500_000, 120_000],
    [10_000_000, 480_000],
    [3_600_000_000, 172_800_000],
    // Beyond 2^52 µs a floating-point product rounds; the integer rule does not.
    [4_503_599_627_370_510, 216_172_782_113_784],
  ])('maps %i µs to sample %i', (timeUs, sample) => {
    expect(samplesAt(timeUs)).toBe(sample);
  });

  it('refuses a time that is not a non-negative safe integer', () => {
    for (const bad of [-1, 0.5, Number.MAX_SAFE_INTEGER + 1, Number.NaN]) {
      expect(() => samplesAt(bad)).toThrow(RangeError);
    }
  });

  it('places the reference clip over the whole composition', () => {
    const layout = audioLayout(audioPlan(reference));
    expect(layout.totalSamples).toBe(480_000);
    expect(layout.sounds.map(({ entry, ...placed }) => ({ id: entry.id, ...placed }))).toEqual([
      {
        id: 'clip-audio',
        startSample: 0,
        sampleCount: 480_000,
        sourceStartSample: 0,
        fadeIn: null,
        fadeOut: null,
      },
    ]);
  });

  it('places a later clip and hears it only up to the end of the composition', () => {
    const late = validated(
      variant((draft) => {
        const [clip] = draft.clips as Record<string, unknown>[];
        Object.assign(clip ?? {}, { startUs: 2_500_011, durationUs: 10_000_000 });
      }),
    );
    const layout = audioLayout(audioPlan(late));
    expect(layout.sounds[0]).toMatchObject({
      startSample: 120_001, // 120 000.528
      sampleCount: 359_999, // 480 000 − 120 001
      sourceStartSample: 0,
    });
    expect(audioPassGraph(layout, { startSample: 0, sampleCount: 480_000 })).toBe(
      '[0:a:0]aresample=48000,aformat=sample_fmts=fltp:sample_rates=48000:channel_layouts=stereo,atrim=start_sample=0:end_sample=359999,asetpts=N/SR/TB,adelay=delays=120001S:all=1,apad=whole_len=480000,atrim=end_sample=480000[s0];[s0]atrim=start_sample=0:end_sample=480000,asetpts=N/SR/TB[a]',
    );
  });

  it('places a source start, a volume, and both fades on the sample grid (D52.5)', () => {
    const faded = validated(
      variant((draft) => {
        const [clip] = draft.clips as Record<string, unknown>[];
        Object.assign(clip ?? {}, {
          startUs: 1_000_000,
          durationUs: 2_000_000,
          sourceStartUs: 500_000,
          volume: 0.5,
          fadeInUs: 250_000,
          fadeOutUs: 1_000_000,
        });
      }),
    );
    const layout = audioLayout(audioPlan(faded));
    expect(layout.sounds[0]).toMatchObject({
      startSample: 48_000,
      sampleCount: 96_000,
      sourceStartSample: 24_000,
      fadeIn: { startSample: 0, sampleCount: 12_000 },
      // From 2 s, the sample 96 000, to 3 s, the sample 144 000, counted from 48 000.
      fadeOut: { startSample: 48_000, sampleCount: 48_000 },
    });
    expect(audioPassGraph(layout, { startSample: 0, sampleCount: 480_000 })).toBe(
      '[0:a:0]aresample=48000,aformat=sample_fmts=fltp:sample_rates=48000:channel_layouts=stereo,atrim=start_sample=24000:end_sample=120000,asetpts=N/SR/TB,volume=volume=0.5:precision=float,afade=t=in:ss=0:ns=12000:curve=tri,afade=t=out:ss=48000:ns=48000:curve=tri,adelay=delays=48000S:all=1,apad=whole_len=480000,atrim=end_sample=480000[s0];[s0]atrim=start_sample=0:end_sample=480000,asetpts=N/SR/TB[a]',
    );
  });

  it('leaves out a fade-out that begins after the last sample heard, and a fade of no sample', () => {
    const cut = validated(
      variant((draft) => {
        const [clip] = draft.clips as Record<string, unknown>[];
        Object.assign(clip ?? {}, {
          startUs: 9_000_000,
          durationUs: 5_000_000,
          fadeInUs: 10,
          fadeOutUs: 2_000_000,
        });
      }),
    );
    expect(audioLayout(audioPlan(cut)).sounds[0]).toMatchObject({
      startSample: 432_000,
      sampleCount: 48_000,
      fadeIn: null,
      fadeOut: null,
    });
  });

  it('places a lifetime that reaches 2^53 − 1 without leaving the safe integers (the debt of D29.6)', () => {
    const long = validated(
      variant((draft) => {
        const [clip] = draft.clips as Record<string, unknown>[];
        Object.assign(clip ?? {}, {
          durationUs: Number.MAX_SAFE_INTEGER,
          fadeOutUs: Number.MAX_SAFE_INTEGER - 1,
        });
      }),
    );
    expect(audioLayout(audioPlan(long)).sounds[0]).toMatchObject({
      startSample: 0,
      sampleCount: 480_000,
      // ⌊(2^53 − 1) × 48 000 / 10^6 + ½⌋, from the sample of 1 µs, which is 0.
      fadeOut: { startSample: 0, sampleCount: 432_345_564_227_568 },
    });
  });

  it('mixes several sounds by summing them in the order of the plan', () => {
    const two = validated(
      variant((draft) => {
        (draft.clips as unknown[]).push({
          id: 'clip-second',
          type: 'audio',
          assetId: 'asset-audio',
          startUs: 5_000_000,
          durationUs: 1_000_000,
          sourceStartUs: 0,
          sourceStartRemainder: 0,
          speed: { num: 1, den: 1 },
          reverse: false,
          volume: 0.125,
          fadeInUs: 0,
          fadeOutUs: 0,
          animations: [],
        });
      }),
    );
    const graph = audioPassGraph(audioLayout(audioPlan(two)), {
      startSample: 96_000,
      sampleCount: 96_000,
    });
    expect(graph.split(';')).toEqual([
      '[0:a:0]aresample=48000,aformat=sample_fmts=fltp:sample_rates=48000:channel_layouts=stereo,atrim=start_sample=0:end_sample=480000,asetpts=N/SR/TB,adelay=delays=0S:all=1,apad=whole_len=480000,atrim=end_sample=480000[s0]',
      '[1:a:0]aresample=48000,aformat=sample_fmts=fltp:sample_rates=48000:channel_layouts=stereo,atrim=start_sample=0:end_sample=48000,asetpts=N/SR/TB,volume=volume=0.125:precision=float,adelay=delays=240000S:all=1,apad=whole_len=480000,atrim=end_sample=480000[s1]',
      '[s0][s1]amix=inputs=2:duration=first:dropout_transition=0:normalize=0,atrim=start_sample=96000:end_sample=192000,asetpts=N/SR/TB[a]',
    ]);
  });

  it('places nothing without a sound: no clip, or only silent ones', () => {
    expect(
      audioLayout(audioPlan(validated(variant((draft) => (draft.clips = []))))).sounds,
    ).toEqual([]);
    const silent = validated(
      variant((draft) => {
        const [clip] = draft.clips as Record<string, unknown>[];
        Object.assign(clip ?? {}, { volume: 0 });
      }),
    );
    expect(audioLayout(audioPlan(silent)).sounds).toEqual([]);
  });
});

describe('the arguments of a segment (D29.4, D47.3)', () => {
  const graph1080 =
    '[0:v]scale=1080:1920:flags=lanczos:out_color_matrix=bt709:out_range=tv,setsar=1,format=yuv420p[v]';

  it('are the encoder of D29.4 without audio and +faststart, with the output as the only file', () => {
    expect(segmentArgs({ fps: 30, videoGraph: graph1080, output: '/out/s.mp4' })).toEqual([
      ...['-hide_banner', '-nostdin', '-loglevel', 'error', '-threads', '1'],
      ...['-f', 'image2pipe', '-c:v', 'png', '-framerate', '30', '-i', 'pipe:0'],
      ...['-filter_complex_threads', '1', '-filter_complex', graph1080],
      ...['-map', '[v]', '-fps_mode', 'passthrough'],
      ...['-c:v', 'libx264', '-preset', 'medium', '-crf', '18'],
      ...['-profile:v', 'high', '-level:v', '4.0', '-pix_fmt', 'yuv420p', '-threads', '1'],
      ...['-color_primaries', 'bt709', '-color_trc', 'bt709', '-colorspace', 'bt709'],
      ...['-color_range', 'tv', '-video_track_timescale', '15360'],
      ...['-map_metadata', '-1', '-map_chapters', '-1', '-fflags', '+bitexact'],
      ...['-flags:v', '+bitexact', '-f', 'mp4', '-y', '/out/s.mp4'],
      ...['-map', '0:v', '-c:v', 'copy', '-f', 'framehash', '-hash', 'sha256', 'pipe:1'],
    ]);
  });
});

describe('the audio pass (D47.4)', () => {
  it('mixes the whole composition as D52.5 does, then cuts the range and starts it at 0', () => {
    const layout = audioLayout(audioPlan(reference));
    const range = audioRangeOf(
      frameRange(reference, { fromUs: 2_000_000, toUs: 4_000_000 }, 60),
      samplesAt,
    );
    expect(range).toEqual({ startSample: 96_000, sampleCount: 96_000 });
    const graph = audioPassGraph(layout, range);
    expect(graph).toBe(
      '[0:a:0]aresample=48000,aformat=sample_fmts=fltp:sample_rates=48000:channel_layouts=stereo,atrim=start_sample=0:end_sample=480000,asetpts=N/SR/TB,adelay=delays=0S:all=1,apad=whole_len=480000,atrim=end_sample=480000[s0];[s0]atrim=start_sample=96000:end_sample=192000,asetpts=N/SR/TB[a]',
    );
    expect(audioPassArgs({ graph, inputs: ['/tmp/x/sound-0'], output: '/out/a.wav' })).toEqual([
      ...['-hide_banner', '-nostdin', '-loglevel', 'error', '-threads', '1'],
      ...['-i', 'file:/tmp/x/sound-0'],
      ...['-filter_complex_threads', '1', '-filter_complex', graph, '-map', '[a]'],
      ...['-c:a', 'pcm_f32le', '-ar', '48000', '-ac', '2'],
      ...['-map_metadata', '-1', '-map_chapters', '-1', '-fflags', '+bitexact'],
      ...['-flags:a', '+bitexact', '-f', 'wav', '-y', '/out/a.wav'],
    ]);
  });
});

describe('the join (D47.5)', () => {
  it('reads the list on a pipe, copies the video, encodes the audio once, and writes +faststart', () => {
    expect(joinArgs({ fps: 30, audio: '/parts/audio.wav', output: '/out/v.mp4' })).toEqual([
      ...['-hide_banner', '-nostdin', '-loglevel', 'error', '-threads', '1'],
      ...['-f', 'concat', '-safe', '0', '-protocol_whitelist', 'file,pipe', '-i', 'pipe:0'],
      ...['-f', 'wav', '-i', 'file:/parts/audio.wav', '-map', '0:v', '-map', '1:a'],
      ...['-c:v', 'copy', '-c:a', 'aac', '-b:a', '128k', '-ar', '48000', '-ac', '2'],
      ...['-video_track_timescale', '15360'],
      ...['-map_metadata', '-1', '-map_chapters', '-1', '-fflags', '+bitexact'],
      ...['-flags:v', '+bitexact', '-flags:a', '+bitexact'],
      ...['-movflags', '+faststart', '-f', 'mp4', '-y', '/out/v.mp4'],
    ]);
  });

  it('leaves out the audio without a clip', () => {
    const args = joinArgs({ fps: 30, audio: null, output: 'v.mp4' });
    expect(args).not.toContain('1:a');
    expect(args).not.toContain('aac');
    expect(args).not.toContain('-flags:a');
  });

  it('lists absolute file URLs in order, quoted, and refuses a relative path or a line break', () => {
    expect(concatList(['/a/segment-000000.mp4', "/b/it's.mp4"])).toBe(
      "ffconcat version 1.0\nfile 'file:/a/segment-000000.mp4'\nfile 'file:/b/it'\\''s.mp4'\n",
    );
    for (const bad of ['segment-000000.mp4', '/a/b\nfile x', '/a\rb']) {
      expect(() => concatList([bad])).toThrow(expect.objectContaining({ code: 'join-invalid' }));
    }
  });
});

describe('the arguments of a still (D47.7)', () => {
  it('encode JPEG in BT.601 full range 4:4:4 at q 2, and WebP lossy at quality 90', () => {
    const size = { width: 1080, height: 1920 };
    const jpeg = stillArgs('jpeg', size);
    expect(jpeg).toEqual(
      expect.arrayContaining([
        '[0:v]scale=1080:1920:flags=lanczos:out_color_matrix=bt601:out_range=pc,format=yuv444p[v]',
        'mjpeg',
        '-q:v',
        '2',
      ]),
    );
    expect(jpeg.slice(-3)).toEqual(['-f', 'mjpeg', 'pipe:1']);
    const webp = stillArgs('webp', size);
    expect(webp).toEqual(expect.arrayContaining(['libwebp', '-quality', '90', '-lossless', '0']));
    expect(webp.slice(-3)).toEqual(['-f', 'webp', 'pipe:1']);
    for (const args of [jpeg, webp]) {
      expect(args.slice(0, 10)).toEqual([
        ...['-hide_banner', '-nostdin', '-loglevel', 'error', '-threads', '1'],
        ...['-f', 'png_pipe', '-i', 'pipe:0'],
      ]);
      expect(args).toContain('+bitexact');
    }
  });

  it('accepts png, jpeg, and webp only', () => {
    expect(['png', 'jpeg', 'webp'].map(checkedStillFormat)).toEqual(['png', 'jpeg', 'webp']);
    for (const bad of ['jpg', 'PNG', 'gif', '']) {
      expect(() => checkedStillFormat(bad)).toThrow(
        expect.objectContaining({ code: 'still-format-unsupported' }),
      );
    }
  });
});

describe('the segment grid (D47.1, D47.2)', () => {
  it('cuts 300 frames into segments of 60, and leaves a shorter last one', () => {
    expect(segmentsOf(reference, 60)).toEqual(
      [0, 1, 2, 3, 4].map((index) => ({
        index,
        firstFrame: index * 60,
        frameCount: 60,
      })),
    );
    expect(segmentsOf(reference, 128).map(({ frameCount }) => frameCount)).toEqual([128, 128, 44]);
    expect(segmentsOf(reference, 300)).toEqual([{ index: 0, firstFrame: 0, frameCount: 300 }]);
    expect(segmentsOf(reference, 1_000)).toEqual([{ index: 0, firstFrame: 0, frameCount: 300 }]);
    expect(DEFAULT_SEGMENT_FRAMES).toBe(60);
  });

  it('accepts a whole number of frames from 1 to MAX_SEGMENT_FRAMES', () => {
    expect(checkedSegmentFrames(undefined)).toBe(60);
    expect(checkedSegmentFrames(1)).toBe(1);
    for (const bad of [0, -60, 1.5, Number.NaN, MAX_SEGMENT_FRAMES + 1]) {
      expect(() => checkedSegmentFrames(bad)).toThrow(
        expect.objectContaining({ code: 'segment-length-invalid' }),
      );
    }
  });

  it('takes a range on segment boundaries, and the composition end as the last one', () => {
    expect(frameRange(reference, undefined, 60)).toEqual({
      fromUs: 0,
      toUs: 10_000_000,
      firstFrame: 0,
      frameCount: 300,
    });
    const middle = frameRange(reference, { fromUs: 2_000_000, toUs: 6_000_000 }, 60);
    expect(middle).toEqual({ fromUs: 2_000_000, toUs: 6_000_000, firstFrame: 60, frameCount: 120 });
    expect(rangeSegmentsOf(reference, 60, middle).map(({ index }) => index)).toEqual([1, 2]);
    // 300 frames in segments of 128: the last segment ends at the composition's end.
    expect(
      frameRange(reference, { fromUs: frameToTimeUs(256, 30), toUs: 10_000_000 }, 128),
    ).toEqual({ fromUs: 8_533_333, toUs: 10_000_000, firstFrame: 256, frameCount: 44 });
  });

  it.each([
    ['a start inside a segment', { fromUs: 1_000_000, toUs: 4_000_000 }],
    ['an end inside a segment', { fromUs: 0, toUs: 3_000_000 }],
    ['a time between two frames', { fromUs: 0, toUs: 2_000_001 }],
    ['an empty range', { fromUs: 2_000_000, toUs: 2_000_000 }],
    ['a reversed range', { fromUs: 4_000_000, toUs: 2_000_000 }],
    ['an end after the composition', { fromUs: 0, toUs: 10_000_001 }],
    ['a negative start', { fromUs: -1, toUs: 2_000_000 }],
    ['a fraction', { fromUs: 0.5, toUs: 2_000_000 }],
  ])('refuses %s with range-invalid', (_, range) => {
    expect(() => frameRange(reference, range, 60)).toThrow(
      expect.objectContaining({ code: 'range-invalid' }),
    );
  });

  it('takes any frame times without a segment length: the range of an audio pass', () => {
    expect(frameRange(reference, { fromUs: 1_000_000, toUs: 3_000_000 })).toEqual({
      fromUs: 1_000_000,
      toUs: 3_000_000,
      firstFrame: 30,
      frameCount: 60,
    });
  });

  it('names a segment by its index alone', () => {
    expect(segmentFileName(0)).toBe('segment-000000.mp4');
    expect(segmentFileName(42)).toBe('segment-000042.mp4');
  });
});

describe('the receipt of FFmpeg (D29.3)', () => {
  const a = 'a'.repeat(64);
  const b = 'b'.repeat(64);

  it('lists the hash of every packet in order and skips the header', () => {
    // The format the pinned build printed in the container: the digest is bare.
    const text = [
      '#format: frame checksums',
      '#version: 2',
      '#hash: SHA256',
      '#tb 0: 1/30',
      '#stream#, dts,        pts, duration,     size, hash',
      `0,          0,          0,        1,    35530, ${a}`,
      `0,          1,          1,        1,    35612, ${b}`,
      '',
    ].join('\n');
    expect(receiptHashes(text)).toEqual([`sha256:${a}`, `sha256:${b}`]);
  });

  it('refuses a line it does not understand, so a changed format is not an empty receipt', () => {
    expect(() => receiptHashes(`1, 0, 0, 1, 10, ${a}\n`)).toThrow(
      expect.objectContaining({ code: 'encode-failed' }),
    );
    expect(() => receiptHashes(`0, 0, 0, 1, 10, SHA256=${a}\n`)).toThrow(
      expect.objectContaining({ code: 'encode-failed' }),
    );
    expect(() => receiptHashes(`0, 0, 0, 1, 10, MD5=${a.slice(0, 32)}\n`)).toThrow(
      expect.objectContaining({ code: 'encode-failed' }),
    );
    expect(() => receiptHashes(`0, 0, 0, 1, 10, ${a.slice(0, 63)}\n`)).toThrow(
      expect.objectContaining({ code: 'encode-failed' }),
    );
  });
});

/** A timer the test expires by hand. */
function manualTimer(): { start: StartTimer; expireAll: () => void; pending: () => number } {
  const timers = new Set<() => void>();
  return {
    start(expire) {
      timers.add(expire);
      return () => timers.delete(expire);
    },
    expireAll() {
      for (const expire of [...timers]) {
        timers.delete(expire);
        expire();
      }
    },
    pending: () => timers.size,
  };
}

/** A pipe that accepts a chunk only when the test says so. */
function heldPipe(): { stream: Writable; chunks: Uint8Array[]; release: () => void } {
  const chunks: Uint8Array[] = [];
  const held: (() => void)[] = [];
  const stream = new Writable({
    highWaterMark: 1,
    write(chunk: Uint8Array, _encoding, callback) {
      chunks.push(chunk);
      held.push(() => {
        callback();
      });
    },
  });
  return { stream, chunks, release: () => held.shift()?.() };
}

const settled = async (promise: Promise<unknown>): Promise<string> => {
  const marker = Symbol('pending');
  const result = await Promise.race([
    promise.then(
      () => 'resolved',
      () => 'rejected',
    ),
    new Promise((resolve) =>
      setImmediate(() => {
        resolve(marker);
      }),
    ),
  ]);
  return result === marker ? 'pending' : String(result);
};

describe('the frame sink (D29.3)', () => {
  it('admits FRAMES_IN_FLIGHT frames and holds the next until the pipe takes one', async () => {
    expect(FRAMES_IN_FLIGHT).toBe(2);
    const pipe = heldPipe();
    const timer = manualTimer();
    const sink = new FrameSink(pipe.stream, 1_000, timer.start);
    await sink.write(new Uint8Array([1]));
    await sink.write(new Uint8Array([2]));
    const third = sink.write(new Uint8Array([3]));
    expect(await settled(third)).toBe('pending');
    pipe.release();
    await third;
    expect(sink.maxInFlight).toBe(2);
    expect(sink.written).toBe(3);
    const end = sink.end();
    expect(await settled(end)).toBe('pending');
    pipe.release();
    pipe.release();
    await end;
    expect(pipe.chunks.map((chunk) => chunk[0])).toEqual([1, 2, 3]);
  });

  it('fails with encode-failed when the pipe accepts nothing in time, and stays failed', async () => {
    const pipe = heldPipe();
    const timer = manualTimer();
    const sink = new FrameSink(pipe.stream, 1_000, timer.start);
    await sink.write(new Uint8Array([1]));
    await sink.write(new Uint8Array([2]));
    const third = sink.write(new Uint8Array([3]));
    timer.expireAll();
    await expect(third).rejects.toMatchObject({ code: 'encode-failed' });
    await expect(sink.write(new Uint8Array([4]))).rejects.toMatchObject({ code: 'encode-failed' });
    expect(sink.written).toBe(2);
  });

  it('fails with encode-failed when the pipe breaks', async () => {
    const pipe = heldPipe();
    const sink = new FrameSink(pipe.stream, 1_000, manualTimer().start);
    await sink.write(new Uint8Array([1]));
    await sink.write(new Uint8Array([2]));
    const third = sink.write(new Uint8Array([3]));
    pipe.stream.destroy(Object.assign(new Error('write EPIPE'), { code: 'EPIPE' }));
    await expect(third).rejects.toMatchObject({ code: 'encode-failed' });
  });
});

/** A host that answers like the pinned build; each test changes one thing. */
function pinnedHost(change: Partial<FfmpegHost> = {}, log: string[] = []): FfmpegHost {
  return {
    platform: 'linux',
    arch: 'x64',
    isFile: (path) => {
      log.push(`isFile ${path}`);
      return true;
    },
    sha256: (path) => {
      log.push(`sha256 ${path}`);
      return Promise.resolve(path.endsWith('ffprobe') ? FFPROBE_SHA256 : FFMPEG_SHA256);
    },
    run: (path, args) => {
      log.push(`run ${path} ${args.join(' ')}`);
      if (args.includes('-encoders')) {
        return Promise.resolve({
          code: 0,
          stdout: [
            ' V....D libx264              libx264 H.264',
            ' A....D aac                  AAC (Advanced Audio Coding)',
            ' A....D pcm_f32le            PCM 32-bit floating point little-endian',
            ' VFS..D mjpeg                MJPEG (Motion JPEG)',
            ' V....D libwebp              libwebp WebP image (codec webp)',
            '',
          ].join('\n'),
          stderr: '',
        });
      }
      const name = path.endsWith('ffprobe') ? 'ffprobe' : 'ffmpeg';
      const years = name === 'ffprobe' ? '2007-2026' : '2000-2026';
      return Promise.resolve({
        code: 0,
        stdout: `${name} version n8.1.3-20260921 Copyright (c) ${years} the FFmpeg developers\nbuilt with gcc\nconfiguration: ${FFMPEG_CONFIGURATION}\n`,
        stderr: '',
      });
    },
    ...change,
  };
}

const PATHS = {
  ffmpegPath: '/opt/kadrion-ffmpeg/ffmpeg',
  ffprobePath: '/opt/kadrion-ffmpeg/ffprobe',
};

describe('verification of the pinned FFmpeg (D29.1)', () => {
  it('accepts the pinned build and reports its identity', async () => {
    await expect(verifyFfmpeg(PATHS, pinnedHost())).resolves.toEqual({
      ffmpegSha256: FFMPEG_SHA256,
      ffprobeSha256: FFPROBE_SHA256,
      version: 'n8.1.3-20260921',
      configuration: FFMPEG_CONFIGURATION,
      encoders: ['libx264', 'aac', 'pcm_f32le', 'mjpeg', 'libwebp'],
    });
  });

  it.each([
    ['a bare name, which PATH would resolve', { ...PATHS, ffmpegPath: 'ffmpeg' }],
    ['a relative path', { ...PATHS, ffprobePath: 'bin/ffprobe' }],
  ])('refuses %s with ffmpeg-missing before touching anything', async (_, paths) => {
    const log: string[] = [];
    await expect(verifyFfmpeg(paths, pinnedHost({}, log))).rejects.toMatchObject({
      code: 'ffmpeg-missing',
    });
    expect(log.filter((line) => !line.startsWith('isFile'))).toEqual([]);
  });

  it('refuses a missing file with ffmpeg-missing', async () => {
    await expect(
      verifyFfmpeg(PATHS, pinnedHost({ isFile: (path) => !path.endsWith('ffprobe') })),
    ).rejects.toMatchObject({ code: 'ffmpeg-missing' });
  });

  it('refuses another platform before hashing', async () => {
    const log: string[] = [];
    await expect(verifyFfmpeg(PATHS, pinnedHost({ platform: 'win32' }, log))).rejects.toMatchObject(
      {
        code: 'ffmpeg-mismatch',
      },
    );
    expect(log.some((line) => line.startsWith('sha256'))).toBe(false);
  });

  it.each([
    [
      'another ffmpeg',
      (path: string) => (path.endsWith('ffmpeg') ? `sha256:${'0'.repeat(64)}` : FFPROBE_SHA256),
    ],
    [
      'another ffprobe',
      (path: string) => (path.endsWith('ffprobe') ? `sha256:${'0'.repeat(64)}` : FFMPEG_SHA256),
    ],
  ])('refuses %s by checksum, before running anything', async (_, sha) => {
    const log: string[] = [];
    await expect(
      verifyFfmpeg(PATHS, pinnedHost({ sha256: (path) => Promise.resolve(sha(path)) }, log)),
    ).rejects.toMatchObject({ code: 'ffmpeg-mismatch' });
    expect(log.some((line) => line.startsWith('run'))).toBe(false);
  });

  const replaced = (
    from: string,
    to: string,
    when: (args: readonly string[], path: string) => boolean,
  ) =>
    pinnedHost({
      run: async (path, args) => {
        const result = await pinnedHost().run(path, args);
        return when(args, path) ? { ...result, stdout: result.stdout.replace(from, to) } : result;
      },
    });

  it.each([
    [
      'another ffmpeg version',
      replaced(
        'n8.1.3-20260921',
        'n8.1.2',
        (a, p) => a.includes('-version') && p.endsWith('ffmpeg'),
      ),
    ],
    [
      'another ffprobe version',
      replaced(
        'n8.1.3-20260921',
        'n8.1.2',
        (a, p) => a.includes('-version') && p.endsWith('ffprobe'),
      ),
    ],
    ['another configuration', replaced('--enable-libx264 ', '', (a) => a.includes('-version'))],
    [
      'no libx264',
      replaced('libx264              libx264', 'libx265              libx265', (a) =>
        a.includes('-encoders'),
      ),
    ],
    ['no aac', replaced(' aac ', ' mp3 ', (a) => a.includes('-encoders'))],
    [
      'a failing -version',
      pinnedHost({
        run: (path, args) =>
          pinnedHost()
            .run(path, args)
            .then((r) => ({ ...r, code: args.includes('-version') ? 1 : 0 })),
      }),
    ],
  ])('refuses %s with ffmpeg-mismatch', async (_, host) => {
    await expect(verifyFfmpeg(PATHS, host)).rejects.toMatchObject({ code: 'ffmpeg-mismatch' });
  });
});

const ASSETS = Object.fromEntries(generateReferenceAssets().map((asset) => [asset.id, asset]));
const AUDIO_BYTES = ASSETS['asset-audio']?.bytes ?? new Uint8Array();
/** The WAV fixture as ffprobe counts it: 480 000 samples at 48 kHz, and no stated start. */
const WAV_PROBE: AudioProbe = {
  audioStreams: 1,
  sampleRate: 48_000,
  samples: 480_000n,
  audioStart: null,
  videoStart: null,
};

/** A frame's bytes: distinct per index, and as large as the test wants. */
function frameBytes(index: number, size: number): Uint8Array {
  const bytes = new Uint8Array(size);
  new DataView(bytes.buffer).setUint32(0, index);
  return bytes;
}

/** A file the fake FFmpeg wrote: its content stands for itself by a hash. */
interface FakeFile {
  readonly hash: string;
  readonly packets: number;
  readonly samples: number;
}

interface FakeRun {
  readonly dependencies: ExportDependencies;
  readonly log: string[];
  /**
   * SHA-256 hex of every frame each encoder read, in order, one list per
   * encoder in the order they were spawned; the bytes are not kept. An encoder
   * may still read while the next one starts (its flush overlaps the next
   * segment), so only the order within one encoder is the pipe's.
   */
  readonly received: string[][];
  /** The files on the fake disk, by path. */
  readonly files: Map<string, FakeFile>;
  /** What the audio pass and the join read on standard input. */
  readonly inputs: {
    readonly args: readonly string[];
    readonly text: string;
    readonly bytes: number;
  }[];
  readonly timer: ReturnType<typeof manualTimer>;
  /** How every browser's frame loop was asked to run (D88.1, D88.3), in order. */
  readonly loops: ExportLoop[];
  deliveredFrames: number;
  /** The arguments of every segment encoder, in order. */
  readonly encoderArgs: (readonly string[])[];
  /** The first chunk of every envelope pipe of each audio pass, read as FFmpeg would start to (D85.5). */
  readonly pipes: (Uint8Array | undefined)[][];
}

interface FakeOptions {
  readonly frameSize?: number;
  readonly probe?: AudioProbe;
  /** Never accept a frame: the stalled encoder of D29.3. */
  readonly stall?: boolean;
  readonly exitCode?: number;
  readonly receipt?: (hashes: readonly string[]) => readonly string[];
  readonly packets?: (file: string, packets: number) => number;
  readonly timestamps?: (file: string, wanted: readonly number[]) => number[];
  readonly audioSamples?: (samples: number) => number;
  readonly passExitCode?: (args: readonly string[]) => number;
  readonly failAt?: { readonly index: number; readonly code: string };
  readonly toolsFail?: string;
  readonly onFrame?: (index: number) => void;
  /** Called when the audio pass or the join starts, before FFmpeg would write. */
  readonly onPass?: (args: readonly string[]) => void;
  /** The interface names the run reports; never the host's (D28.9). */
  readonly networkInterfaces?: readonly string[];
}

const outputOf = (args: readonly string[]): string => args[args.indexOf('-y') + 1] ?? '';

function fakeRun(options: FakeOptions = {}): FakeRun {
  const run: FakeRun = {
    log: [],
    received: [],
    files: new Map(),
    inputs: [],
    timer: manualTimer(),
    loops: [],
    deliveredFrames: 0,
    encoderArgs: [],
    pipes: [],
    dependencies: undefined as unknown as ExportDependencies,
  };
  const sequence: FrameSequence = async (prepared, frames, deliver) => {
    run.log.push(`load ${prepared.composition.schemaVersion} ${prepared.composition.clear}`);
    for (const { index, timeUs } of frames) {
      if (options.failAt?.index === index) {
        throw Object.assign(new Error('failed'), { code: options.failAt.code });
      }
      run.deliveredFrames += 1;
      options.onFrame?.(index);
      await deliver({ index, timeUs, png: frameBytes(index, options.frameSize ?? 16) });
    }
    return { blockedRequests: [] };
  };
  const file = (path: string): FakeFile => {
    const found = run.files.get(path);
    if (found === undefined) throw new Error(`no file ${path}`);
    return found;
  };
  const tools: FfmpegTools = {
    identity: {
      ffmpegSha256: FFMPEG_SHA256,
      ffprobeSha256: FFPROBE_SHA256,
      version: 'n8.1.3-20260921',
      configuration: FFMPEG_CONFIGURATION,
      encoders: [...REQUIRED_ENCODERS],
    },
    async probeAudio(path) {
      // The private copy is a real file: the bytes the resolver verified.
      run.log.push(`probe ${basename(path)} ${String((await readFile(path)).length)}`);
      return options.probe ?? WAV_PROBE;
    },
    countVideoPackets(path) {
      run.log.push(`count ${basename(path)}`);
      return Promise.resolve((options.packets ?? ((_, n) => n))(path, file(path).packets));
    },
    videoTimestamps(path) {
      run.log.push(`timestamps ${basename(path)}`);
      const wanted = Array.from({ length: file(path).packets }, (_, i) => i * TIME_SCALE_PER_FRAME);
      return Promise.resolve((options.timestamps ?? ((_, given) => [...given]))(path, wanted));
    },
    sha256File: async (path) => {
      await Promise.resolve();
      return file(path).hash;
    },
    probeVideo: () => Promise.reject(new Error('no video in these documents')),
    decodeVideo: () => {
      throw new Error('no video in these documents');
    },
    idrTimestamps: () => Promise.reject(new Error('no video in these documents')),
    probeAlpha: () => Promise.reject(new Error('no video in these documents')),
    decodeAlpha: () => {
      throw new Error('no video in these documents');
    },
    audioStream(path) {
      const { samples } = file(path);
      return Promise.resolve({
        codec: 'pcm_f32le',
        sampleRate: 48_000,
        channels: 2,
        samples: (options.audioSamples ?? ((n) => n))(samples),
      });
    },
    run(args, input, _timeoutMs, signal, pipes = []) {
      options.onPass?.(args);
      // Only the first chunk is read: the export computes the rest of each envelope itself.
      if (!args.includes('concat')) {
        run.pipes.push(
          pipes.map((pipe) => {
            const chunk = pipe.next();
            return chunk.done === true ? undefined : chunk.value;
          }),
        );
      }
      const text = new TextDecoder().decode(input);
      const output = outputOf(args);
      run.inputs.push({ args, text: args.includes('concat') ? text : '', bytes: input.length });
      // A process whose signal aborted is killed: it ends without a code and writes nothing.
      if (signal?.aborted === true) {
        run.log.push('killed pass');
        return Promise.resolve({ code: null, stdout: new Uint8Array(), stderr: 'killed' });
      }
      const code = options.passExitCode?.(args) ?? 0;
      if (args.includes('concat')) {
        run.log.push(`join ${basename(output)}`);
        const listed = text
          .split('\n')
          .filter((line) => line.startsWith('file '))
          .map((line) => line.slice("file 'file:".length, -1));
        const packets = listed.reduce((sum, path) => sum + file(path).packets, 0);
        const audio = args.find((arg) => arg.startsWith('file:'));
        const hash = sha256(
          [
            ...listed.map((path) => file(path).hash),
            audio === undefined ? '' : file(audio.slice(5)).hash,
          ].join(','),
        );
        if (code === 0) run.files.set(output, { hash, packets, samples: 0 });
      } else {
        run.log.push(`audio ${basename(output)}`);
        const graph = args[args.indexOf('-filter_complex') + 1] ?? '';
        // The last cut of the graph is the range's (D52.5).
        const [, start = '0', end = '0'] =
          /atrim=start_sample=(\d+):end_sample=(\d+),asetpts=N\/SR\/TB\[a\]$/.exec(graph) ?? [];
        if (code === 0) {
          run.files.set(output, {
            hash: sha256(`audio ${graph} ${hex(input)}`),
            packets: 0,
            samples: Number(end) - Number(start),
          });
        }
      }
      return Promise.resolve({
        code,
        stdout: new Uint8Array(),
        stderr: code === 0 ? '' : 'fake error',
      });
    },
    spawnEncoder(args, withAudio) {
      run.log.push(`spawn ${basename(outputOf(args))} audio=${String(withAudio)}`);
      run.encoderArgs.push(args);
      const output = outputOf(args);
      const mine: string[] = [];
      run.received.push(mine);
      let exit: (value: { code: number | null; stderr: string }) => void = () => undefined;
      const exited = new Promise<{ code: number | null; stderr: string }>((resolve) => {
        exit = resolve;
      });
      const video = new Writable({
        highWaterMark: 1,
        write(chunk: Uint8Array, _encoding, callback) {
          if (options.stall === true) return;
          const digest = hex(chunk);
          mine.push(digest);
          setImmediate(callback);
        },
        final(callback) {
          callback();
          setImmediate(() => {
            const code = options.exitCode ?? 0;
            if (code === 0) {
              run.files.set(output, {
                hash: sha256(mine.join(',')),
                packets: mine.length,
                samples: 0,
              });
            }
            exit({ code, stderr: 'fake stderr' });
          });
        },
      });
      const encoder: EncoderProcess = {
        video,
        audio: null,
        get receipt() {
          const hashes = (options.receipt ?? ((h) => h))(mine);
          return Promise.resolve(
            hashes.map((h, i) => `0, ${String(i)}, ${String(i)}, 1, 16, ${h}`).join('\n'),
          );
        },
        exited,
        kill() {
          run.log.push('kill');
          exit({ code: null, stderr: 'killed' });
        },
      };
      return encoder;
    },
  };
  (run as { dependencies: ExportDependencies }).dependencies = {
    tools: () => {
      run.log.push('tools');
      return options.toolsFail === undefined
        ? Promise.resolve(tools)
        : Promise.reject(Object.assign(new Error('no ffmpeg'), { code: options.toolsFail }));
    },
    browser: (_, loop) => {
      run.log.push('browser');
      run.loops.push(loop);
      return Promise.resolve({
        chromium: { browser: {} as Browser, reportedVersion: CHROMIUM_VERSION },
        sequence,
        close: () => {
          run.log.push('close');
          return Promise.resolve();
        },
      });
    },
    removeFile: (path) => {
      run.log.push(`remove ${basename(path)}`);
      run.files.delete(path);
      return Promise.resolve();
    },
    renameFile: (from, to) => {
      run.log.push(`rename ${basename(from)}`);
      run.files.set(to, file(from));
      run.files.delete(from);
      return Promise.resolve();
    },
    startTimer: run.timer.start,
    networkInterfaces: () => options.networkInterfaces ?? ['lo'],
  };
  return run;
}

function request(change: Partial<ExportRequest> = {}): ExportRequest {
  return {
    document: referenceComposition,
    resolveAsset: ({ id }) => ASSETS[id] ?? null,
    preset: '1080p',
    outputPath: '/out/video-1080p.mp4',
    ffmpeg: PATHS,
    ...change,
  };
}

const SEGMENT_NAMES = [0, 1, 2, 3, 4].map((index) => segmentFileName(index));

describe('the one-pass export on a fake frame loop and FFmpeg (D29.3, D47.6)', () => {
  it('pipes every frame in order into one encoder per segment, then the audio pass and the join', async () => {
    const run = fakeRun();
    const result = await exportWith(request(), run.dependencies);
    const { manifest } = result;
    expect(manifest.frames).toHaveLength(300);
    manifest.frames.forEach((frame, index) => {
      expect(frame).toEqual({
        index,
        timeUs: frameToTimeUs(index, 30),
        sha256: `sha256:${hex(frameBytes(index, 16))}`,
      });
    });
    expect(run.received.flat()).toEqual(manifest.frames.map(({ sha256: hash }) => hash.slice(7)));
    expect(result.stats).toEqual({ framesWritten: 300, maxFramesInFlight: 2 });
    const part = (name: string): string => `video-1080p.mp4.${name}`;
    expect(run.log).toEqual([
      'tools',
      `probe sound-0 ${String(AUDIO_BYTES.length)}`,
      'browser',
      'load 0.40 white',
      `spawn ${part(SEGMENT_NAMES[0] ?? '')}.partial audio=false`,
      // A segment's encoder finishes while the next segment's frames stream into their own.
      ...SEGMENT_NAMES.flatMap((name, at) => [
        ...(at + 1 < SEGMENT_NAMES.length
          ? [`spawn ${part(SEGMENT_NAMES[at + 1] ?? '')}.partial audio=false`]
          : []),
        `count ${part(name)}.partial`,
        `timestamps ${part(name)}.partial`,
        `rename ${part(name)}.partial`,
      ]),
      'close',
      `audio ${part('audio.wav')}.partial`,
      `rename ${part('audio.wav')}.partial`,
      'join video-1080p.mp4.partial',
      'count video-1080p.mp4.partial',
      'timestamps video-1080p.mp4.partial',
      'rename video-1080p.mp4.partial',
      ...SEGMENT_NAMES.map((name) => `remove ${part(name)}`),
      `remove ${part('audio.wav')}`,
    ]);
    // Only the MP4 is left; the parts are gone.
    expect([...run.files.keys()]).toEqual(['/out/video-1080p.mp4']);
    // The audio pass read the private copy of the asset, and nothing on standard input.
    expect(run.inputs[0]?.bytes).toBe(0);
    expect(run.inputs[0]?.args.filter((arg) => arg.startsWith('file:'))).toEqual([
      expect.stringMatching(/kadrion-sound-[^/]+\/sound-0$/) as unknown,
    ]);
    // The join read the segments in order, as absolute file URLs.
    expect(run.inputs[1]?.text).toBe(
      [
        'ffconcat version 1.0',
        ...SEGMENT_NAMES.map((name) => `file 'file:/out/${part(name)}'`),
        '',
      ].join('\n'),
    );
    expect(manifest.segments).toEqual(
      [0, 1, 2, 3, 4].map((index) => ({
        index,
        firstFrame: index * 60,
        frameCount: 60,
        sha256: expect.stringMatching(/^sha256:[0-9a-f]{64}$/) as unknown,
      })),
    );
    expect(manifest.range).toEqual({ fromUs: 0, toUs: 10_000_000, firstFrame: 0, frameCount: 300 });
    expect(manifest.segmentFrames).toBe(60);
    expect(manifest.kind).toBe('export');
    expect(manifest.manifestVersion).toBe(7);
    // The frames were captured for speed, and the manifest says so (D88.1, D88.2).
    expect(manifest.capture).toBe('fast');
    // A video is drawn over white, and the manifest says so (D89.2).
    expect(manifest.clear).toBe('white');
    expect(run.loops).toEqual([{ capture: 'fast' }]);
    expect(manifest.preset).toEqual({
      name: 'mp4-1080p',
      width: 1080,
      height: 1920,
      sourceWidth: 1080,
      sourceHeight: 1920,
      fps: 30,
      deviceScaleFactor: 1,
      videoGraph:
        '[0:v]scale=1080:1920:flags=lanczos:out_color_matrix=bt709:out_range=tv,setsar=1,format=yuv420p[v]',
    });
    expect(manifest.audio).toEqual({
      sampleRate: 48_000,
      totalSamples: 480_000,
      sounds: [
        {
          kind: 'clip',
          id: 'clip-audio',
          assetId: 'asset-audio',
          assetHash: reference.assets.find(({ id }) => id === 'asset-audio')?.contentHash,
          volume: 1,
          startSample: 0,
          sampleCount: 480_000,
          sourceStartSample: 0,
          fadeIn: null,
          fadeOut: null,
        },
      ],
      rangeStartSample: 0,
      rangeSampleCount: 480_000,
      channelLayout: 'stereo',
      codec: 'aac',
      bitrate: '128k',
      intermediate: {
        codec: 'pcm_f32le',
        format: 'wav',
        sha256: expect.stringMatching(/^sha256:[0-9a-f]{64}$/) as unknown,
      },
    });
    // Every path of the run is a placeholder in the manifest.
    expect(manifest.ffmpeg.segmentArgs).toContain('<output>');
    expect(manifest.ffmpeg.audioArgs).toContain('<output>');
    expect(manifest.ffmpeg.joinArgs).toContain('<output>');
    expect(manifest.ffmpeg.joinArgs).toContain('file:<audio>');
    expect(manifest.ffmpeg.encoders).toEqual([...REQUIRED_ENCODERS]);
    expect(JSON.stringify(manifest)).not.toContain('/out/');
    expect(JSON.stringify(manifest)).not.toContain('.partial');
  });

  it('records the network the run reports, never one it assumed (D28.9)', async () => {
    const isolated = await exportWith(request(), fakeRun().dependencies);
    expect(isolated.manifest.environment.network).toEqual({
      interfaces: ['lo'],
      loopbackOnly: true,
    });
    const networked = await exportWith(
      request(),
      fakeRun({ networkInterfaces: ['lo', 'kadrion-test0'] }).dependencies,
    );
    expect(networked.manifest.environment.network).toEqual({
      interfaces: ['kadrion-test0', 'lo'],
      loopbackOnly: false,
    });
  });

  it('names the environment in one identity block that agrees with the other fields (D29.9)', async () => {
    const { manifest } = await exportWith(request(), fakeRun().dependencies);
    // The declared image of D26.2 when the run is pinned (the container), else nothing.
    const declared = manifest.environment.pinned
      ? (/@(sha256:[0-9a-f]{64})$/.exec(manifest.environment.image ?? '')?.[1] ?? null)
      : null;
    expect(manifest.identity).toEqual({
      playwrightImageDigest: declared,
      playwrightVersion: manifest.chromium.playwrightCore,
      chromiumRevision: manifest.chromium.revision,
      ffmpegSha256: manifest.ffmpeg.ffmpegSha256,
      ffprobeSha256: manifest.ffmpeg.ffprobeSha256,
      ffmpegVersion: manifest.ffmpeg.version,
      ffmpegBuildConfiguration: manifest.ffmpeg.configuration,
    });
  });

  it('exports the 720p preset from the same frames', async () => {
    const run720 = fakeRun();
    const a = await exportWith(request(), fakeRun().dependencies);
    const b = await exportWith(
      request({ preset: '720p', outputPath: '/out/v720.mp4' }),
      run720.dependencies,
    );
    expect(b.manifest.frames).toEqual(a.manifest.frames);
    expect(b.manifest.preset.width).toBe(720);
    expect(run720.encoderArgs[0]).toContain(
      '[0:v]scale=720:1280:flags=lanczos:out_color_matrix=bt709:out_range=tv,setsar=1,format=yuv420p[v]',
    );
  });

  it('takes another segment length from the settings, and a last segment that is shorter', async () => {
    const run = fakeRun();
    const { manifest } = await exportWith(request({ segmentFrames: 128 }), run.dependencies);
    expect(manifest.segmentFrames).toBe(128);
    expect(manifest.segments.map(({ frameCount }) => frameCount)).toEqual([128, 128, 44]);
    expect(run.encoderArgs).toHaveLength(3);
  });

  it('exports without an audio stream when the document has no clip', async () => {
    const run = fakeRun();
    const { manifest } = await exportWith(
      request({ document: variant((draft) => (draft.clips = [])) }),
      run.dependencies,
    );
    expect(manifest.audio).toBeNull();
    expect(manifest.ffmpeg.audioArgs).toBeNull();
    expect(manifest.ffmpeg.joinArgs).not.toContain('1:a');
    expect(run.log.some((line) => line.startsWith('probe') || line.startsWith('audio'))).toBe(
      false,
    );
  });

  it.each([
    ['preset-unsupported', { preset: '4k' }, {}],
    ['segment-length-invalid', { segmentFrames: 0 }, {}],
    ['invalid-document', { document: { schemaVersion: '0.2' } }, {}],
    ['asset-missing', { resolveAsset: () => null }, {}],
    ['ffmpeg-missing', {}, { toolsFail: 'ffmpeg-missing' }],
    ['source-range-exceeded', {}, { probe: { ...WAV_PROBE, samples: 479_999n } }],
    ['audio-invalid', {}, { probe: { ...WAV_PROBE, audioStreams: 2 } }],
    ['audio-invalid', {}, { probe: { ...WAV_PROBE, sampleRate: null } }],
  ] as const)(
    'fails with %s before a browser opens or FFmpeg starts',
    async (code, change, options) => {
      const run = fakeRun(options);
      await expect(exportWith(request(change), run.dependencies)).rejects.toMatchObject({ code });
      expect(run.log).not.toContain('browser');
      expect(run.log.some((line) => line.startsWith('spawn'))).toBe(false);
    },
  );

  it('hears nothing of a clip that starts at or after the end of the composition (D52.4)', async () => {
    const late = variant((draft) => {
      const [clip] = draft.clips as Record<string, unknown>[];
      Object.assign(clip ?? {}, { startUs: 10_000_000, durationUs: 1_000_000 });
    });
    const run = fakeRun();
    const { manifest } = await exportWith(request({ document: late }), run.dependencies);
    expect(manifest.audio).toBeNull();
    expect(run.log.some((line) => line.startsWith('probe'))).toBe(false);
  });

  it('checks where the audio starts for the sound of a video only: a clip passes whatever it states', async () => {
    // The refusal itself, for a video, is in video.test.ts.
    await expect(
      exportWith(
        request(),
        fakeRun({
          probe: {
            ...WAV_PROBE,
            audioStart: { pts: 1n, num: 1, den: 48_000 },
            videoStart: { pts: 0n, num: 1, den: 12_800 },
          },
        }).dependencies,
      ),
    ).resolves.toBeDefined();
  });

  it('accepts an asset exactly as long as the part of the clip that is heard', async () => {
    // 440 000 samples = 9 166 666.67 µs: too short for the reference clip…
    await expect(
      exportWith(request(), fakeRun({ probe: { ...WAV_PROBE, samples: 440_000n } }).dependencies),
    ).rejects.toMatchObject({ code: 'source-range-exceeded' });
    // …but the clip moved to 2.5 s is heard for 7.5 s = 360 000 samples only.
    const late = variant((draft) => {
      const [clip] = draft.clips as Record<string, unknown>[];
      Object.assign(clip ?? {}, { startUs: 2_500_000, durationUs: 10_000_000 });
    });
    await expect(
      exportWith(
        request({ document: late }),
        fakeRun({ probe: { ...WAV_PROBE, samples: 360_000n } }).dependencies,
      ),
    ).resolves.toBeDefined();
    await expect(
      exportWith(
        request({ document: late }),
        fakeRun({ probe: { ...WAV_PROBE, samples: 359_999n } }).dependencies,
      ),
    ).rejects.toMatchObject({ code: 'source-range-exceeded' });
  });

  it('renders at most FRAMES_IN_FLIGHT + 1 frames into an encoder that accepts nothing, then fails', async () => {
    const run = fakeRun({ stall: true });
    const pending = exportWith(request(), run.dependencies);
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(run.deliveredFrames).toBe(FRAMES_IN_FLIGHT + 1);
    run.timer.expireAll();
    await expect(pending).rejects.toMatchObject({ code: 'encode-failed' });
    expect(run.deliveredFrames).toBe(FRAMES_IN_FLIGHT + 1);
    expect(run.log).toContain('kill');
    expect(run.log).toContain('remove video-1080p.mp4.segment-000000.mp4.partial');
    expect(run.log).toContain('remove video-1080p.mp4');
    expect(run.files.size).toBe(0);
  });

  it.each([
    ['FFmpeg exits with an error', { exitCode: 1 }],
    ['the receipt misses a frame', { receipt: (h: readonly string[]) => h.slice(1) }],
    [
      'the receipt has other bytes',
      { receipt: (h: readonly string[]) => h.map((x, i) => (i === 30 ? 'f'.repeat(64) : x)) },
    ],
    [
      'the receipt is reordered',
      { receipt: (h: readonly string[]) => [h[1] ?? '', h[0] ?? '', ...h.slice(2)] },
    ],
    ['a segment has another packet count', { packets: (_: string, n: number) => n - 1 }],
    [
      'a frame of a segment is at another presentation time',
      {
        timestamps: (_: string, w: readonly number[]) =>
          w.map((pts, at) => (at === 30 ? pts + 512 : pts)),
      },
    ],
    [
      'the joined file has another packet count',
      { packets: (f: string, n: number) => (f.endsWith('video-1080p.mp4.partial') ? n - 1 : n) },
    ],
    [
      'the joined file repeats a presentation time',
      {
        timestamps: (f: string, w: readonly number[]) =>
          f.endsWith('video-1080p.mp4.partial')
            ? w.map((pts, at) => (at === 150 ? (w[149] ?? 0) : pts))
            : [...w],
      },
    ],
    [
      'the audio pass exits with an error',
      { passExitCode: (a: readonly string[]) => (a.includes('concat') ? 0 : 1) },
    ],
    ['the audio pass writes another length', { audioSamples: (n: number) => n - 1 }],
    [
      'the join exits with an error',
      { passExitCode: (a: readonly string[]) => (a.includes('concat') ? 1 : 0) },
    ],
  ])('fails with encode-failed and leaves no file when %s', async (_, options) => {
    const run = fakeRun(options);
    await expect(exportWith(request(), run.dependencies)).rejects.toMatchObject({
      code: 'encode-failed',
    });
    expect(run.log).toContain('close');
    expect([...run.files.keys()]).toEqual([]);
  });

  it('ends on a navigated element with its code, kills FFmpeg, and removes the parts (D23.9)', async () => {
    const run = fakeRun({ failAt: { index: 150, code: 'custom-html-navigated' } });
    await expect(exportWith(request(), run.dependencies)).rejects.toMatchObject({
      code: 'custom-html-navigated',
    });
    expect(run.deliveredFrames).toBe(150);
    expect(run.log).toContain('kill');
    expect([...run.files.keys()]).toEqual([]);
  });
});

/** One job of a render: a range of segments into a directory of its own. */
async function segmentsJob(
  run: FakeRun,
  range: { fromUs: number; toUs: number } | undefined,
  directory: string,
  change: Partial<SegmentsRequest> = {},
): Promise<JoinPart<SegmentsManifest>> {
  const { manifest } = await renderSegmentsWith(
    {
      document: referenceComposition,
      resolveAsset: ({ id }) => ASSETS[id] ?? null,
      preset: '1080p',
      ...(range === undefined ? {} : { range }),
      outputDirectory: directory,
      ffmpeg: PATHS,
      ...change,
    },
    run.dependencies,
  );
  // As a host stores it: JSON, read back.
  return { manifest: JSON.parse(JSON.stringify(manifest)) as SegmentsManifest, directory };
}

async function audioJob(
  run: FakeRun,
  directory: string,
  change: Partial<AudioRequest> = {},
): Promise<JoinPart<AudioManifest>> {
  const { manifest } = await renderAudioWith(
    {
      document: referenceComposition,
      resolveAsset: ({ id }) => ASSETS[id] ?? null,
      outputDirectory: directory,
      ffmpeg: PATHS,
      ...change,
    },
    run.dependencies,
  );
  return { manifest: JSON.parse(JSON.stringify(manifest)) as AudioManifest, directory };
}

describe('jobs of one render on a fake frame loop and FFmpeg (D47.3–D47.6)', () => {
  it('render ranges in any order that join into the manifest of the one-pass export', async () => {
    const run = fakeRun();
    const late = await segmentsJob(run, { fromUs: 4_000_000, toUs: 10_000_000 }, '/jobs/c');
    const early = await segmentsJob(run, { fromUs: 0, toUs: 2_000_000 }, '/jobs/a');
    const middle = await segmentsJob(run, { fromUs: 2_000_000, toUs: 4_000_000 }, '/jobs/b');
    expect(late.manifest.segments.map(({ file }) => file)).toEqual(SEGMENT_NAMES.slice(2));
    // Every range job captures for speed and says so (D88.1, D88.2).
    expect(run.loops).toEqual(Array(3).fill({ capture: 'fast' }));
    expect([late, early, middle].map(({ manifest }) => manifest.capture)).toEqual([
      'fast',
      'fast',
      'fast',
    ]);
    expect(early.manifest.manifestVersion).toBe(7);
    expect([late, early, middle].map(({ manifest }) => manifest.clear)).toEqual([
      'white',
      'white',
      'white',
    ]);
    expect(early.manifest.range).toEqual({
      fromUs: 0,
      toUs: 2_000_000,
      firstFrame: 0,
      frameCount: 60,
    });
    expect(late.manifest.frames.map(({ index }) => index)).toEqual(
      Array.from({ length: 180 }, (_, i) => 120 + i),
    );
    expect([...run.files.keys()].filter((path) => path.startsWith('/jobs/'))).toEqual([
      '/jobs/c/segment-000002.mp4',
      '/jobs/c/segment-000003.mp4',
      '/jobs/c/segment-000004.mp4',
      '/jobs/a/segment-000000.mp4',
      '/jobs/b/segment-000001.mp4',
    ]);
    const audio = await audioJob(run, '/jobs/audio');
    expect(run.files.has('/jobs/audio/audio.wav')).toBe(true);
    const joined = await joinSegmentsWith(
      {
        segments: [late, early, middle],
        audio,
        outputPath: '/jobs/video-1080p.mp4',
        ffmpeg: PATHS,
      },
      run.dependencies,
    );
    const onePass = await exportWith(request(), fakeRun().dependencies);
    expect(joined.manifest).toEqual(onePass.manifest);
    expect(run.files.get('/jobs/video-1080p.mp4')?.hash).toBe(fakeRunHash(onePass, run));
  });

  it('refuse a range off the segment grid before a browser opens', async () => {
    const run = fakeRun();
    await expect(
      segmentsJob(run, { fromUs: 1_000_000, toUs: 4_000_000 }, '/jobs/x'),
    ).rejects.toMatchObject({ code: 'range-invalid' });
    expect(run.log).not.toContain('browser');
  });

  it('render the audio of a range, and no file for a composition without a clip', async () => {
    const run = fakeRun();
    const part = await audioJob(run, '/jobs/p', { range: { fromUs: 2_000_000, toUs: 4_000_000 } });
    expect(part.manifest.range).toEqual({
      fromUs: 2_000_000,
      toUs: 4_000_000,
      firstFrame: 60,
      frameCount: 60,
    });
    expect(part.manifest.audio).toMatchObject({
      rangeStartSample: 96_000,
      rangeSampleCount: 96_000,
      file: 'audio.wav',
      codec: 'pcm_f32le',
      format: 'wav',
    });
    expect(part.manifest.audio?.sounds.map(({ assetHash }) => assetHash)).toEqual([
      referenceAssetHash('asset-audio'),
    ]);
    expect(run.log).not.toContain('browser');
    const silent = await audioJob(fakeRun(), '/jobs/q', {
      document: variant((draft) => (draft.clips = [])),
    });
    expect(silent.manifest.audio).toBeNull();
    expect(silent.manifest.ffmpeg.audioArgs).toBeNull();
  });

  it('join a range of a preview: the segments that cover the range of the audio pass', async () => {
    const run = fakeRun();
    const part = await segmentsJob(run, { fromUs: 2_000_000, toUs: 6_000_000 }, '/p', {
      preset: '720p',
    });
    const audio = await audioJob(run, '/p', { range: { fromUs: 2_000_000, toUs: 6_000_000 } });
    const { manifest } = await joinSegmentsWith(
      { segments: [part], audio, outputPath: '/p/preview.mp4', ffmpeg: PATHS },
      run.dependencies,
    );
    expect(manifest.range).toEqual({
      fromUs: 2_000_000,
      toUs: 6_000_000,
      firstFrame: 60,
      frameCount: 120,
    });
    expect(manifest.frames.map(({ index }) => index)).toEqual(
      Array.from({ length: 120 }, (_, i) => 60 + i),
    );
    expect(manifest.frameCount).toBe(300);
    expect(manifest.preset.name).toBe('mp4-720p');
  });
});

function referenceAssetHash(id: string): string {
  const assets = (referenceComposition as { assets: { id: string; contentHash: string }[] }).assets;
  return assets.find((asset) => asset.id === id)?.contentHash ?? '';
}

/** The hash the fake join gives the one-pass export's MP4, from the same segments and audio. */
function fakeRunHash(onePass: { manifest: ExportManifest }, run: FakeRun): string {
  const segments = onePass.manifest.segments.map(({ sha256: hash }) => hash);
  const audio = onePass.manifest.audio?.intermediate.sha256 ?? '';
  expect(run.files.size).toBeGreaterThan(0);
  return sha256([...segments, audio].join(','));
}

describe('the checks of a join (D47.5)', () => {
  async function parts(): Promise<{
    run: FakeRun;
    a: JoinPart<SegmentsManifest>;
    b: JoinPart<SegmentsManifest>;
    audio: JoinPart<AudioManifest>;
  }> {
    const run = fakeRun();
    const a = await segmentsJob(run, { fromUs: 0, toUs: 4_000_000 }, '/j/a');
    const b = await segmentsJob(run, { fromUs: 4_000_000, toUs: 10_000_000 }, '/j/b');
    const audio = await audioJob(run, '/j/audio');
    return { run, a, b, audio };
  }

  const edited = <M>(part: JoinPart<M>, edit: (manifest: M) => void): JoinPart<M> => {
    const manifest = structuredClone(part.manifest);
    edit(manifest);
    return { ...part, manifest };
  };

  it.each([
    [
      'a gap',
      ({ a, audio }: Awaited<ReturnType<typeof parts>>) => ({ segments: [a], audio }),
      /gap|cover/,
    ],
    [
      'an overlap',
      ({ a, b, audio }: Awaited<ReturnType<typeof parts>>) => ({ segments: [a, b, a], audio }),
      /more than once/,
    ],
    [
      'a foreign composition',
      ({ a, b, audio }: Awaited<ReturnType<typeof parts>>) => ({
        segments: [
          a,
          edited(b, (m) => Object.assign(m, { compositionHash: `sha256:${'0'.repeat(64)}` })),
        ],
        audio,
      }),
      /compositionHash/,
    ],
    [
      'another runtime',
      ({ a, b, audio }: Awaited<ReturnType<typeof parts>>) => ({
        segments: [
          a,
          edited(b, (m) => Object.assign(m, { runtime: { ...m.runtime, contentHash: 'x' } })),
        ],
        audio,
      }),
      /runtime/,
    ],
    [
      // A later capture never joins this one (D88.2).
      'another capture',
      ({ a, b, audio }: Awaited<ReturnType<typeof parts>>) => ({
        segments: [a, edited(b, (m) => Object.assign(m, { capture: 'reference' }))],
        audio,
      }),
      /differ in capture/,
    ],
    [
      // A part whose page cleared to another colour never joins this one (D89.2).
      'another clear',
      ({ a, b, audio }: Awaited<ReturnType<typeof parts>>) => ({
        segments: [a, edited(b, (m) => Object.assign(m, { clear: 'transparent' }))],
        audio,
      }),
      /differ in clear/,
    ],
    [
      // A part written before D88 is rendered again, not joined (D88.2).
      'a part of version 5',
      ({ a, b, audio }: Awaited<ReturnType<typeof parts>>) => ({
        segments: [
          a,
          edited(b, (m) => {
            const old = m as unknown as Record<string, unknown>;
            old.manifestVersion = 5;
            delete old.capture;
            delete old.clear;
          }),
        ],
        audio,
      }),
      /segments manifest of version 7 was expected, got "segments" of version 5/,
    ],
    [
      // A part written before D89 is rendered again, not joined (D89.2).
      'a part of version 6',
      ({ a, b, audio }: Awaited<ReturnType<typeof parts>>) => ({
        segments: [
          a,
          edited(b, (m) => {
            const old = m as unknown as Record<string, unknown>;
            old.manifestVersion = 6;
            delete old.clear;
          }),
        ],
        audio,
      }),
      /segments manifest of version 7 was expected, got "segments" of version 6/,
    ],
    [
      'another preset',
      ({ a, b, audio }: Awaited<ReturnType<typeof parts>>) => ({
        segments: [
          a,
          edited(b, (m) => Object.assign(m, { preset: { ...m.preset, name: 'mp4-720p' } })),
        ],
        audio,
      }),
      /preset/,
    ],
    [
      'another segment length',
      ({ a, b, audio }: Awaited<ReturnType<typeof parts>>) => ({
        segments: [a, edited(b, (m) => Object.assign(m, { segmentFrames: 30 }))],
        audio,
      }),
      /segmentFrames/,
    ],
    [
      'another FFmpeg',
      ({ a, b, audio }: Awaited<ReturnType<typeof parts>>) => ({
        segments: [
          a,
          edited(b, (m) => Object.assign(m, { ffmpeg: { ...m.ffmpeg, version: 'n7' } })),
        ],
        audio,
      }),
      /ffmpeg/,
    ],
    [
      'an audio pass of another composition',
      ({ a, b, audio }: Awaited<ReturnType<typeof parts>>) => ({
        segments: [a, b],
        audio: edited(audio, (m) =>
          Object.assign(m, { compositionHash: `sha256:${'1'.repeat(64)}` }),
        ),
      }),
      /audio manifest differs/,
    ],
    [
      'an audio pass of another FFmpeg',
      ({ a, b, audio }: Awaited<ReturnType<typeof parts>>) => ({
        segments: [a, b],
        audio: edited(audio, (m) =>
          Object.assign(m, { identity: { ...m.identity, ffmpegVersion: 'n7' } }),
        ),
      }),
      /audio manifest differs/,
    ],
    [
      'an audio pass of a shorter range',
      ({ a, b, audio }: Awaited<ReturnType<typeof parts>>) => ({
        segments: [a, b],
        audio: edited(audio, (m) =>
          Object.assign(m, { range: { ...m.range, toUs: 8_000_000, frameCount: 240 } }),
        ),
      }),
      /not the range/,
    ],
    [
      'a segment off the grid',
      ({ a, b, audio }: Awaited<ReturnType<typeof parts>>) => ({
        segments: [
          a,
          edited(b, (m) =>
            Object.assign(m, {
              segments: m.segments.map((s) => ({ ...s, firstFrame: s.firstFrame + 1 })),
            }),
          ),
        ],
        audio,
      }),
      /segment grid/,
    ],
    [
      'frames that are not the segments’',
      ({ a, b, audio }: Awaited<ReturnType<typeof parts>>) => ({
        segments: [a, edited(b, (m) => Object.assign(m, { frames: m.frames.slice(1) }))],
        audio,
      }),
      /other frames/,
    ],
    [
      'a file name that is a path',
      ({ a, b, audio }: Awaited<ReturnType<typeof parts>>) => ({
        segments: [
          a,
          edited(b, (m) =>
            Object.assign(m, { segments: m.segments.map((s) => ({ ...s, file: `../${s.file}` })) }),
          ),
        ],
        audio,
      }),
      /plain file name/,
    ],
    [
      'another kind of manifest',
      ({ a, b, audio }: Awaited<ReturnType<typeof parts>>) => ({
        segments: [a, b],
        audio: edited(audio, (m) => Object.assign(m, { kind: 'segments' })),
      }),
      /audio manifest of version 7/,
    ],
    [
      'no segments',
      ({ audio }: Awaited<ReturnType<typeof parts>>) => ({ segments: [], audio }),
      /at least one/,
    ],
  ])('refuses %s with join-invalid before FFmpeg runs', async (_, pick, message) => {
    const given = await parts();
    const before = given.run.log.length;
    const { segments, audio } = pick(given);
    await expect(
      joinSegmentsWith(
        { segments, audio, outputPath: '/j/v.mp4', ffmpeg: PATHS },
        given.run.dependencies,
      ),
    ).rejects.toMatchObject({
      code: 'join-invalid',
      message: expect.stringMatching(message) as unknown,
    });
    expect(given.run.log.slice(before).some((line) => line.startsWith('join'))).toBe(false);
  });

  it('refuses a segment file or an audio file that changed since its manifest', async () => {
    for (const path of ['/j/b/segment-000004.mp4', '/j/audio/audio.wav']) {
      const { run, a, b, audio } = await parts();
      const file = run.files.get(path);
      if (file === undefined) throw new Error(`no ${path}`);
      run.files.set(path, { ...file, hash: `sha256:${'2'.repeat(64)}` });
      await expect(
        joinSegmentsWith(
          { segments: [a, b], audio, outputPath: '/j/v.mp4', ffmpeg: PATHS },
          run.dependencies,
        ),
      ).rejects.toMatchObject({ code: 'join-invalid' });
      expect(run.files.has('/j/v.mp4')).toBe(false);
    }
  });

  it('refuses a segment file that is missing', async () => {
    const { run, a, b, audio } = await parts();
    run.files.delete('/j/a/segment-000000.mp4');
    await expect(
      joinSegmentsWith(
        { segments: [a, b], audio, outputPath: '/j/v.mp4', ffmpeg: PATHS },
        run.dependencies,
      ),
    ).rejects.toMatchObject({ code: 'join-invalid' });
  });

  it('compares the decode of the parts without the seek of one of them, and keeps the seek (D82.5)', async () => {
    const { a, b, audio } = await parts();
    const decode = {
      decoder: { release: 'r', asset: 'a', url: 'u', archiveSha256: 's' },
      decodeArgs: ['-i', '<input>'],
      sources: [],
    } as unknown as ManifestVideo;
    const withVideo = (
      part: JoinPart<SegmentsManifest>,
      video: ManifestVideo,
    ): JoinPart<SegmentsManifest> => ({ ...part, manifest: { ...part.manifest, video } });
    const seekArgs = ['-ss', '<start>', '-i', '<input>'];
    const plan = joinPlan([withVideo(a, decode), withVideo(b, { ...decode, seekArgs })], audio);
    expect(plan.video).toEqual({ ...decode, seekArgs });
    expect(joinPlan([withVideo(a, decode), withVideo(b, decode)], audio).video).toEqual(decode);
    expect(() =>
      joinPlan(
        [withVideo(a, decode), withVideo(b, { ...decode, decodeArgs: ['-i', 'other'], seekArgs })],
        audio,
      ),
    ).toThrow(/differ in video/);
  });

  it('keeps the alpha decode of the parts and the seek of an alpha decoder of one of them (D99.5)', async () => {
    const { a, b, audio } = await parts();
    const decode = {
      decoder: { release: 'r', asset: 'a', url: 'u', archiveSha256: 's' },
      decodeArgs: ['-i', '<input>'],
      sources: [],
      alphaDecodeArgs: ['-i', '<input>', '-vf', 'extractplanes=y'],
    } as unknown as ManifestVideo;
    const withVideo = (
      part: JoinPart<SegmentsManifest>,
      video: ManifestVideo,
    ): JoinPart<SegmentsManifest> => ({ ...part, manifest: { ...part.manifest, video } });
    const seekArgs = ['-ss', '<start>', '-i', '<input>'];
    const alphaSeekArgs = ['-ss', '<start>', '-i', '<input>', '-vf', 'extractplanes=y'];
    const plan = joinPlan(
      [withVideo(a, { ...decode, alphaSeekArgs }), withVideo(b, { ...decode, seekArgs })],
      audio,
    );
    expect(plan.video).toEqual({ ...decode, seekArgs, alphaSeekArgs });
    // The order a job writes them in: the additive fields after the three of D50.5.
    expect(Object.keys(plan.video ?? {})).toEqual([
      'decoder',
      'decodeArgs',
      'sources',
      'seekArgs',
      'alphaDecodeArgs',
      'alphaSeekArgs',
    ]);
    expect(joinPlan([withVideo(a, decode), withVideo(b, decode)], audio).video).toEqual(decode);
    // Parts of a document with a node with alpha and of one without are not one render.
    const opaque = { ...decode, alphaDecodeArgs: undefined } as unknown as ManifestVideo;
    expect(() => joinPlan([withVideo(a, decode), withVideo(b, opaque)], audio)).toThrow(
      /differ in video/,
    );
  });

  it('is a pure function of the manifests, and orders the segments by index', async () => {
    const { a, b, audio } = await parts();
    const plan = joinPlan([b, a], audio);
    expect(plan.segments.map(({ index, path }) => [index, path])).toEqual([
      [0, '/j/a/segment-000000.mp4'],
      [1, '/j/a/segment-000001.mp4'],
      [2, '/j/b/segment-000002.mp4'],
      [3, '/j/b/segment-000003.mp4'],
      [4, '/j/b/segment-000004.mp4'],
    ]);
    expect(plan.frames.map(({ index }) => index)).toEqual(Array.from({ length: 300 }, (_, i) => i));
    expect(plan.audioPath).toBe('/j/audio/audio.wav');
  });
});

describe('a still frame on a fake render and FFmpeg (D47.7)', () => {
  const png = new Uint8Array([137, 80, 78, 71, 1, 2, 3]);
  const encoded = new Uint8Array([255, 216, 255, 9]);

  function stillRun(): { deps: StillDependencies; log: string[] } {
    const log: string[] = [];
    const tools = {
      identity: {
        ffmpegSha256: FFMPEG_SHA256,
        ffprobeSha256: FFPROBE_SHA256,
        version: 'n8.1.3-20260921',
        configuration: FFMPEG_CONFIGURATION,
        encoders: [...REQUIRED_ENCODERS],
      },
      run(args: readonly string[], input: Uint8Array) {
        log.push(`encode ${args[args.length - 2] ?? ''} ${String(input.length)}`);
        return Promise.resolve({ code: 0, stdout: encoded, stderr: '' });
      },
    } as unknown as FfmpegTools;
    return {
      log,
      deps: {
        render(given) {
          log.push(`render ${given.timesUs.join(',')}`);
          return Promise.resolve({
            frames: [{ index: 75, timeUs: 2_500_000, png }],
            manifest: {
              manifestVersion: 3,
              preset: {
                name: 'frames-png',
                width: 1080,
                height: 1920,
                fps: 30,
                deviceScaleFactor: 1,
              },
              frames: [{ index: 75, timeUs: 2_500_000, sha256: sha256(png) }],
              ffmpeg: null,
            } as unknown as RenderManifest,
          });
        },
        tools: () => {
          log.push('tools');
          return Promise.resolve(tools);
        },
      },
    };
  }

  const still = (change: Partial<StillRequest> = {}): StillRequest => ({
    document: referenceComposition,
    resolveAsset: ({ id }) => ASSETS[id] ?? null,
    timeUs: 2_500_000,
    format: 'png',
    ...change,
  });

  it('returns the captured PNG bytes unchanged, without FFmpeg', async () => {
    const { deps, log } = stillRun();
    const result = await renderStillWith(still(), deps);
    expect(result.bytes).toBe(png);
    expect(result.mediaType).toBe('image/png');
    expect(result.manifest).toMatchObject({
      manifestVersion: 7,
      kind: 'still',
      clear: 'white',
      preset: { name: 'still-png' },
      output: { mediaType: 'image/png', sha256: sha256(png) },
      ffmpeg: null,
    });
    // A still is a reference capture: its manifest names no capture (D88.1, D88.2).
    expect(result.manifest).not.toHaveProperty('capture');
    expect(log).toEqual(['render 2500000']);
  });

  it('renders a canvas of the bound of the schema, and refuses one above maxCanvasPixels before it renders (D89.1)', async () => {
    const large = largeCanvas(MAX_CANVAS, MAX_CANVAS);
    const { deps, log } = stillRun();
    await expect(renderStillWith(still({ document: large }), deps)).resolves.toBeDefined();
    expect(log).toEqual(['render 2500000']);
    const refused = stillRun();
    await expect(
      renderStillWith(
        still({ document: large, limits: { maxCanvasPixels: MAX_CANVAS * MAX_CANVAS - 1 } }),
        refused.deps,
      ),
    ).rejects.toMatchObject({ code: 'limit-exceeded', message: /pixels of a canvas/ });
    expect(refused.log).toEqual([]);
  });

  it.each([
    ['jpeg', 'mjpeg', 'image/jpeg'],
    ['webp', 'webp', 'image/webp'],
  ])('encodes %s from the PNG with the pinned FFmpeg', async (format, muxer, mediaType) => {
    const { deps, log } = stillRun();
    const result = await renderStillWith(still({ format, ffmpeg: PATHS }), deps);
    expect(result.bytes).toBe(encoded);
    expect(result.manifest.output).toEqual({ mediaType, sha256: sha256(encoded) });
    expect(result.manifest.preset.name).toBe(`still-${format}`);
    expect(result.manifest.ffmpeg?.args).toEqual(stillArgs(format as 'jpeg' | 'webp', reference));
    expect(log).toEqual(['tools', 'render 2500000', `encode ${muxer} ${String(png.length)}`]);
  });

  it.each([
    ['still-format-unsupported', { format: 'gif' }],
    ['frame-out-of-range', { timeUs: 2_500_001 }],
    ['frame-out-of-range', { timeUs: 10_000_000 }],
    ['ffmpeg-missing', { format: 'jpeg' }],
    ['invalid-document', { document: { schemaVersion: '0.2' } }],
  ] as const)('refuses with %s before anything renders', async (code, change) => {
    const { deps, log } = stillRun();
    await expect(renderStillWith(still(change), deps)).rejects.toMatchObject({ code });
    expect(log).toEqual([]);
  });
});

describe('a transparent document in a still and a video job (D89.2)', () => {
  const transparent = variant((draft) => {
    draft['clear'] = 'transparent';
  });
  const transparentHash = sha256(canonicalJson(validated(transparent)));

  it('premise: the transparent document differs from the reference in its clear alone', () => {
    expect((referenceComposition as { clear: string }).clear).toBe('white');
    expect(transparentHash).not.toBe(sha256(canonicalJson(reference)));
  });

  /** A still on a fake render that records the document it was given. */
  function stillOf(format: string) {
    const documents: unknown[] = [];
    const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47]);
    const deps: StillDependencies = {
      render(given) {
        documents.push(given.document);
        const composition = validated(given.document);
        return Promise.resolve({
          frames: [{ index: 75, timeUs: 2_500_000, png }],
          manifest: {
            manifestVersion: 3,
            compositionHash: sha256(canonicalJson(composition)),
            preset: {
              name: 'frames-png',
              width: 1080,
              height: 1920,
              fps: 30,
              deviceScaleFactor: 1,
            },
            frames: [{ index: 75, timeUs: 2_500_000, sha256: sha256(png) }],
            ffmpeg: null,
          } as unknown as RenderManifest,
        });
      },
      tools: () =>
        Promise.resolve({
          identity: {
            ffmpegSha256: FFMPEG_SHA256,
            ffprobeSha256: FFPROBE_SHA256,
            version: 'n8.1.3-20260921',
            configuration: FFMPEG_CONFIGURATION,
            encoders: [...REQUIRED_ENCODERS],
          },
          run: () => Promise.resolve({ code: 0, stdout: new Uint8Array([1, 2, 3]), stderr: '' }),
        } as unknown as FfmpegTools),
    };
    const request: StillRequest = {
      document: transparent,
      resolveAsset: ({ id }) => ASSETS[id] ?? null,
      timeUs: 2_500_000,
      format,
      ffmpeg: PATHS,
    };
    return { documents, run: () => renderStillWith(request, deps) };
  }

  it.each(['png', 'webp'])(
    'keeps the clear of a %s still: the page loads the document as given',
    async (format) => {
      const { documents, run } = stillOf(format);
      const { manifest } = await run();
      expect(documents).toEqual([transparent]);
      expect(documents[0]).toBe(transparent);
      expect(manifest.clear).toBe('transparent');
      expect(manifest.compositionHash).toBe(transparentHash);
    },
  );

  it('renders a JPEG still from a copy with a white clear, and keeps the hash of the document as given', async () => {
    const { documents, run } = stillOf('jpeg');
    const { manifest } = await run();
    expect(documents).toHaveLength(1);
    expect(documents[0]).not.toBe(transparent);
    expect(JSON.stringify(documents[0])).toBe(
      JSON.stringify({ ...(transparent as object), clear: 'white' }),
    );
    expect(manifest.clear).toBe('white');
    expect(manifest.compositionHash).toBe(transparentHash);
  });

  it('renders every frame of an export from a copy with a white clear, and keeps the hash of the document as given', async () => {
    const run = fakeRun();
    const { manifest } = await exportWith(request({ document: transparent }), run.dependencies);
    expect(run.log.filter((line) => line.startsWith('load '))).toEqual(['load 0.40 white']);
    expect(manifest.clear).toBe('white');
    expect(manifest.compositionHash).toBe(transparentHash);
  });

  it('renders every frame of a range job from a copy with a white clear', async () => {
    const run = fakeRun();
    const { manifest } = await segmentsJob(
      run,
      { fromUs: 0, toUs: 2_000_000 },
      '/jobs/transparent',
      { document: transparent },
    );
    expect(run.log.filter((line) => line.startsWith('load '))).toEqual(['load 0.40 white']);
    expect(manifest.clear).toBe('white');
    expect(manifest.compositionHash).toBe(transparentHash);
  });
});

describe('memory of the export (D29.3, specification §5 P5)', () => {
  it('premise: the garbage collector can be called', () => {
    expect(typeof globalThis.gc).toBe('function');
  });

  it(
    'keeps no frame: live memory does not grow with the number of frames',
    { timeout: 120_000 },
    async () => {
      const size = 4 * 1024 * 1024;
      const peaks: number[] = [];
      const measure = async (frames: number): Promise<number> => {
        let peak = 0;
        const document = variant((draft) => {
          draft.durationUs = Math.round((frames * 1_000_000) / 30);
          for (const scene of draft['scenes'] as { durationUs: number }[]) {
            scene.durationUs = draft['durationUs'] as number;
          }
          draft.clips = [];
        });
        const run = fakeRun({
          frameSize: size,
          onFrame: (index) => {
            if (index % 10 === 9) {
              globalThis.gc?.();
              peak = Math.max(peak, process.memoryUsage().arrayBuffers);
            }
          },
        });
        // The reference animations end within the shortened document; only its length matters here.
        await exportWith(request({ document }), run.dependencies).catch((reason: unknown) => {
          throw reason;
        });
        return peak;
      };
      globalThis.gc?.();
      const baseline = process.memoryUsage().arrayBuffers;
      peaks.push(await measure(30), await measure(300));
      const [short = 0, long = 0] = peaks;
      // Keeping every frame would grow the peak by the 270 extra frames of 4 MB; the window
      // of D29.3 holds three. A quarter of that growth is far above the collector's slack and
      // far below what retention would cost.
      const retained = (300 - 30) * size;
      expect(long - short).toBeLessThan(retained / 4);
      expect(long - baseline).toBeLessThan(retained / 4);
    },
  );
});

describe('the documents of the Custom HTML frames (D29.7)', () => {
  const shell = (loaderId: string): FrameDocument => ({ loaderId, url: 'about:srcdoc' });
  const one = new Map([['frame-a', shell('load-1')]]);

  it('counts the Custom HTML nodes of a composition, and none when there are none', () => {
    expect(customHtmlNodes(reference)).toBe(1);
    const two = validated(
      variant((draft) => {
        const [scene] = draft.scenes as Record<string, unknown>[];
        const nodes = (scene?.nodes ?? []) as Record<string, unknown>[];
        const element = nodes.find(({ type }) => type === 'custom-html');
        nodes.push({ ...structuredClone(element), id: 'node-second' });
      }),
    );
    expect(customHtmlNodes(two)).toBe(2);
    const none = validated(
      variant((draft) => {
        const [scene] = draft.scenes as Record<string, unknown>[];
        if (scene !== undefined) {
          scene.nodes = (scene.nodes as Record<string, unknown>[]).filter(
            ({ type }) => type !== 'custom-html',
          );
        }
      }),
    );
    expect(customHtmlNodes(none)).toBe(0);
  });

  it('counts every placement of an element that a definition holds, each a frame of its own (D104.4)', () => {
    expect(customHtmlNodes(validated(placedHtmlComposition))).toBe(2);
  });

  it('counts an element inside a group, which schema 0.2 cannot express yet', () => {
    // Groups hold image and text nodes only (D16), so this document is forged on
    // purpose: the count must not depend on where an element sits in the tree.
    const nested = {
      scenes: [
        {
          nodes: [
            { type: 'group', children: [{ type: 'custom-html' }, { type: 'text' }] },
            { type: 'custom-html' },
          ],
        },
      ],
    } as unknown as ValidatedComposition;
    expect(customHtmlNodes(nested)).toBe(2);
  });

  it('accepts as many shells as the composition has nodes, and the same ones again', () => {
    expect(documentsProblem(1, null, one)).toBeNull();
    expect(documentsProblem(1, one, new Map([['frame-a', shell('load-1')]]))).toBeNull();
    expect(documentsProblem(0, null, new Map())).toBeNull();
  });

  it('refuses a page that shows another number of frames than the composition has', () => {
    // The fail-open case: a frame the Producer cannot see is not an empty check.
    expect(documentsProblem(1, null, new Map())).toContain('0 Custom HTML frames');
    expect(documentsProblem(1, null, new Map([...one, ['frame-b', shell('load-2')]]))).toContain(
      '2 Custom HTML frames',
    );
  });

  it('refuses a document that is not the shell, or another document than the first frame', () => {
    expect(
      documentsProblem(
        1,
        null,
        new Map([['frame-a', { loaderId: 'load-1', url: 'chrome-error://chromewebdata/' }]]),
      ),
    ).toContain('instead of its shell');
    expect(documentsProblem(1, one, new Map([['frame-a', shell('load-2')]]))).toContain(
      'loaded another document',
    );
    expect(documentsProblem(1, one, new Map([['frame-b', shell('load-1')]]))).toContain('is gone');
  });
});

/** Every progress event of a job, in order (D48.1). */
function progress(): { events: ProgressEvent[]; onProgress: (event: ProgressEvent) => void } {
  const events: ProgressEvent[] = [];
  return { events, onProgress: (event) => events.push(event) };
}

describe('the job contract on a fake frame loop and FFmpeg (D48)', () => {
  it('reports one start, a frame per frame, and a segment per finished segment, in order', async () => {
    const run = fakeRun();
    const { events, onProgress } = progress();
    await segmentsJob(run, { fromUs: 4_000_000, toUs: 10_000_000 }, '/jobs/c', { onProgress });
    expect(events[0]).toEqual({ event: 'start', frames: 180, segments: 3 });
    const frames = events.filter((event) => event.event === 'frame');
    expect(frames.map((event) => [event.frame, event.done, event.frames])).toEqual(
      Array.from({ length: 180 }, (_, i) => [120 + i, i + 1, 180]),
    );
    const order = events.map((event) =>
      event.event === 'frame'
        ? event.frame
        : event.event === 'segment'
          ? `s${String(event.segment)}`
          : event.event,
    );
    // A segment is reported after its last frame and before the next segment's first.
    expect(order.indexOf('s2')).toBe(order.indexOf(179) + 1);
    expect(order.indexOf(180)).toBe(order.indexOf('s2') + 1);
    expect(events.filter((event) => event.event === 'segment')).toEqual([
      { event: 'segment', segment: 2, done: 1, segments: 3 },
      { event: 'segment', segment: 3, done: 2, segments: 3 },
      { event: 'segment', segment: 4, done: 3, segments: 3 },
    ]);
    // Every event has exactly the keys of its kind.
    for (const event of events) {
      expect(Object.keys(event).sort()).toEqual(
        {
          start: ['event', 'frames', 'segments'],
          frame: ['done', 'event', 'frame', 'frames'],
          segment: ['done', 'event', 'segment', 'segments'],
        }[event.event],
      );
    }
  });

  it('reports the same frames for a one-pass export, and a start without frames for the audio pass', async () => {
    const { events, onProgress } = progress();
    await exportWith(request({ onProgress }), fakeRun().dependencies);
    expect(events[0]).toEqual({ event: 'start', frames: 300, segments: 5 });
    expect(events.filter((event) => event.event === 'frame')).toHaveLength(300);
    const audio = progress();
    await audioJob(fakeRun(), '/jobs/audio', { onProgress: audio.onProgress });
    expect(audio.events).toEqual([{ event: 'start', frames: 0, segments: 0 }]);
  });

  it('cancels a range job: kills FFmpeg, closes the page, and leaves no file under any name', async () => {
    const controller = new AbortController();
    const run = fakeRun({
      onFrame: (index) => {
        if (index === 190) controller.abort();
      },
    });
    await expect(
      segmentsJob(run, { fromUs: 4_000_000, toUs: 10_000_000 }, '/jobs/c', {
        signal: controller.signal,
      }),
    ).rejects.toMatchObject({ code: 'cancelled' });
    expect(run.log).toContain('kill');
    expect(run.log).toContain('close');
    // Segment 2 was finished before the signal; a cancelled job removes it again.
    expect(run.log).toContain('remove segment-000002.mp4');
    expect(run.log).toContain('remove segment-000003.mp4.partial');
    expect([...run.files.keys()]).toEqual([]);
    // The frame loop stops at the first frame after the signal.
    expect(run.deliveredFrames).toBe(190 - 120 + 1);
  });

  it('cancels a one-pass export, and removes its parts and its output', async () => {
    const controller = new AbortController();
    const run = fakeRun({
      onFrame: (index) => {
        if (index === 200) controller.abort();
      },
    });
    await expect(
      exportWith(request({ signal: controller.signal }), run.dependencies),
    ).rejects.toMatchObject({ code: 'cancelled' });
    expect(run.log).toContain('kill');
    expect([...run.files.keys()]).toEqual([]);
  });

  it('ends with the reason of the signal when it is a ProducerError: a wall time that ran out', async () => {
    const controller = new AbortController();
    const run = fakeRun({
      onFrame: (index) => {
        if (index === 10) {
          controller.abort(new ProducerError('limit-exceeded', 'The job ran for too long.'));
        }
      },
    });
    await expect(
      segmentsJob(run, undefined, '/jobs/all', { signal: controller.signal }),
    ).rejects.toMatchObject({ code: 'limit-exceeded', message: 'The job ran for too long.' });
    expect([...run.files.keys()]).toEqual([]);
  });

  it('starts nothing for a signal that already aborted', async () => {
    const controller = new AbortController();
    controller.abort();
    const run = fakeRun();
    await expect(
      segmentsJob(run, undefined, '/jobs/all', { signal: controller.signal }),
    ).rejects.toMatchObject({ code: 'cancelled' });
    await expect(audioJob(run, '/jobs/audio', { signal: controller.signal })).rejects.toMatchObject(
      { code: 'cancelled' },
    );
    await expect(
      exportWith(request({ signal: controller.signal }), run.dependencies),
    ).rejects.toMatchObject({ code: 'cancelled' });
    expect(run.log).toEqual([]);
  });

  it('kills the audio pass and the join on the signal, and removes what they wrote', async () => {
    const audioCancel = new AbortController();
    const run = fakeRun({
      onPass: (args) => {
        if (!args.includes('concat')) audioCancel.abort();
      },
    });
    await expect(
      audioJob(run, '/jobs/audio', { signal: audioCancel.signal }),
    ).rejects.toMatchObject({ code: 'cancelled' });
    expect(run.log).toContain('killed pass');
    expect(run.log).toContain('remove audio.wav.partial');
    expect(run.files.has('/jobs/audio/audio.wav')).toBe(false);

    const joinCancel = new AbortController();
    const parts = fakeRun({
      onPass: (args) => {
        if (args.includes('concat')) joinCancel.abort();
      },
    });
    const range = await segmentsJob(parts, undefined, '/jobs/all');
    const audio = await audioJob(parts, '/jobs/audio');
    await expect(
      joinSegmentsWith(
        {
          segments: [range],
          audio,
          outputPath: '/jobs/video-1080p.mp4',
          ffmpeg: PATHS,
          signal: joinCancel.signal,
        },
        parts.dependencies,
      ),
    ).rejects.toMatchObject({ code: 'cancelled' });
    expect(parts.log).toContain('killed pass');
    expect(parts.files.has('/jobs/video-1080p.mp4')).toBe(false);
  });

  const imageBytes = ASSETS['asset-image']?.bytes.byteLength ?? 0;
  const totalBytes = Object.values(ASSETS).reduce((sum, { bytes }) => sum + bytes.byteLength, 0);
  const documentBytes = new TextEncoder().encode(canonicalJson(reference)).byteLength;

  it.each([
    ['the document size', { maxDocumentBytes: documentBytes - 1 }],
    ['the duration', { maxDurationUs: 9_999_999 }],
    ['the frames of the range', { maxFrames: 179 }],
    ['the number of assets', { maxAssets: 2 }],
    ['the pixels of the canvas', { maxCanvasPixels: 1080 * 1920 - 1 }],
    ['the size of one asset', { maxAssetBytes: imageBytes - 1 }],
    ['the size of all assets', { maxTotalAssetBytes: totalBytes - 1 }],
    ['a limit that is not a non-negative integer', { maxFrames: -1 }],
  ])('refuses %s with limit-exceeded before a browser or FFmpeg starts', async (_, limits) => {
    const run = fakeRun();
    await expect(
      segmentsJob(run, { fromUs: 4_000_000, toUs: 10_000_000 }, '/jobs/c', { limits }),
    ).rejects.toMatchObject({ code: 'limit-exceeded' });
    expect(run.log).toEqual([]);
  });

  it('accepts a job exactly at every limit', async () => {
    const run = fakeRun();
    const { manifest } = await segmentsJob(
      run,
      { fromUs: 4_000_000, toUs: 10_000_000 },
      '/jobs/c',
      {
        limits: {
          maxDocumentBytes: documentBytes,
          maxDurationUs: 10_000_000,
          maxFrames: 180,
          maxAssets: 3,
          maxCanvasPixels: 1080 * 1920,
          maxAssetBytes: Math.max(...Object.values(ASSETS).map(({ bytes }) => bytes.byteLength)),
          maxTotalAssetBytes: totalBytes,
        },
      },
    );
    expect(manifest.segments).toHaveLength(3);
  });

  it('checks the pixels of every definition, whether placed or not, against maxCanvasPixels (D89.1)', async () => {
    const run = fakeRun();
    await expect(
      segmentsJob(run, { fromUs: 4_000_000, toUs: 10_000_000 }, '/jobs/c', {
        document: withDefinition(1920, 1920),
        limits: { maxCanvasPixels: 1080 * 1920 },
      }),
    ).rejects.toMatchObject({
      code: 'limit-exceeded',
      message: expect.stringMatching(/definition "definition-large".*3686400/) as unknown,
    });
    expect(run.log).toEqual([]);
    await expect(
      audioJob(fakeRun(), '/jobs/audio', {
        document: withDefinition(1920, 1920),
        limits: { maxCanvasPixels: 1920 * 1920 },
      }),
    ).resolves.toBeDefined();
  });

  it('checks the frames of the audio pass and of the export against their ranges', async () => {
    await expect(
      audioJob(fakeRun(), '/jobs/audio', {
        range: { fromUs: 0, toUs: 2_000_000 },
        limits: { maxFrames: 59 },
      }),
    ).rejects.toMatchObject({ code: 'limit-exceeded' });
    await expect(
      exportWith(request({ limits: { maxFrames: 299 } }), fakeRun().dependencies),
    ).rejects.toMatchObject({ code: 'limit-exceeded' });
  });

  it('passes the signal, the progress, and the limits of a still to its render, and counts it as one frame', async () => {
    const seen: Parameters<StillDependencies['render']>[0][] = [];
    const controller = new AbortController();
    const { onProgress } = progress();
    const deps: StillDependencies = {
      render(given) {
        seen.push(given);
        return Promise.reject(new ProducerError('page-error', 'stop here'));
      },
      tools: () => Promise.reject(new Error('no FFmpeg for png')),
    };
    const base: StillRequest = {
      document: referenceComposition,
      resolveAsset: ({ id }) => ASSETS[id] ?? null,
      timeUs: 2_500_000,
      format: 'png',
    };
    await expect(
      renderStillWith(
        { ...base, signal: controller.signal, onProgress, limits: { maxFrames: 1 } },
        deps,
      ),
    ).rejects.toMatchObject({ code: 'page-error' });
    expect(seen[0]).toMatchObject({
      signal: controller.signal,
      onProgress,
      limits: { maxFrames: 1 },
    });
    await expect(
      renderStillWith({ ...base, limits: { maxDurationUs: 1 } }, deps),
    ).rejects.toMatchObject({ code: 'limit-exceeded' });
    expect(seen).toHaveLength(1);
    controller.abort();
    await expect(
      renderStillWith({ ...base, signal: controller.signal }, deps),
    ).rejects.toMatchObject({ code: 'cancelled' });
    expect(seen).toHaveLength(1);
  });
});

/** Frame `n` of the reference composition (30 fps) as a time. */
const at = (frame: number): number => (frame >= 300 ? 10_000_000 : frameToTimeUs(frame, 30));
/** The fragment of D80's examples: frames 7 to 73, 67 frames. */
const FRAGMENT = { fromUs: at(7), toUs: at(74) };
const FRAGMENT_GRID = { range: FRAGMENT, minSegmentFrames: 15 };

describe('a grid anchored on a span (D80.1–D80.3)', () => {
  const grid = (
    firstFrame: number,
    frameCount: number,
    segmentFrames: number,
    minSegmentFrames: number,
  ) => ({ firstFrame, frameCount, segmentFrames, minSegmentFrames });

  it('starts at the span, ends at its end, and merges a last segment under the minimum', () => {
    expect(gridSegments(grid(7, 67, 30, 1))).toEqual([
      { index: 0, firstFrame: 7, frameCount: 30 },
      { index: 1, firstFrame: 37, frameCount: 30 },
      { index: 2, firstFrame: 67, frameCount: 7 },
    ]);
    expect(gridSegments(grid(7, 67, 30, 7))).toHaveLength(3);
    expect(gridSegments(grid(7, 67, 30, 8))).toEqual([
      { index: 0, firstFrame: 7, frameCount: 30 },
      { index: 1, firstFrame: 37, frameCount: 37 },
    ]);
    // Frames 7 to 12 of the host's example: one segment, however short.
    expect(gridSegments(grid(7, 6, 15, 15))).toEqual([{ index: 0, firstFrame: 7, frameCount: 6 }]);
    expect(gridSegments(grid(7, 60, 30, 30))).toHaveLength(2);
  });

  it('is the grid of D47.1 for the whole composition with nothing merged', () => {
    for (const length of [1, 7, 45, 60, 128, 300, 1_000]) {
      expect(gridSegments(grid(0, 300, length, 1))).toEqual(segmentsOf(reference, length));
    }
    const of = (length: number, min: number) =>
      isCompositionGrid(reference, segmentGrid(reference, length, { minSegmentFrames: min }));
    expect(of(60, 60)).toBe(true);
    expect(of(128, 44)).toBe(true);
    expect(of(128, 45)).toBe(false);
    expect(isCompositionGrid(reference, segmentGrid(reference, 60, FRAGMENT_GRID))).toBe(false);
  });

  it('keeps every segment between the minimum and twice the length, contiguous over the span', () => {
    let seed = 7;
    const next = (bound: number): number => {
      seed = (seed * 1_103_515_245 + 12_345) % 2_147_483_648;
      return seed % bound;
    };
    for (let trial = 0; trial < 2_000; trial += 1) {
      const length = 1 + next(40);
      const g = grid(next(50), 1 + next(200), length, 1 + next(length));
      const segments = gridSegments(g);
      let frame = g.firstFrame;
      segments.forEach((segment, index) => {
        expect(segment.index).toBe(index);
        expect(segment.firstFrame).toBe(frame);
        if (index < segments.length - 1) expect(segment.frameCount).toBe(length);
        else {
          expect(segment.frameCount).toBeLessThan(2 * length);
          if (segments.length > 1)
            expect(segment.frameCount).toBeGreaterThanOrEqual(g.minSegmentFrames);
        }
        frame += segment.frameCount;
      });
      expect(frame).toBe(g.firstFrame + g.frameCount);
    }
  });

  it('takes a shortest last segment from 1 to the segment length', () => {
    expect(checkedMinSegmentFrames(undefined, 30)).toBe(1);
    expect(checkedMinSegmentFrames(30, 30)).toBe(30);
    for (const bad of [0, 31, 1.5, -1, Number.NaN]) {
      expect(() => checkedMinSegmentFrames(bad, 30)).toThrow(
        expect.objectContaining({ code: 'segment-length-invalid' }),
      );
    }
  });

  it('takes a span of frame times, and ranges whose ends are its boundaries', () => {
    const g = segmentGrid(reference, 30, FRAGMENT_GRID);
    expect(g).toEqual(grid(7, 67, 30, 15));
    expect(gridRange(reference, g, undefined)).toEqual({
      ...FRAGMENT,
      firstFrame: 7,
      frameCount: 67,
    });
    expect(gridRange(reference, g, { fromUs: at(37), toUs: at(74) })).toEqual({
      fromUs: at(37),
      toUs: at(74),
      firstFrame: 37,
      frameCount: 37,
    });
    for (const range of [
      { fromUs: at(7), toUs: at(67) }, // the boundary the merge removed
      { fromUs: at(8), toUs: at(37) },
      { fromUs: 0, toUs: at(37) },
      { fromUs: at(37), toUs: at(75) },
    ]) {
      expect(() => gridRange(reference, g, range)).toThrow(
        expect.objectContaining({ code: 'range-invalid' }),
      );
    }
    for (const span of [
      { fromUs: at(7) + 1, toUs: at(74) },
      { fromUs: at(7), toUs: at(7) },
      { fromUs: 0, toUs: 10_000_001 },
    ]) {
      expect(() => segmentGrid(reference, 30, { range: span })).toThrow(
        expect.objectContaining({ code: 'range-invalid' }),
      );
    }
  });
});

describe('jobs on a grid anchored on a span (D80)', () => {
  const onFragment = { segmentFrames: 30, grid: FRAGMENT_GRID } as const;

  it('render the fragment in jobs of whole segments that join with the audio of the fragment', async () => {
    const run = fakeRun();
    const late = await segmentsJob(run, { fromUs: at(37), toUs: at(74) }, '/g/b', onFragment);
    const early = await segmentsJob(run, { fromUs: at(7), toUs: at(37) }, '/g/a', onFragment);
    expect(early.manifest.grid).toEqual({
      ...FRAGMENT,
      firstFrame: 7,
      frameCount: 67,
      minSegmentFrames: 15,
    });
    expect(
      late.manifest.segments.map(({ index, firstFrame, frameCount, file }) => [
        index,
        firstFrame,
        frameCount,
        file,
      ]),
    ).toEqual([[1, 37, 37, 'segment-000001.mp4']]);
    const audio = await audioJob(run, '/g/audio', { range: FRAGMENT });
    const { manifest } = await joinSegmentsWith(
      { segments: [late, early], audio, outputPath: '/g/video.mp4', ffmpeg: PATHS },
      run.dependencies,
    );
    expect(manifest.grid).toEqual(early.manifest.grid);
    expect(manifest.range).toEqual({ ...FRAGMENT, firstFrame: 7, frameCount: 67 });
    expect(manifest.segments.map(({ frameCount }) => frameCount)).toEqual([30, 37]);
    expect(manifest.frames.map(({ index }) => index)).toEqual(
      Array.from({ length: 67 }, (_, i) => 7 + i),
    );
    // One job without a range renders the whole span.
    const whole = await segmentsJob(fakeRun(), undefined, '/g/c', onFragment);
    expect(whole.manifest.range).toEqual(manifest.range);
    expect(whole.manifest.segments).toEqual([
      ...early.manifest.segments,
      ...late.manifest.segments,
    ]);
  });

  it('join into the frames, range, and audio of the same fragment in segments of one frame', async () => {
    const run = fakeRun();
    const onGrid = await segmentsJob(run, undefined, '/s/grid', onFragment);
    const single = await segmentsJob(run, FRAGMENT, '/s/one', { segmentFrames: 1 });
    expect(single.manifest.segments).toHaveLength(67);
    const audio = await audioJob(run, '/s/audio', { range: FRAGMENT });
    const join = (part: JoinPart<SegmentsManifest>, name: string) =>
      joinSegmentsWith(
        { segments: [part], audio, outputPath: `/s/${name}.mp4`, ffmpeg: PATHS },
        run.dependencies,
      );
    const a = (await join(onGrid, 'grid')).manifest;
    const b = (await join(single, 'one')).manifest;
    expect(a.frames).toEqual(b.frames);
    expect(a.range).toEqual(b.range);
    expect(a.audio).toEqual(b.audio);
    expect(a.ffmpeg).toEqual(b.ffmpeg);
    expect(a.segmentFrames).toBe(30);
    expect('grid' in b).toBe(false);
  });

  it('write the bytes of D47.1 when the grid is the composition’s, and join with jobs without one', async () => {
    const run = fakeRun();
    const plain = await segmentsJob(run, { fromUs: 0, toUs: 4_000_000 }, '/d/a');
    const named = await segmentsJob(run, { fromUs: 0, toUs: 4_000_000 }, '/d/b', {
      grid: { range: { fromUs: 0, toUs: 10_000_000 }, minSegmentFrames: 60 },
    });
    expect('grid' in plain.manifest).toBe(false);
    expect(canonicalJson(named.manifest)).toBe(canonicalJson(plain.manifest));
    expect(JSON.stringify(named.manifest)).toBe(JSON.stringify(plain.manifest));
    const rest = await segmentsJob(run, { fromUs: 4_000_000, toUs: 10_000_000 }, '/d/c', {
      grid: { minSegmentFrames: 1 },
    });
    const audio = await audioJob(run, '/d/audio');
    const joined = await joinSegmentsWith(
      { segments: [named, rest], audio, outputPath: '/d/v.mp4', ffmpeg: PATHS },
      run.dependencies,
    );
    const onePass = await exportWith(request(), fakeRun().dependencies);
    expect(JSON.stringify(joined.manifest)).toBe(JSON.stringify(onePass.manifest));
  });

  it('refuse a range off the grid and a shortest segment out of bounds before a browser opens', async () => {
    for (const [range, change, code] of [
      [{ fromUs: at(7), toUs: at(67) }, onFragment, 'range-invalid'],
      [{ fromUs: 0, toUs: 2_000_000 }, onFragment, 'range-invalid'],
      [
        undefined,
        { segmentFrames: 30, grid: { ...FRAGMENT_GRID, minSegmentFrames: 31 } },
        'segment-length-invalid',
      ],
      [
        undefined,
        { segmentFrames: 30, grid: { range: { fromUs: at(7), toUs: at(7) } } },
        'range-invalid',
      ],
    ] as const) {
      const run = fakeRun();
      await expect(segmentsJob(run, range, '/x', change)).rejects.toMatchObject({ code });
      expect(run.log).not.toContain('browser');
    }
  });

  async function fragmentParts(): Promise<{
    run: FakeRun;
    a: JoinPart<SegmentsManifest>;
    b: JoinPart<SegmentsManifest>;
    audio: JoinPart<AudioManifest>;
  }> {
    const run = fakeRun();
    const a = await segmentsJob(run, { fromUs: at(7), toUs: at(37) }, '/f/a', onFragment);
    const b = await segmentsJob(run, { fromUs: at(37), toUs: at(74) }, '/f/b', onFragment);
    const audio = await audioJob(run, '/f/audio', { range: FRAGMENT });
    return { run, a, b, audio };
  }

  const edited = (
    part: JoinPart<SegmentsManifest>,
    edit: (manifest: Record<string, unknown> & SegmentsManifest) => void,
  ): JoinPart<SegmentsManifest> => {
    const manifest = structuredClone(part.manifest) as Record<string, unknown> & SegmentsManifest;
    edit(manifest);
    return { ...part, manifest };
  };
  const both =
    (edit: (manifest: Record<string, unknown> & SegmentsManifest) => void) =>
    ({ a, b }: Awaited<ReturnType<typeof fragmentParts>>) => [edited(a, edit), edited(b, edit)];
  const withGrid = (change: Partial<NonNullable<SegmentsManifest['grid']>>) =>
    both((m) => Object.assign(m, { grid: { ...m.grid, ...change } }));

  it.each([
    [
      'a part on the composition’s grid',
      ({ a, b }: Awaited<ReturnType<typeof fragmentParts>>) => [
        a,
        edited(b, (m) => Reflect.deleteProperty(m, 'grid')),
      ],
      /differ in grid/,
    ],
    [
      'a part with another shortest segment',
      ({ a, b }: Awaited<ReturnType<typeof fragmentParts>>) => [
        a,
        edited(b, (m) => Object.assign(m, { grid: { ...m.grid, minSegmentFrames: 8 } })),
      ],
      /differ in grid/,
    ],
    [
      'a segment that is not the grid’s',
      ({ a, b }: Awaited<ReturnType<typeof fragmentParts>>) => [
        a,
        edited(b, (m) =>
          Object.assign(m, { segments: m.segments.map((s) => ({ ...s, frameCount: 30 })) }),
        ),
      ],
      /segment grid/,
    ],
    ['a gap', ({ b }: Awaited<ReturnType<typeof fragmentParts>>) => [b], /gap/],
    ['a span past the end', withGrid({ frameCount: 300 }), /not a span/],
    ['times that are not the span’s', withGrid({ toUs: at(74) + 1 }), /not a span/],
    ['a shortest segment over the length', withGrid({ minSegmentFrames: 31 }), /shortest/],
    [
      'the grid of D47.1 named',
      withGrid({
        firstFrame: 0,
        frameCount: 300,
        fromUs: 0,
        toUs: 10_000_000,
        minSegmentFrames: 1,
      }),
      /grid of D47.1/,
    ],
  ])('refuse %s with join-invalid', async (_, pick, message) => {
    const given = await fragmentParts();
    await expect(
      joinSegmentsWith(
        { segments: pick(given), audio: given.audio, outputPath: '/f/v.mp4', ffmpeg: PATHS },
        given.run.dependencies,
      ),
    ).rejects.toMatchObject({
      code: 'join-invalid',
      message: expect.stringMatching(message) as unknown,
    });
  });

  it('count the segments of the grid in an estimate, and sample the same frames', () => {
    const plain = estimatePlan(referenceComposition, 10, 30);
    const onGrid = estimatePlan(referenceComposition, 10, 30, FRAGMENT_GRID);
    expect(plain.segments).toBe(10);
    expect(onGrid).toEqual({ ...plain, segments: 2 });
    expect(estimatePlan(referenceComposition, 10, 60, { minSegmentFrames: 60 })).toEqual(
      estimatePlan(referenceComposition, 10, 60),
    );
    expect(() => estimatePlan(referenceComposition, 10, 30, { minSegmentFrames: 31 })).toThrow(
      expect.objectContaining({ code: 'segment-length-invalid' }),
    );
  });
});

describe('the plan of an estimate (D48.5)', () => {
  it('samples the middle segment of the grid of its sample length', () => {
    // 300 frames in 30 segments of 10: segment 14 holds frames 140…149.
    expect(estimatePlan(referenceComposition)).toEqual({
      range: { fromUs: frameToTimeUs(140, 30), toUs: frameToTimeUs(150, 30) },
      sampleSegmentFrames: 10,
      frames: 10,
      segmentFrames: 60,
      segments: 5,
    });
    expect(estimatePlan(referenceComposition, 2, 45)).toMatchObject({
      range: { fromUs: frameToTimeUs(148, 30), toUs: frameToTimeUs(150, 30) },
      frames: 2,
      segmentFrames: 45,
      segments: 7,
    });
    expect(estimatePlan(referenceComposition, 300).range).toEqual({ fromUs: 0, toUs: 10_000_000 });
  });

  it('never samples the shorter last segment', () => {
    // 300 frames in segments of 200: the second holds 100.
    expect(estimatePlan(referenceComposition, 200)).toMatchObject({
      range: { fromUs: 0, toUs: frameToTimeUs(200, 30) },
      frames: 200,
    });
  });

  it.each([
    ['one frame', 1],
    ['more frames than the composition has', 301],
    ['a fraction', 2.5],
  ])('refuses %s with range-invalid', (_, samples) => {
    expect(() => estimatePlan(referenceComposition, samples)).toThrow(
      expect.objectContaining({ code: 'range-invalid' }),
    );
  });

  it('refuses an invalid document and segment length with their codes', () => {
    expect(() => estimatePlan({})).toThrow(expect.objectContaining({ code: 'invalid-document' }));
    // A template is rendered only as its instantiation (D58.4).
    expect(() => estimatePlan(templateComposition)).toThrow(
      expect.objectContaining({ code: 'invalid-document' }),
    );
    expect(() => estimatePlan(templateComposition)).toThrow(/is a template/);
    expect(() => estimatePlan(referenceComposition, 10, 0)).toThrow(
      expect.objectContaining({ code: 'segment-length-invalid' }),
    );
  });
});

describe('a canvas above 1920 in a video job (D89.1)', () => {
  const above = [
    ['a composition 1921 wide', () => largeCanvas(1921, 1080)],
    ['a composition 1921 tall', () => largeCanvas(1080, 1921)],
    ['a composition of the bound', () => largeCanvas(MAX_CANVAS, MAX_CANVAS)],
    ['a definition 1921 wide, placed nowhere', () => withDefinition(1921, 100)],
    ['a definition 1921 tall, placed nowhere', () => withDefinition(100, 1921)],
  ] as const;

  it('draws a side of at most 1920', () => {
    expect(MAX_VIDEO_SIDE).toBe(1920);
  });

  it.each(above)('refuses %s with preset-unsupported in every preset', (_, document) => {
    const composition = validated(document());
    expect(() => {
      checkVideoCanvas(composition);
    }).toThrow(
      expect.objectContaining({
        code: 'preset-unsupported',
        message: expect.stringMatching(/D89\.1/) as unknown,
      }),
    );
    for (const name of ['1080p', '720p']) {
      expect(() => presetSize(composition, name)).toThrow(
        expect.objectContaining({ code: 'preset-unsupported' }),
      );
    }
  });

  it('names the definition it refuses', () => {
    expect(() => {
      checkVideoCanvas(validated(withDefinition(1921, 100)));
    }).toThrow(/definition "definition-large" is 1921x100/);
  });

  it('accepts a composition and a definition of exactly 1920', () => {
    const square = validated(largeCanvas(1920, 1920));
    expect(presetSize(square, '1080p')).toEqual({ name: '1080p', width: 1080, height: 1080 });
    expect(() => {
      checkVideoCanvas(validated(withDefinition(1920, 1920)));
    }).not.toThrow();
    expect(presetSize(validated(withDefinition(1920, 1920)), '1080p')).toEqual(
      presetSize(reference, '1080p'),
    );
  });

  it.each(above)(
    'refuses %s in the one-pass export before a browser opens or FFmpeg starts',
    async (_, document) => {
      const run = fakeRun();
      await expect(
        exportWith(request({ document: document() }), run.dependencies),
      ).rejects.toMatchObject({ code: 'preset-unsupported' });
      expect(run.log).not.toContain('browser');
      expect(run.log.some((line) => line.startsWith('spawn'))).toBe(false);
    },
  );

  it.each(above)('refuses %s in a range job before anything starts', async (_, document) => {
    const run = fakeRun();
    await expect(
      segmentsJob(run, { fromUs: 0, toUs: 2_000_000 }, '/jobs/a', { document: document() }),
    ).rejects.toMatchObject({ code: 'preset-unsupported' });
    expect(run.log).toEqual([]);
  });

  it.each(above)('refuses %s in the plan of an estimate', (_, document) => {
    expect(() => estimatePlan(document())).toThrow(
      expect.objectContaining({ code: 'preset-unsupported' }),
    );
  });

  it('renders the audio of a composition and a definition of the bound', async () => {
    const large = withDefinition(MAX_CANVAS, MAX_CANVAS, largeCanvas(MAX_CANVAS, MAX_CANVAS));
    const run = fakeRun();
    const audio = await audioJob(run, '/jobs/audio', { document: large });
    const small = await audioJob(fakeRun(), '/jobs/audio-small');
    // The sound does not depend on the canvas.
    expect(audio.manifest.audio).toEqual(small.manifest.audio);
    expect(audio.manifest.audio).not.toBeNull();
  });

  it.each([
    ['wide', { sourceWidth: 1921 }],
    ['tall', { sourceHeight: 1921 }],
  ])(
    'refuses, in a join, a segments manifest of a canvas 1921 %s before FFmpeg runs',
    async (_, size) => {
      const run = fakeRun();
      const a = await segmentsJob(run, { fromUs: 0, toUs: 4_000_000 }, '/j/a');
      const b = await segmentsJob(run, { fromUs: 4_000_000, toUs: 10_000_000 }, '/j/b');
      const audio = await audioJob(run, '/j/audio');
      const before = run.log.length;
      const larger = <M extends SegmentsManifest>(part: JoinPart<M>): JoinPart<M> => ({
        ...part,
        manifest: { ...part.manifest, preset: { ...part.manifest.preset, ...size } },
      });
      expect(() => joinPlan([larger(a), larger(b)], audio)).toThrow(
        expect.objectContaining({ code: 'preset-unsupported' }),
      );
      await expect(
        joinSegmentsWith(
          { segments: [a, larger(b)], audio, outputPath: '/j/v.mp4', ffmpeg: PATHS },
          run.dependencies,
        ),
      ).rejects.toMatchObject({ code: 'preset-unsupported' });
      expect(run.log.slice(before).some((line) => line.startsWith('join'))).toBe(false);
    },
  );
});

describe('the audio of a file read by path (D64)', () => {
  /** The reference sound in a file of the host's, and a resolver that names it. */
  function hostFile(): {
    readonly path: string;
    readonly resolveAsset: AudioRequest['resolveAsset'];
    readonly done: () => void;
  } {
    const dir = mkdtempSync(join(tmpdir(), 'kadrion-host-'));
    const audio = ASSETS['asset-audio'];
    if (audio === undefined) throw new Error('no reference audio');
    const path = join(dir, 'sound.wav');
    writeFileSync(path, audio.bytes);
    return {
      path,
      resolveAsset: ({ id, type }) =>
        type === 'audio' ? { path, mediaType: audio.mediaType } : (ASSETS[id] ?? null),
      done: () => {
        rmSync(dir, { recursive: true, force: true });
      },
    };
  }

  it('reads the host file itself and writes the manifest of the delivery as bytes', async () => {
    const host = hostFile();
    try {
      const byPath = fakeRun();
      const fromPath = await audioJob(byPath, '/jobs/audio', { resolveAsset: host.resolveAsset });
      expect(byPath.log).toContain(
        `probe sound.wav ${String(ASSETS['asset-audio']?.bytes.length)}`,
      );
      const asBytes = fakeRun();
      const fromBytes = await audioJob(asBytes, '/jobs/audio');
      expect(fromPath.manifest).toEqual(fromBytes.manifest);
      expect(byPath.files.get('/jobs/audio/audio.wav')).toEqual(
        asBytes.files.get('/jobs/audio/audio.wav'),
      );
    } finally {
      host.done();
    }
  });

  it('refuses a file changed during the audio pass and keeps nothing under the final name', async () => {
    const host = hostFile();
    try {
      const run = fakeRun({
        onPass: () => {
          appendFileSync(host.path, 'x');
        },
      });
      await expect(
        audioJob(run, '/jobs/audio', { resolveAsset: host.resolveAsset }),
      ).rejects.toMatchObject({ code: 'asset-changed' });
      expect(run.files.has('/jobs/audio/audio.wav')).toBe(false);
      expect(run.log.some((line) => line.startsWith('rename'))).toBe(false);
    } finally {
      host.done();
    }
  });

  it('checks the size of the file against the job limits before it is read', async () => {
    const host = hostFile();
    try {
      await expect(
        audioJob(fakeRun(), '/jobs/audio', {
          resolveAsset: host.resolveAsset,
          limits: { maxAssetBytes: (ASSETS['asset-audio']?.bytes.length ?? 0) - 1 },
        }),
      ).rejects.toMatchObject({
        code: 'limit-exceeded',
        message: expect.stringContaining('"asset-audio"') as unknown,
      });
    } finally {
      host.done();
    }
  });
});

describe('a volume curve in the audio pass (D85.5)', () => {
  const linear = { kind: 'linear' } as const;
  const hold = { kind: 'hold' } as const;
  const keyframes = [
    { timeUs: 1_000_000, value: 0, easing: linear },
    { timeUs: 3_000_000, value: 1, easing: hold },
    { timeUs: 6_000_000, value: 0.25, easing: linear },
    { timeUs: 9_000_000, value: 0.5, easing: linear },
  ];
  /** The reference composition, its 10 s clip with the curve above. */
  const curved = variant((draft) => {
    const [clip] = draft.clips as Record<string, unknown>[];
    Object.assign(clip ?? {}, {
      animations: [{ id: 'clip-audio-a-volume', property: 'volume', keyframes }],
    });
  });
  /** The envelope of the whole clip, written out from the samples of D85.4 independently of the export. */
  const envelopeBytes = (): Uint8Array => {
    // 1 s, 3 s, 6 s, 9 s: whole samples at 48 kHz.
    const gains = volumeEnvelope(
      {
        volumeKeys: [
          { sample: 48_000, value: 0, easing: linear },
          { sample: 144_000, value: 1, easing: hold },
          { sample: 288_000, value: 0.25, easing: linear },
          { sample: 432_000, value: 0.5, easing: linear },
        ],
      },
      0,
      480_000,
    );
    const bytes = new Uint8Array(gains.length * 8);
    const view = new DataView(bytes.buffer);
    gains.forEach((gain, i) => {
      view.setFloat32(8 * i, gain, true);
      view.setFloat32(8 * i + 4, gain, true);
    });
    return bytes;
  };

  it('multiplies the sound by its envelope after its fades and before its delay', () => {
    const layout = audioLayout(audioPlan(validated(curved)));
    expect(layout.sounds[0]?.volumeKeys).toEqual([
      { sample: 48_000, value: 0, easing: linear },
      { sample: 144_000, value: 1, easing: hold },
      { sample: 288_000, value: 0.25, easing: linear },
      { sample: 432_000, value: 0.5, easing: linear },
    ]);
    expect(audioPassGraph(layout, { startSample: 0, sampleCount: 480_000 }).split(';')).toEqual([
      '[0:a:0]aresample=48000,aformat=sample_fmts=fltp:sample_rates=48000:channel_layouts=stereo,atrim=start_sample=0:end_sample=480000,asetpts=N/SR/TB[s0pre]',
      '[1:a:0]aformat=sample_fmts=fltp:sample_rates=48000:channel_layouts=stereo[e0]',
      '[s0pre][e0]amultiply[s0post]',
      '[s0post]adelay=delays=0S:all=1,apad=whole_len=480000,atrim=end_sample=480000[s0]',
      '[s0]atrim=start_sample=0:end_sample=480000,asetpts=N/SR/TB[a]',
    ]);
  });

  it('reads the envelopes after every sound, in the order of the sounds, and leaves a sound without a curve as it was', () => {
    const two = validated(
      variant((draft) => {
        (draft.clips as unknown[]).push({
          id: 'clip-second',
          type: 'audio',
          assetId: 'asset-audio',
          startUs: 5_000_000,
          durationUs: 1_000_000,
          sourceStartUs: 0,
          sourceStartRemainder: 0,
          speed: { num: 1, den: 1 },
          reverse: false,
          volume: 0.125,
          fadeInUs: 100_000,
          fadeOutUs: 0,
          animations: [
            {
              id: 'clip-second-a-volume',
              property: 'volume',
              keyframes: [
                { timeUs: 5_000_000, value: 1, easing: linear },
                { timeUs: 6_000_000, value: 0.5, easing: linear },
              ],
            },
          ],
        });
      }),
    );
    const graph = audioPassGraph(audioLayout(audioPlan(two)), {
      startSample: 96_000,
      sampleCount: 96_000,
    });
    expect(graph.split(';')).toEqual([
      '[0:a:0]aresample=48000,aformat=sample_fmts=fltp:sample_rates=48000:channel_layouts=stereo,atrim=start_sample=0:end_sample=480000,asetpts=N/SR/TB,adelay=delays=0S:all=1,apad=whole_len=480000,atrim=end_sample=480000[s0]',
      '[1:a:0]aresample=48000,aformat=sample_fmts=fltp:sample_rates=48000:channel_layouts=stereo,atrim=start_sample=0:end_sample=48000,asetpts=N/SR/TB,volume=volume=0.125:precision=float,afade=t=in:ss=0:ns=4800:curve=tri[s1pre]',
      '[2:a:0]aformat=sample_fmts=fltp:sample_rates=48000:channel_layouts=stereo[e1]',
      '[s1pre][e1]amultiply[s1post]',
      '[s1post]adelay=delays=240000S:all=1,apad=whole_len=480000,atrim=end_sample=480000[s1]',
      '[s0][s1]amix=inputs=2:duration=first:dropout_transition=0:normalize=0,atrim=start_sample=96000:end_sample=192000,asetpts=N/SR/TB[a]',
    ]);
    expect(
      audioPassArgs({
        graph,
        inputs: ['/a.wav', '/b.wav'],
        envelopes: ['pipe:3'],
        output: '/o.wav',
      }),
    ).toEqual([
      ...['-hide_banner', '-nostdin', '-loglevel', 'error', '-threads', '1'],
      ...['-i', 'file:/a.wav', '-i', 'file:/b.wav'],
      ...['-f', 'f32le', '-ar', '48000', '-ch_layout', 'stereo', '-i', 'pipe:3'],
      ...['-filter_complex_threads', '1', '-filter_complex', graph, '-map', '[a]'],
      ...['-c:a', 'pcm_f32le', '-ar', '48000', '-ac', '2'],
      ...['-map_metadata', '-1', '-map_chapters', '-1', '-fflags', '+bitexact'],
      ...['-flags:a', '+bitexact'],
      ...['-f', 'wav', '-y', '/o.wav'],
    ]);
    expect(audioPassArgs({ graph, inputs: ['/a.wav'], envelopes: [], output: '/o.wav' })).toEqual(
      audioPassArgs({ graph, inputs: ['/a.wav'], output: '/o.wav' }),
    );
  });

  it('streams the envelope on pipe:3 and records the placed keyframes and its SHA-256', async () => {
    const run = fakeRun();
    const { manifest } = await exportWith(request({ document: curved }), run.dependencies);
    const expected = envelopeBytes();
    expect(run.pipes).toHaveLength(1);
    expect(run.pipes[0]).toEqual([expected.subarray(0, 4_096 * 8)]);
    const passArgs = run.inputs.find(({ args }) => !args.includes('concat'))?.args ?? [];
    expect(passArgs.slice(passArgs.indexOf('-f'), passArgs.indexOf('-f') + 8)).toEqual([
      '-f',
      'f32le',
      '-ar',
      '48000',
      '-ch_layout',
      'stereo',
      '-i',
      'pipe:3',
    ]);
    expect(manifest.audio?.sounds[0]).toMatchObject({
      volumeKeys: [
        { sample: 48_000, value: 0, easing: linear },
        { sample: 144_000, value: 1, easing: hold },
        { sample: 288_000, value: 0.25, easing: linear },
        { sample: 432_000, value: 0.5, easing: linear },
      ],
      envelopeSha256: `sha256:${hex(expected)}`,
    });
    expect(manifest.ffmpeg.audioArgs).toContain('<envelope-0>');
    expect(manifest.ffmpeg.audioArgs).not.toContain('pipe:3');
    expect(manifest.manifestVersion).toBe(7);
  });

  it('keeps every byte of a render without a curve: no pipe, no field', async () => {
    const run = fakeRun();
    const { manifest } = await exportWith(request(), run.dependencies);
    expect(run.pipes).toEqual([[]]);
    const [sound] = manifest.audio?.sounds ?? [];
    expect(Object.keys(sound ?? {})).not.toContain('volumeKeys');
    expect(Object.keys(sound ?? {})).not.toContain('envelopeSha256');
    expect(manifest.ffmpeg.audioArgs).not.toContain('f32le');
  });
});

/** A copy of an object without the given fields. */
function omit<T extends object>(value: T, ...fields: string[]): Partial<T> {
  const copy = { ...value };
  for (const field of fields) Reflect.deleteProperty(copy, field);
  return copy;
}

/** The scenes fixture: three scenes of 30, 45, and 21 frames, a clip, a font, and an image. */
const SCENES_SPANS = [0, 1_000_000, 2_500_000];
const ON_SPANS = { segmentFrames: 15, grid: { spans: SCENES_SPANS } } as const;

/** The scenes fixture with its first scene 6 frames longer and the text of its last scene changed. */
const scenesEdited = (() => {
  const draft = structuredClone(scenesComposition) as {
    durationUs: number;
    scenes: { durationUs: number; nodes: { id: string; text?: string }[] }[];
  };
  draft.durationUs += 200_000;
  const [intro, , outro] = draft.scenes;
  if (intro === undefined || outro === undefined) throw new Error('three scenes expected');
  intro.durationUs += 200_000;
  const title = outro.nodes.find(({ id }) => id === 'outro-title');
  if (title === undefined) throw new Error('outro-title expected');
  title.text = 'Fin';
  return draft as unknown;
})();
const EDITED_SPANS = [0, 1_200_000, 2_700_000];

const scenesResolver: SegmentsRequest['resolveAsset'] = ({ id }) => ASSETS[id] ?? null;

async function keysOfDocument(document: unknown, spans: readonly number[]): Promise<SegmentKey[]> {
  const fonts = await measuredFontMetrics(document, scenesResolver);
  return [
    ...segmentKeys(
      document,
      { spans },
      { preset: '1080p', segmentFrames: 15, fonts, runtime: loadRuntimeBuild() },
    ).segments,
  ];
}

/** A range of whole segments of a grid, from the first frame of `from` to the end of `to`. */
const rangeOf = (keys: readonly SegmentKey[], fps: number, from: number, to: number) => {
  const first = keys[from];
  const last = keys[to];
  if (first === undefined || last === undefined) throw new Error('no such segment');
  return {
    fromUs: frameToTimeUs(first.firstFrame, fps),
    toUs: frameToTimeUs(last.firstFrame + last.frameCount, fps),
  };
};

describe('jobs on a grid of spans (D92.2)', () => {
  it('record the span and key of every segment, and the spans of the grid', async () => {
    const run = fakeRun();
    const part = await segmentsJob(run, undefined, '/k/a', {
      document: scenesComposition,
      ...ON_SPANS,
    });
    const keys = await keysOfDocument(scenesComposition, SCENES_SPANS);
    expect(part.manifest.grid).toEqual({
      fromUs: 0,
      toUs: 3_200_000,
      firstFrame: 0,
      frameCount: 96,
      minSegmentFrames: 1,
      spans: [
        { fromUs: 0, firstFrame: 0 },
        { fromUs: 1_000_000, firstFrame: 30 },
        { fromUs: 2_500_000, firstFrame: 75 },
      ],
    });
    expect(
      part.manifest.segments.map(({ index, span, firstFrame, frameCount, key }) => ({
        index,
        span,
        firstFrame,
        frameCount,
        key,
      })),
    ).toEqual(
      keys.map(({ index, span, firstFrame, frameCount, key }) => ({
        index,
        span,
        firstFrame,
        frameCount,
        key,
      })),
    );
    // Spans 0, 1, 2: 15 + 15, 15 × 3, 15 + 6; the key's fields in the order of D92.2.
    expect(part.manifest.segments.map(({ frameCount }) => frameCount)).toEqual([
      15, 15, 15, 15, 15, 15, 6,
    ]);
    expect(Object.keys(part.manifest.segments[0] ?? {})).toEqual([
      'index',
      'span',
      'firstFrame',
      'frameCount',
      'key',
      'file',
      'sha256',
    ]);
    expect(part.manifest.manifestVersion).toBe(7);
  });

  it('take ranges whose ends are boundaries of segments of any span, and refuse others before a browser opens', async () => {
    const run = fakeRun();
    // Frames 30 to 74, span 1 whole: boundaries of the spans, not of a grid from frame 0.
    const middle = await segmentsJob(run, { fromUs: 1_000_000, toUs: 2_500_000 }, '/k/m', {
      document: scenesComposition,
      ...ON_SPANS,
    });
    expect(middle.manifest.segments.map(({ index, span }) => [index, span])).toEqual([
      [2, 1],
      [3, 1],
      [4, 1],
    ]);
    expect(middle.manifest.range).toEqual({
      fromUs: 1_000_000,
      toUs: 2_500_000,
      firstFrame: 30,
      frameCount: 45,
    });
    for (const [range, grid] of [
      [{ fromUs: 0, toUs: 1_200_000 }, { spans: SCENES_SPANS }],
      [undefined, { spans: [0, 1_000_001] }],
      [undefined, { spans: [33_333] }],
      [undefined, { spans: [0, 2_500_000, 1_000_000] }],
    ] as const) {
      const refused = fakeRun();
      await expect(
        segmentsJob(refused, range, '/k/x', {
          document: scenesComposition,
          segmentFrames: 15,
          grid,
        }),
      ).rejects.toMatchObject({ code: 'range-invalid' });
      expect(refused.log).not.toContain('browser');
    }
  });

  it('write the segment files of a grid without spans, and a manifest that only adds the spans and keys', async () => {
    const run = fakeRun();
    const plain = await segmentsJob(run, undefined, '/k/plain', { document: scenesComposition });
    const spanned = await segmentsJob(run, undefined, '/k/spans', {
      document: scenesComposition,
      grid: { spans: [0] },
    });
    for (const index of [0, 1]) {
      const name = segmentFileName(index);
      expect(run.files.get(`/k/spans/${name}`)).toEqual(run.files.get(`/k/plain/${name}`));
    }
    expect('grid' in plain.manifest).toBe(false);
    expect(plain.manifest.segments.every((segment) => !('key' in segment))).toBe(true);
    const { grid, segments, ...rest } = spanned.manifest;
    expect(grid).toEqual({
      fromUs: 0,
      toUs: 3_200_000,
      firstFrame: 0,
      frameCount: 96,
      minSegmentFrames: 1,
      spans: [{ fromUs: 0, firstFrame: 0 }],
    });
    expect({
      ...rest,
      segments: segments.map(({ index, firstFrame, frameCount, file, sha256: hash }) => ({
        index,
        firstFrame,
        frameCount,
        file,
        sha256: hash,
      })),
    }).toEqual(plain.manifest);
    expect(segments.map(({ span }) => span)).toEqual([0, 0]);
  });

  it('join without a target into the export of the grid, with its spans and keys', async () => {
    const run = fakeRun();
    const late = await segmentsJob(run, { fromUs: 1_000_000, toUs: 3_200_000 }, '/k/b', {
      document: scenesComposition,
      ...ON_SPANS,
    });
    const early = await segmentsJob(run, { fromUs: 0, toUs: 1_000_000 }, '/k/a', {
      document: scenesComposition,
      ...ON_SPANS,
    });
    const audio = await audioJob(run, '/k/audio', { document: scenesComposition });
    const { manifest } = await joinSegmentsWith(
      { segments: [late, early], audio, outputPath: '/k/video.mp4', ffmpeg: PATHS },
      run.dependencies,
    );
    expect(manifest.grid).toEqual(early.manifest.grid);
    expect(manifest.segments).toEqual(
      [...early.manifest.segments, ...late.manifest.segments].map(
        ({ index, span, firstFrame, frameCount, key, sha256: hash }) => ({
          index,
          span,
          firstFrame,
          frameCount,
          key,
          sha256: hash,
        }),
      ),
    );
    expect(Object.keys(manifest.segments[0] ?? {})).toEqual([
      'index',
      'span',
      'firstFrame',
      'frameCount',
      'key',
      'sha256',
    ]);
  });

  async function spannedParts(): Promise<{
    run: FakeRun;
    a: JoinPart<SegmentsManifest>;
    b: JoinPart<SegmentsManifest>;
    audio: JoinPart<AudioManifest>;
  }> {
    const run = fakeRun();
    const a = await segmentsJob(run, { fromUs: 0, toUs: 1_000_000 }, '/s/a', {
      document: scenesComposition,
      ...ON_SPANS,
    });
    const b = await segmentsJob(run, { fromUs: 1_000_000, toUs: 3_200_000 }, '/s/b', {
      document: scenesComposition,
      ...ON_SPANS,
    });
    const audio = await audioJob(run, '/s/audio', { document: scenesComposition });
    return { run, a, b, audio };
  }
  const edit = (
    part: JoinPart<SegmentsManifest>,
    change: (manifest: Record<string, unknown> & SegmentsManifest) => void,
  ): JoinPart<SegmentsManifest> => {
    const manifest = structuredClone(part.manifest) as Record<string, unknown> & SegmentsManifest;
    change(manifest);
    return { ...part, manifest };
  };
  const spansOf = (
    change: (spans: { fromUs: number; firstFrame: number }[]) => unknown[],
  ): ((given: Awaited<ReturnType<typeof spannedParts>>) => JoinPart<SegmentsManifest>[]) => {
    const one = (part: JoinPart<SegmentsManifest>) =>
      edit(part, (m) =>
        Object.assign(m, { grid: { ...m.grid, spans: change([...(m.grid?.spans ?? [])]) } }),
      );
    return ({ a, b }) => [one(a), one(b)];
  };

  it.each([
    [
      'a segment in another span',
      ({ a, b }: Awaited<ReturnType<typeof spannedParts>>) => [
        a,
        edit(b, (m) => Object.assign(m, { segments: m.segments.map((s) => ({ ...s, span: 0 })) })),
      ],
      /names span 0, not span 1/,
    ],
    [
      'a segment without its key',
      ({ a, b }: Awaited<ReturnType<typeof spannedParts>>) => [
        edit(a, (m) =>
          Object.assign(m, {
            segments: m.segments.map((segment) => omit(segment, 'key')),
          }),
        ),
        b,
      ],
      /has no key/,
    ],
    ['spans not in order', spansOf((spans) => [...spans].reverse()), /Span 0/],
    [
      'a span that is not a frame time',
      spansOf((spans) =>
        spans.map((span, at) => (at === 1 ? { ...span, fromUs: 1_000_001 } : span)),
      ),
      /Span 1/,
    ],
    ['a first span after the grid’s start', spansOf((spans) => spans.slice(1)), /Span 0/],
    ['no span', spansOf(() => []), /names no span/],
    [
      'a span past the grid’s end',
      spansOf((spans) => [...spans, { fromUs: 3_200_000, firstFrame: 96 }]),
      /Span 3/,
    ],
    [
      'a part without spans',
      ({ a, b }: Awaited<ReturnType<typeof spannedParts>>) => [
        a,
        edit(b, (m) => {
          const grid = { ...m.grid };
          Reflect.deleteProperty(grid, 'spans');
          Object.assign(m, { grid });
        }),
      ],
      /differ in grid/,
    ],
  ])('refuse %s in a join without a target, with join-invalid', async (_, pick, message) => {
    const given = await spannedParts();
    await expect(
      joinSegmentsWith(
        { segments: pick(given), audio: given.audio, outputPath: '/s/v.mp4', ffmpeg: PATHS },
        given.run.dependencies,
      ),
    ).rejects.toMatchObject({
      code: 'join-invalid',
      message: expect.stringMatching(message) as unknown,
    });
  });

  it('count the segments of every span in an estimate', () => {
    expect(estimatePlan(scenesComposition, 10, 15, { spans: SCENES_SPANS }).segments).toBe(7);
    expect(estimatePlan(scenesComposition, 10, 15).segments).toBe(7);
    // Spans of 3 and 93 frames: 1, and 6 of 15 and one of 3.
    expect(estimatePlan(scenesComposition, 10, 15, { spans: [0, 100_000] }).segments).toBe(8);
    expect(() => estimatePlan(scenesComposition, 10, 15, { spans: [1] })).toThrow(
      expect.objectContaining({ code: 'range-invalid' }),
    );
  });
});

describe('the join by keys (D92.3)', () => {
  /**
   * The scenes fixture rendered on spans at its scenes, then the edited one
   * with only the segments whose keys changed, joined against the edited one.
   */
  async function reuse(): Promise<{
    run: FakeRun;
    before: JoinPart<SegmentsManifest>;
    changed: JoinPart<SegmentsManifest>[];
    audio: JoinPart<AudioManifest>;
    keysBefore: SegmentKey[];
    keysAfter: SegmentKey[];
    fresh: () => Promise<ExportManifest>;
    join: (
      segments: readonly JoinPart<SegmentsManifest>[],
      change?: Partial<JoinRequest>,
    ) => Promise<ExportManifest>;
  }> {
    const run = fakeRun();
    const keysBefore = await keysOfDocument(scenesComposition, SCENES_SPANS);
    const keysAfter = await keysOfDocument(scenesEdited, EDITED_SPANS);
    const before = await segmentsJob(run, undefined, '/r/before', {
      document: scenesComposition,
      ...ON_SPANS,
    });
    const known = new Set(keysBefore.map(({ key }) => key));
    const changedIndices = keysAfter.filter(({ key }) => !known.has(key)).map(({ index }) => index);
    // Contiguous runs of changed segments, one range job each.
    const runs: [number, number][] = [];
    for (const index of changedIndices) {
      const last = runs.at(-1);
      if (last !== undefined && last[1] === index - 1) last[1] = index;
      else runs.push([index, index]);
    }
    const changed: JoinPart<SegmentsManifest>[] = [];
    for (const [from, to] of runs) {
      changed.push(
        await segmentsJob(run, rangeOf(keysAfter, 30, from, to), `/r/after-${String(from)}`, {
          document: scenesEdited,
          segmentFrames: 15,
          grid: { spans: EDITED_SPANS },
        }),
      );
    }
    const audio = await audioJob(run, '/r/audio', { document: scenesEdited });
    const target = {
      document: scenesEdited,
      resolveAsset: scenesResolver,
      grid: { spans: EDITED_SPANS },
    };
    return {
      run,
      before,
      changed,
      audio,
      keysBefore,
      keysAfter,
      async fresh() {
        const whole = await segmentsJob(run, undefined, '/r/fresh', {
          document: scenesEdited,
          segmentFrames: 15,
          grid: { spans: EDITED_SPANS },
        });
        return (
          await joinSegmentsWith(
            { segments: [whole], audio, outputPath: '/r/fresh.mp4', ffmpeg: PATHS },
            run.dependencies,
          )
        ).manifest;
      },
      async join(segments, change = {}) {
        return (
          await joinSegmentsWith(
            { segments, audio, outputPath: '/r/joined.mp4', ffmpeg: PATHS, target, ...change },
            run.dependencies,
          )
        ).manifest;
      },
    };
  }

  /** A manifest without what a fake frame loop makes depend on the frame index. */
  const withoutBytes = (manifest: ExportManifest) => ({
    ...manifest,
    segments: manifest.segments.map((segment) => omit(segment, 'sha256')),
    frames: manifest.frames.map((frame) => omit(frame, 'sha256')),
  });

  it('premise: the longer first scene keeps the keys of its segments and of the moved scene, and the edit changes the rest', async () => {
    const { keysBefore, keysAfter, changed } = await reuse();
    const known = new Map(keysBefore.map(({ key, index }) => [key, index]));
    expect(keysAfter.map(({ key }) => known.get(key) ?? null)).toEqual([
      0,
      1,
      null, // frames 30 to 35, which the first scene gained
      2,
      3,
      4, // the second scene, moved by 6 frames (D92, question 4)
      null,
      null, // the changed text
    ]);
    expect(changed.map(({ manifest }) => manifest.segments.map(({ index }) => index))).toEqual([
      [2],
      [6, 7],
    ]);
  });

  it('joins reused and new segments into the export a fresh render of the target writes', async () => {
    const { run, before, changed, keysAfter, join: joined, fresh } = await reuse();
    const manifest = await joined([...changed, before]);
    const expected = await fresh();
    expect(withoutBytes(manifest)).toEqual(withoutBytes(expected));
    expect(manifest.compositionHash).toBe(sha256(canonicalJson(validated(scenesEdited))));
    expect(manifest.segments.map(({ key }) => key)).toEqual(keysAfter.map(({ key }) => key));
    // Reused slots read the files and frame hashes of the first render, at the slots' indices.
    const concat = run.inputs.filter(({ args }) => args.includes('concat')).at(-2)?.text ?? '';
    expect(
      concat
        .split('\n')
        .filter((line) => line.startsWith('file '))
        .map((line) => line.replace(/^file 'file:(.*)'$/, '$1')),
    ).toEqual([
      '/r/before/segment-000000.mp4',
      '/r/before/segment-000001.mp4',
      '/r/after-2/segment-000002.mp4',
      '/r/before/segment-000002.mp4',
      '/r/before/segment-000003.mp4',
      '/r/before/segment-000004.mp4',
      '/r/after-6/segment-000006.mp4',
      '/r/after-6/segment-000007.mp4',
    ]);
    const moved = manifest.frames.slice(36, 81);
    expect(moved.map(({ sha256: hash }) => hash)).toEqual(
      before.manifest.frames.slice(30, 75).map(({ sha256: hash }) => hash),
    );
    expect(moved.map(({ index, timeUs }) => [index, timeUs])).toEqual(
      Array.from({ length: 45 }, (_, i) => [36 + i, frameToTimeUs(36 + i, 30)]),
    );
    expect(manifest.segments[3]?.sha256).toBe(before.manifest.segments[2]?.sha256);
    // The parts of the first render that fill no slot (its last scene) are left out (D92, question 8).
    expect(manifest.segments).toHaveLength(8);
  });

  it('fills every slot from the target’s own parts alone, as a join without a target does', async () => {
    const { audio, join: joined, fresh, run } = await reuse();
    const whole = await segmentsJob(run, undefined, '/r/own', {
      document: scenesEdited,
      segmentFrames: 15,
      grid: { spans: EDITED_SPANS },
    });
    const plain = await joinSegmentsWith(
      { segments: [whole], audio, outputPath: '/r/plain.mp4', ffmpeg: PATHS },
      run.dependencies,
    );
    expect(await joined([whole])).toEqual(plain.manifest);
    expect(withoutBytes(await fresh())).toEqual(withoutBytes(plain.manifest));
  });

  it('refuses a slot without a segment, and a target without spans, with join-invalid', async () => {
    const { before, changed, join: joined } = await reuse();
    await expect(joined([before])).rejects.toMatchObject({
      code: 'join-invalid',
      message: expect.stringMatching(/Segment 2 of the target .* has no part/) as unknown,
    });
    await expect(joined(changed)).rejects.toMatchObject({
      code: 'join-invalid',
      message: expect.stringMatching(/Segment 0 of the target/) as unknown,
    });
    await expect(
      joined([...changed, before], {
        target: { document: scenesEdited, resolveAsset: scenesResolver, grid: {} },
      }),
    ).rejects.toMatchObject({
      code: 'join-invalid',
      message: expect.stringMatching(/needs the spans/) as unknown,
    });
  });

  it('refuses an audio pass of another document, and parts of another worker', async () => {
    const { run, before, changed, join: joined } = await reuse();
    const otherAudio = await audioJob(run, '/r/audio-before', { document: scenesComposition });
    await expect(joined([...changed, before], { audio: otherAudio })).rejects.toMatchObject({
      code: 'join-invalid',
      message: expect.stringMatching(/audio manifest differs .* compositionHash/) as unknown,
    });
    const otherPin = {
      ...before,
      manifest: {
        ...before.manifest,
        chromium: { ...before.manifest.chromium, args: ['--other'] },
      },
    };
    await expect(joined([...changed, otherPin])).rejects.toMatchObject({
      code: 'join-invalid',
      message: expect.stringMatching(/differ in chromium/) as unknown,
    });
  });

  /** A target of the pure plan whose keys are given by slot, over the manifests of fake jobs. */
  async function planned(keysBySlot: (slot: number) => string): Promise<{
    target: KeyedTarget;
    part: (
      range: { fromUs: number; toUs: number } | undefined,
      directory: string,
      document?: unknown,
      spans?: readonly number[],
    ) => Promise<JoinPart<SegmentsManifest>>;
    audio: JoinPart<AudioManifest>;
  }> {
    const run = fakeRun();
    const composition = validated(scenesComposition);
    const grid = segmentGrid(composition, 15, { spans: SCENES_SPANS });
    const spans = grid.spans ?? [];
    const audio = await audioJob(run, '/p/audio', { document: scenesComposition });
    // What a render of the target on its grid records of it.
    const { manifest: probe } = await segmentsJob(fakeRun(), { fromUs: 0, toUs: 500_000 }, '/p/x', {
      document: scenesComposition,
      ...ON_SPANS,
    });
    return {
      target: {
        fps: 30,
        grid: { ...grid, spans },
        document: {
          compositionHash: sha256(canonicalJson(composition)),
          schemaVersion: composition.schemaVersion,
          assets: probe.assets,
          durationUs: composition.durationUs,
          frameCount: 96,
          grid: {
            fromUs: 0,
            toUs: 3_200_000,
            firstFrame: 0,
            frameCount: 96,
            minSegmentFrames: 1,
            spans: spans.map(({ fromUs, firstFrame }) => ({ fromUs, firstFrame })),
          },
        },
        preset: probe.preset,
        segmentFrames: 15,
        video: null,
        keyOf: (segment) => ({
          index: segment.index,
          span: segment.span,
          firstFrame: segment.firstFrame,
          frameCount: segment.frameCount,
          key: keysBySlot(segment.index),
          customHtmlNodeIds: [],
        }),
      },
      part: (range, directory, document = scenesComposition, given = SCENES_SPANS) =>
        segmentsJob(run, range, directory, { document, segmentFrames: 15, grid: { spans: given } }),
      audio,
    };
  }

  /** A part of another document whose segments carry the given keys, as a host stored them. */
  const rekeyed = (
    part: JoinPart<SegmentsManifest>,
    keys: Record<number, string>,
  ): JoinPart<SegmentsManifest> => ({
    ...part,
    manifest: {
      ...part.manifest,
      compositionHash: `sha256:${'e'.repeat(64)}`,
      segments: part.manifest.segments.map((segment) => ({
        ...segment,
        key: keys[segment.index] ?? segment.key ?? '',
      })),
    },
  });
  const key = (n: number): string => `sha256:${n.toString(16).padStart(64, '0')}`;

  it('fills several slots with one segment of one key, and leaves out a segment that fills none', async () => {
    // Slots 0 and 1 share a key, as two segments of one still scene could.
    const { target, part, audio } = await planned((slot) => key(slot === 1 ? 0 : slot));
    const other = rekeyed(await part(undefined, '/p/other'), {
      0: key(0),
      1: key(99),
      2: key(2),
      3: key(3),
      4: key(4),
      5: key(5),
      6: key(6),
    });
    const plan = keyedJoinPlan([other], audio, target);
    expect(plan.segments.map(({ index, path }) => [index, basename(path)])).toEqual([
      [0, 'segment-000000.mp4'],
      [1, 'segment-000000.mp4'],
      [2, 'segment-000002.mp4'],
      [3, 'segment-000003.mp4'],
      [4, 'segment-000004.mp4'],
      [5, 'segment-000005.mp4'],
      [6, 'segment-000006.mp4'],
    ]);
    // The frames of slot 1 are those of segment 0, numbered as frames 15 to 29.
    expect(plan.frames.slice(15, 30).map(({ index, sha256: hash }) => [index, hash])).toEqual(
      other.manifest.frames.slice(0, 15).map(({ sha256: hash }, i) => [15 + i, hash]),
    );
    expect(plan.document).toBe(target.document);
    expect(plan.segments.map(({ key: given }) => given)).toEqual(
      [0, 0, 2, 3, 4, 5, 6].map((n) => key(n)),
    );
  });

  it('prefers the target’s own part in its slot, and takes the first of two segments of one key', async () => {
    const { target, part, audio } = await planned((slot) => key(slot));
    const own = await part({ fromUs: 0, toUs: 500_000 }, '/p/own');
    const ownKeyed = {
      ...own,
      manifest: {
        ...own.manifest,
        segments: own.manifest.segments.map((s) => ({ ...s, key: key(0) })),
      },
    };
    const first = rekeyed(
      await part(undefined, '/p/first'),
      Object.fromEntries([0, 1, 2, 3, 4, 5, 6].map((n) => [n, key(n)])),
    );
    const second = rekeyed(
      await part(undefined, '/p/second'),
      Object.fromEntries([0, 1, 2, 3, 4, 5, 6].map((n) => [n, key(n)])),
    );
    const plan = keyedJoinPlan([second, ownKeyed, first], audio, target);
    expect(plan.segments.map(({ path }) => path)).toEqual([
      '/p/own/segment-000000.mp4',
      ...[1, 2, 3, 4, 5, 6].map((n) => `/p/second/${segmentFileName(n)}`),
    ]);
  });

  it.each([
    [
      'a gap',
      async (p: Awaited<ReturnType<typeof planned>>) => [
        rekeyed(await p.part({ fromUs: 0, toUs: 1_000_000 }, '/p/a'), { 0: key(0), 1: key(1) }),
      ],
      /Segment 2 of the target .* has no part/,
    ],
    [
      'two segments of the target in one slot',
      async (p: Awaited<ReturnType<typeof planned>>) => {
        const own = await p.part(undefined, '/p/own');
        const keyed = {
          ...own,
          manifest: {
            ...own.manifest,
            segments: own.manifest.segments.map((s) => ({ ...s, key: key(s.index) })),
          },
        };
        return [keyed, keyed];
      },
      /given more than once/,
    ],
    [
      'a part of the target with another key',
      async (p: Awaited<ReturnType<typeof planned>>) => [await p.part(undefined, '/p/own')],
      /another key than the target's/,
    ],
    [
      'a segment without a key',
      async (p: Awaited<ReturnType<typeof planned>>) =>
        [rekeyed(await p.part(undefined, '/p/plain', scenesComposition, [0]), {})].map((part) => ({
          ...part,
          manifest: {
            ...part.manifest,
            grid: undefined,
            segments: part.manifest.segments.map((segment) => omit(segment, 'key', 'span')),
          } as unknown as SegmentsManifest,
        })),
      /has no key/,
    ],
    [
      'a part of the target on another grid',
      async (p: Awaited<ReturnType<typeof planned>>) => [
        await p.part(undefined, '/p/other-grid', scenesComposition, [0, 1_000_000]),
      ],
      /part of the target differs from the target in grid/,
    ],
    [
      'another pin',
      async (p: Awaited<ReturnType<typeof planned>>) => {
        const a = rekeyed(await p.part(undefined, '/p/a'), {});
        return [
          a,
          {
            ...a,
            manifest: { ...a.manifest, identity: { ...a.manifest.identity, ffmpegVersion: 'x' } },
          },
        ];
      },
      /differ in identity/,
    ],
  ])('refuses %s with join-invalid', async (_, pick, message) => {
    const given = await planned((slot) => key(slot));
    const parts = await pick(given);
    expect(() => keyedJoinPlan(parts, given.audio, given.target)).toThrow(
      expect.objectContaining({
        code: 'join-invalid',
        message: expect.stringMatching(message) as unknown,
      }),
    );
  });

  it('refuses an audio pass of another range than whole slots of the target’s grid', async () => {
    const given = await planned((slot) => key(slot));
    const run = fakeRun();
    const audio = await audioJob(run, '/p/short', {
      document: scenesComposition,
      range: { fromUs: 0, toUs: 600_000 },
    });
    const part = rekeyed(
      await given.part(undefined, '/p/all'),
      Object.fromEntries([0, 1, 2, 3, 4, 5, 6].map((n) => [n, key(n)])),
    );
    expect(() => keyedJoinPlan([part], audio, given.target)).toThrow(
      expect.objectContaining({
        code: 'join-invalid',
        message: expect.stringMatching(/not whole segments of the target's grid/) as unknown,
      }),
    );
    const firstSpan = await audioJob(run, '/p/first-span', {
      document: scenesComposition,
      range: { fromUs: 0, toUs: 1_000_000 },
    });
    expect(keyedJoinPlan([part], firstSpan, given.target).segments).toHaveLength(2);
  });
});
