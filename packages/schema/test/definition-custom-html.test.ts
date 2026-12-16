/**
 * Custom HTML in a definition (D104.4, D104.5): the placements of the fixture
 * of placed Custom HTML, named by their paths, with their offsets, the part of
 * each definition shown, and the values each receives (an asset parameter by
 * the asset its instance names, a time as a number in the element's own time,
 * a list's time fields alike); the rules of the binding `parameter` of 0.40
 * and their refusals before it; an asset parameter's reference; and the bound
 * on placements. The expectations are derived by hand from the rules and the
 * fixture, never from the code.
 */
import { placedHtmlComposition, referenceComposition } from '@kadrion/test-fixtures';
import { describe, expect, it } from 'vitest';

import {
  MAX_PLACED_CUSTOM_HTML,
  placedCustomHtml,
  validateComposition,
  type ValidatedComposition,
} from '../src/index.js';
import { migrateComposition } from '../src/migrate.js';
import { elementTimeItems, elementTimeUs } from '../src/template-fill.js';

function validated(document: unknown): ValidatedComposition {
  const result = validateComposition(document);
  if (!result.ok) throw new Error(result.errors.map(({ message }) => message).join('\n'));
  return result.composition;
}

function codes(document: unknown): string[] {
  const result = validateComposition(document);
  return result.ok ? [] : result.errors.map(({ code, path }) => `${code} ${path}`);
}

type Node = Record<string, unknown>;
type Draft = {
  schemaVersion: string;
  assets: Node[];
  definitions: {
    id: string;
    nodes: Node[];
    template: { inputs: Node[]; bindings: Node[] };
  }[];
  scenes: { nodes: Node[] }[];
};

function draft(): Draft {
  return structuredClone(placedHtmlComposition) as Draft;
}

function chart(document: Draft): Node {
  const node = document.definitions[0]?.nodes.find(({ id }) => id === 'card-chart');
  if (node === undefined) throw new Error('No chart.');
  return node;
}

function input(document: Draft, id: string): Node {
  const found = document.definitions[0]?.template.inputs.find((one) => one['id'] === id);
  if (found === undefined) throw new Error(`No input ${id}.`);
  return found;
}

function parameter(document: Draft, key: string): Node {
  const found = (chart(document)['parameters'] as Node[]).find((one) => one['key'] === key);
  if (found === undefined) throw new Error(`No parameter ${key}.`);
  return found;
}

const placed = validated(placedHtmlComposition);

describe('the Custom HTML elements the definitions of a document place (D104.4)', () => {
  it('names each by its path, with its instance, its offset, and the part of the definition shown', () => {
    expect(
      placedCustomHtml(placed).map(({ node, scene, instances, offsetUs, shown }) => [
        node.id,
        scene.id,
        instances.map(({ id }) => id),
        offsetUs,
        shown,
      ]),
    ).toEqual([
      ['chart-a/card-chart', 'scene-placed', ['chart-a'], 0, { fromUs: 0, toUs: 2_000_000 }],
      // chart-b starts at 300000 and shows its definition from 100000, for 1700000.
      [
        'chart-b/card-chart',
        'scene-placed',
        ['chart-b'],
        -200_000,
        { fromUs: 100_000, toUs: 1_800_000 },
      ],
    ]);
  });

  it('gives each placement the asset its instance names and its times in its own time (D104.5)', () => {
    const [a, b] = placedCustomHtml(placed).map(({ node }) => node.parameters);
    // chart-a has no values: the defaults, the element starting at 100000 of its definition.
    expect(a).toEqual([
      {
        key: 'beats',
        type: 'list',
        value: [
          [
            { key: 'timeUs', type: 'number', value: 400_000 },
            { key: 'level', type: 'number', value: 1 },
          ],
          [
            { key: 'timeUs', type: 'number', value: 1_100_000 },
            { key: 'level', type: 'number', value: 0.6 },
          ],
        ],
      },
      { key: 'series', type: 'asset', value: 'asset-series-a' },
      { key: 'zero', type: 'number', value: -100_000 },
    ]);
    // chart-b: a time t of its holder is t − 300000 + 100000 in its definition, less 100000.
    expect(b).toEqual([
      {
        key: 'beats',
        type: 'list',
        value: [
          [
            { key: 'timeUs', type: 'number', value: 400_000 },
            { key: 'level', type: 'number', value: 1 },
          ],
          [
            { key: 'timeUs', type: 'number', value: 1_000_000 },
            { key: 'level', type: 'number', value: 0.5 },
          ],
        ],
      },
      { key: 'series', type: 'asset', value: 'asset-series-b' },
      { key: 'zero', type: 'number', value: -300_000 },
    ]);
  });

  it('lists an element of a scene itself with no instance and no offset', () => {
    expect(
      placedCustomHtml(validated(referenceComposition)).map(({ node, instances, offsetUs }) => [
        node.id,
        instances.length,
        offsetUs,
      ]),
    ).toEqual([['node-custom-html', 0, 0]]);
  });

  it(`accepts ${String(MAX_PLACED_CUSTOM_HTML)} placed elements and refuses one more`, () => {
    expect(MAX_PLACED_CUSTOM_HTML).toBe(32);
    const placing = (count: number): Draft => {
      const document = draft();
      const [, b] = document.scenes[0]?.nodes.slice(1) ?? [];
      if (b === undefined) throw new Error('No instance.');
      // chart-a and chart-b are two; every copy of chart-b is one more.
      for (let at = 0; at < count - 2; at += 1) {
        document.scenes[0]?.nodes.push({ ...structuredClone(b), id: `chart-${String(at)}` });
      }
      return document;
    };
    expect(codes(placing(MAX_PLACED_CUSTOM_HTML))).toEqual([]);
    expect(codes(placing(MAX_PLACED_CUSTOM_HTML + 1))).toEqual(['placements-exceeded /scenes']);
  });

  it('counts no element of a scene itself', () => {
    const document = draft();
    const scene = document.scenes[0];
    const [, b] = scene?.nodes.slice(1) ?? [];
    if (scene === undefined || b === undefined) throw new Error('No instance.');
    for (let at = 0; at < MAX_PLACED_CUSTOM_HTML - 2; at += 1) {
      scene.nodes.push({ ...structuredClone(b), id: `chart-${String(at)}` });
    }
    for (let at = 0; at < 10; at += 1) {
      scene.nodes.push({ ...structuredClone(chart(document)), id: `own-${String(at)}` });
    }
    expect(placedCustomHtml(validated(document))).toHaveLength(MAX_PLACED_CUSTOM_HTML + 10);
  });
});

describe('the asset parameter of an element (D104.5)', () => {
  it('names an image, SVG, or data asset of the document', () => {
    const font = draft();
    parameter(font, 'series')['value'] = 'asset-font';
    expect(codes(font)).toContain('asset-type-mismatch /definitions/0/nodes/1/parameters/1/value');
    const none = draft();
    parameter(none, 'series')['value'] = 'asset-none';
    expect(codes(none)).toContain(
      'unresolved-asset-reference /definitions/0/nodes/1/parameters/1/value',
    );
  });

  it('is one in a scene too, outside any definition', () => {
    const document = structuredClone(referenceComposition) as Draft;
    const node = document.scenes[0]?.nodes.find(({ type }) => type === 'custom-html');
    if (node === undefined) throw new Error('No element.');
    node['parameters'] = [{ key: 'picture', type: 'asset', value: 'asset-image' }];
    expect(codes(document)).toEqual([]);
  });
});

describe('the binding parameter of an element of 0.40 (D104.5)', () => {
  it('takes an asset input of an image, SVG, or data asset, and no other', () => {
    const audio = draft();
    audio.assets.push({
      id: 'asset-sound',
      type: 'audio',
      contentHash: `sha256:${'1'.repeat(64)}`,
    });
    Object.assign(input(audio, 'series'), { assetType: 'audio', default: 'asset-sound' });
    parameter(audio, 'series')['value'] = 'asset-sound';
    expect(codes(audio)).toContain(
      'binding-type-mismatch /definitions/0/template/bindings/0/inputId',
    );
  });

  it('writes a time input as a number in the element time, and holds only that default', () => {
    const moved = draft();
    // The default 0 is −100000 for an element that starts at 100000.
    parameter(moved, 'zero')['value'] = 0;
    expect(codes(moved)).toEqual(['binding-value-mismatch /definitions/0/template/bindings/2']);
    const colour = draft();
    Object.assign(parameter(colour, 'zero'), { type: 'color', value: '#000000' });
    expect(codes(colour)).toContain(
      'binding-type-mismatch /definitions/0/template/bindings/2/inputId',
    );
  });

  it('writes the time fields of a list as number fields in the element time', () => {
    const moved = draft();
    // The defaults as stored in definition time, not converted.
    parameter(moved, 'beats')['value'] = [
      [
        { key: 'timeUs', type: 'number', value: 500_000 },
        { key: 'level', type: 'number', value: 1 },
      ],
      [
        { key: 'timeUs', type: 'number', value: 1_200_000 },
        { key: 'level', type: 'number', value: 0.6 },
      ],
    ];
    expect(codes(moved)).toEqual(['binding-value-mismatch /definitions/0/template/bindings/1']);
  });

  it('is refused in a document of 0.39, which has neither the pairing nor Custom HTML in a definition', () => {
    const older = { ...draft(), schemaVersion: '0.39' };
    const result = migrateComposition(older);
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.version).toBe('0.39');
    expect(result.versions).toEqual(['0.39']);
  });
});

describe('the time of an element (D104.5)', () => {
  it('is the definition time less the element start, exact and possibly negative', () => {
    expect(elementTimeUs(500_000, 100_000)).toBe(400_000);
    expect(elementTimeUs(0, 100_000)).toBe(-100_000);
    expect(elementTimeUs(Number.MAX_SAFE_INTEGER, 0)).toBe(Number.MAX_SAFE_INTEGER);
    expect(elementTimeUs(-Number.MAX_SAFE_INTEGER, 1)).toBeNull();
  });

  it('turns only the time fields of the items of a list into number fields', () => {
    expect(
      elementTimeItems(
        [
          [
            { key: 'at', type: 'time', value: 300_000 },
            { key: 'label', type: 'text', value: 'one' },
          ],
        ],
        100_000,
      ),
    ).toEqual([
      [
        { key: 'at', type: 'number', value: 200_000 },
        { key: 'label', type: 'text', value: 'one' },
      ],
    ]);
  });
});
