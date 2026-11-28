/**
 * A motion path in the document (D94.1): every position animation has a
 * boolean `orientToPath` after its property, and every one of its keyframes
 * integer tangents `inTangent` and `outTangent` after its easing, each within
 * the coordinates of a position; no other row has either. `atan2Degrees`
 * gives the angle of a direction from `+ − × /` and `Math.sqrt` alone.
 */
import { motionPathComposition, referenceComposition } from '@kadrion/test-fixtures';
import { describe, expect, it } from 'vitest';

import { atan2Degrees, validateComposition } from '../src/index.js';

type Row = Record<string, unknown> & { keyframes: Record<string, unknown>[] };
type Draft = { scenes: { nodes: (Record<string, unknown> & { animations: Row[] })[] }[] };

function errorsOf(document: unknown): { code: string; path: string }[] {
  const result = validateComposition(document);
  return result.ok ? [] : result.errors.map(({ code, path }) => ({ code, path }));
}

/** The reference with its group's position animation (the first node with one) edited. */
function withRow(edit: (row: Row) => void): unknown {
  const draft = structuredClone(referenceComposition) as Draft;
  const row = draft.scenes[0]?.nodes[1]?.animations[0];
  if (row?.['property'] !== 'position') throw new Error('No position row.');
  edit(row);
  return draft;
}

const ROW = '/scenes/0/nodes/1/animations/0';

describe('the path fields of a position animation (D94.1)', () => {
  it('holds the fixture of the motion path and the reference', () => {
    expect(errorsOf(motionPathComposition)).toEqual([]);
    expect(errorsOf(referenceComposition)).toEqual([]);
  });

  it('takes curved tangents at the bounds of a coordinate, and orientToPath true', () => {
    const document = withRow((row) => {
      row['orientToPath'] = true;
      const [first, second] = row.keyframes;
      if (first === undefined || second === undefined) throw new Error('No keyframes.');
      first['outTangent'] = { x: 1_000_000, y: -1_000_000 };
      second['inTangent'] = { x: -1_000_000, y: 1_000_000 };
    });
    expect(errorsOf(document)).toEqual([]);
  });

  it('requires orientToPath and both tangents of every keyframe', () => {
    const document = withRow((row) => {
      delete row['orientToPath'];
      delete row.keyframes[0]?.['inTangent'];
      delete row.keyframes[1]?.['outTangent'];
    });
    expect(errorsOf(document)).toEqual([
      { code: 'missing-field', path: `${ROW}/orientToPath` },
      { code: 'missing-field', path: `${ROW}/keyframes/0/inTangent` },
      { code: 'missing-field', path: `${ROW}/keyframes/1/outTangent` },
    ]);
  });

  it('refuses a tangent that is not a whole number of pixels, or beyond a coordinate, and a turn that is not a boolean', () => {
    const codes = (edit: (row: Row) => void): string[] =>
      errorsOf(withRow(edit)).map(({ code }) => code);
    expect(
      codes((row) => {
        if (row.keyframes[0] !== undefined) row.keyframes[0]['outTangent'] = { x: 0.5, y: 0 };
      }),
    ).not.toEqual([]);
    expect(
      codes((row) => {
        if (row.keyframes[0] !== undefined) row.keyframes[0]['outTangent'] = { x: 1_000_001, y: 0 };
      }),
    ).not.toEqual([]);
    expect(
      codes((row) => {
        if (row.keyframes[0] !== undefined) row.keyframes[0]['outTangent'] = { x: 0, y: 0, z: 0 };
      }),
    ).toContain('unknown-field');
    expect(
      codes((row) => {
        row['orientToPath'] = 'yes';
      }),
    ).not.toEqual([]);
  });

  it('gives no other row a turn or tangents', () => {
    const draft = structuredClone(referenceComposition) as Draft;
    const opacity = draft.scenes[0]?.nodes
      .flatMap((node) => node.animations)
      .find((row) => row['property'] === 'opacity');
    if (opacity === undefined) throw new Error('No opacity row.');
    opacity['orientToPath'] = false;
    opacity.keyframes[0] = { ...opacity.keyframes[0], inTangent: { x: 0, y: 0 } };
    const codes = errorsOf(draft).map(({ code }) => code);
    expect(codes).toContain('unknown-field');
  });
});

describe('atan2Degrees (D94.1, D24)', () => {
  it('is exact on the axes and the diagonals, and 0 for the zero vector', () => {
    expect(atan2Degrees(0, 1)).toBe(0);
    expect(atan2Degrees(1, 0)).toBe(90);
    expect(atan2Degrees(0, -1)).toBe(180);
    expect(atan2Degrees(-1, 0)).toBe(-90);
    expect(atan2Degrees(1, 1)).toBe(45);
    expect(atan2Degrees(1, -1)).toBe(135);
    expect(atan2Degrees(-1, -1)).toBe(-135);
    expect(atan2Degrees(-1, 1)).toBe(-45);
    expect(atan2Degrees(0, 0)).toBe(0);
    expect(Object.is(atan2Degrees(-0, 1), 0)).toBe(true);
    expect(Object.is(atan2Degrees(0, -0), 0)).toBe(true);
  });

  it('agrees with Math.atan2 to within a few units in the last place everywhere', () => {
    for (let i = -40; i <= 40; i += 1) {
      for (let j = -40; j <= 40; j += 1) {
        const y = i * 37.25;
        const x = j * 11.5;
        if (x === 0 && y === 0) continue;
        const expected = (Math.atan2(y, x) * 180) / Math.PI;
        expect(Math.abs(atan2Degrees(y, x) - expected), `${String(y)}, ${String(x)}`).toBeLessThan(
          1e-12,
        );
      }
    }
  });

  it('is scale free: a direction and its multiple give the same angle', () => {
    expect(atan2Degrees(-200, 160)).toBe(atan2Degrees(-2, 1.6));
    expect(atan2Degrees(3, 4)).toBe(atan2Degrees(300, 400));
  });
});
