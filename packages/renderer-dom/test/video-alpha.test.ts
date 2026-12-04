/**
 * The alpha of a video node from a second video asset (D99) on facts and
 * planes built here: the check of a pair, one case for each reason of D99.3
 * and all at once; the merge of a picture and a luma plane into straight RGBA
 * (D99.4); and the turn of a luma plane, which moves every byte where
 * `orientRgb` moves the pixel (D81). That the Producer and the Player give
 * the same bytes with them is checked in the pinned environment
 * (tests/pinned/alpha.pinned.test.ts).
 */
import { describe, expect, it } from 'vitest';

import {
  mergeVideoAlpha,
  orientedSize,
  orientLuma,
  orientRgb,
  UPRIGHT,
  VIDEO_ALPHA_REASONS,
  videoAlphaReasons,
  type VideoAlphaFacts,
  type VideoOrientation,
  type VideoPairFacts,
} from '../src/index.js';

/** A picture of 320x180, 75 frames of 512 ticks of 1/12800 s: 25 frames per second. */
const PICTURE: VideoPairFacts = Object.freeze({
  width: 320,
  height: 180,
  orientation: UPRIGHT,
  timeBase: Object.freeze({ num: 1, den: 12_800 }),
  timestamps: Object.freeze(Array.from({ length: 75 }, (_, at) => at * 512)),
  lastDuration: 512,
});

/** An alpha asset that fits `PICTURE`, changed by `over`. */
function alpha(over: Partial<VideoAlphaFacts> = {}): VideoAlphaFacts {
  return { ...PICTURE, fullRange: true, ...over };
}

const QUARTER: VideoOrientation = { rotation: 90, flipped: false };

describe('the check of a pair (D99.3)', () => {
  it('lists the six reasons in the order a refusal names them', () => {
    expect(VIDEO_ALPHA_REASONS).toEqual([
      'frames',
      'time-base',
      'timestamps',
      'last-duration',
      'size',
      'range',
    ]);
    expect(Object.isFrozen(VIDEO_ALPHA_REASONS)).toBe(true);
  });

  it('finds no reason for an alpha asset with the facts of the picture and full range', () => {
    expect(videoAlphaReasons(PICTURE, alpha())).toEqual([]);
  });

  it('judges the same asset as picture and as alpha like any pair', () => {
    expect(videoAlphaReasons(PICTURE, { ...PICTURE, fullRange: true })).toEqual([]);
    expect(videoAlphaReasons(PICTURE, { ...PICTURE, fullRange: false })).toEqual(['range']);
  });

  it.each([
    ['frames', 'one frame fewer', alpha({ timestamps: PICTURE.timestamps.slice(0, -1) })],
    ['frames', 'one frame more', alpha({ timestamps: [...PICTURE.timestamps, 75 * 512] })],
    [
      'time-base',
      'the same times in another time base',
      alpha({
        timeBase: { num: 1, den: 25 },
        timestamps: PICTURE.timestamps.map((_, at) => at),
        lastDuration: 1,
      }),
    ],
    [
      'timestamps',
      'one frame presented a tick later',
      alpha({ timestamps: PICTURE.timestamps.map((ticks, at) => (at === 40 ? ticks + 1 : ticks)) }),
    ],
    [
      'timestamps',
      'every frame presented one frame later',
      alpha({ timestamps: PICTURE.timestamps.map((ticks) => ticks + 512) }),
    ],
    ['last-duration', 'a last frame twice as long', alpha({ lastDuration: 1024 })],
    ['size', 'a smaller alpha', alpha({ width: 160, height: 90 })],
    ['size', 'an alpha turned by a quarter', alpha({ orientation: QUARTER })],
    ['range', 'an alpha that does not state full range', alpha({ fullRange: false })],
  ] as const)('finds %s alone for %s', (reason, _, given) => {
    expect(videoAlphaReasons(PICTURE, given)).toEqual([reason]);
  });

  it('finds every reason at once, in order', () => {
    expect(
      videoAlphaReasons(
        PICTURE,
        alpha({
          width: 160,
          height: 90,
          timeBase: { num: 1, den: 1000 },
          timestamps: [0, 41, 83],
          lastDuration: 42,
          fullRange: false,
        }),
      ),
    ).toEqual(['frames', 'time-base', 'timestamps', 'last-duration', 'size', 'range']);
  });

  it('compares the shown sizes, each after the turn of its own container (D81)', () => {
    // A picture coded 180x320 and turned by a quarter is shown 320x180.
    const turned = alpha({ width: 180, height: 320, orientation: QUARTER });
    expect(videoAlphaReasons(PICTURE, turned)).toEqual([]);
    // The coded size of the picture with a quarter turn is shown 180x320: another size.
    expect(
      videoAlphaReasons(PICTURE, alpha({ orientation: { rotation: 270, flipped: true } })),
    ).toEqual(['size']);
    // A half turn and a mirror keep the size.
    expect(
      videoAlphaReasons(PICTURE, alpha({ orientation: { rotation: 180, flipped: true } })),
    ).toEqual([]);
  });

  it('compares times exactly, beyond the integers a double holds', () => {
    const far = 2 ** 52;
    const picture: VideoPairFacts = { ...PICTURE, timestamps: [0, far], lastDuration: 1 };
    // The same times in a time base three times finer: only the time base differs.
    expect(
      videoAlphaReasons(picture, {
        ...picture,
        timeBase: { num: 1, den: 38_400 },
        timestamps: [0, far * 3],
        lastDuration: 3,
        fullRange: true,
      }),
    ).toEqual(['time-base']);
    expect(
      videoAlphaReasons(picture, {
        ...picture,
        timeBase: { num: 1, den: 38_400 },
        timestamps: [0, far * 3 + 4],
        lastDuration: 3,
        fullRange: true,
      }),
    ).toEqual(['time-base', 'timestamps']);
  });

  it('changes neither of its inputs', () => {
    const given = alpha({ fullRange: false });
    const text = JSON.stringify([PICTURE, given]);
    videoAlphaReasons(PICTURE, given);
    expect(JSON.stringify([PICTURE, given])).toBe(text);
  });
});

describe('the merge of a picture and its alpha (D99.4)', () => {
  it('writes R, G, B, A per pixel: the colour as it is and the luma as the alpha', () => {
    const rgb = new Uint8Array([10, 20, 30, 40, 50, 60, 70, 80, 90]);
    const luma = new Uint8Array([0, 128, 255]);
    expect([...mergeVideoAlpha(rgb, luma)]).toEqual([
      ...[10, 20, 30, 0],
      ...[40, 50, 60, 128],
      ...[70, 80, 90, 255],
    ]);
  });

  it('is straight alpha: no colour is multiplied, and none is cleared where the alpha is 0', () => {
    const rgb = new Uint8Array(256 * 3).fill(255);
    const luma = Uint8Array.from({ length: 256 }, (_, level) => level);
    const rgba = mergeVideoAlpha(rgb, luma);
    for (let level = 0; level < 256; level += 1) {
      expect([...rgba.subarray(level * 4, level * 4 + 4)]).toEqual([255, 255, 255, level]);
    }
  });

  it('returns a new array and leaves both planes as they were', () => {
    const rgb = new Uint8Array([1, 2, 3]);
    const luma = new Uint8Array([4]);
    const rgba = mergeVideoAlpha(rgb, luma);
    expect(rgba).not.toBe(rgb);
    expect(rgba.buffer).not.toBe(rgb.buffer);
    expect([...rgb, ...luma]).toEqual([1, 2, 3, 4]);
  });

  it.each([
    ['a luma plane of another size', new Uint8Array(9), new Uint8Array(2)],
    ['RGB that is no whole number of pixels', new Uint8Array(8), new Uint8Array(3)],
    ['a picture without a luma plane', new Uint8Array(3), new Uint8Array(0)],
  ])('refuses %s', (_, rgb, luma) => {
    expect(() => mergeVideoAlpha(rgb, luma)).toThrow(RangeError);
  });
});

describe('the turn of a luma plane (D81, D99.4)', () => {
  const ORIENTATIONS: readonly VideoOrientation[] = [0, 90, 180, 270].flatMap((rotation) =>
    [false, true].map((flipped) => ({ rotation, flipped }) as VideoOrientation),
  );

  it('keeps the plane as it is when upright', () => {
    const luma = new Uint8Array([1, 2, 3, 4, 5, 6]);
    expect(orientLuma(luma, 3, 2, UPRIGHT)).toBe(luma);
  });

  it('turns a plane a quarter turn clockwise', () => {
    // 1 2 3       4 1
    // 4 5 6  →    5 2
    //             6 3
    expect([...orientLuma(new Uint8Array([1, 2, 3, 4, 5, 6]), 3, 2, QUARTER)]).toEqual([
      4, 1, 5, 2, 6, 3,
    ]);
  });

  it.each(ORIENTATIONS)(
    'moves every byte where orientRgb moves the pixel, for a turn of $rotation and a mirror $flipped',
    (orientation) => {
      const width = 5;
      const height = 3;
      const luma = Uint8Array.from({ length: width * height }, (_, at) => at + 1);
      // The same picture as RGB whose three channels are the luma byte.
      const rgb = Uint8Array.from(
        { length: width * height * 3 },
        (_, at) => Math.floor(at / 3) + 1,
      );
      const turned = orientLuma(luma, width, height, orientation);
      const turnedRgb = orientRgb(rgb, width, height, orientation);
      const size = orientedSize(width, height, orientation);
      expect(turned).toHaveLength(size.width * size.height);
      expect([...turned]).toEqual([...turnedRgb].filter((_, at) => at % 3 === 0));
      // A turn moves whole bytes: the plane holds what it held.
      expect([...turned].sort((a, b) => a - b)).toEqual([...luma]);
    },
  );

  it('refuses bytes that are not a plane of the size given', () => {
    expect(() => orientLuma(new Uint8Array(5), 2, 2, QUARTER)).toThrow(RangeError);
    // The bytes of a picture of RGB are no plane of one byte a pixel.
    expect(() => orientLuma(new Uint8Array(12), 2, 2, QUARTER)).toThrow(RangeError);
  });
});
