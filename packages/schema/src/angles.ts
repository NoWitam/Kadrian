/**
 * The angle of a direction in degrees (D94.1), shared by the runtime, which
 * turns a node with its path, and by the editor, which turns an arc into cubic
 * Béziers (D94.2). Everything here is `+ − × /`, comparisons, and `Math.sqrt`,
 * which IEEE 754 rounds correctly and ECMAScript does not leave approximated
 * (D24): not `Math.atan2`, which an engine may approximate as it likes, so
 * every engine computes the same bits.
 */

/** 180 / π, the degrees of one radian, as the double nearest to it. */
const DEGREES_PER_RADIAN = 57.29577951308232;

/**
 * The arctangent of `t`, |t| ≤ tan(π / 16) ≈ 0.199, in radians, by its Taylor
 * series to the term of t²⁷, whose next term lies below the precision of a
 * double there. Horner's form, `+ − × /` only.
 */
function series(t: number): number {
  const t2 = t * t;
  // From the innermost term out: 1/27, then 1/k − t² · (the rest) for k = 25, 23, …, 1.
  let rest = 1 / 27;
  for (let k = 25; k >= 1; k -= 2) rest = 1 / k - t2 * rest;
  return t * rest;
}

/**
 * The arctangent of `t`, 0 ≤ t ≤ 1, in degrees: the argument is halved twice
 * by `atan(t) = 2 · atan(t / (1 + √(1 + t²)))`, so that the series reads at most
 * tan(π / 16).
 */
function arctangentDegrees(t: number): number {
  const once = t / (1 + Math.sqrt(1 + t * t));
  const twice = once / (1 + Math.sqrt(1 + once * once));
  return 4 * series(twice) * DEGREES_PER_RADIAN;
}

/**
 * The angle of the direction `(x, y)` in degrees, from −180 (exclusive) to 180,
 * clockwise in the y-down space of D15 as CSS `rotate()` turns (D68): 0 to the
 * right, 90 down, 180 to the left, −90 up. The zero vector has the angle 0. The
 * direction is reduced to the first eighth of a turn by comparisons, so that a
 * direction along an axis or a diagonal gives an exact multiple of 45.
 */
export function atan2Degrees(y: number, x: number): number {
  if (x === 0 && y === 0) return 0;
  const ax = x < 0 ? -x : x;
  const ay = y < 0 ? -y : y;
  const first =
    ay === ax ? 45 : ay < ax ? arctangentDegrees(ay / ax) : 90 - arctangentDegrees(ax / ay);
  const half = x < 0 ? 180 - first : first;
  // `+ 0` reports a `-0` as 0.
  return (y < 0 ? -half : half) + 0;
}
