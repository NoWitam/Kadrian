/**
 * The outline of a shape measured by the runtime (D96.2): a line and a close
 * by their exact length, a quadratic and a cubic by 64 chords, an arc as
 * cubics of at most a quarter turn, a move adding nothing. The expected lengths
 * are closed forms, or the length of a curve summed in 100 000 chords.
 */
import { describe, expect, it } from 'vitest';

import { arcCubics, measureOutline, OUTLINE_STEPS } from '../src/outline.js';
import { shapePath } from '../src/shapes.js';
import type { PathCommandState } from '../src/state.js';

/** The length of a curve given by its points, in 100 000 chords. */
function fine(point: (t: number) => { x: number; y: number }): number {
  let length = 0;
  let previous = point(0);
  for (let step = 1; step <= 100_000; step += 1) {
    const next = point(step / 100_000);
    length += Math.hypot(next.x - previous.x, next.y - previous.y);
    previous = next;
  }
  return length;
}

describe('the measure of an outline (D96.2)', () => {
  it('measures lines and a close exactly', () => {
    const rect = shapePath({ kind: 'rect', cornerRadius: 0 }, { width: 100, height: 50 });
    expect(measureOutline(rect).length).toBe(300);
    const line: PathCommandState[] = [
      { kind: 'move', x: 0, y: 0 },
      { kind: 'line', x: 30, y: 40 },
    ];
    expect(measureOutline(line).length).toBe(50);
  });

  it('adds nothing for a move, and numbers the subpaths', () => {
    const outline = measureOutline([
      { kind: 'move', x: 0, y: 0 },
      { kind: 'line', x: 10, y: 0 },
      { kind: 'move', x: 100, y: 100 },
      { kind: 'line', x: 100, y: 120 },
    ]);
    expect(outline.length).toBe(30);
    expect(outline.segments.map(({ subpath, start }) => [subpath, start])).toEqual([
      [0, 0],
      [1, 10],
    ]);
  });

  it('measures a cubic by 64 chords of its parameter', () => {
    const outline = measureOutline([
      { kind: 'move', x: 0, y: 0 },
      { kind: 'cubic', x1: 10, y1: 0, x2: 20, y2: 0, x: 30, y: 0 },
    ]);
    expect(outline.length).toBeCloseTo(30, 12);
    expect(outline.segments[0]?.chords).toHaveLength(OUTLINE_STEPS + 1);
    const bent = measureOutline([
      { kind: 'move', x: 0, y: 0 },
      { kind: 'cubic', x1: 0, y1: 100, x2: 100, y2: 100, x: 100, y: 0 },
    ]).length;
    const exact = fine((t) => {
      const u = 1 - t;
      return {
        x: 3 * u * t * t * 100 + t * t * t * 100,
        y: 3 * u * u * t * 100 + 3 * u * t * t * 100,
      };
    });
    expect(Math.abs(bent - exact)).toBeLessThan(0.5);
    expect(bent).toBeLessThanOrEqual(exact);
  });

  it('measures a quadratic as its exact cubic', () => {
    const length = measureOutline([
      { kind: 'move', x: 0, y: 0 },
      { kind: 'quadratic', x1: 50, y1: 100, x: 100, y: 0 },
    ]).length;
    const exact = fine((t) => ({ x: 100 * t, y: 200 * t * (1 - t) }));
    expect(Math.abs(length - exact)).toBeLessThan(0.2);
  });

  it('measures a circle of two half arcs close to 2πr', () => {
    const circle = shapePath({ kind: 'ellipse' }, { width: 100, height: 100 });
    const outline = measureOutline(circle);
    // Two half arcs, each two cubics of a quarter turn, and the close of length 0.
    expect(outline.segments.map(({ kind }) => kind)).toEqual([
      'cubic',
      'cubic',
      'cubic',
      'cubic',
      'line',
    ]);
    expect(Math.abs(outline.length - 2 * Math.PI * 50)).toBeLessThan(0.2);
  });

  it('measures the arcs of a rounded rectangle and its straight sides', () => {
    const rounded = shapePath({ kind: 'rect', cornerRadius: 10 }, { width: 100, height: 60 });
    const expected = 2 * (80 + 40) + 2 * Math.PI * 10;
    expect(Math.abs(measureOutline(rounded).length - expected)).toBeLessThan(0.05);
  });

  it('draws an arc of a zero radius as a line, and an arc onto its start as nothing', () => {
    const arc = { kind: 'arc', rx: 0, ry: 10, rotation: 0, largeArc: false, sweep: true } as const;
    expect(arcCubics({ x: 0, y: 0 }, { ...arc, x: 10, y: 0 })).toBeNull();
    expect(arcCubics({ x: 5, y: 5 }, { ...arc, rx: 10, x: 5, y: 5 })).toEqual([]);
    expect(
      measureOutline([
        { kind: 'move', x: 0, y: 0 },
        { ...arc, x: 0, y: 10 },
      ]).length,
    ).toBe(10);
  });

  it('ends the last cubic of an arc exactly where the arc ends', () => {
    const cubics = arcCubics(
      { x: 0, y: 0 },
      { kind: 'arc', rx: 50, ry: 30, rotation: 30, largeArc: true, sweep: false, x: 70, y: 10 },
    );
    expect(cubics?.at(-1)?.to).toEqual({ x: 70, y: 10 });
    expect(cubics?.length).toBeGreaterThan(1);
  });
});
