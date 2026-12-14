/**
 * The PNG the capture writes, read in Node (D103.5): 8-bit RGB or RGBA without
 * interlacing, the only form `Page.captureScreenshot` gives (D28.5). Any other
 * file is refused with `page-error`. The pixel statistics of the regions of
 * `inspectLayout` are computed here, outside the page, on the values as
 * captured.
 */
import { inflateSync } from 'node:zlib';

import { ProducerError } from './errors.js';

const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

/** A decoded picture: its rows without their filter bytes, 3 or 4 bytes a pixel. */
export interface DecodedPng {
  readonly width: number;
  readonly height: number;
  /** 3 for RGB, 4 for RGBA. */
  readonly channels: 3 | 4;
  readonly pixels: Uint8Array;
}

/** The chunks of a PNG that matter here, or `page-error` naming `what` and why. */
function chunksOf(
  png: Uint8Array,
  refuse: (why: string) => never,
): { width: number; height: number; channels: 3 | 4; data: Buffer } {
  if (png.length < 8 || PNG_SIGNATURE.some((byte, index) => png[index] !== byte)) {
    refuse('no PNG signature');
  }
  const view = new DataView(png.buffer, png.byteOffset, png.byteLength);
  const data: Uint8Array[] = [];
  let header: {
    width: number;
    height: number;
    depth: number;
    colour: number;
    interlace: number;
  } | null = null;
  for (let offset = 8; offset + 8 <= png.length;) {
    const length = view.getUint32(offset);
    const type = String.fromCharCode(...png.subarray(offset + 4, offset + 8));
    const body = png.subarray(offset + 8, offset + 8 + length);
    if (body.length !== length) refuse('a chunk ends early');
    if (type === 'IHDR') {
      const head = new DataView(body.buffer, body.byteOffset, body.byteLength);
      header = {
        width: body.length >= 8 ? head.getUint32(0) : 0,
        height: body.length >= 8 ? head.getUint32(4) : 0,
        depth: body[8] ?? 0,
        colour: body[9] ?? 0,
        interlace: body[12] ?? 0,
      };
    } else if (type === 'IDAT') {
      data.push(body);
    } else if (type === 'IEND') {
      break;
    }
    offset += 12 + length;
  }
  if (header === null) return refuse('no IHDR');
  if (
    header.depth !== 8 ||
    (header.colour !== 2 && header.colour !== 6) ||
    header.interlace !== 0
  ) {
    refuse(`depth ${String(header.depth)}, colour type ${String(header.colour)}`);
  }
  let inflated: Buffer;
  try {
    inflated = inflateSync(Buffer.concat(data));
  } catch {
    return refuse('its data does not inflate');
  }
  return {
    width: header.width,
    height: header.height,
    channels: header.colour === 6 ? 4 : 3,
    data: inflated,
  };
}

function paeth(left: number, up: number, upLeft: number): number {
  const estimate = left + up - upLeft;
  const toLeft = Math.abs(estimate - left);
  const toUp = Math.abs(estimate - up);
  const toUpLeft = Math.abs(estimate - upLeft);
  if (toLeft <= toUp && toLeft <= toUpLeft) return left;
  return toUp <= toUpLeft ? up : upLeft;
}

/**
 * Every pixel of a captured PNG, its five row filters undone. `what` names
 * the picture in the message of `page-error`.
 */
export function decodePng(png: Uint8Array, what = 'The capture'): DecodedPng {
  const refuse = (why: string): never => {
    throw new ProducerError('page-error', `${what} is not a PNG it can read: ${why}.`);
  };
  const { width, height, channels, data } = chunksOf(png, refuse);
  const stride = width * channels;
  if (width === 0 || height === 0 || data.length < (stride + 1) * height) {
    refuse('its rows are shorter than its size');
  }
  const pixels = new Uint8Array(stride * height);
  for (let row = 0; row < height; row += 1) {
    const filter = data[row * (stride + 1)] ?? 0;
    const source = row * (stride + 1) + 1;
    const target = row * stride;
    for (let at = 0; at < stride; at += 1) {
      const raw = data[source + at] ?? 0;
      const left = at >= channels ? (pixels[target + at - channels] ?? 0) : 0;
      const up = row > 0 ? (pixels[target - stride + at] ?? 0) : 0;
      const upLeft = row > 0 && at >= channels ? (pixels[target - stride + at - channels] ?? 0) : 0;
      let value: number;
      if (filter === 0) value = raw;
      else if (filter === 1) value = raw + left;
      else if (filter === 2) value = raw + up;
      else if (filter === 3) value = raw + Math.floor((left + up) / 2);
      else if (filter === 4) value = raw + paeth(left, up, upLeft);
      else return refuse(`row ${String(row)} has filter ${String(filter)}`);
      pixels[target + at] = value & 0xff;
    }
  }
  return { width, height, channels, pixels };
}

/**
 * The colour of the first pixel of a PNG of 8-bit RGB or RGBA without
 * interlacing (D86.2). For the first pixel of the first row every filter of
 * PNG predicts 0, so its bytes after the filter byte are its colour. Any other
 * PNG is refused with `page-error`.
 */
export function firstPixel(png: Uint8Array): readonly [number, number, number] {
  const refuse = (why: string): never => {
    throw new ProducerError(
      'page-error',
      `The capture of the mark is not a PNG it can read: ${why}.`,
    );
  };
  const { data } = chunksOf(png, refuse);
  if (data.length < 4) refuse('no pixel');
  return [data[1] ?? 0, data[2] ?? 0, data[3] ?? 0];
}

/** A rectangle of whole frame pixels. */
export interface PixelRect {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

/** The pixel statistics of one region (D103.5). */
export interface RegionStatistics {
  readonly rect: PixelRect;
  /** Luma `0.2126 R + 0.7152 G + 0.0722 B` of the 8-bit values, by nearest rank. */
  readonly lumaP10: number;
  readonly lumaP50: number;
  readonly lumaP90: number;
  /** The mean of each channel. */
  readonly meanRgb: readonly [number, number, number];
}

/** `value` to 0.01, half away from zero, `-0` as `0` (D103.1). */
function hundredths(value: number): number {
  const magnitude = Number(Math.abs(value).toFixed(2));
  const signed = value < 0 ? -magnitude : magnitude;
  return signed === 0 ? 0 : signed;
}

/** The value at percentile `p` of sorted `values` by nearest rank: rank ⌈p/100 × n⌉. */
function nearestRank(sorted: Float64Array, p: number): number {
  const rank = Math.max(1, Math.ceil((p / 100) * sorted.length));
  return sorted[rank - 1] ?? 0;
}

/**
 * The statistics of `rect` of `image` (D103.5). The rectangle lies inside the
 * picture, which the request checked; its alpha, if any, is not read.
 */
export function regionStatistics(image: DecodedPng, rect: PixelRect): RegionStatistics {
  const { channels, pixels, width } = image;
  const lumas = new Float64Array(rect.width * rect.height);
  let red = 0;
  let green = 0;
  let blue = 0;
  let index = 0;
  for (let y = rect.y; y < rect.y + rect.height; y += 1) {
    for (let x = rect.x; x < rect.x + rect.width; x += 1) {
      const at = (y * width + x) * channels;
      const r = pixels[at] ?? 0;
      const g = pixels[at + 1] ?? 0;
      const b = pixels[at + 2] ?? 0;
      red += r;
      green += g;
      blue += b;
      lumas[index] = 0.2126 * r + 0.7152 * g + 0.0722 * b;
      index += 1;
    }
  }
  lumas.sort();
  const count = lumas.length;
  return {
    rect: { x: rect.x, y: rect.y, width: rect.width, height: rect.height },
    lumaP10: hundredths(nearestRank(lumas, 10)),
    lumaP50: hundredths(nearestRank(lumas, 50)),
    lumaP90: hundredths(nearestRank(lumas, 90)),
    meanRgb: [hundredths(red / count), hundredths(green / count), hundredths(blue / count)],
  };
}
