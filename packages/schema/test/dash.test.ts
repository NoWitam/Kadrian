/**
 * The dashes of a stroke with their unit (D96.1): per mille of the outline,
 * integers from 1 to 1000 and [] for a solid stroke, or composition pixels,
 * numbers from 0 to 10 000, 2 to 16 of them and not all 0; both an even
 * number. A document of 0.33, migrated, keeps its dash array in per mille.
 */
import { shapesComposition } from '@kadrion/test-fixtures';
import { describe, expect, it } from 'vitest';

import { validateComposition } from '../src/index.js';

/** The rectangle of the composition of shapes, its dashes at `/scenes/0/nodes/1/stroke/dash`. */
const DASH = '/scenes/0/nodes/1/stroke/dash';

function withDash(dash: unknown): unknown {
  const draft = structuredClone(shapesComposition) as {
    scenes: { nodes: { id: string; stroke?: { dash: unknown } }[] }[];
  };
  const node = draft.scenes[0]?.nodes[1];
  if (node?.stroke === undefined) throw new Error('No stroke.');
  node.stroke.dash = dash;
  return draft;
}

function errorsOf(document: unknown): { code: string; path: string }[] {
  const result = validateComposition(document);
  return result.ok ? [] : result.errors.map(({ code, path }) => ({ code, path }));
}

describe('the dashes of a stroke (D96.1)', () => {
  it.each([
    ['a solid stroke', { unit: 'permille', lengths: [] }],
    ['dashes in per mille', { unit: 'permille', lengths: [60, 30] }],
    ['dashes in pixels', { unit: 'px', lengths: [12.5, 6] }],
    ['dots in pixels', { unit: 'px', lengths: [0, 10] }],
    ['sixteen lengths of 10 000 pixels', { unit: 'px', lengths: Array<number>(16).fill(10_000) }],
  ])('accepts %s', (_, dash) => {
    expect(errorsOf(withDash(dash))).toEqual([]);
  });

  it.each([
    ['a dash array of 0.33', [60, 30], DASH],
    ['no unit', { lengths: [10, 10] }, DASH],
    ['another unit', { unit: 'em', lengths: [10, 10] }, DASH],
    ['a fraction of a per mille', { unit: 'permille', lengths: [10.5, 10] }, DASH],
    ['a per mille of 0', { unit: 'permille', lengths: [0, 10] }, DASH],
    ['no dashes in pixels', { unit: 'px', lengths: [] }, DASH],
    ['a length above 10 000 pixels', { unit: 'px', lengths: [10_001, 10] }, DASH],
    ['a negative length', { unit: 'px', lengths: [-1, 10] }, DASH],
    ['seventeen lengths', { unit: 'px', lengths: Array<number>(18).fill(1).slice(1) }, DASH],
  ])('refuses %s by the structure of the schema', (_, dash, path) => {
    const errors = errorsOf(withDash(dash));
    expect(errors.length).toBeGreaterThan(0);
    expect(errors.every((error) => error.path.startsWith(path))).toBe(true);
  });

  it('refuses an odd number of lengths in either unit, at the lengths', () => {
    for (const unit of ['permille', 'px']) {
      expect(errorsOf(withDash({ unit, lengths: [10, 5, 3] }))).toEqual([
        { code: 'stroke-dash-odd', path: `${DASH}/lengths` },
      ]);
    }
  });

  it('refuses dashes in pixels that are all 0, which draw nothing', () => {
    expect(errorsOf(withDash({ unit: 'px', lengths: [0, 0, 0, 0] }))).toEqual([
      { code: 'stroke-dash-zero', path: `${DASH}/lengths` },
    ]);
  });
});
