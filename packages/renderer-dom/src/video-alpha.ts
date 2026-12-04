/**
 * The alpha of a video node from a second video asset (D99): the check that
 * the alpha asset fits the picture's asset (D99.3), and the one merge of a
 * decoded picture and a decoded luma plane into straight RGBA (D99.4). Both
 * hosts read the facts of the two assets by their own means, the Producer with
 * the pinned ffprobe and the Player with its reader, and judge and merge by
 * this module, so a pair refused by one is refused by the other with the same
 * reasons, and the bytes of a merged frame cannot differ by the host. Pure: no
 * DOM, no clock; the hosts call it, the render page does not.
 */
import { orientedSize, type VideoOrientation } from './video-orientation.js';

/** Why an alpha asset does not fit its picture's asset (D99.3). */
export type VideoAlphaReason =
  /** The two assets do not have the same number of frames. */
  | 'frames'
  /** The two assets do not have the same time base. */
  | 'time-base'
  /** A frame both assets have is not presented at the same time. */
  | 'timestamps'
  /** The last frames of the two assets do not have the same duration. */
  | 'last-duration'
  /** The two pictures are not shown at the same size, each after the turn of its container (D81). */
  | 'size'
  /** The alpha asset does not state full range, so its luma could never reach 0 or 255 (D99.2). */
  | 'range';

/** Every reason of D99.3, in the order a refusal lists them. */
export const VIDEO_ALPHA_REASONS: readonly VideoAlphaReason[] = Object.freeze([
  'frames',
  'time-base',
  'timestamps',
  'last-duration',
  'size',
  'range',
]);

/** The media facts of one asset of a pair, as its host read them (D49.6, D81). */
export interface VideoPairFacts {
  /** The coded size, before the turn of the container. */
  readonly width: number;
  readonly height: number;
  readonly orientation: VideoOrientation;
  /** Seconds per tick, `num/den`. */
  readonly timeBase: { readonly num: number; readonly den: number };
  /** The presentation timestamp of every frame, in ticks, in presentation order. */
  readonly timestamps: readonly number[];
  /** The duration of the last frame, in ticks. */
  readonly lastDuration: number;
}

/** The facts of an alpha asset: those of a video, and whether its bitstream states full range (D99.2). */
export interface VideoAlphaFacts extends VideoPairFacts {
  readonly fullRange: boolean;
}

/** Whether `a` ticks of one time base and `b` ticks of another are the same time, exactly. */
function sameTime(
  a: number,
  baseA: VideoPairFacts['timeBase'],
  b: number,
  baseB: VideoPairFacts['timeBase'],
): boolean {
  if (baseA.num === baseB.num && baseA.den === baseB.den) return a === b;
  return (
    BigInt(a) * BigInt(baseA.num) * BigInt(baseB.den) ===
    BigInt(b) * BigInt(baseB.num) * BigInt(baseA.den)
  );
}

/**
 * Every reason for which `alpha` does not fit `picture` (D99.3), in the order
 * of `VIDEO_ALPHA_REASONS`; empty for a pair a host shows. The reasons do not
 * imply each other: `frames` compares the counts alone; `timestamps` compares
 * the presentation time of every frame both assets have, as an exact time, so
 * a pair that differs in its time base alone is `time-base` alone, and an
 * alpha asset that only ends early is `frames` alone; `last-duration` compares
 * the two durations as exact times as well. The same asset as picture and as
 * alpha is judged like any pair: it fits unless it is not full range.
 */
export function videoAlphaReasons(
  picture: VideoPairFacts,
  alpha: VideoAlphaFacts,
): VideoAlphaReason[] {
  const found = new Set<VideoAlphaReason>();
  if (picture.timestamps.length !== alpha.timestamps.length) found.add('frames');
  if (picture.timeBase.num !== alpha.timeBase.num || picture.timeBase.den !== alpha.timeBase.den) {
    found.add('time-base');
  }
  const shared = Math.min(picture.timestamps.length, alpha.timestamps.length);
  for (let at = 0; at < shared; at += 1) {
    if (
      !sameTime(
        picture.timestamps[at] as number,
        picture.timeBase,
        alpha.timestamps[at] as number,
        alpha.timeBase,
      )
    ) {
      found.add('timestamps');
      break;
    }
  }
  if (!sameTime(picture.lastDuration, picture.timeBase, alpha.lastDuration, alpha.timeBase)) {
    found.add('last-duration');
  }
  const shown = orientedSize(picture.width, picture.height, picture.orientation);
  const shownAlpha = orientedSize(alpha.width, alpha.height, alpha.orientation);
  if (shown.width !== shownAlpha.width || shown.height !== shownAlpha.height) found.add('size');
  if (!alpha.fullRange) found.add('range');
  return VIDEO_ALPHA_REASONS.filter((reason) => found.has(reason));
}

/**
 * Straight RGBA of a picture of packed RGB and a luma plane of the same size,
 * both as they are shown (D99.4): `R, G, B, A` per pixel, the colour bytes as
 * they are and the luma byte as the alpha, 0 transparent and 255 opaque
 * (D99.2). Nothing is multiplied, and no colour is cleared where the alpha is
 * 0. Always a new array of four bytes a pixel.
 */
export function mergeVideoAlpha(rgb: Uint8Array, luma: Uint8Array): Uint8Array {
  if (rgb.length !== luma.length * 3) {
    throw new RangeError(
      `A picture of ${String(rgb.length)} bytes of RGB and a luma plane of ${String(luma.length)} bytes are not of one size.`,
    );
  }
  const rgba = new Uint8Array(luma.length * 4);
  for (let at = 0, from = 0, to = 0; at < luma.length; at += 1, from += 3, to += 4) {
    rgba[to] = rgb[from] as number;
    rgba[to + 1] = rgb[from + 1] as number;
    rgba[to + 2] = rgb[from + 2] as number;
    rgba[to + 3] = luma[at] as number;
  }
  return rgba;
}
