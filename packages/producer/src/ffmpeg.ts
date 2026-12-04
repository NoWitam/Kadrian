/**
 * The pinned FFmpeg (D29.1): the constants of the one build the Producer runs,
 * its verification before any render, and the processes it starts. The paths
 * are always given by the caller and must be absolute: a bare name would make
 * the operating system search `PATH`, and an FFmpeg found by chance is never
 * used. Nothing here reads the environment.
 */
import { execFile, spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { createReadStream, statSync } from 'node:fs';
import { isAbsolute } from 'node:path';
import process from 'node:process';
import type { Readable, Writable } from 'node:stream';

import { holdsIdr, videoOrientation, type VideoOrientation } from '@kadrion/renderer-dom';

import { ProducerError } from './errors.js';
import { throwIfCancelled } from './job.js';

export const FFMPEG_RELEASE = 'autobuild-2026-09-21-13-55';
export const FFMPEG_ASSET = 'ffmpeg-n8.1.3-linux64-gpl-8.1.tar.xz';
export const FFMPEG_URL = `https://github.com/BtbN/FFmpeg-Builds/releases/download/${FFMPEG_RELEASE}/${FFMPEG_ASSET}`;
/**
 * Where the archive is downloaded from (amendment of PR-36 to D29.1). BtbN
 * deleted the build, so the owner's release holds the same archive, byte for
 * byte; `FFMPEG_URL` stays the provenance that manifests record, and the
 * archive is accepted only with `FFMPEG_ARCHIVE_SHA256`, whichever host served it.
 */
export const FFMPEG_DOWNLOAD_URL = `https://github.com/NoWitam/Kadrian/releases/download/ffmpeg-n8.1.3-20260921/${FFMPEG_ASSET}`;
export const FFMPEG_ARCHIVE_SHA256 =
  'sha256:dfe7728e01099e22a6fc7a65355ed4f1b65468e1dbe0015f07c45286b486cc59';
export const FFMPEG_SHA256 =
  'sha256:b8404b6fe11bfa0d4970d031b6eb8108d230075e3f3be5fde7fada250f003c54';
export const FFPROBE_SHA256 =
  'sha256:a037cf8856a567f6c8e25837786bd8dbfb27f57738d9c42331c48a46f423f270';
export const FFMPEG_VERSION = 'n8.1.3-20260921';
export const FFMPEG_VERSION_LINE = `ffmpeg version ${FFMPEG_VERSION} Copyright (c) 2000-2026 the FFmpeg developers`;
export const FFPROBE_VERSION_LINE = `ffprobe version ${FFMPEG_VERSION} Copyright (c) 2007-2026 the FFmpeg developers`;
export const FFMPEG_CONFIGURATION =
  "--prefix=/ffbuild/prefix --pkg-config-flags=--static --pkg-config=pkg-config --cross-prefix=x86_64-ffbuild-linux-gnu- --arch=x86_64 --target-os=linux --enable-gpl --enable-version3 --disable-debug --enable-iconv --enable-zlib --enable-libxml2 --enable-libsoxr --enable-openssl --enable-libvmaf --enable-fontconfig --enable-libharfbuzz --enable-libfreetype --enable-libfribidi --enable-vulkan --enable-libshaderc --enable-libdav1d --enable-libvorbis --enable-librav1e --enable-librsvg --enable-libxcb --enable-xlib --enable-libpulse --enable-gmp --enable-lzma --enable-liblcevc-dec --enable-opencl --enable-amf --enable-libaom --enable-avisynth --enable-chromaprint --enable-libdavs2 --enable-libdvdread --enable-libdvdnav --disable-libfdk-aac --enable-ffnvcodec --enable-cuda-llvm --enable-frei0r --enable-libgme --enable-libkvazaar --enable-libaribb24 --enable-libaribcaption --enable-libass --enable-libbluray --enable-libjxl --enable-libmp3lame --enable-libopus --enable-libplacebo --enable-librist --enable-libssh --enable-libtheora --enable-libvpx --enable-libwebp --enable-libzmq --enable-lv2 --enable-libvpl --enable-openal --enable-liboapv --enable-libopencore-amrnb --enable-libopencore-amrwb --enable-libopenh264 --enable-libopenjpeg --enable-libopenmpt --enable-librubberband --disable-schannel --enable-sdl2 --enable-libsnappy --enable-libsrt --enable-libsvtav1 --enable-libtwolame --enable-libuavs3d --enable-libdrm --enable-vaapi --enable-libvidstab --enable-libvvenc --disable-whisper --enable-libx264 --enable-libx265 --enable-libxavs2 --enable-libxvid --enable-libzimg --enable-libzvbi --extra-cflags=-DLIBTWOLAME_STATIC --extra-cxxflags= --extra-libs='-lgomp -ldl' --extra-ldflags=-pthread --extra-ldexeflags= --cc=x86_64-ffbuild-linux-gnu-gcc --cxx=x86_64-ffbuild-linux-gnu-g++ --ar=x86_64-ffbuild-linux-gnu-gcc-ar --ranlib=x86_64-ffbuild-linux-gnu-gcc-ranlib --nm=x86_64-ffbuild-linux-gnu-gcc-nm --extra-version=20260921";
/** The encoders the Producer uses; `-encoders` must list every one (D29.1, D47). */
export const REQUIRED_ENCODERS: readonly string[] = Object.freeze([
  'libx264',
  'aac',
  // The audio intermediate (D47.4) and the still frames (D47.7).
  'pcm_f32le',
  'mjpeg',
  'libwebp',
]);
/** The platform of the pinned binaries (D29.1). */
export const FFMPEG_PLATFORM = 'linux/x64';

export interface FfmpegPaths {
  readonly ffmpegPath: string;
  readonly ffprobePath: string;
}

/** What the verification found; the manifest records it (D29.9). */
export interface FfmpegIdentity {
  readonly ffmpegSha256: string;
  readonly ffprobeSha256: string;
  readonly version: string;
  readonly configuration: string;
  readonly encoders: readonly string[];
}

/** What a process printed and how it ended. */
export interface ProcessResult {
  readonly code: number | null;
  readonly stdout: string;
  readonly stderr: string;
}

/** The operating-system calls of the verification, replaced by tests. */
export interface FfmpegHost {
  readonly platform: string;
  readonly arch: string;
  isFile(path: string): boolean;
  sha256(path: string): Promise<string>;
  run(path: string, args: readonly string[]): Promise<ProcessResult>;
}

function sha256OfFile(path: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const hash = createHash('sha256');
    createReadStream(path)
      .on('data', (chunk) => hash.update(chunk))
      .on('error', reject)
      .on('end', () => {
        resolve(`sha256:${hash.digest('hex')}`);
      });
  });
}

function runProcess(path: string, args: readonly string[]): Promise<ProcessResult> {
  return new Promise((resolve) => {
    execFile(
      path,
      [...args],
      { maxBuffer: 16 * 1024 * 1024, timeout: 60_000, windowsHide: true },
      (reason, stdout, stderr) => {
        const code = reason === null ? 0 : typeof reason.code === 'number' ? reason.code : null;
        resolve({ code, stdout, stderr });
      },
    );
  });
}

export const systemHost: FfmpegHost = {
  platform: process.platform,
  arch: process.arch,
  isFile(path) {
    try {
      return statSync(path).isFile();
    } catch {
      return false;
    }
  },
  sha256: sha256OfFile,
  run: runProcess,
};

function mismatch(message: string): ProducerError {
  return new ProducerError('ffmpeg-mismatch', message);
}

/**
 * Verifies the two executables in the order of D29.1 and returns what the
 * manifest records: absolute and present (`ffmpeg-missing`); the platform, the
 * checksums, the version lines, the configuration, and the encoders
 * (`ffmpeg-mismatch`).
 */
export async function verifyFfmpeg(
  paths: FfmpegPaths,
  host: FfmpegHost = systemHost,
): Promise<FfmpegIdentity> {
  for (const [name, path] of [
    ['ffmpeg', paths.ffmpegPath],
    ['ffprobe', paths.ffprobePath],
  ] as const) {
    if (!isAbsolute(path)) {
      throw new ProducerError(
        'ffmpeg-missing',
        `The ${name} executable must be given as an absolute path; PATH is never searched (got ${JSON.stringify(path)}).`,
      );
    }
    if (!host.isFile(path)) {
      throw new ProducerError('ffmpeg-missing', `There is no ${name} executable at ${path}.`);
    }
  }
  if (`${host.platform}/${host.arch}` !== FFMPEG_PLATFORM) {
    throw mismatch(
      `The pinned FFmpeg runs on ${FFMPEG_PLATFORM} only, not on ${host.platform}/${host.arch}.`,
    );
  }
  const ffmpegSha256 = await host.sha256(paths.ffmpegPath);
  if (ffmpegSha256 !== FFMPEG_SHA256) {
    throw mismatch(`ffmpeg has ${ffmpegSha256}, not the pinned ${FFMPEG_SHA256}.`);
  }
  const ffprobeSha256 = await host.sha256(paths.ffprobePath);
  if (ffprobeSha256 !== FFPROBE_SHA256) {
    throw mismatch(`ffprobe has ${ffprobeSha256}, not the pinned ${FFPROBE_SHA256}.`);
  }
  const version = await host.run(paths.ffmpegPath, ['-hide_banner', '-version']);
  const lines = version.stdout.split('\n').map((line) => line.trimEnd());
  if (version.code !== 0 || lines[0] !== FFMPEG_VERSION_LINE) {
    throw mismatch(`ffmpeg reports "${lines[0] ?? ''}", not "${FFMPEG_VERSION_LINE}".`);
  }
  const configuration = lines
    .find((line) => line.startsWith('configuration: '))
    ?.slice('configuration: '.length);
  if (configuration !== FFMPEG_CONFIGURATION) {
    throw mismatch('ffmpeg reports another build configuration than the pinned one.');
  }
  const probe = await host.run(paths.ffprobePath, ['-hide_banner', '-version']);
  const probeLine = probe.stdout.split('\n')[0]?.trimEnd();
  if (probe.code !== 0 || probeLine !== FFPROBE_VERSION_LINE) {
    throw mismatch(`ffprobe reports "${probeLine ?? ''}", not "${FFPROBE_VERSION_LINE}".`);
  }
  const listed = await host.run(paths.ffmpegPath, ['-hide_banner', '-encoders']);
  for (const encoder of REQUIRED_ENCODERS) {
    const pattern = new RegExp(`^\\s*[VA][A-Z.]{5}\\s+${encoder}\\s`, 'm');
    if (listed.code !== 0 || !pattern.test(listed.stdout)) {
      throw mismatch(`ffmpeg does not list the encoder ${encoder}.`);
    }
  }
  return {
    ffmpegSha256,
    ffprobeSha256,
    version: FFMPEG_VERSION,
    configuration,
    encoders: REQUIRED_ENCODERS,
  };
}

/** One running FFmpeg of an export (D29.3). */
export interface EncoderProcess {
  /** Frames: standard input, `pipe:0`. */
  readonly video: Writable;
  /** The audio asset's bytes: `pipe:3`, or `null` without audio. */
  readonly audio: Writable | null;
  /** Everything FFmpeg printed on standard output: the receipt of D29.3. */
  readonly receipt: Promise<string>;
  /** Resolves when the process has exited, with the end of its standard error. */
  readonly exited: Promise<{ readonly code: number | null; readonly stderr: string }>;
  kill(): void;
}

/** A presentation time as a rational number of seconds: `pts × num / den`. */
export interface StreamStart {
  readonly pts: bigint;
  readonly num: number;
  readonly den: number;
}

/**
 * What a sound source is, as the pinned `ffprobe` reads it from the Producer's
 * private copy (D29.6, D52.5). The samples are counted by decoding, so a
 * container that does not state its length is measured all the same.
 */
export interface AudioProbe {
  readonly audioStreams: number;
  readonly sampleRate: number | null;
  /** Decoded samples of the first audio stream, at `sampleRate`. */
  readonly samples: bigint;
  /** The stated start of the first audio stream, or `null` when none is stated. */
  readonly audioStart: StreamStart | null;
  /** The stated start of the first video stream, or `null` without one. */
  readonly videoStart: StreamStart | null;
}

/**
 * The media facts of the first video stream of a file, as the pinned ffprobe
 * reads them (D49.6, D50.5): its coded size, the orientation of its display
 * matrix (D81), its time base, and the presentation timestamp of every decoded
 * frame in presentation order, strictly ascending, with the duration of the
 * last one.
 */
export interface VideoProbe {
  /** The coded size, which the decode gives before the orientation. */
  readonly width: number;
  readonly height: number;
  /** How a decoded frame is turned after its conversion to RGB (D81). */
  readonly orientation: VideoOrientation;
  readonly timeBase: { readonly num: number; readonly den: number };
  readonly timestamps: readonly number[];
  /** The duration of the last frame in ticks; the interval before it when the file states none. */
  readonly lastDuration: number;
}

/**
 * What the pinned ffprobe states of the first decoded frame of the first video
 * stream of a file (D99.5): what the decoder read from the bitstream, where
 * the stream's own entry may be the container's statement.
 */
export interface AlphaProbe {
  /** The colour range of the frame: `pc` for full range, `tv`, or `unknown`. */
  readonly colorRange: string;
  /** The pixel format of the frame, for example `yuvj420p`. */
  readonly pixelFormat: string;
}

/**
 * One running decode of a video file (D50.5, D99.5): every frame of its first
 * video stream, in presentation order, as packed RGB of `width × height × 3`
 * bytes, or, for the alpha of a node, as its luma plane of `width × height`
 * bytes.
 */
export interface VideoDecoder {
  /** The next frame, or `null` after the last. */
  next(): Promise<Uint8Array | null>;
  /** Stops the process; a pending `next` rejects. */
  close(): void;
}

/** The running parts of the pinned FFmpeg that an export needs; tests replace them. */
export interface FfmpegTools {
  readonly identity: FfmpegIdentity;
  /** The facts of a sound source, read from its file (D52.5). */
  probeAudio(file: string): Promise<AudioProbe>;
  countVideoPackets(file: string): Promise<number>;
  /** The presentation time of every video frame of a file, in its time base. */
  videoTimestamps(file: string): Promise<number[]>;
  spawnEncoder(args: readonly string[], withAudio: boolean): EncoderProcess;
  /**
   * Runs FFmpeg with `input` on standard input and returns what it printed on
   * standard output as bytes: the audio pass, the join, and a still (D47). A
   * process that outlives `timeoutMs`, or whose `signal` aborts, is killed and
   * reported with code `null` (D48.2). Each of `pipes` is written, chunk by
   * chunk as the process reads it, to the descriptor `3 + i` (`pipe:3`, …):
   * the envelopes of the audio pass (D85.5). A chunk the process does not read
   * before it ends is left in its iterator.
   */
  run(
    args: readonly string[],
    input: Uint8Array,
    timeoutMs: number,
    signal?: AbortSignal,
    pipes?: readonly Iterator<Uint8Array>[],
  ): Promise<BinaryResult>;
  /** The SHA-256 of a file, read as a stream. */
  sha256File(file: string): Promise<string>;
  /** The media facts of the first video stream of a file, or `video-undecodable` (D50.5). */
  probeVideo(file: string): Promise<VideoProbe>;
  /**
   * Starts decoding the first video stream of a file to packed RGB (D50.5):
   * from its first frame, or, given `startUs`, from the frame shown at that
   * time, which must be an IDR picture of `idrTimestamps` (D82.5).
   */
  decodeVideo(file: string, width: number, height: number, startUs?: number): VideoDecoder;
  /**
   * The colour range and the pixel format of the first decoded frame of a
   * file, which the Producer reads of every alpha asset (D99.5).
   */
  probeAlpha(file: string): Promise<AlphaProbe>;
  /**
   * Starts decoding the first video stream of a file to its luma plane as it
   * was decoded, one byte a pixel, with no conversion of range (D99.5): from
   * its first frame or from `startUs`, as `decodeVideo` does.
   */
  decodeAlpha(file: string, width: number, height: number, startUs?: number): VideoDecoder;
  /**
   * The presentation times, in ticks of the stream's time base and ascending,
   * of the samples of the first video stream of a file that hold an IDR
   * picture (D79.5, D82.5): empty for a stream that is not H.264 in
   * length-prefixed samples, where a decode can only start at the first frame.
   * A `signal` that aborts kills the processes of the scan and ends it with
   * the job's `cancelled` (D88.3).
   */
  idrTimestamps(file: string, signal?: AbortSignal): Promise<number[]>;
  /** The samples, sample rate, and channels of the first audio stream of a file (D47.4). */
  audioStream(file: string): Promise<{
    readonly codec: string;
    readonly sampleRate: number;
    readonly channels: number;
    readonly samples: number;
  }>;
}

/** What a process printed on standard output, as bytes, and how it ended. */
export interface BinaryResult {
  readonly code: number | null;
  readonly stdout: Uint8Array;
  readonly stderr: string;
}

/**
 * Writes the chunks of `source` to `pipe` as it drains, then ends it; stops,
 * leaving the rest in `source`, when the pipe fails or closes first.
 */
async function pump(pipe: Writable, source: Iterator<Uint8Array>): Promise<void> {
  // Set by the pipe's events, so read through an object the loop does not narrow.
  const state = { open: true };
  const closed = (): void => {
    state.open = false;
  };
  pipe.on('error', closed);
  pipe.once('close', closed);
  while (state.open) {
    const chunk = source.next();
    if (chunk.done === true) break;
    if (pipe.write(chunk.value)) continue;
    await new Promise<void>((resolve) => {
      const done = (): void => {
        pipe.off('drain', done);
        pipe.off('close', done);
        pipe.off('error', done);
        resolve();
      };
      pipe.once('drain', done);
      pipe.once('close', done);
      pipe.once('error', done);
    });
  }
  if (state.open) pipe.end();
}

/**
 * Runs `path` with `input` on standard input, and each of `pipes` on the
 * descriptor `3 + i`, and collects standard output as bytes.
 */
function runBinary(
  path: string,
  args: readonly string[],
  input: Uint8Array,
  timeoutMs: number,
  signal: AbortSignal | undefined,
  pipes: readonly Iterator<Uint8Array>[] = [],
): Promise<BinaryResult> {
  return new Promise((resolve) => {
    const child = spawn(path, [...args], {
      stdio: ['pipe', 'pipe', 'pipe', ...pipes.map(() => 'pipe' as const)],
      windowsHide: true,
    });
    const kill = (): void => {
      child.kill('SIGKILL');
    };
    signal?.addEventListener('abort', kill, { once: true });
    if (signal?.aborted === true) kill();
    const chunks: Buffer[] = [];
    child.stdout.on('data', (chunk: Buffer) => chunks.push(chunk));
    child.stdout.on('error', () => undefined);
    const stderr = collect(child.stderr, STDERR_TAIL);
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      child.kill('SIGKILL');
    }, timeoutMs);
    // FFmpeg may stop reading once it has what it needs; that is not an error here.
    child.stdin.on('error', () => undefined);
    child.stdin.end(input);
    pipes.forEach((source, index) => {
      void pump(child.stdio[3 + index] as Writable, source);
    });
    const finish = (code: number | null, extra: string): void => {
      clearTimeout(timer);
      signal?.removeEventListener('abort', kill);
      void stderr.then((text) => {
        resolve({
          code: timedOut ? null : code,
          stdout: new Uint8Array(Buffer.concat(chunks)),
          stderr: `${text}${timedOut ? `killed after ${String(timeoutMs)} ms` : ''}${extra}`,
        });
      });
    };
    child.on('error', (reason) => {
      finish(null, String(reason));
    });
    child.on('close', (code) => {
      finish(code, '');
    });
  });
}

const STDERR_TAIL = 16 * 1024;

function collect(stream: NodeJS.ReadableStream | null, tail: number | null): Promise<string> {
  return new Promise((resolve) => {
    if (stream === null) {
      resolve('');
      return;
    }
    let text = '';
    stream.setEncoding('utf8');
    stream.on('data', (chunk: string) => {
      text += chunk;
      if (tail !== null && text.length > tail) text = text.slice(-tail);
    });
    stream.on('error', () => undefined);
    stream.on('end', () => {
      resolve(text);
    });
  });
}

/** Runs ffprobe over a sound source and hands every line of its output to `onLine`. */
function probeLines(
  ffprobePath: string,
  args: readonly string[],
  file: string,
  onLine: (line: string) => void,
): Promise<void> {
  return new Promise((resolve, reject) => {
    const child = spawn(ffprobePath, [...args, '-i', `file:${file}`], {
      stdio: ['ignore', 'pipe', 'pipe'],
      windowsHide: true,
    });
    const stderr = collect(child.stderr, STDERR_TAIL);
    // Lines are handed on as they arrive, so a long asset costs no memory here.
    let rest = '';
    child.stdout.setEncoding('utf8');
    child.stdout.on('data', (chunk: string) => {
      const parts = `${rest}${chunk}`.split('\n');
      rest = parts.pop() ?? '';
      for (const line of parts) onLine(line);
    });
    child.stdout.on('error', () => undefined);
    child.on('error', reject);
    child.on('close', (code) => {
      if (rest !== '') onLine(rest);
      void stderr.then((err) => {
        if (code === 0) resolve();
        else {
          reject(
            new ProducerError('audio-invalid', `ffprobe cannot read the sound: ${err.trim()}`),
          );
        }
      });
    });
  });
}

/** `pts` and `num/den` of a line `pts,num/den`, or `null` when either is not stated. */
function streamStart(line: string | undefined): StreamStart | null {
  const [pts, timeBase] = (line ?? '').split(',').map((part) => part.trim());
  const [num, den] = (timeBase ?? '').split('/').map(Number);
  if (pts === undefined || !/^-?\d+$/.test(pts) || num === undefined || den === undefined) {
    return null;
  }
  if (!Number.isSafeInteger(num) || !Number.isSafeInteger(den) || num <= 0 || den <= 0) {
    return null;
  }
  return { pts: BigInt(pts), num, den };
}

/**
 * What a sound source is, measured from its file (D29.6, D52.5): how many
 * audio streams it has, the sample rate of the first, how many samples
 * decoding it yields, and where its first audio and video streams start. The
 * samples are summed line by line, so the length of the source costs no memory.
 */
async function probeAudioWith(ffprobePath: string, file: string): Promise<AudioProbe> {
  let json = '';
  await probeLines(
    ffprobePath,
    [
      ...['-v', 'error', '-show_entries', 'stream=codec_type,sample_rate,time_base,start_pts'],
      ...['-of', 'json'],
    ],
    file,
    (line) => {
      json += `${line}\n`;
    },
  );
  let streams: readonly Partial<Record<string, unknown>>[];
  try {
    streams = (JSON.parse(json) as { streams?: Partial<Record<string, unknown>>[] }).streams ?? [];
  } catch {
    streams = [];
  }
  const audio = streams.filter((stream) => stream.codec_type === 'audio');
  const video = streams.find((stream) => stream.codec_type === 'video');
  const startOf = (stream: Partial<Record<string, unknown>> | undefined): StreamStart | null =>
    stream === undefined
      ? null
      : streamStart(`${String(stream.start_pts)},${String(stream.time_base)}`);
  let samples = 0n;
  await probeLines(
    ffprobePath,
    [
      ...['-v', 'error', '-select_streams', 'a:0', '-count_frames'],
      ...['-show_entries', 'frame=nb_samples', '-of', 'csv=p=0'],
    ],
    file,
    (line) => {
      const count = Number(line.split(',')[0]?.trim());
      if (Number.isSafeInteger(count) && count > 0) samples += BigInt(count);
    },
  );
  const rate = Number(audio[0]?.sample_rate);
  return {
    audioStreams: audio.length,
    sampleRate: Number.isSafeInteger(rate) && rate > 0 ? rate : null,
    samples,
    audioStart: startOf(audio[0]),
    videoStart: startOf(video),
  };
}

function undecodable(message: string): ProducerError {
  return new ProducerError('video-undecodable', message);
}

/** Runs ffprobe on a file and hands every line of its standard output to `onLine`. */
function fileLines(
  ffprobePath: string,
  args: readonly string[],
  onLine: (line: string) => void,
  signal?: AbortSignal,
): Promise<void> {
  return new Promise((resolve, reject) => {
    const child = spawn(ffprobePath, [...args], {
      stdio: ['ignore', 'pipe', 'pipe'],
      windowsHide: true,
      ...(signal === undefined ? {} : { signal, killSignal: 'SIGKILL' as const }),
    });
    const stderr = collect(child.stderr, STDERR_TAIL);
    let rest = '';
    child.stdout.setEncoding('utf8');
    child.stdout.on('data', (chunk: string) => {
      const parts = `${rest}${chunk}`.split('\n');
      rest = parts.pop() ?? '';
      for (const line of parts) onLine(line);
    });
    child.stdout.on('error', () => undefined);
    child.on('error', reject);
    child.on('close', (code) => {
      if (rest !== '') onLine(rest);
      void stderr.then((err) => {
        if (code === 0) resolve();
        else reject(undecodable(`ffprobe cannot read the video: ${err.trim()}`));
      });
    });
  });
}

function positiveInteger(value: unknown): number | null {
  const number = typeof value === 'number' ? value : Number(value);
  return Number.isSafeInteger(number) && number > 0 ? number : null;
}

/**
 * The display matrix of ffprobe's side data, nine rows of fixed point printed
 * as `"\n00000000: a b u\n00000001: c d v\n00000002: x y w\n"`, in real
 * numbers: 16.16 for `a b c d x y`, 2.30 for `u v w` (D81). `null` when the
 * text is not of that form.
 */
export function parseDisplayMatrix(text: string): number[] | null {
  const values = text
    .trim()
    .split('\n')
    .flatMap((row) => (row.split(':')[1] ?? '').trim().split(/\s+/))
    .map(Number);
  if (values.length !== 9 || !values.every((value) => Number.isSafeInteger(value))) return null;
  return values.map((value, at) => value / (at % 3 === 2 ? 2 ** 30 : 2 ** 16));
}

/**
 * The orientation of a stream from its side data (D81): upright without a
 * display matrix, and `video-undecodable` for a matrix that is not a quarter
 * turn, with or without a mirror, which the Player refuses as well.
 */
function orientationOf(stream: Partial<Record<string, unknown>> | undefined): VideoOrientation {
  const sideData = Array.isArray(stream?.side_data_list) ? stream.side_data_list : [];
  const display = (sideData as Partial<Record<string, unknown>>[]).find(
    (entry) => entry.side_data_type === 'Display Matrix',
  );
  if (display === undefined) return { rotation: 0, flipped: false };
  const text = typeof display.displaymatrix === 'string' ? display.displaymatrix : '';
  const matrix = parseDisplayMatrix(text);
  const orientation = matrix === null ? null : videoOrientation(matrix);
  if (orientation === null) {
    throw undecodable(
      `The display matrix [${matrix?.join(', ') ?? text.trim()}] is not a quarter turn, with or without a mirror (D81).`,
    );
  }
  return orientation;
}

/**
 * Reads the facts of D50.5 in two passes: the stream (size, time base, and
 * display matrix, as JSON) and then every decoded frame (best-effort timestamp and duration, one
 * line each, so a long file costs no buffer). The timestamps must be safe
 * integers and strictly ascending: a stream whose decoded order is not its
 * presentation order cannot be sampled by the rule of D49.5.
 */
async function probeVideoWith(ffprobePath: string, file: string): Promise<VideoProbe> {
  let json = '';
  await fileLines(
    ffprobePath,
    [
      ...['-v', 'error', '-select_streams', 'v:0'],
      '-show_entries',
      'stream=codec_type,width,height,time_base:stream_side_data=side_data_type,displaymatrix',
      ...['-of', 'json', file],
    ],
    (line) => {
      json += `${line}\n`;
    },
  );
  let stream: Partial<Record<string, unknown>> | undefined;
  try {
    stream = (JSON.parse(json) as { streams?: Partial<Record<string, unknown>>[] }).streams?.[0];
  } catch {
    stream = undefined;
  }
  const width = positiveInteger(stream?.width);
  const height = positiveInteger(stream?.height);
  const timeBase = typeof stream?.time_base === 'string' ? stream.time_base : '';
  const [num, den] = timeBase.split('/').map(positiveInteger);
  if (stream?.codec_type !== 'video' || width === null || height === null) {
    throw undecodable('The file has no video stream with a size.');
  }
  if (num === null || num === undefined || den === null || den === undefined) {
    throw undecodable('The video stream has no time base.');
  }
  const orientation = orientationOf(stream);
  const timestamps: number[] = [];
  const durations: (number | null)[] = [];
  const found: { problem: string | null } = { problem: null };
  await fileLines(
    ffprobePath,
    [
      ...['-v', 'error', '-select_streams', 'v:0'],
      ...['-show_entries', 'frame=best_effort_timestamp,duration', '-of', 'csv=p=0', file],
    ],
    (line) => {
      if (line.trim() === '' || found.problem !== null) return;
      // The first frame may carry side data, which csv writes as one more, empty field.
      const [timestamp, duration] = line.split(',').map((field) => field.trim());
      const pts = Number(timestamp);
      const last = timestamps.at(-1);
      if (timestamp === '' || !Number.isSafeInteger(pts)) {
        found.problem = `frame ${String(timestamps.length)} has no timestamp`;
      } else if (last !== undefined && pts <= last) {
        found.problem = `frame ${String(timestamps.length)} is not after the frame before it`;
      } else {
        timestamps.push(pts);
        durations.push(positiveInteger(duration));
      }
    },
  );
  if (found.problem !== null) {
    throw undecodable(`The video stream cannot be sampled: ${found.problem}.`);
  }
  const last = timestamps.at(-1);
  const before = timestamps.at(-2);
  const lastDuration =
    durations.at(-1) ?? (last !== undefined && before !== undefined ? last - before : null);
  if (lastDuration === null) {
    throw undecodable(
      timestamps.length === 0
        ? 'The video stream has no frame.'
        : 'The last frame of the video stream has no duration.',
    );
  }
  return { width, height, orientation, timeBase: { num, den }, timestamps, lastDuration };
}

/** What follows the input of a decode of D50.5: every frame, converted bit-exactly to RGB. */
const DECODE_OUTPUT: readonly string[] = [
  ...['-map', '0:v:0'],
  ...['-fps_mode', 'passthrough', '-sws_flags', 'bitexact+accurate_rnd+full_chroma_int'],
  ...['-pix_fmt', 'rgb24', '-f', 'rawvideo', 'pipe:1'],
];

/** The arguments of the decode of D50.5 for the file at `input`; manifests write `<input>`. */
export function videoDecodeArgs(input: string): string[] {
  return [
    // The display matrix is applied after the conversion to RGB, as the Player does (D81).
    ...['-nostdin', '-v', 'error', '-threads', '1', '-noautorotate', '-i', input],
    ...DECODE_OUTPUT,
  ];
}

/**
 * The arguments of a decode that starts at an IDR picture (D82.5): the decode
 * of D50.5 with an input seek to `start`, seconds of the stream's own
 * timestamps (`-seek_timestamp`, so not counted from the file's start), which
 * FFmpeg seeks to and decodes from, passing on no frame shown before it.
 * Manifests write `<input>` and `<start>`.
 */
export function videoSeekArgs(input: string, start: string): string[] {
  return [
    ...['-nostdin', '-v', 'error', '-threads', '1', '-noautorotate'],
    ...['-seek_timestamp', '1', '-ss', start, '-i', input],
    ...DECODE_OUTPUT,
  ];
}

/**
 * What follows the input of a decode of the alpha of a node (D99.5): every
 * frame, its luma plane taken as it was decoded. `extractplanes` converts
 * nothing whatever range the file states, where a conversion to `gray`
 * stretches the luma of a file that is not flagged full range.
 */
const ALPHA_OUTPUT: readonly string[] = [
  ...['-map', '0:v:0'],
  ...['-fps_mode', 'passthrough', '-vf', 'extractplanes=y'],
  ...['-f', 'rawvideo', 'pipe:1'],
];

/**
 * The arguments of the decode of an alpha asset for the file at `input`
 * (D99.5): those of `videoDecodeArgs` with the luma plane in place of the
 * conversion to RGB. Manifests write `<input>`.
 */
export function videoAlphaDecodeArgs(input: string): string[] {
  return [
    // Each asset of a pair is turned by its own display matrix, after its decode (D81, D99.4).
    ...['-nostdin', '-v', 'error', '-threads', '1', '-noautorotate', '-i', input],
    ...ALPHA_OUTPUT,
  ];
}

/**
 * The arguments of a decode of an alpha asset that starts at an IDR picture
 * of its own (D82.5, D99.5), as `videoSeekArgs` for a picture. Manifests
 * write `<input>` and `<start>`.
 */
export function videoAlphaSeekArgs(input: string, start: string): string[] {
  return [
    ...['-nostdin', '-v', 'error', '-threads', '1', '-noautorotate'],
    ...['-seek_timestamp', '1', '-ss', start, '-i', input],
    ...ALPHA_OUTPUT,
  ];
}

/**
 * The pixel formats whose luma plane is one byte a pixel, which the decode of
 * an alpha asset can read as `width × height` bytes a frame (D99.2, D99.5).
 */
const ALPHA_PIXEL_FORMATS = /^(?:yuvj?4(?:20|22|44)p|gray)$/;

/**
 * Reads the first decoded frame of a file (D99.5). A frame whose luma is not
 * one byte a pixel is `video-undecodable`: the decode of an alpha asset would
 * cut its bytes into frames that are none.
 */
async function probeAlphaWith(ffprobePath: string, file: string): Promise<AlphaProbe> {
  let json = '';
  await fileLines(
    ffprobePath,
    [
      ...['-v', 'error', '-select_streams', 'v:0', '-read_intervals', '%+#1'],
      ...['-show_entries', 'frame=color_range,pix_fmt', '-of', 'json', file],
    ],
    (line) => {
      json += `${line}\n`;
    },
  );
  let frame: Partial<Record<string, unknown>> | undefined;
  try {
    frame = (JSON.parse(json) as { frames?: Partial<Record<string, unknown>>[] }).frames?.[0];
  } catch {
    frame = undefined;
  }
  if (frame === undefined) throw undecodable('The video stream has no frame.');
  const pixelFormat = typeof frame.pix_fmt === 'string' ? frame.pix_fmt : '';
  if (!ALPHA_PIXEL_FORMATS.test(pixelFormat)) {
    throw undecodable(
      `The luma of a frame of ${pixelFormat === '' ? 'an unknown pixel format' : pixelFormat} is not one byte a pixel, which the alpha of a video node needs (D99.2).`,
    );
  }
  // A frame that states no range has no entry, or `unknown`.
  const colorRange = typeof frame.color_range === 'string' ? frame.color_range : 'unknown';
  return { colorRange, pixelFormat };
}

/** `startUs`, a whole number of microseconds from 0, as FFmpeg reads a time: `s.uuuuuu`. */
export function seekStart(startUs: number): string {
  if (!Number.isSafeInteger(startUs) || startUs < 0) {
    throw new ProducerError('page-error', `A seek needs a time from 0 µs, got ${String(startUs)}.`);
  }
  return `${String(Math.floor(startUs / 1_000_000))}.${String(startUs % 1_000_000).padStart(6, '0')}`;
}

/**
 * The bytes of ffprobe's dump of data, rows of `"00000000: 0164 000c ffe1  .d.."`:
 * the hexadecimal groups of each row, before the two spaces of its text.
 */
export function parseDataDump(text: string): Uint8Array {
  const hex = text
    .split('\n')
    .map((row) => {
      const at = row.indexOf(': ');
      if (at < 0) return '';
      const groups = row.slice(at + 2);
      const end = groups.indexOf('  ');
      return (end < 0 ? groups : groups.slice(0, end)).replace(/ /g, '');
    })
    .join('');
  if (!/^(?:[0-9a-f]{2})*$/i.test(hex)) return new Uint8Array(0);
  return Uint8Array.from(hex.match(/../g) ?? [], (pair) => parseInt(pair, 16));
}

/**
 * The presentation times of the samples that hold an IDR picture (D79.5,
 * D82.5), read in three passes: the codec and its `avcC` record, the
 * presentation time, key flag, and size of every packet in decode order, and
 * the bytes of the key packets alone, which FFmpeg copies out unchanged
 * (`noise=drop=not(key)`), split by those sizes and checked by `holdsIdr`. A
 * stream that is not H.264 with an `avcC` record, a key packet without a
 * time, or bytes that do not add up give no time: the decode then starts at
 * the first frame, as before D82.5.
 */
async function idrTimestampsWith(
  paths: FfmpegPaths,
  file: string,
  signal?: AbortSignal,
): Promise<number[]> {
  try {
    return await idrScan(paths, file, signal);
  } finally {
    // An aborted scan ends with the job's error, whatever its processes reported (D48.2).
    throwIfCancelled(signal);
  }
}

async function idrScan(
  paths: FfmpegPaths,
  file: string,
  signal: AbortSignal | undefined,
): Promise<number[]> {
  let json = '';
  await fileLines(
    paths.ffprobePath,
    [
      ...['-v', 'error', '-select_streams', 'v:0'],
      ...['-show_entries', 'stream=codec_name,extradata', '-show_data', '-of', 'json', file],
    ],
    (line) => {
      json += `${line}\n`;
    },
    signal,
  );
  let stream: Partial<Record<string, unknown>> | undefined;
  try {
    stream = (JSON.parse(json) as { streams?: Partial<Record<string, unknown>>[] }).streams?.[0];
  } catch {
    stream = undefined;
  }
  const avcC = parseDataDump(typeof stream?.extradata === 'string' ? stream.extradata : '');
  if (stream?.codec_name !== 'h264' || avcC[0] !== 1 || avcC.length < 7) return [];
  const keys: { readonly pts: number | null; readonly size: number }[] = [];
  await fileLines(
    paths.ffprobePath,
    [
      ...['-v', 'error', '-select_streams', 'v:0'],
      ...['-show_entries', 'packet=pts,flags,size', '-of', 'csv=p=0', file],
    ],
    (line) => {
      const [pts, size, flags] = line.split(',').map((field) => field.trim());
      if (flags === undefined || !flags.includes('K')) return;
      const time = Number(pts);
      keys.push({
        pts: pts !== undefined && /^-?\d+$/.test(pts) && Number.isSafeInteger(time) ? time : null,
        size: positiveInteger(size) ?? 0,
      });
    },
    signal,
  );
  const found: number[] = [];
  const consistent = await new Promise<boolean>((resolve) => {
    const child = spawn(
      paths.ffmpegPath,
      [
        ...['-nostdin', '-v', 'error', '-i', file, '-map', '0:v:0', '-c:v', 'copy'],
        ...['-bsf:v', 'noise=drop=not(key)', '-f', 'data', 'pipe:1'],
      ],
      {
        stdio: ['ignore', 'pipe', 'pipe'],
        windowsHide: true,
        ...(signal === undefined ? {} : { signal, killSignal: 'SIGKILL' as const }),
      },
    );
    const stderr = collect(child.stderr, STDERR_TAIL);
    let pending: Buffer[] = [];
    let held = 0;
    let next = 0;
    let overflow = false;
    child.stdout.on('data', (chunk: Buffer) => {
      pending.push(chunk);
      held += chunk.length;
      // Every whole key packet is checked at once, so memory stays one packet.
      for (let key = keys[next]; key !== undefined && held >= key.size; key = keys[next]) {
        const all = Buffer.concat(pending);
        const sample = new Uint8Array(all.subarray(0, key.size));
        if (key.pts !== null && holdsIdr(avcC, sample)) found.push(key.pts);
        pending = [all.subarray(key.size)];
        held -= key.size;
        next += 1;
      }
      if (next >= keys.length && held > 0) overflow = true;
    });
    child.stdout.on('error', () => undefined);
    child.on('error', () => {
      resolve(false);
    });
    child.on('close', (code) => {
      void stderr.then(() => {
        resolve(code === 0 && !overflow && held === 0 && next === keys.length);
      });
    });
  });
  if (!consistent) return [];
  return [...new Set(found)].sort((a, b) => a - b);
}

/** The frames of a stream of packed pixels, read one at a time. */
export interface FrameQueue {
  /** The next frame, or `null` after the last; one read at a time. */
  next(): Promise<Uint8Array | null>;
  /** The source of the stream is gone: a read that finds no whole frame left ends the queue. */
  end(): void;
  /** Every read from now on, and a pending one, rejects with `reason`; the first reason stays. */
  fail(reason: ProducerError): void;
}

/**
 * Frames of `frameBytes` bytes out of `stream`, which stays paused: a frame is
 * taken with `read(frameBytes)` only while a `next` waits for it, so the stream
 * holds at most its high-water mark (which Node raises to one frame) and the
 * writer is held back by the pipe meanwhile. Nothing is copied but the frame
 * itself, once: a listener of `data` would put the stream in flowing mode, where
 * the chunks of the frames the writer is ahead by pile up and are joined again
 * for every frame read.
 */
export function frameQueue(stream: Readable, frameBytes: number): FrameQueue {
  let ended = false;
  let torn = false;
  let failure: ProducerError | null = null;
  let waiting: {
    resolve: (frame: Uint8Array | null) => void;
    reject: (reason: unknown) => void;
  } | null = null;
  const settle = (): void => {
    if (waiting === null) return;
    const { resolve, reject } = waiting;
    if (failure !== null) {
      waiting = null;
      reject(failure);
      return;
    }
    // `null` until a whole frame is buffered; fewer bytes only once the stream ended.
    const frame = torn ? null : (stream.read(frameBytes) as Buffer | null);
    if (frame !== null && frame.length === frameBytes) {
      waiting = null;
      resolve(new Uint8Array(frame.buffer, frame.byteOffset, frame.length));
      return;
    }
    if (frame !== null && frame.length > 0) torn = true;
    if (!ended) return;
    waiting = null;
    if (torn || stream.readableLength > 0) {
      reject(undecodable('The decoded video ends inside a frame.'));
    } else {
      resolve(null);
    }
  };
  stream.on('readable', settle);
  stream.on('end', settle);
  stream.on('error', () => undefined);
  return {
    next() {
      return new Promise((resolve, reject) => {
        if (waiting !== null) {
          reject(new ProducerError('page-error', 'A video frame is already being read.'));
          return;
        }
        waiting = { resolve, reject };
        settle();
      });
    },
    end() {
      ended = true;
      settle();
    },
    fail(reason) {
      failure ??= reason;
      settle();
    },
  };
}

/**
 * The decode of D50.5: one thread, every frame passed through in presentation
 * order (`-fps_mode passthrough`), at its coded size without FFmpeg's own
 * rotation (`-noautorotate`, D81), converted to packed RGB with bit-exact
 * scaling flags, on standard output. The output is read one frame at a time
 * (`frameQueue`), and the pipe holds FFmpeg back while a frame waits, so memory
 * stays two frames. The decode of an alpha asset is the same process with
 * the luma plane as its output, `width × height` bytes a frame (D99.5).
 */
function decodeVideoWith(
  ffmpegPath: string,
  file: string,
  width: number,
  height: number,
  startUs: number | undefined,
  plane: 'rgb' | 'luma' = 'rgb',
): VideoDecoder {
  const start = startUs === undefined ? null : seekStart(startUs);
  const args =
    plane === 'rgb'
      ? start === null
        ? videoDecodeArgs(file)
        : videoSeekArgs(file, start)
      : start === null
        ? videoAlphaDecodeArgs(file)
        : videoAlphaSeekArgs(file, start);
  const child = spawn(ffmpegPath, args, {
    stdio: ['ignore', 'pipe', 'pipe'],
    windowsHide: true,
  });
  const stderr = collect(child.stderr, STDERR_TAIL);
  const frames = frameQueue(child.stdout, width * height * (plane === 'rgb' ? 3 : 1));
  child.on('error', (reason) => {
    frames.fail(undecodable(`FFmpeg cannot decode the video: ${String(reason)}`));
  });
  child.on('close', (code, signal) => {
    void stderr.then((text) => {
      if (code !== 0 && signal === null) {
        frames.fail(undecodable(`FFmpeg cannot decode the video: ${text.trim()}`));
      }
      frames.end();
    });
  });
  return {
    next: () => frames.next(),
    close() {
      frames.fail(new ProducerError('cancelled', 'The video decoder was closed.'));
      child.kill('SIGKILL');
    },
  };
}

/** The tools of a verified pinned FFmpeg (D29.1). */
export async function pinnedFfmpeg(
  paths: FfmpegPaths,
  host: FfmpegHost = systemHost,
): Promise<FfmpegTools> {
  const identity = await verifyFfmpeg(paths, host);
  return {
    identity,
    probeAudio: (file) => probeAudioWith(paths.ffprobePath, file),
    async countVideoPackets(file) {
      const result = await host.run(paths.ffprobePath, [
        ...['-v', 'error', '-select_streams', 'v:0', '-count_packets'],
        ...['-show_entries', 'stream=nb_read_packets', '-of', 'csv=p=0', file],
      ]);
      const count = Number(result.stdout.trim());
      if (result.code !== 0 || !Number.isSafeInteger(count)) {
        throw new ProducerError(
          'encode-failed',
          `ffprobe cannot read the output: ${result.stderr.trim()}`,
        );
      }
      return count;
    },
    async videoTimestamps(file) {
      const result = await host.run(paths.ffprobePath, [
        ...['-v', 'error', '-select_streams', 'v:0'],
        ...['-show_entries', 'frame=pts', '-of', 'csv=p=0', file],
      ]);
      if (result.code !== 0) {
        throw new ProducerError(
          'encode-failed',
          `ffprobe cannot read the frames of the output: ${result.stderr.trim()}`,
        );
      }
      // The first frame carries side data, which csv output writes as one more, empty field.
      return result.stdout
        .trim()
        .split('\n')
        .map((line) => Number(line.split(',')[0]?.trim()));
    },
    run: (args, input, timeoutMs, signal, pipes) =>
      runBinary(paths.ffmpegPath, args, input, timeoutMs, signal, pipes),
    sha256File: (file) => host.sha256(file),
    probeVideo: (file) => probeVideoWith(paths.ffprobePath, file),
    decodeVideo: (file, width, height, startUs) =>
      decodeVideoWith(paths.ffmpegPath, file, width, height, startUs),
    probeAlpha: (file) => probeAlphaWith(paths.ffprobePath, file),
    decodeAlpha: (file, width, height, startUs) =>
      decodeVideoWith(paths.ffmpegPath, file, width, height, startUs, 'luma'),
    idrTimestamps: (file, signal) => idrTimestampsWith(paths, file, signal),
    async audioStream(file) {
      const result = await host.run(paths.ffprobePath, [
        ...['-v', 'error', '-select_streams', 'a:0'],
        ...['-show_entries', 'stream=codec_name,sample_rate,channels,duration_ts'],
        ...['-of', 'csv=p=0', file],
      ]);
      const [codec = '', rate, channels, samples] = result.stdout.trim().split(',');
      const numbers = [rate, channels, samples].map((value) => Number(value));
      if (result.code !== 0 || numbers.some((value) => !Number.isSafeInteger(value))) {
        throw new ProducerError(
          'encode-failed',
          `ffprobe cannot read the audio of ${file}: ${result.stderr.trim()}`,
        );
      }
      return {
        codec,
        sampleRate: numbers[0] ?? 0,
        channels: numbers[1] ?? 0,
        samples: numbers[2] ?? 0,
      };
    },
    spawnEncoder(args, withAudio) {
      const child = spawn(paths.ffmpegPath, [...args], {
        stdio: ['pipe', 'pipe', 'pipe', withAudio ? 'pipe' : 'ignore'],
        windowsHide: true,
      });
      const receipt = collect(child.stdout, null);
      const stderr = collect(child.stderr, STDERR_TAIL);
      const exited = new Promise<{ code: number | null; stderr: string }>((resolve) => {
        child.on('error', (reason) => {
          void stderr.then((text) => {
            resolve({ code: null, stderr: `${text}${String(reason)}` });
          });
        });
        child.on('close', (code) => {
          void stderr.then((text) => {
            resolve({ code, stderr: text });
          });
        });
      });
      const audio = withAudio ? (child.stdio[3] as Writable | null) : null;
      if (child.stdin === null) {
        child.kill('SIGKILL');
        throw new ProducerError('encode-failed', 'FFmpeg has no standard input.');
      }
      return {
        video: child.stdin,
        audio,
        receipt,
        exited,
        kill() {
          child.kill('SIGKILL');
        },
      };
    },
  };
}
