/**
 * The PNG of a capture read in Node (D103.5): every row filter of PNG undone,
 * RGB and RGBA, a refusal of any other file, and the pixel statistics of a
 * region: luma percentiles by nearest rank, the mean of each channel, rounded
 * to 0.01, the alpha not read.
 */
import { deflateSync } from 'node:zlib';

import { describe, expect, it } from 'vitest';

import { decodePng, regionStatistics, type DecodedPng } from '../src/png.js';

function chunk(type: string, body: Uint8Array): Buffer {
  const head = Buffer.alloc(8);
  head.writeUInt32BE(body.length, 0);
  head.write(type, 4, 'latin1');
  return Buffer.concat([head, Buffer.from(body), Buffer.alloc(4)]);
}

function paeth(a: number, b: number, c: number): number {
  const p = a + b - c;
  const pa = Math.abs(p - a);
  const pb = Math.abs(p - b);
  const pc = Math.abs(p - c);
  if (pa <= pb && pa <= pc) return a;
  return pb <= pc ? b : c;
}

/** A PNG of `rows` (bytes of each row), each row filtered with `filters[row]`. */
function encode(
  width: number,
  rows: readonly (readonly number[])[],
  { colour = 2, filters = [] as readonly number[], depth = 8, interlace = 0 } = {},
): Uint8Array {
  const channels = colour === 6 ? 4 : 3;
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(rows.length, 4);
  header[8] = depth;
  header[9] = colour;
  header[12] = interlace;
  const body: number[] = [];
  rows.forEach((row, y) => {
    const filter = filters[y] ?? 0;
    body.push(filter);
    row.forEach((value, x) => {
      const left = x >= channels ? (row[x - channels] ?? 0) : 0;
      const up = y > 0 ? (rows[y - 1]?.[x] ?? 0) : 0;
      const upLeft = y > 0 && x >= channels ? (rows[y - 1]?.[x - channels] ?? 0) : 0;
      const predicted =
        [0, left, up, Math.floor((left + up) / 2), paeth(left, up, upLeft)][filter] ?? 0;
      body.push((value - predicted + 256) & 0xff);
    });
  });
  return new Uint8Array(
    Buffer.concat([
      Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
      chunk('IHDR', header),
      chunk('IDAT', deflateSync(Buffer.from(body))),
      chunk('IEND', new Uint8Array()),
    ]),
  );
}

const ROWS = [
  [10, 20, 30, 200, 100, 50, 7, 8, 9],
  [255, 0, 128, 1, 2, 3, 90, 180, 45],
  [60, 61, 62, 250, 251, 252, 0, 0, 0],
];

describe('decodePng (D103.5)', () => {
  it.each([0, 1, 2, 3, 4])('undoes filter %i on every row', (filter) => {
    const image = decodePng(encode(3, ROWS, { filters: [filter, filter, filter] }));
    expect(image).toMatchObject({ width: 3, height: 3, channels: 3 });
    expect([...image.pixels]).toEqual(ROWS.flat());
  });

  it('reads rows of mixed filters and RGBA', () => {
    const rows = [
      [1, 2, 3, 255, 4, 5, 6, 128],
      [7, 8, 9, 0, 250, 251, 252, 255],
    ];
    const image = decodePng(encode(2, rows, { colour: 6, filters: [4, 3] }));
    expect(image.channels).toBe(4);
    expect([...image.pixels]).toEqual(rows.flat());
  });

  it.each([
    ['another depth', { depth: 16 }],
    ['a palette', { colour: 3 }],
    ['interlacing', { interlace: 1 }],
  ])('refuses %s with page-error', (_, options) => {
    expect(() => decodePng(encode(3, ROWS, options))).toThrow(
      expect.objectContaining({ code: 'page-error' }),
    );
  });

  it('refuses a file that is no PNG, and an unknown filter', () => {
    expect(() => decodePng(new Uint8Array([1, 2, 3]))).toThrow(
      expect.objectContaining({ code: 'page-error' }),
    );
    expect(() => decodePng(encode(3, ROWS, { filters: [5] }))).toThrow(/filter 5/);
  });
});

/** A picture of `width` × `height` whose pixel at index i is `colour(i)`. */
function picture(
  width: number,
  height: number,
  colour: (index: number) => readonly number[],
  channels: 3 | 4 = 3,
): DecodedPng {
  const pixels = new Uint8Array(width * height * channels);
  for (let index = 0; index < width * height; index += 1) {
    pixels.set(colour(index).slice(0, channels), index * channels);
  }
  return { width, height, channels, pixels };
}

describe('regionStatistics (D103.5)', () => {
  it('gives luma percentiles by nearest rank and the mean of each channel', () => {
    // Ten greys 0, 10, …, 90 in a row: luma equals the grey.
    const image = picture(10, 1, (index) => [index * 10, index * 10, index * 10]);
    expect(regionStatistics(image, { x: 0, y: 0, width: 10, height: 1 })).toEqual({
      rect: { x: 0, y: 0, width: 10, height: 1 },
      lumaP10: 0,
      lumaP50: 40,
      lumaP90: 80,
      meanRgb: [45, 45, 45],
    });
  });

  it('weighs the channels 0.2126, 0.7152, 0.0722 and rounds to 0.01', () => {
    const image = picture(
      3,
      1,
      (index) =>
        [
          [255, 0, 0],
          [0, 255, 0],
          [0, 0, 255],
        ][index] ?? [],
    );
    const stats = regionStatistics(image, { x: 0, y: 0, width: 3, height: 1 });
    expect([stats.lumaP10, stats.lumaP50, stats.lumaP90]).toEqual([18.41, 54.21, 182.38]);
    expect(stats.meanRgb).toEqual([85, 85, 85]);
  });

  it('reads only the rectangle, and no alpha', () => {
    const image = picture(
      4,
      4,
      (index) => (index % 4 >= 2 && index >= 8 ? [200, 100, 0, 0] : [0, 0, 0, 255]),
      4,
    );
    const stats = regionStatistics(image, { x: 2, y: 2, width: 2, height: 2 });
    expect(stats.meanRgb).toEqual([200, 100, 0]);
    expect(stats.lumaP50).toBe(114.04);
  });
});
