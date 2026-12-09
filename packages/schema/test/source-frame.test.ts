/**
 * The source time and the source frame of a video (D49.5, D50.3, D82.1). The
 * expectations are derived by hand from the rule, never from the code.
 */
import { VIDEO_FIXTURE } from '@kadrion/test-fixtures';
import { describe, expect, it } from 'vitest';

import {
  clipFrameIndex,
  frameCount,
  frameToTimeUs,
  sampledSourceRange,
  sourceDurationUs,
  sourceFrameIndex,
  sourceRangeFits,
  sourceTimeUs,
} from '../src/index.js';

/** 25 frames per second in ticks of 1/12800 s, as the fixture video has them. */
const TICKS = Array.from({ length: 75 }, (_, index) => index * 512);
const TIME_BASE = { num: 1, den: 12_800 };

/** The time map of speed 1 forwards, which every clip of schema 0.23 and earlier had. */
const FORWARD = { sourceStartRemainder: 0, speed: { num: 1, den: 1 }, reverse: false } as const;

describe('the source time of a video node (D49.5)', () => {
  const node = { startUs: 500_000, durationUs: 1_000_000, sourceStartUs: 1_000_000, ...FORWARD };

  it('is sourceStartUs at startUs and grows with scene time at speed 1', () => {
    expect(sourceTimeUs(node, 500_000)).toBe(1_000_000);
    expect(sourceTimeUs(node, 500_001)).toBe(1_000_001);
    expect(sourceTimeUs(node, 1_499_999)).toBe(1_999_999);
  });

  it('is undefined outside the lifetime, whose end is exclusive', () => {
    expect(() => sourceTimeUs(node, 499_999)).toThrow(RangeError);
    expect(() => sourceTimeUs(node, 1_500_000)).toThrow(RangeError);
  });

  it('refuses a sum that leaves the safe integers instead of rounding it', () => {
    const far = {
      startUs: 0,
      durationUs: 10,
      sourceStartUs: Number.MAX_SAFE_INTEGER - 5,
      ...FORWARD,
    };
    expect(sourceTimeUs(far, 5)).toBe(Number.MAX_SAFE_INTEGER);
    expect(() => sourceTimeUs(far, 6)).toThrow(RangeError);
  });
});

describe('the source time of a mapped video node (D82.1)', () => {
  const at = (map: {
    readonly sourceStartRemainder?: number;
    readonly speed?: { readonly num: number; readonly den: number };
    readonly reverse?: boolean;
  }) => ({
    startUs: 500_000,
    durationUs: 1_000_000,
    sourceStartUs: 1_000_000,
    ...FORWARD,
    ...map,
  });

  it('adds its remainder before it divides', () => {
    // F(e) = 1 000 000 + ⌊(1 + e) / 2⌋; without the remainder, e = 1 would show 1 000 000.
    const half = at({ sourceStartRemainder: 1, speed: { num: 1, den: 2 } });
    expect(sourceTimeUs(half, 500_000)).toBe(1_000_000);
    expect(sourceTimeUs(half, 500_001)).toBe(1_000_001);
    expect(sourceTimeUs(half, 500_002)).toBe(1_000_001);
    expect(sourceTimeUs(half, 500_003)).toBe(1_000_002);
    expect(sourceTimeUs(half, 1_499_999)).toBe(1_500_000);
  });

  it('shows F(durationUs − 1 − e) reversed', () => {
    const reversed = at({ reverse: true });
    expect(sourceTimeUs(reversed, 500_000)).toBe(1_999_999);
    expect(sourceTimeUs(reversed, 1_499_999)).toBe(1_000_000);
    const quadruple = at({ speed: { num: 4, den: 1 }, reverse: true });
    expect(sourceTimeUs(quadruple, 500_000)).toBe(4_999_996);
    expect(sourceTimeUs(quadruple, 1_499_999)).toBe(1_000_000);
  });

  it('holds one source time frozen', () => {
    const frozen = at({ speed: { num: 0, den: 1 } });
    expect(sourceTimeUs(frozen, 500_000)).toBe(1_000_000);
    expect(sourceTimeUs(frozen, 1_499_999)).toBe(1_000_000);
  });

  it('samples the range its map shows, cut to the scene', () => {
    expect(sampledSourceRange(at({ speed: { num: 1, den: 2 } }), 2_000_000)).toEqual({
      startUs: 1_000_000,
      durationUs: 500_000,
    });
    // Scene times 500 000 … 999 999 show F(999 999) down to F(500 000).
    expect(sampledSourceRange(at({ reverse: true }), 1_000_000)).toEqual({
      startUs: 1_500_000,
      durationUs: 500_000,
    });
    expect(sampledSourceRange(at({ speed: { num: 0, den: 1 } }), 2_000_000)).toEqual({
      startUs: 1_000_000,
      durationUs: 1,
    });
  });
});

describe('the frame shown at a source time (D49.5)', () => {
  it('is the last frame whose presentation time is at or before it', () => {
    // Frame i starts at i × 40 000 µs.
    expect(sourceFrameIndex(TICKS, TIME_BASE, 0)).toBe(0);
    expect(sourceFrameIndex(TICKS, TIME_BASE, 39_999)).toBe(0);
    expect(sourceFrameIndex(TICKS, TIME_BASE, 40_000)).toBe(1);
    expect(sourceFrameIndex(TICKS, TIME_BASE, 1_966_666)).toBe(49);
    expect(sourceFrameIndex(TICKS, TIME_BASE, 2_999_999)).toBe(74);
    expect(sourceFrameIndex(TICKS, TIME_BASE, 10_000_000)).toBe(74);
  });

  it('counts from the first frame, whatever its timestamp', () => {
    const shifted = TICKS.map((tick) => tick + 1_001);
    expect(sourceFrameIndex(shifted, TIME_BASE, 0)).toBe(0);
    expect(sourceFrameIndex(shifted, TIME_BASE, 40_000)).toBe(1);
  });

  it('needs nothing else for a variable frame rate', () => {
    // Frames at 0, 1 ms, 100 ms and 101 ms in a millisecond time base.
    const variable = [0, 1, 100, 101];
    const base = { num: 1, den: 1_000 };
    expect(sourceFrameIndex(variable, base, 999)).toBe(0);
    expect(sourceFrameIndex(variable, base, 1_000)).toBe(1);
    expect(sourceFrameIndex(variable, base, 99_999)).toBe(1);
    expect(sourceFrameIndex(variable, base, 100_000)).toBe(2);
    expect(sourceFrameIndex(variable, base, 101_000)).toBe(3);
  });

  it('is exact where a floating-point division would not be', () => {
    // A time base of 1/90 000: frame 3 starts at 3003 ticks, 33 366.66… µs.
    const ntsc = [0, 1_001, 2_002, 3_003];
    const base = { num: 1, den: 90_000 };
    expect(sourceFrameIndex(ntsc, base, 33_366)).toBe(2);
    expect(sourceFrameIndex(ntsc, base, 33_367)).toBe(3);
  });

  it('refuses a stream without frames and a time base that is no positive integer pair', () => {
    expect(() => sourceFrameIndex([], TIME_BASE, 0)).toThrow(RangeError);
    expect(() => sourceFrameIndex(TICKS, { num: 0, den: 1 }, 0)).toThrow(RangeError);
    expect(() => sourceFrameIndex(TICKS, { num: 1, den: 0.5 }, 0)).toThrow(RangeError);
    expect(() => sourceFrameIndex(TICKS, TIME_BASE, -1)).toThrow(RangeError);
  });
});

describe('the frame a video node shows at a film frame (D101)', () => {
  /** The presentation timestamps of `seconds` of a constant rate `num / den`, in ticks of 1/`tick`. */
  const stream = (num: number, den: number, tick: number, seconds = 11): number[] =>
    Array.from({ length: Math.ceil((seconds * num) / den) }, (_, k) =>
      Math.round((k * tick * den) / num),
    );
  interface ClipMap {
    readonly speed?: { readonly num: number; readonly den: number };
    readonly reverse?: boolean;
  }
  const clip = (map: ClipMap = {}, durationUs = 10_000_000) => ({
    startUs: 0,
    durationUs,
    sourceStartUs: 0,
    ...FORWARD,
    ...map,
  });
  /** The indices shown at the first `count` frames of a film at `fps`. */
  const shown = (
    timestamps: readonly number[],
    tick: number,
    fps: number,
    node: ReturnType<typeof clip>,
    count: number,
  ): number[] =>
    Array.from({ length: count }, (_, frame) =>
      clipFrameIndex(timestamps, { num: 1, den: tick }, node, frameToTimeUs(frame, fps)),
    );

  it.each([15_360, 90_000])(
    'maps a 30 fps source in ticks of 1/%i one to one in a 30 fps film',
    (tick) => {
      const timestamps = stream(30, 1, tick);
      const timeBase = { num: 1, den: tick };
      // The rule of D49.5 at the floored film time repeats every third frame and skips the next.
      const floored = [0, 1, 2, 3, 4, 5, 6, 7, 8].map((frame) =>
        sourceFrameIndex(timestamps, timeBase, sourceTimeUs(clip(), frameToTimeUs(frame, 30))),
      );
      expect(floored).toEqual([0, 0, 1, 3, 3, 4, 6, 6, 7]);
      const frames = Array.from({ length: 300 }, (_, frame) => frame);
      expect(shown(timestamps, tick, 30, clip(), 300)).toEqual(frames);
    },
  );

  it('shows the last frame at or before the exact film time, for common rates', () => {
    const rates = [
      [24, 1],
      [25, 1],
      [30_000, 1_001],
      [30, 1],
      [50, 1],
      [60_000, 1_001],
      [60, 1],
    ];
    for (const [num, den] of rates as [number, number][]) {
      const timestamps = stream(num, den, 90_000);
      for (const fps of [24, 25, 30, 60]) {
        const count = frameCount(10_000_000, fps);
        // The last k with k · den / num ≤ frame / fps, counted exactly in integers.
        const exact = Array.from({ length: count }, (_, frame) => {
          let k = 0;
          while ((timestamps[k + 1] ?? Infinity) * fps <= frame * 90_000) k += 1;
          return k;
        });
        expect(
          shown(timestamps, 90_000, fps, clip(), count),
          `${String(num)}/${String(den)} in ${String(fps)}`,
        ).toEqual(exact);
      }
    }
  });

  it('steps evenly at speed 2 forwards, and reversed as before', () => {
    const timestamps = stream(30, 1, 15_360);
    const double = clip({ speed: { num: 2, den: 1 } }, 4_000_000);
    expect(shown(timestamps, 15_360, 30, double, 6)).toEqual([0, 2, 4, 6, 8, 10]);
    const reversed = clip({ reverse: true }, 1_000_000);
    expect(shown(timestamps, 15_360, 30, reversed, 6)).toEqual([29, 28, 27, 26, 25, 24]);
  });

  it('freezes the frame a clip at speed 1 shows at the instant of its source time', () => {
    const timestamps = stream(30, 1, 15_360);
    // Frame 1 begins at 33 333.3… µs: the instant 33 333 shows it forwards, and so does the freeze.
    const frozen = clip({ speed: { num: 0, den: 1 } }, 1_000_000);
    expect(clipFrameIndex(timestamps, { num: 1, den: 15_360 }, clip(), 33_333)).toBe(1);
    expect(
      clipFrameIndex(timestamps, { num: 1, den: 15_360 }, { ...frozen, sourceStartUs: 33_333 }, 0),
    ).toBe(1);
    expect(
      clipFrameIndex(timestamps, { num: 1, den: 15_360 }, { ...frozen, sourceStartUs: 33_332 }, 0),
    ).toBe(0);
  });

  it('is undefined outside the lifetime', () => {
    expect(() => clipFrameIndex(TICKS, TIME_BASE, clip({}, 1_000_000), 1_000_000)).toThrow(
      RangeError,
    );
  });
});

describe('the source duration and the sampled range (D49.6, D50.3)', () => {
  it('ends with the presentation end of the last frame', () => {
    expect(sourceDurationUs(TICKS, 512, TIME_BASE)).toBe(VIDEO_FIXTURE.sourceDurationUs);
    expect(sourceDurationUs([0, 1_001, 2_002], 1_001, { num: 1, den: 90_000 })).toBe(33_366);
  });

  it('is the lifetime cut to the composition, in source time', () => {
    const node = { startUs: 500_000, durationUs: 1_000_000, sourceStartUs: 1_000_000, ...FORWARD };
    expect(sampledSourceRange(node, 2_000_000)).toEqual({
      startUs: 1_000_000,
      durationUs: 1_000_000,
    });
    expect(sampledSourceRange(node, 1_000_000)).toEqual({
      startUs: 1_000_000,
      durationUs: 500_000,
    });
    expect(sampledSourceRange(node, 500_000)).toBeNull();
  });

  it('fits when its last microsecond lies before the end of the source', () => {
    expect(sourceRangeFits({ startUs: 1_000_000, durationUs: 2_000_000 }, 3_000_000)).toBe(true);
    expect(sourceRangeFits({ startUs: 1_000_000, durationUs: 2_000_001 }, 3_000_000)).toBe(false);
  });
});
