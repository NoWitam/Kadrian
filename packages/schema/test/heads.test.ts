/**
 * The heads of a stroke (D96.3): `{ kind: 'none' }` or an arrow, a triangle, a
 * circle, or a bar with a size in pixels (1 to 1000) or in per cent of the
 * stroke's width (100 to 2000), at the start and at the end; only an open
 * outline carries one, and a closed one is refused with
 * `head-on-closed-outline` at the head. An element of 0.34 inside a document
 * of 0.34 is judged with heads of none.
 */
import { headsComposition } from '@kadrion/test-fixtures';
import { describe, expect, it } from 'vitest';

import { validateComposition } from '../src/index.js';
import { migrateComposition } from '../src/migrate.js';

type Draft = {
  scenes: {
    nodes: {
      id: string;
      geometry?: unknown;
      stroke?: { heads: { start: unknown; end: unknown } };
    }[];
  }[];
};

/** The line of the composition of heads, at `/scenes/0/nodes/1`. */
const LINE = '/scenes/0/nodes/1';

function withLine(change: (node: NonNullable<Draft['scenes'][number]['nodes'][number]>) => void) {
  const draft = structuredClone(headsComposition) as Draft;
  const node = draft.scenes[0]?.nodes[1];
  if (node?.stroke === undefined) throw new Error('No stroke.');
  change(node);
  return draft;
}

function errorsOf(document: unknown): { code: string; path: string }[] {
  const result = validateComposition(document);
  return result.ok ? [] : result.errors.map(({ code, path }) => ({ code, path }));
}

const ARROW = { kind: 'arrow', size: { unit: 'px', value: 12 } };

describe('the heads of a stroke (D96.3)', () => {
  it('accepts the composition of heads', () => {
    expect(errorsOf(headsComposition)).toEqual([]);
  });

  it.each([
    ['no heads', { kind: 'none' }],
    ['an arrow of 1 pixel', { kind: 'arrow', size: { unit: 'px', value: 1 } }],
    ['a triangle of 1000 pixels', { kind: 'triangle', size: { unit: 'px', value: 1000 } }],
    ['a circle of the width', { kind: 'circle', size: { unit: 'stroke', percent: 100 } }],
    ['a bar of 20 widths', { kind: 'bar', size: { unit: 'stroke', percent: 2000 } }],
    ['a fraction of a pixel', { kind: 'arrow', size: { unit: 'px', value: 12.5 } }],
  ])('accepts %s at either end', (_, head) => {
    for (const end of ['start', 'end'] as const) {
      expect(
        errorsOf(
          withLine((node) => {
            if (node.stroke !== undefined) node.stroke.heads[end] = head;
          }),
        ),
      ).toEqual([]);
    }
  });

  it.each([
    ['another kind', { kind: 'diamond', size: { unit: 'px', value: 12 } }],
    ['no size', { kind: 'arrow' }],
    ['a size on none', { kind: 'none', size: { unit: 'px', value: 12 } }],
    ['a size of 0 pixels', { kind: 'arrow', size: { unit: 'px', value: 0 } }],
    ['a size above 1000 pixels', { kind: 'arrow', size: { unit: 'px', value: 1001 } }],
    ['less than the width', { kind: 'arrow', size: { unit: 'stroke', percent: 99 } }],
    ['more than 20 widths', { kind: 'arrow', size: { unit: 'stroke', percent: 2001 } }],
    ['another unit', { kind: 'arrow', size: { unit: 'em', value: 2 } }],
    ['a value in per cent', { kind: 'arrow', size: { unit: 'stroke', value: 200 } }],
  ])('refuses %s by the structure of the schema, at the head', (_, head) => {
    const errors = errorsOf(
      withLine((node) => {
        if (node.stroke !== undefined) node.stroke.heads.end = head;
      }),
    );
    expect(errors.length).toBeGreaterThan(0);
    expect(errors.every((error) => error.path.startsWith(`${LINE}/stroke/heads/end`))).toBe(true);
  });

  it('refuses a stroke without heads, which 0.35 requires', () => {
    const draft = structuredClone(headsComposition) as {
      scenes: { nodes: { stroke?: Record<string, unknown> }[] }[];
    };
    const stroke = draft.scenes[0]?.nodes[1]?.stroke;
    if (stroke === undefined) throw new Error('No stroke.');
    delete stroke['heads'];
    expect(errorsOf(draft)).toEqual([{ code: 'missing-field', path: `${LINE}/stroke/heads` }]);
  });

  it.each([
    ['a rectangle', { kind: 'rect', cornerRadius: 0 }],
    ['an ellipse', { kind: 'ellipse' }],
    [
      'a polygon',
      {
        kind: 'polygon',
        points: [
          { x: 0, y: 0 },
          { x: 10, y: 0 },
          { x: 5, y: 10 },
        ],
      },
    ],
    [
      'a path with a close',
      {
        kind: 'path',
        fillRule: 'nonzero',
        commands: [
          { kind: 'move', x: 0, y: 10 },
          { kind: 'line', x: 260, y: 10 },
          { kind: 'close' },
        ],
      },
    ],
  ])('refuses a head on %s, a closed outline, at each head that is not none', (_, geometry) => {
    const draft = withLine((node) => {
      node.geometry = geometry;
    });
    expect(errorsOf(draft)).toEqual([
      { code: 'head-on-closed-outline', path: `${LINE}/stroke/heads/start` },
      { code: 'head-on-closed-outline', path: `${LINE}/stroke/heads/end` },
    ]);
    const none = withLine((node) => {
      node.geometry = geometry;
      if (node.stroke !== undefined) node.stroke.heads = { start: { kind: 'none' }, end: ARROW };
    });
    expect(errorsOf(none)).toEqual([
      { code: 'head-on-closed-outline', path: `${LINE}/stroke/heads/end` },
    ]);
  });

  it('accepts a closed outline whose heads are none', () => {
    const draft = withLine((node) => {
      node.geometry = { kind: 'ellipse' };
      if (node.stroke !== undefined) {
        node.stroke.heads = { start: { kind: 'none' }, end: { kind: 'none' } };
      }
    });
    expect(errorsOf(draft)).toEqual([]);
  });

  it('accepts a path of several open subpaths', () => {
    const draft = withLine((node) => {
      node.geometry = {
        kind: 'path',
        fillRule: 'nonzero',
        commands: [
          { kind: 'move', x: 0, y: 0 },
          { kind: 'line', x: 10, y: 0 },
          { kind: 'move', x: 20, y: 0 },
          { kind: 'line', x: 30, y: 10 },
        ],
      };
    });
    expect(errorsOf(draft)).toEqual([]);
  });

  it('migrates a document of 0.34 to heads of none on every stroke', () => {
    const draft = structuredClone(headsComposition) as {
      schemaVersion: string;
      scenes: {
        nodes: { stroke?: Record<string, unknown>; children?: { stroke?: object }[] }[];
      }[];
    };
    draft.schemaVersion = '0.34';
    for (const node of draft.scenes[0]?.nodes ?? []) {
      for (const each of [node, ...(node.children ?? [])]) {
        if (each.stroke !== undefined) delete (each.stroke as Record<string, unknown>)['heads'];
      }
    }
    const result = migrateComposition(draft);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.versions).toEqual(['0.34', '0.35', '0.36', '0.37', '0.38', '0.39', '0.40']);
    const strokes = result.composition.scenes[0]?.nodes.flatMap((node) =>
      node.type === 'shape' ? [node.stroke] : [],
    );
    expect(strokes?.length).toBeGreaterThan(2);
    for (const stroke of strokes ?? []) {
      expect(stroke.heads).toEqual({ start: { kind: 'none' }, end: { kind: 'none' } });
    }
  });
});
