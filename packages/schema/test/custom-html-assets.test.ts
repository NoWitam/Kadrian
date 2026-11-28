/**
 * Assets and a list parameter of a Custom HTML element in the schema (D94.3,
 * D94.4): `assetIds` lists image, SVG, data, and script assets, each once; a
 * data or script asset serves a Custom HTML element only; a list parameter
 * holds at most 10 000 items of text, number, boolean, and colour fields, each
 * item with the fields of the first; and a list input fills a list parameter
 * through a binding, item by item, as the parameter stores it.
 */
import { referenceComposition } from '@kadrion/test-fixtures';
import { describe, expect, it } from 'vitest';

import { validateComposition, type ValidatedComposition } from '../src/index.js';
import { instantiateTemplate } from '../src/template.js';

type Draft = {
  assets: Record<string, unknown>[];
  scenes: { nodes: Record<string, unknown>[] }[];
  template: { inputs: unknown[]; bindings: unknown[] };
};

const HASH = `sha256:${'a'.repeat(64)}`;

function draft(edit: (element: Record<string, unknown>, document: Draft) => void): Draft {
  const document = structuredClone(referenceComposition) as Draft;
  document.assets.push(
    { id: 'asset-svg', type: 'svg', contentHash: HASH },
    { id: 'asset-data', type: 'data', contentHash: HASH },
    { id: 'asset-script', type: 'script', contentHash: HASH },
  );
  const element = document.scenes[0]?.nodes.find((node) => node['id'] === 'node-custom-html');
  if (element === undefined) throw new Error('No element.');
  edit(element, document);
  return document;
}

function errorsOf(document: unknown): { code: string; path: string }[] {
  const result = validateComposition(document);
  return result.ok ? [] : result.errors.map(({ code, path }) => ({ code, path }));
}

function validated(document: unknown): ValidatedComposition {
  const result = validateComposition(document);
  if (!result.ok) throw new Error(JSON.stringify(result.errors));
  return result.composition;
}

const ELEMENT = '/scenes/0/nodes/3';

const row = (label: string, value: number): unknown[] => [
  { key: 'label', type: 'text', value: label },
  { key: 'value', type: 'number', value },
  { key: 'shown', type: 'boolean', value: true },
  { key: 'color', type: 'color', value: '#12b76a' },
];

describe('the assets of a Custom HTML element (D94.3)', () => {
  it('lists image, SVG, data, and script assets in any order', () => {
    const document = draft((element) => {
      element['assetIds'] = ['asset-script', 'asset-data', 'asset-svg', 'asset-image'];
    });
    expect(errorsOf(document)).toEqual([]);
  });

  it('keeps data and script assets to Custom HTML: an image or a mask of one is refused', () => {
    const document = draft((_, whole) => {
      const group = whole.scenes[0]?.nodes[1] as { children: Record<string, unknown>[] };
      const image = group.children[0];
      if (image === undefined) throw new Error('No image.');
      image['assetId'] = 'asset-script';
    });
    expect(errorsOf(document)).toEqual([
      { code: 'asset-type-mismatch', path: '/scenes/0/nodes/1/children/0/assetId' },
    ]);
  });

  it('refuses a data asset among the fonts, and a font among the assets', () => {
    const document = draft((element) => {
      element['fontAssetIds'] = ['asset-data'];
      element['assetIds'] = ['asset-font'];
    });
    expect(errorsOf(document)).toEqual([
      { code: 'asset-type-mismatch', path: `${ELEMENT}/assetIds/0` },
      { code: 'asset-type-mismatch', path: `${ELEMENT}/fontAssetIds/0` },
    ]);
  });
});

describe('a list parameter (D94.4)', () => {
  it('holds items of text, number, boolean, and colour fields', () => {
    const document = draft((element) => {
      element['parameters'] = [{ key: 'rows', type: 'list', value: [row('a', 1), row('b', 2)] }];
    });
    expect(errorsOf(document)).toEqual([]);
    const empty = draft((element) => {
      element['parameters'] = [{ key: 'rows', type: 'list', value: [] }];
    });
    expect(errorsOf(empty)).toEqual([]);
  });

  it('holds at most 10 000 items', () => {
    const at = (count: number): Draft =>
      draft((element) => {
        element['parameters'] = [
          {
            key: 'rows',
            type: 'list',
            value: Array.from({ length: count }, () => [{ key: 'n', type: 'number', value: 1 }]),
          },
        ];
      });
    expect(errorsOf(at(10_000))).toEqual([]);
    expect(errorsOf(at(10_001)).length).toBeGreaterThan(0);
  });

  it('refuses a field of another type, or with a key of no parameter name', () => {
    for (const field of [
      { key: 'photo', type: 'image', value: HASH },
      { key: 'nested', type: 'list', value: [] },
      { key: 'bad key', type: 'text', value: '' },
      { key: 'color', type: 'color', value: 'orange' },
    ]) {
      const document = draft((element) => {
        element['parameters'] = [{ key: 'rows', type: 'list', value: [[field]] }];
      });
      expect(errorsOf(document).length, JSON.stringify(field)).toBeGreaterThan(0);
    }
  });

  it('refuses an item whose fields differ from the first in their keys, order, or types', () => {
    const uneven = (second: unknown[]): { code: string; path: string }[] =>
      errorsOf(
        draft((element) => {
          element['parameters'] = [{ key: 'rows', type: 'list', value: [row('a', 1), second] }];
        }),
      );
    const expected = [{ code: 'parameter-list-invalid', path: `${ELEMENT}/parameters/0/value/1` }];
    expect(uneven(row('b', 2).slice(0, 3))).toEqual(expected);
    expect(uneven([...row('b', 2)].reverse())).toEqual(expected);
    expect(
      uneven([
        { key: 'label', type: 'text', value: 'b' },
        { key: 'value', type: 'text', value: '2' },
        { key: 'shown', type: 'boolean', value: true },
        { key: 'color', type: 'color', value: '#12b76a' },
      ]),
    ).toEqual(expected);
  });
});

describe('a list input bound to a list parameter (D94.4)', () => {
  const FIELDS = [
    { key: 'label', type: 'text', minLength: 0, maxLength: 20 },
    { key: 'value', type: 'number', minimum: 0, maximum: 100 },
  ];
  const DEFAULT = [
    [
      { key: 'label', type: 'text', value: 'a' },
      { key: 'value', type: 'number', value: 1 },
    ],
  ];

  function bound(fields: unknown[] = FIELDS, value: unknown = DEFAULT): Draft {
    return draft((element, document) => {
      element['parameters'] = [{ key: 'rows', type: 'list', value }];
      document.template.inputs.push({
        id: 'rows',
        type: 'list',
        minItems: 0,
        maxItems: 10,
        fields,
        default: DEFAULT,
      });
      document.template.bindings.push({
        id: 'bind-rows',
        kind: 'parameter',
        nodeId: 'node-custom-html',
        key: 'rows',
        inputId: 'rows',
      });
    });
  }

  it('holds the default of its input, and takes its items as the parameter stores them', () => {
    const template = validated(bound());
    const result = instantiateTemplate(template, {
      rows: [
        { value: 7, label: 'x' },
        { label: 'y', value: 8 },
      ],
    });
    if (!result.ok) throw new Error(JSON.stringify(result.errors));
    const element = result.composition.scenes[0]?.nodes.find(
      (node) => node.id === 'node-custom-html',
    );
    if (element?.type !== 'custom-html') throw new Error('No element.');
    expect(JSON.stringify(element.parameters)).toBe(
      JSON.stringify([
        {
          key: 'rows',
          type: 'list',
          value: [
            [
              { key: 'label', type: 'text', value: 'x' },
              { key: 'value', type: 'number', value: 7 },
            ],
            [
              { key: 'label', type: 'text', value: 'y' },
              { key: 'value', type: 'number', value: 8 },
            ],
          ],
        },
      ]),
    );
    expect(validateComposition(result.composition).ok).toBe(true);
  });

  it('refuses a list input with a field of an asset type, and a parameter that does not hold the default', () => {
    const codes = (document: unknown): string[] => errorsOf(document).map(({ code }) => code);
    expect(
      codes(
        bound([{ key: 'photo', type: 'image' }], [[{ key: 'photo', type: 'text', value: HASH }]]),
      ),
    ).toContain('binding-type-mismatch');
    expect(codes(bound(FIELDS, []))).toContain('binding-value-mismatch');
  });
});
