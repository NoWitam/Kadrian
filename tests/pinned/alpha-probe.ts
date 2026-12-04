/**
 * The tools of the measurement of D99.11 (PR-114), which no package holds: the
 * candidates for the arguments of the pinned FFmpeg that return the luma plane
 * of an alpha asset (D99.5), a merge of a picture and a luma plane into
 * straight RGBA written out here because the shared one is PR-115's, a PNG of
 * colour type 6, and the script of a probe in the conformance host.
 *
 * The probe changes nothing of the Player. It posts to the render page the
 * message of a seek (D25.4), with frames of its own for the video nodes: bytes
 * of a PNG, the sought path and the Producer's, or a bitmap that a worker made
 * with `createImageBitmap`, the playing path (D87.3). The page's own agent
 * and runtime build show them, so what is captured is what the engine shows
 * once a host supplies such frames.
 */
import { execFile, spawn } from 'node:child_process';
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { crc32, deflateSync } from 'node:zlib';

import { alphaFixtureArguments, rotatedVideoFixtureArguments } from '@kadrion/test-fixtures';

const run = promisify(execFile);
const MOST_OUTPUT = 512 * 1024 * 1024;

// --- the pinned FFmpeg ----------------------------------------------------

/** What precedes the output of a decode of the Producer (D50.5, D81): one thread, no turn, every frame. */
function decodeInput(input: string): string[] {
  return [
    ...['-nostdin', '-v', 'error', '-threads', '1', '-noautorotate', '-i', input],
    ...['-map', '0:v:0', '-fps_mode', 'passthrough'],
  ];
}

const BIT_EXACT = ['-sws_flags', 'bitexact+accurate_rnd+full_chroma_int'];
const RAW = ['-f', 'rawvideo', 'pipe:1'];

/** One way to ask the pinned FFmpeg for the luma of every frame. */
export interface LumaDecode {
  readonly name: string;
  /** What follows the input. */
  readonly output: readonly string[];
  /** The bytes of one frame of the output; the luma plane is its first `width × height`. */
  readonly frameBytes: (width: number, height: number) => number;
}

/** The candidates PR-114 measures (D99.5). The first is the one D99 takes. */
export const LUMA_DECODES: readonly LumaDecode[] = [
  {
    name: '-vf extractplanes=y',
    output: ['-vf', 'extractplanes=y', ...RAW],
    frameBytes: (width, height) => width * height,
  },
  {
    name: '-pix_fmt gray',
    output: [...BIT_EXACT, '-pix_fmt', 'gray', ...RAW],
    frameBytes: (width, height) => width * height,
  },
  {
    name: '-pix_fmt yuv420p, its first plane',
    output: [...BIT_EXACT, '-pix_fmt', 'yuv420p', ...RAW],
    frameBytes: (width, height) =>
      width * height + 2 * Math.ceil(width / 2) * Math.ceil(height / 2),
  },
];

/** The decode of an alpha asset that the measurement bears out: the plane as it was decoded. */
export const ALPHA_DECODE = LUMA_DECODES[0] as LumaDecode;

/** The arguments of a decode of the luma of the file at `input`. */
export function alphaDecodeArgs(input: string, decode: LumaDecode = ALPHA_DECODE): string[] {
  return [...decodeInput(input), ...decode.output];
}

/**
 * The arguments of a decode of the luma that starts at an IDR picture, as the
 * Producer's decode of a picture does (D82.5): an input seek to `start`,
 * seconds of the stream's own timestamps.
 */
export function alphaSeekArgs(input: string, start: string): string[] {
  return [
    ...['-nostdin', '-v', 'error', '-threads', '1', '-noautorotate'],
    ...['-seek_timestamp', '1', '-ss', start, '-i', input],
    ...['-map', '0:v:0', '-fps_mode', 'passthrough', ...ALPHA_DECODE.output],
  ];
}

/** The arguments of the Producer's decode of a picture to packed RGB (D50.5). */
export function pictureDecodeArgs(input: string): string[] {
  return [...decodeInput(input), ...BIT_EXACT, '-pix_fmt', 'rgb24', ...RAW];
}

/** Runs `use` with the bytes written to a file of `extension`, which is removed afterwards. */
export async function withFile<T>(
  bytes: Uint8Array,
  extension: string,
  use: (file: string, directory: string) => Promise<T>,
): Promise<T> {
  const directory = mkdtempSync(join(tmpdir(), 'kadrion-alpha-probe-'));
  try {
    const file = join(directory, `input.${extension}`);
    writeFileSync(file, bytes);
    return await use(file, directory);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
}

/** The frames of a raw output, each cut to its first `keep` bytes. */
function framesOf(raw: Uint8Array, frameBytes: number, keep: number): Uint8Array[] {
  if (raw.length % frameBytes !== 0) {
    throw new Error(
      `The decode gave ${String(raw.length)} bytes, no multiple of ${String(frameBytes)}.`,
    );
  }
  return Array.from({ length: raw.length / frameBytes }, (_, at) =>
    raw.slice(at * frameBytes, at * frameBytes + keep),
  );
}

/** The luma plane of every frame of a video, `width × height` bytes each, in presentation order. */
export function decodedLuma(
  ffmpeg: string,
  bytes: Uint8Array,
  extension: string,
  size: { readonly width: number; readonly height: number },
  decode: LumaDecode = ALPHA_DECODE,
): Promise<Uint8Array[]> {
  return withFile(bytes, extension, async (file) => {
    const { stdout } = await run(ffmpeg, alphaDecodeArgs(file, decode), {
      encoding: 'buffer',
      maxBuffer: MOST_OUTPUT,
    });
    return framesOf(stdout, decode.frameBytes(size.width, size.height), size.width * size.height);
  });
}

/** The luma planes of a decode that starts by a seek to `start` (`alphaSeekArgs`). */
export function soughtLuma(
  ffmpeg: string,
  bytes: Uint8Array,
  extension: string,
  size: { readonly width: number; readonly height: number },
  start: string,
): Promise<Uint8Array[]> {
  return withFile(bytes, extension, async (file) => {
    const { stdout } = await run(ffmpeg, alphaSeekArgs(file, start), {
      encoding: 'buffer',
      maxBuffer: MOST_OUTPUT,
    });
    return framesOf(stdout, size.width * size.height, size.width * size.height);
  });
}

/** Every frame of a `lavfi` source in grey, as FFmpeg draws it: the matte before it is encoded. */
export async function sourceMatte(
  ffmpeg: string,
  source: string,
  size: { readonly width: number; readonly height: number },
): Promise<Uint8Array[]> {
  const { stdout } = await run(
    ffmpeg,
    [
      ...['-nostdin', '-v', 'error', '-cpuflags', '0', '-f', 'lavfi', '-i', source],
      ...['-map', '0:v:0', '-filter_threads', '1', '-pix_fmt', 'gray', ...RAW],
    ],
    { encoding: 'buffer', maxBuffer: MOST_OUTPUT },
  );
  return framesOf(stdout, size.width * size.height, size.width * size.height);
}

/** The recipe of the alpha fixture with the value of one option replaced. */
export function withOption(option: string, value: string): (given: readonly string[]) => string[] {
  return (given) => {
    const at = given.indexOf(option);
    if (at < 0) throw new Error(`The recipe has no ${option}.`);
    return given.map((argument, index) => (index === at + 1 ? value : argument));
  };
}

/** The recipe of the alpha fixture without one option and its value. */
export function withoutOption(option: string): (given: readonly string[]) => string[] {
  return (given) => {
    const at = given.indexOf(option);
    if (at < 0) throw new Error(`The recipe has no ${option}.`);
    return given.filter((_, index) => index !== at && index !== at + 1);
  };
}

/** A grey `lavfi` source encoded by the recipe of the alpha fixture (D99.2), or by an edit of it. */
export async function encodedMatte(
  ffmpeg: string,
  source: string,
  edit: (given: readonly string[]) => readonly string[] = (given) => given,
): Promise<Uint8Array> {
  const directory = mkdtempSync(join(tmpdir(), 'kadrion-alpha-probe-'));
  try {
    const output = join(directory, 'matte.mp4');
    await run(ffmpeg, [...edit(alphaFixtureArguments(output, source))]);
    return new Uint8Array(readFileSync(output));
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
}

/** A video copied into MP4 with a display matrix (D81), by the recipe of the turned fixtures. */
export function turned(
  ffmpeg: string,
  bytes: Uint8Array,
  display: readonly string[],
): Promise<Uint8Array> {
  return withFile(bytes, 'mp4', async (file, directory) => {
    const output = join(directory, 'turned.mp4');
    await run(ffmpeg, [...rotatedVideoFixtureArguments(display, file, output)]);
    return new Uint8Array(readFileSync(output));
  });
}

/** The colour range ffprobe states for the first video stream: `pc`, `tv`, or `unknown`. */
export function colourRange(
  ffprobe: string,
  bytes: Uint8Array,
  extension: string,
): Promise<string> {
  return withFile(bytes, extension, async (file) => {
    const { stdout } = await run(ffprobe, [
      ...['-v', 'error', '-select_streams', 'v:0'],
      ...['-show_entries', 'stream=color_range', '-of', 'csv=p=0', file],
    ]);
    // A stream with side data, a display matrix for one, gets one more, empty field.
    return (stdout.trim().split(',')[0] ?? '').trim();
  });
}

/**
 * The colour range ffprobe states for the first decoded frame of the first
 * video stream. The stream's own may be the container's statement; a frame's
 * is what the decoder read.
 */
export function frameColourRange(
  ffprobe: string,
  bytes: Uint8Array,
  extension: string,
): Promise<string> {
  return withFile(bytes, extension, async (file) => {
    const { stdout } = await run(ffprobe, [
      ...['-v', 'error', '-select_streams', 'v:0', '-read_intervals', '%+#1'],
      ...['-show_entries', 'frame=color_range', '-of', 'csv=p=0', file],
    ]);
    return (stdout.trim().split(/[,\n]/)[0] ?? '').trim();
  });
}

// --- pixels ---------------------------------------------------------------

/**
 * Straight RGBA of a picture's packed RGB and a luma plane of the same size
 * (D99.4): the colour bytes as they are, the luma byte as the alpha.
 */
export function mergeRgba(rgb: Uint8Array, luma: Uint8Array): Uint8Array {
  if (rgb.length !== luma.length * 3) throw new RangeError('The planes are not of one size.');
  const rgba = new Uint8Array(luma.length * 4);
  for (let at = 0, from = 0, to = 0; at < luma.length; at += 1, from += 3, to += 4) {
    rgba[to] = rgb[from] as number;
    rgba[to + 1] = rgb[from + 1] as number;
    rgba[to + 2] = rgb[from + 2] as number;
    rgba[to + 3] = luma[at] as number;
  }
  return rgba;
}

/**
 * A PNG of packed RGB (3 channels, colour type 2) or straight RGBA (4, colour
 * type 6), laid out as the Producer's `encodePng`: one IDAT of filter-0 rows.
 */
export function encodePng(
  width: number,
  height: number,
  channels: 3 | 4,
  data: Uint8Array,
): Uint8Array {
  const chunk = (type: string, body: Uint8Array): Buffer => {
    const head = Buffer.alloc(8);
    head.writeUInt32BE(body.length, 0);
    head.write(type, 4, 'latin1');
    const crc = Buffer.alloc(4);
    crc.writeUInt32BE(crc32(body, crc32(head.subarray(4))), 0);
    return Buffer.concat([head, body, crc]);
  };
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header.set([8, channels === 4 ? 6 : 2, 0, 0, 0], 8);
  const stride = width * channels;
  if (data.length !== stride * height) throw new RangeError('The pixels are not of the size.');
  const rows = Buffer.alloc((stride + 1) * height);
  for (let row = 0; row < height; row += 1) {
    rows.set(data.subarray(row * stride, (row + 1) * stride), row * (stride + 1) + 1);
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

/** What an encode did to a matte: the decoded luma against the luma that was encoded. */
export interface LumaLoss {
  readonly frames: number;
  readonly bytes: number;
  readonly differingBytes: number;
  readonly largestDifference: number;
  /** The pixels that were 0: how many came back 0, and the highest level any came back as. */
  readonly zero: { readonly pixels: number; readonly exact: number; readonly highest: number };
  /** The pixels that were 255: how many came back 255, and the lowest level any came back as. */
  readonly full: { readonly pixels: number; readonly exact: number; readonly lowest: number };
}

/**
 * How far from the matte's own shape an encode disturbs a flat 0: for the
 * pixels that were 0 in rows `0` to `rows`, the highest level any came back
 * as, by its distance in pixels (the larger of the two axes) from the nearest
 * pixel that was above 0; `far` holds every distance of `far` or more.
 */
export function zeroByDistance(
  source: readonly Uint8Array[],
  decoded: readonly Uint8Array[],
  size: { readonly width: number; readonly rows: number },
  far: number,
): number[] {
  const highest = new Array<number>(far).fill(0);
  source.forEach((before, frame) => {
    const after = decoded[frame] as Uint8Array;
    const { width, rows } = size;
    const above = (x: number, y: number): boolean =>
      x >= 0 && y >= 0 && x < width && y < rows && (before[y * width + x] as number) > 0;
    for (let y = 0; y < rows; y += 1) {
      for (let x = 0; x < width; x += 1) {
        const level = after[y * width + x] as number;
        if (before[y * width + x] !== 0 || level === 0) continue;
        let distance = far;
        for (let ring = 1; ring < far && distance === far; ring += 1) {
          for (let step = -ring; step <= ring && distance === far; step += 1) {
            if (
              above(x + step, y - ring) ||
              above(x + step, y + ring) ||
              above(x - ring, y + step) ||
              above(x + ring, y + step)
            ) {
              distance = ring;
            }
          }
        }
        highest[distance - 1] = Math.max(highest[distance - 1] as number, level);
      }
    }
  });
  return highest;
}

export function lumaLoss(source: readonly Uint8Array[], decoded: readonly Uint8Array[]): LumaLoss {
  if (source.length !== decoded.length) throw new RangeError('The frames are not of one number.');
  let bytes = 0;
  let differingBytes = 0;
  let largestDifference = 0;
  const zero = { pixels: 0, exact: 0, highest: 0 };
  const full = { pixels: 0, exact: 0, lowest: 255 };
  source.forEach((before, frame) => {
    const after = decoded[frame] as Uint8Array;
    if (before.length !== after.length) throw new RangeError('The frames are not of one size.');
    bytes += before.length;
    for (let at = 0; at < before.length; at += 1) {
      const was = before[at] as number;
      const is = after[at] as number;
      if (was !== is) {
        differingBytes += 1;
        largestDifference = Math.max(largestDifference, Math.abs(was - is));
      }
      if (was === 0) {
        zero.pixels += 1;
        if (is === 0) zero.exact += 1;
        zero.highest = Math.max(zero.highest, is);
      } else if (was === 255) {
        full.pixels += 1;
        if (is === 255) full.exact += 1;
        full.lowest = Math.min(full.lowest, is);
      }
    }
  });
  return { frames: source.length, bytes, differingBytes, largestDifference, zero, full };
}

// --- cost -----------------------------------------------------------------

/** A number of a file of `/proc/<pid>`, in kibibytes, or 0 where the process is gone. */
function procKb(pid: number | string, file: string, name: string): number {
  try {
    const line = readFileSync(`/proc/${String(pid)}/${file}`, 'utf8')
      .split('\n')
      .find((candidate) => candidate.startsWith(`${name}:`));
    return line === undefined ? 0 : Number(/\d+/.exec(line)?.[0] ?? 0);
  } catch {
    return 0;
  }
}

/** One decode by the pinned FFmpeg, timed: its frames are counted and let go, but for the last. */
export interface TimedDecode {
  readonly frames: number;
  readonly milliseconds: number;
  /** The most resident memory of the process, sampled every 5 ms. */
  readonly peakRssKb: number;
  readonly last: Uint8Array;
}

export function timedDecode(
  ffmpeg: string,
  args: readonly string[],
  frameBytes: number,
): Promise<TimedDecode> {
  return new Promise((resolve, reject) => {
    const started = process.hrtime.bigint();
    const child = spawn(ffmpeg, [...args], { stdio: ['ignore', 'pipe', 'inherit'] });
    let peakRssKb = 0;
    const sample = (): void => {
      if (child.pid !== undefined)
        peakRssKb = Math.max(peakRssKb, procKb(child.pid, 'status', 'VmHWM'));
    };
    const timer = setInterval(sample, 5);
    const last = new Uint8Array(frameBytes);
    let bytes = 0;
    child.stdout.on('data', (chunk: Buffer) => {
      // The bytes of the frame that is being read, each at its place.
      for (let from = 0; from < chunk.length;) {
        const at = bytes % frameBytes;
        const take = Math.min(chunk.length - from, frameBytes - at);
        last.set(chunk.subarray(from, from + take), at);
        from += take;
        bytes += take;
      }
      sample();
    });
    child.on('error', reject);
    child.on('close', (code) => {
      clearInterval(timer);
      if (code !== 0 || bytes === 0 || bytes % frameBytes !== 0) {
        reject(new Error(`The decode ended with ${String(code)} after ${String(bytes)} bytes.`));
        return;
      }
      resolve({
        frames: bytes / frameBytes,
        milliseconds: Number(process.hrtime.bigint() - started) / 1e6,
        peakRssKb,
        last,
      });
    });
  });
}

/**
 * The memory of every process of Chromium now, in kibibytes: the proportional
 * set size, which counts a page shared by several processes once.
 */
export function chromiumPssKb(): number {
  let total = 0;
  for (const entry of readdirSync('/proc')) {
    if (!/^\d+$/.test(entry)) continue;
    let command: string;
    try {
      command = readFileSync(`/proc/${entry}/cmdline`, 'utf8');
    } catch {
      continue;
    }
    if (/chrom|headless_shell/i.test(command.split('\0')[0] ?? '')) {
      total += procKb(entry, 'smaps_rollup', 'Pss');
    }
  }
  return total;
}

/** Runs `work` and samples the memory of Chromium every 50 ms meanwhile: the result and the peak. */
export async function withChromiumPeak<T>(work: () => Promise<T>): Promise<[T, number]> {
  let peak = chromiumPssKb();
  const timer = setInterval(() => {
    peak = Math.max(peak, chromiumPssKb());
  }, 50);
  try {
    return [await work(), peak];
  } finally {
    clearInterval(timer);
  }
}

// --- the probe in the conformance host -------------------------------------

/**
 * What the probe appends to the Player's own worker bundle, so that a worker
 * of the probe converts with the bundle's `shownRgba`, the conversion of
 * D51.4 and D81, and then does what PR-117 is to do: write the luma of the
 * alpha frame where the conversion wrote 255, and make the bitmap with the
 * premultiplication option asked for. It also makes a bitmap of given RGBA.
 * It replaces the bundle's `onmessage`; nothing of the package changes.
 */
const WORKER_TAIL = `
self.onmessage = async (event) => {
  const { id, ping, rgba, width, height, job, alpha, premultiplyAlpha } = event.data;
  if (ping === true) {
    self.postMessage({ id });
    return;
  }
  try {
    const started = performance.now();
    let image;
    let converted = started;
    if (job !== undefined) {
      const shown = shownRgba(job);
      converted = performance.now();
      if (alpha !== undefined) {
        for (let row = 0, to = 3; row < shown.height; row += 1) {
          const from = alpha.offset + row * alpha.stride;
          for (let x = 0; x < shown.width; x += 1, to += 4) shown.rgba[to] = alpha.data[from + x];
        }
      }
      image = new ImageData(shown.rgba, shown.width, shown.height);
    } else {
      image = new ImageData(new Uint8ClampedArray(rgba), width, height);
    }
    const merged = performance.now();
    const bitmap = await createImageBitmap(image, { premultiplyAlpha, colorSpaceConversion: 'none' });
    const made = performance.now();
    self.postMessage({ id, bitmap, ms: [converted - started, merged - converted, made - merged] }, [bitmap]);
  } catch (reason) {
    self.postMessage({ id, error: String(reason) });
  }
};
`;

/**
 * Installs `window.alphaProbe` in the host page of a conformance host: as many
 * workers as the Player's pool has (D87.2), bytes kept by name, and `show`,
 * which gives the video nodes of the render page frames of the probe's own.
 * An entry of `show` is `{ nodeId, png }`, the name of kept PNG bytes, or
 * `{ nodeId, rgba, premultiplyAlpha }`, the name of kept RGBA of which a worker
 * makes a bitmap; the bitmap crosses to the page as a copy, as the Player
 * posts it (D87.3). `show` answers `null`, or the failure of the page.
 */
export const PROBE_SCRIPT = `(async () => {
  const { PROTOCOL_VERSION, SEEK, RESULT } = await import('/pkg/player/protocol.js');
  const { poolSize } = await import('/pkg/player/pool.js');
  const bundle = await (await fetch('/pkg/player/worker/kadrion-convert-worker.js')).text();
  if (!bundle.includes('function shownRgba(')) throw new Error('The worker bundle has no shownRgba.');
  const encoded = new TextEncoder().encode(bundle + ${JSON.stringify(WORKER_TAIL)});
  let binary = '';
  for (let at = 0; at < encoded.length; at += 0x8000) {
    binary += String.fromCharCode(...encoded.subarray(at, at + 0x8000));
  }
  const url = 'data:text/javascript;base64,' + btoa(binary);
  const pending = new Map();
  let next = 1;
  const workers = Array.from({ length: poolSize(navigator.hardwareConcurrency) }, () => {
    const worker = new Worker(url, { type: 'module' });
    const member = { worker, jobs: 0 };
    worker.onmessage = ({ data }) => {
      const waiting = pending.get(data.id);
      if (waiting === undefined) return;
      pending.delete(data.id);
      member.jobs -= 1;
      if (data.error !== undefined) waiting.reject(new Error(data.error));
      else waiting.resolve(data);
    };
    worker.onerror = (event) => {
      for (const waiting of pending.values()) waiting.reject(new Error('A probe worker failed: ' + event.message));
      pending.clear();
    };
    return member;
  });
  const ask = (message, transfer = []) =>
    new Promise((resolve, reject) => {
      const id = next++;
      let chosen = workers[0];
      for (const member of workers) if (member.jobs < chosen.jobs) chosen = member;
      chosen.jobs += 1;
      pending.set(id, { resolve, reject });
      chosen.worker.postMessage({ id, ...message }, transfer);
    });
  await Promise.all(workers.map(() => ask({ ping: true })));
  const kept = new Map();
  let sent = 0;
  window.alphaProbe = {
    workers: workers.length,
    ask,
    kept,
    put(name, base64, width, height) {
      kept.set(name, { bytes: Uint8Array.from(atob(base64), (character) => character.charCodeAt(0)), width, height });
    },
    async show(timeUs, entries) {
      const videoFrames = [];
      for (const entry of entries) {
        const found = kept.get(entry.png ?? entry.rgba);
        if (found === undefined) throw new Error('Nothing is kept as ' + String(entry.png ?? entry.rgba) + '.');
        if (entry.png !== undefined) {
          videoFrames.push({ nodeId: entry.nodeId, mediaType: 'image/png', bytes: found.bytes.slice().buffer });
        } else {
          const { bitmap } = await ask({
            rgba: found.bytes.slice().buffer,
            width: found.width,
            height: found.height,
            premultiplyAlpha: entry.premultiplyAlpha,
          });
          videoFrames.push({ nodeId: entry.nodeId, bitmap });
        }
      }
      const frame = document.querySelector('iframe');
      // Far above the Player's own requests, so the Player lets the answer pass.
      const requestId = 2 ** 40 + sent++;
      const answered = new Promise((resolve) => {
        const listen = (event) => {
          const data = event.data;
          if (event.source !== frame.contentWindow || data === null || typeof data !== 'object') return;
          if (data.type !== RESULT || data.requestId !== requestId) return;
          window.removeEventListener('message', listen);
          resolve(data);
        };
        window.addEventListener('message', listen);
      });
      frame.contentWindow.postMessage({ type: SEEK, version: PROTOCOL_VERSION, requestId, timeUs, videoFrames }, '*');
      const result = await answered;
      for (const given of videoFrames) if (given.bitmap !== undefined) given.bitmap.close();
      return result.ok ? null : JSON.stringify(result.error);
    },
  };
})()`;

/** One frame the probe gives a video node: kept PNG bytes, or kept RGBA as a bitmap. */
export type ProbeEntry =
  | { readonly nodeId: string; readonly png: string }
  | { readonly nodeId: string; readonly rgba: string; readonly premultiplyAlpha: string };

/** The premultiplication options of `createImageBitmap` (D99.6). */
export const PREMULTIPLY_OPTIONS = ['none', 'premultiply', 'default'] as const;

// --- the cost of a second stream in the Player ------------------------------

/**
 * Reads the kept videos `cost-picture` and `cost-alpha` with the Player's own
 * modules, starts the Player's pool, and lays a canvas of the picture's size
 * over the host page, on which the frames of a run are shown.
 */
export function costSetupScript(args: {
  readonly picture: string;
  readonly alpha: string;
}): string {
  return `(async () => {
    const args = ${JSON.stringify(args)};
    const player = await import('/pkg/player/video.js');
    const { VideoStream } = await import('/pkg/player/stream.js');
    const { createConversionPool } = await import('/pkg/player/pool.js');
    const read = async (name, id, contentHash) => {
      const { bytes } = window.alphaProbe.kept.get(name);
      const verified = await player.verifyVideo(
        { id, type: 'video', contentHash },
        () => ({ bytes, mediaType: 'video/mp4' }),
        Blob,
      );
      return player.readVideo(verified);
    };
    const picture = await read('cost-picture', 'asset-video', args.picture);
    const alpha = await read('cost-alpha', 'asset-video-alpha', args.alpha);
    const pool = createConversionPool(window);
    if (pool === null || !(await pool.start())) throw new Error('No worker of the pool started.');
    const canvas = document.createElement('canvas');
    canvas.width = picture.track.width;
    canvas.height = picture.track.height;
    canvas.style.cssText = 'position:fixed;left:0;top:0';
    document.body.append(canvas);
    window.alphaCost = { player, VideoStream, picture, alpha, pool, canvas, context: canvas.getContext('bitmaprenderer') };
    return {
      width: picture.track.width,
      height: picture.track.height,
      frames: picture.track.samples.length,
      alphaFrames: alpha.track.samples.length,
      alphaFullRange: alpha.track.colour.fullRange,
      cores: navigator.hardwareConcurrency,
      poolWorkers: pool.size,
      probeWorkers: window.alphaProbe.workers,
    };
  })()`;
}

/** One run of `costRunScript`. */
export interface CostRun {
  /**
   * `decode`: frames are decoded and their planes copied, nothing more.
   * `pool`: the picture alone, converted by the Player's own pool (D87.2).
   * `probe`: converted by the probe's workers, with the alpha's luma if `alpha`.
   */
  readonly mode: 'decode' | 'pool' | 'probe';
  /** Whether a second stream reads the alpha asset, frame for frame. */
  readonly alpha: boolean;
  readonly premultiplyAlpha?: string;
}

/** What a run measured. */
export interface CostResult {
  readonly frames: number;
  readonly milliseconds: number;
  readonly framesPerSecond: number;
  /** In a worker of the probe, a frame on average: the conversion, the alpha written, the bitmap made. */
  readonly workerMs?: readonly [number, number, number];
}

/**
 * Plays every frame of the picture once, as fast as it comes, as the Player
 * plays (D87.1): a stream that converts up to six frames ahead, and with
 * `alpha` a second stream over the alpha asset, asked for the same indices,
 * whose planes go to the worker with the picture's in one job. Each frame is
 * copied and shown on the canvas of `costSetupScript`.
 */
export function costRunScript(args: CostRun): string {
  return `(async () => {
    const args = ${JSON.stringify(args)};
    const { player, VideoStream, picture, alpha, pool, context } = window.alphaCost;
    const codecs = player.codecsOf(window);
    const frames = picture.track.samples.length;
    const upcoming = (index) => [1, 2, 3, 4, 5, 6].map((ahead) => index + ahead).filter((at) => at < frames);
    // The planes of the alpha's frames, by index, for the job of the picture's frame.
    const waiting = new Map();
    const planesOf = (index) => {
      let entry = waiting.get(index);
      if (entry === undefined) {
        let resolve;
        const promise = new Promise((given) => { resolve = given; });
        entry = { promise, resolve };
        waiting.set(index, entry);
      }
      return entry;
    };
    const second = args.alpha
      ? new VideoStream({
          codecs,
          video: alpha,
          upcoming,
          convert: async (planes, index) => {
            planesOf(index).resolve(planes);
            return index;
          },
          release: () => undefined,
        })
      : null;
    const workerMs = [0, 0, 0];
    let jobs = 0;
    const convert = async (planes, index) => {
      const luma = second === null ? undefined : await planesOf(index).promise;
      waiting.delete(index);
      if (args.mode === 'decode') return null;
      const job = player.jobOf(picture, planes);
      if (args.mode === 'pool') return pool.convert(job);
      const answer = await window.alphaProbe.ask(
        {
          job,
          alpha: luma === undefined ? undefined : { data: luma.data, offset: luma.layout[0].offset, stride: luma.layout[0].stride },
          premultiplyAlpha: args.premultiplyAlpha,
        },
        [job.data.buffer, ...(luma === undefined ? [] : [luma.data.buffer])],
      );
      answer.ms.forEach((value, at) => { workerMs[at] += value; });
      jobs += 1;
      return answer.bitmap;
    };
    const first = new VideoStream({
      codecs,
      video: picture,
      upcoming,
      convert,
      release: (bitmap) => { if (bitmap !== null) bitmap.close(); },
    });
    const started = performance.now();
    for (let index = 0; index < frames; index += 1) {
      if (second !== null) second.frame(index).catch(() => undefined);
      const bitmap = await first.frame(index);
      if (bitmap !== null) {
        // The Player posts a copy of the bitmap to the page (D87.3); the page shows it.
        const copy = await createImageBitmap(bitmap, { premultiplyAlpha: args.premultiplyAlpha ?? 'none', colorSpaceConversion: 'none' });
        context.transferFromImageBitmap(copy);
      }
    }
    const milliseconds = performance.now() - started;
    first.close();
    if (second !== null) second.close();
    return {
      frames,
      milliseconds,
      framesPerSecond: (frames * 1000) / milliseconds,
      ...(jobs > 0 ? { workerMs: workerMs.map((value) => value / jobs) } : {}),
    };
  })()`;
}

/**
 * Gives the video node `nodeId` the kept frame `count` times and returns the
 * milliseconds of one, from the message to the page's answer, on average.
 */
export function showTimingScript(timeUs: number, entry: ProbeEntry, count: number): string {
  return `(async () => {
    const started = performance.now();
    for (let at = 0; at < ${String(count)}; at += 1) {
      const failure = await window.alphaProbe.show(${String(timeUs)}, [${JSON.stringify(entry)}]);
      if (failure !== null) throw new Error(failure);
    }
    return (performance.now() - started) / ${String(count)};
  })()`;
}
