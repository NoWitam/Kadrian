/**
 * The conversion of one decoded frame (D51.4, D87.2): the planes of a frame
 * as the decoder laid them out, converted to RGB by FFmpeg's own conversion
 * (`yuv.ts`), turned as the container asks by the function both hosts use
 * (D81), and, for a bitmap, given an alpha of 255 or the luma of the alpha
 * asset of a node with alpha (D99.6). The path of D51 and the
 * workers of D87 both call it, so a frame of a stream and a sought frame are
 * the same pixels. Pure: no DOM and no clock, so the worker's bundle holds
 * it with what it imports.
 */
import { orientedSize, orientLuma, orientRgb, type VideoOrientation } from '@kadrion/renderer-dom';

import { yuv420ToRgb, type YuvMatrix } from './yuv.js';

/** What the conversion of one frame needs: its planes and the facts of its track. */
export interface ConvertJob {
  /** The coded size, which the decoder gives. */
  readonly width: number;
  readonly height: number;
  readonly matrix: YuvMatrix;
  readonly fullRange: boolean;
  readonly orientation: VideoOrientation;
  /** The I420 planes as the decoder laid them out (`VideoFrame.copyTo`). */
  readonly data: Uint8Array;
  readonly layout: readonly { readonly offset: number; readonly stride: number }[];
  /**
   * The luma plane of the same frame of the alpha asset of a node with alpha
   * (D99.6), which becomes the alpha of the bitmap; absent for an opaque node.
   */
  readonly alpha?: AlphaPlane;
}

/**
 * The luma plane of one decoded frame of an alpha asset (D99.4): the rows of
 * the Y plane as the decoder laid them out, and how its container turns it.
 */
export interface AlphaPlane {
  /** The coded size of the alpha asset. */
  readonly width: number;
  readonly height: number;
  readonly orientation: VideoOrientation;
  /** The rows of the Y plane, `stride` bytes each. */
  readonly data: Uint8Array;
  readonly stride: number;
}

/** The packed RGB of a frame's planes, by FFmpeg's own conversion (D51.4), before D81. */
export function planesToRgb(job: ConvertJob): Uint8Array {
  const [y, u, v] = job.layout;
  if (y === undefined || u === undefined || v === undefined) {
    throw new RangeError('A frame has no three planes.');
  }
  const { data, width, height } = job;
  const chromaHeight = (height + 1) >> 1;
  return yuv420ToRgb(
    {
      width,
      height,
      y: data.subarray(y.offset, y.offset + y.stride * height),
      yStride: y.stride,
      u: data.subarray(u.offset, u.offset + u.stride * chromaHeight),
      uStride: u.stride,
      v: data.subarray(v.offset, v.offset + v.stride * chromaHeight),
      vStride: v.stride,
    },
    job.matrix,
    job.fullRange,
  );
}

/** The packed RGB of a frame as it is shown: converted, then turned (D81). */
export function shownRgb(job: ConvertJob): { width: number; height: number; rgb: Uint8Array } {
  const shown = orientedSize(job.width, job.height, job.orientation);
  const rgb = orientRgb(planesToRgb(job), job.width, job.height, job.orientation);
  return { width: shown.width, height: shown.height, rgb };
}

/**
 * The luma plane of a frame as it is shown (D99.4): the bytes of the Y plane
 * as the decoder gave them, with no conversion of range, one byte a pixel
 * without the padding of its rows, turned as the container asks (D81). It is
 * the alpha of a picture of the same shown size.
 */
export function shownLuma(
  job: Pick<ConvertJob, 'width' | 'height' | 'orientation' | 'data' | 'layout'>,
): {
  width: number;
  height: number;
  luma: Uint8Array;
} {
  const [y] = job.layout;
  if (y === undefined) throw new RangeError('A frame has no luma plane.');
  const { data, width, height } = job;
  const plane = new Uint8Array(width * height);
  for (let row = 0; row < height; row += 1) {
    const from = y.offset + row * y.stride;
    plane.set(data.subarray(from, from + width), row * width);
  }
  const shown = orientedSize(width, height, job.orientation);
  return {
    width: shown.width,
    height: shown.height,
    luma: orientLuma(plane, width, height, job.orientation),
  };
}

/**
 * The RGBA of a frame as it is shown (D87.2): the bytes of the bitmap a
 * worker makes. The alpha of each pixel is 255, or, for a job with the luma
 * plane of an alpha asset, the byte of that plane as it is shown, straight
 * (D99.4, D99.6): the bytes `mergeVideoAlpha` gives the sought path. The two
 * planes have one shown size, which the check of a pair holds (D99.3).
 */
export function shownRgba(job: ConvertJob): {
  width: number;
  height: number;
  rgba: Uint8ClampedArray<ArrayBuffer>;
} {
  const { width, height, rgb } = shownRgb(job);
  const { alpha } = job;
  const luma =
    alpha === undefined
      ? null
      : shownLuma({ ...alpha, layout: [{ offset: 0, stride: alpha.stride }] });
  if (luma !== null && (luma.width !== width || luma.height !== height)) {
    throw new RangeError('The picture and its alpha are not of one size.');
  }
  const rgba = new Uint8ClampedArray(width * height * 4);
  for (let from = 0, to = 0, at = 0; from < rgb.length; from += 3, to += 4, at += 1) {
    rgba[to] = rgb[from] as number;
    rgba[to + 1] = rgb[from + 1] as number;
    rgba[to + 2] = rgb[from + 2] as number;
    rgba[to + 3] = luma === null ? 255 : (luma.luma[at] as number);
  }
  return { width, height, rgba };
}
