/**
 * The host's media in elements in the schema (D104.1, D104.2): an asset input
 * and its values, of each asset type, and the binding `asset-id`; a time input,
 * whose value is a time of the instance's holder converted into definition
 * time, and the binding `cue`, which moves a node, everything under it, and
 * their keyframes; the refusals of each; and an instantiation that does not
 * depend on what was instantiated before.
 */
import { elementMediaComposition, elementsComposition } from '@kadrion/test-fixtures';
import { describe, expect, it } from 'vitest';

import {
  instanceDefinition,
  validateComposition,
  type Composition,
  type InstanceNode,
  type ValidatedComposition,
} from '../src/index.js';
import { holderToDefinitionUs } from '../src/template-fill.js';

function validated(input: unknown): ValidatedComposition {
  const result = validateComposition(input);
  if (!result.ok) throw new Error(JSON.stringify(result.errors, null, 2));
  return result.composition;
}

const media = validated(elementMediaComposition);

type Mutable = Record<string, unknown>;
type Draft = Mutable & {
  assets: Mutable[];
  scenes: { nodes: Mutable[] }[];
  definitions: (Mutable & {
    id: string;
    nodes: Mutable[];
    clips: Mutable[];
    template: { inputs: Mutable[]; bindings: Mutable[] } & Mutable;
  })[];
  template: { inputs: Mutable[] } & Mutable;
};

function draft(): Draft {
  return structuredClone(elementMediaComposition) as Draft;
}

function card(document: Draft): Draft['definitions'][number] {
  const found = document.definitions[0];
  if (found === undefined) throw new Error('No card.');
  return found;
}

function sceneNode(document: Draft, id: string): Mutable {
  const found = document.scenes[0]?.nodes.find((node) => node['id'] === id);
  if (found === undefined) throw new Error(`No node ${id}.`);
  return found;
}

function instanceOf(document: Composition, id: string): InstanceNode {
  const found = document.scenes[0]?.nodes.find((node) => node.id === id);
  if (found?.type !== 'instance') throw new Error(`No instance ${id}.`);
  return found;
}

/** The codes and paths of the errors of a document, or none. */
function errorsOf(document: unknown): { code: string; path: string }[] {
  const result = validateComposition(document);
  return result.ok ? [] : result.errors.map(({ code, path }) => ({ code, path }));
}

/** The start of each node an instance shows, and the times of its keyframes. */
function timesOf(document: Composition, id: string): [string, number, number[]][] {
  const shown = instanceDefinition(document, instanceOf(document, id));
  return (shown?.nodes ?? []).map((node) => [
    node.id,
    node.startUs,
    'animations' in node
      ? node.animations.flatMap(({ keyframes }) => keyframes.map(({ timeUs }) => timeUs))
      : [],
  ]);
}

const hash = (digit: string): string => `sha256:${digit.repeat(64)}`;
const OTHER_ASSETS = [
  { id: 'asset-drawing', type: 'svg', contentHash: hash('1') },
  { id: 'asset-movie', type: 'video', contentHash: hash('2') },
  { id: 'asset-table', type: 'data', contentHash: hash('3') },
];

describe('an asset input of an element (D104.1)', () => {
  it('shows each instance with its own assets, and the defaults where it gives none', () => {
    const assetsOf = (id: string): string[] => {
      const shown = instanceDefinition(media, instanceOf(media, id));
      return [
        ...(shown?.nodes ?? []).flatMap((node) => ('assetId' in node ? [node.assetId] : [])),
        ...(shown?.clips ?? []).map(({ assetId }) => assetId),
      ];
    };
    expect(assetsOf('card-a')).toEqual(['asset-image', 'asset-audio']);
    expect(assetsOf('card-b')).toEqual(['asset-photo-b', 'asset-tone-b']);
    expect(assetsOf('card-c')).toEqual(['asset-photo-c', 'asset-tone-c']);
  });

  it.each([
    ['svg', 'asset-drawing'],
    ['video', 'asset-movie'],
    ['data', 'asset-table'],
    ['image', 'asset-photo-b'],
    ['audio', 'asset-tone-b'],
  ])(
    'takes an input of the asset type %s whose default and values are of that type',
    (assetType, assetId) => {
      const document = draft();
      document.assets.push(...OTHER_ASSETS);
      card(document).template.inputs.push({
        id: 'extra',
        type: 'asset',
        assetType,
        default: assetId,
      });
      sceneNode(document, 'card-a')['inputs'] = [
        { inputId: 'extra', type: 'asset', value: assetId },
      ];
      expect(errorsOf(document)).toEqual([]);
    },
  );

  it('refuses a default nobody declares or of another type, at the default', () => {
    const document = draft();
    const [photo, sound] = card(document).template.inputs;
    if (photo === undefined || sound === undefined) throw new Error('No inputs.');
    photo['default'] = 'asset-missing';
    sound['default'] = 'asset-image';
    // The bound targets hold the defaults as they were, so the bindings disagree too.
    expect(errorsOf(document)).toEqual([
      { code: 'unresolved-asset-reference', path: '/definitions/0/template/inputs/0/default' },
      { code: 'asset-type-mismatch', path: '/definitions/0/template/inputs/1/default' },
      { code: 'binding-value-mismatch', path: '/definitions/0/template/bindings/0' },
      { code: 'binding-value-mismatch', path: '/definitions/0/template/bindings/1' },
    ]);
  });

  it('refuses a value nobody declares or of another type, at the value', () => {
    const document = draft();
    sceneNode(document, 'card-b')['inputs'] = [
      { inputId: 'cue', type: 'time', value: 500_000 },
      { inputId: 'photo', type: 'asset', value: 'asset-missing' },
      { inputId: 'sound', type: 'asset', value: 'asset-photo-b' },
    ];
    expect(errorsOf(document)).toEqual([
      { code: 'unresolved-asset-reference', path: '/scenes/0/nodes/2/inputs/1/value' },
      { code: 'asset-type-mismatch', path: '/scenes/0/nodes/2/inputs/2/value' },
    ]);
  });

  it('refuses a value that is no ID, and a time given to an asset input', () => {
    const document = draft();
    sceneNode(document, 'card-b')['inputs'] = [{ inputId: 'photo', type: 'time', value: 0 }];
    expect(errorsOf(document).map(({ code }) => code)).toEqual(['instance-input-invalid']);
    sceneNode(document, 'card-b')['inputs'] = [{ inputId: 'photo', type: 'asset', value: '' }];
    expect(errorsOf(document).length).toBeGreaterThan(0);
  });

  it('still refuses the inputs image, video, and audio in an element', () => {
    const document = draft();
    card(document).template.inputs.push({ id: 'picture', type: 'image', default: hash('4') });
    expect(errorsOf(document).map(({ code }) => code)).toContain('element-asset-input');
  });

  it('refuses an asset input, a time input, and a time field in a document template', () => {
    for (const input of [
      { id: 'doc-photo', type: 'asset', assetType: 'image', default: 'asset-image' },
      { id: 'doc-cue', type: 'time', default: 0 },
      {
        id: 'doc-cues',
        type: 'list',
        minItems: 0,
        maxItems: 4,
        fields: [{ key: 'at', type: 'time' }],
        default: [],
      },
    ]) {
      const document = draft();
      document.template.inputs = [input];
      expect(errorsOf(document), input.id).toEqual([
        { code: 'template-input-invalid', path: '/template/inputs/0' },
      ]);
    }
  });
});

describe('the binding asset-id (D104.1)', () => {
  it('writes an svg into an image node', () => {
    const document = draft();
    document.assets.push(...OTHER_ASSETS);
    const [photo] = card(document).template.inputs;
    if (photo === undefined) throw new Error('No input.');
    photo['assetType'] = 'svg';
    photo['default'] = 'asset-drawing';
    const image = card(document).nodes[1];
    if (image === undefined) throw new Error('No image.');
    image['assetId'] = 'asset-drawing';
    sceneNode(document, 'card-b')['inputs'] = [];
    sceneNode(document, 'card-c')['inputs'] = [];
    expect(errorsOf(document)).toEqual([]);
  });

  it.each([
    [
      'a node with no asset',
      { targetId: 'card-title', slot: 'asset', inputId: 'photo' },
      { code: 'binding-type-mismatch', path: '/definitions/0/template/bindings/3/slot' },
    ],
    [
      'the slot alpha of an image node',
      { targetId: 'card-photo', slot: 'alpha', inputId: 'photo' },
      { code: 'binding-type-mismatch', path: '/definitions/0/template/bindings/3/slot' },
    ],
    [
      'an input of another asset type',
      { targetId: 'card-photo', slot: 'asset', inputId: 'sound' },
      { code: 'binding-type-mismatch', path: '/definitions/0/template/bindings/3/inputId' },
    ],
    [
      'an input that is no asset input',
      { targetId: 'card-photo', slot: 'asset', inputId: 'cue' },
      { code: 'binding-type-mismatch', path: '/definitions/0/template/bindings/3/inputId' },
    ],
    [
      'a target nobody declares',
      { targetId: 'card-missing', slot: 'asset', inputId: 'photo' },
      { code: 'unresolved-target-reference', path: '/definitions/0/template/bindings/3/targetId' },
    ],
    [
      'a slot already bound',
      { targetId: 'card-sound', slot: 'asset', inputId: 'sound' },
      { code: 'duplicate-binding-target', path: '/definitions/0/template/bindings/3' },
    ],
  ])('refuses %s', (_, fields, error) => {
    const document = draft();
    card(document).template.bindings.push({ id: 'extra', kind: 'asset-id', ...fields });
    expect(errorsOf(document)).toEqual([error]);
  });

  it('refuses a slot that does not hold the default', () => {
    const document = draft();
    const clip = card(document).clips[0];
    if (clip === undefined) throw new Error('No clip.');
    clip['assetId'] = 'asset-tone-b';
    expect(errorsOf(document)).toEqual([
      { code: 'binding-value-mismatch', path: '/definitions/0/template/bindings/1' },
    ]);
  });
});

describe('a time input and the binding cue (D104.2)', () => {
  it('converts a time of the holder by the own fields of the instance, at both ends and below 0', () => {
    const instance = { startUs: 1_000_000, sourceStartUs: 200_000 };
    expect(holderToDefinitionUs(instance, 1_000_000)).toBe(200_000);
    expect(holderToDefinitionUs(instance, 3_000_000)).toBe(2_200_000);
    expect(holderToDefinitionUs(instance, 0)).toBe(-800_000);
  });

  it('starts the cued title on the time each instance gives, its keyframes with it', () => {
    expect(timesOf(media, 'card-a')[2]).toEqual([
      'card-a/card-title',
      1_000_000,
      [1_000_000, 1_300_000],
    ]);
    expect(timesOf(media, 'card-b')[2]).toEqual(['card-b/card-title', 500_000, [500_000, 800_000]]);
    // card-c skips 0.2 s of its definition: 1.7 s of the scene is 1.9 s of the definition.
    expect(timesOf(media, 'card-c')[2]).toEqual([
      'card-c/card-title',
      1_900_000,
      [1_900_000, 2_200_000],
    ]);
    // Nothing else moves.
    for (const id of ['card-a', 'card-b', 'card-c']) {
      expect(
        timesOf(media, id)
          .slice(0, 2)
          .map(([, startUs]) => startUs),
      ).toEqual([0, 0]);
    }
  });

  it('keeps the cue on its scene time when the instance moves', () => {
    const document = draft();
    const moved = sceneNode(document, 'card-c');
    moved['startUs'] = 500_000;
    moved['durationUs'] = 2_500_000;
    // 1.7 s of the scene is now 1.4 s of the definition.
    expect(timesOf(validated(document), 'card-c')[2]?.[1]).toBe(1_400_000);
  });

  it('converts a time of an outer definition for an instance nested in it', () => {
    const document = draft();
    const inner = structuredClone(sceneNode(document, 'card-b'));
    inner['id'] = 'card-inner';
    inner['startUs'] = 300_000;
    inner['durationUs'] = 2_000_000;
    inner['sourceStartUs'] = 100_000;
    inner['inputs'] = [{ inputId: 'cue', type: 'time', value: 1_000_000 }];
    const outer = structuredClone(card(document)) as Mutable;
    outer['id'] = 'outer';
    outer['nodes'] = [inner];
    outer['clips'] = [];
    outer['template'] = { inputs: [], bindings: [], conditions: [], repeats: [] };
    document.definitions.push(outer as Draft['definitions'][number]);
    const valid = validated(document);
    const held = valid.definitions[1]?.nodes[0];
    if (held?.type !== 'instance') throw new Error('No nested instance.');
    // 1 s of the outer definition, 0.7 s into the instance, 0.1 s skipped: 0.8 s.
    expect(instanceDefinition(valid, held)?.nodes[2]?.startUs).toBe(800_000);
  });

  it('moves a cued group, its children, and all their keyframes', () => {
    const document = draft();
    const definition = card(document);
    const [background, photo, title] = definition.nodes;
    if (background === undefined || photo === undefined || title === undefined) {
      throw new Error('No nodes.');
    }
    const child: Mutable = { ...structuredClone(photo), startUs: 1_200_000, durationUs: 600_000 };
    child['animations'] = [
      {
        id: 'child-opacity',
        property: 'opacity',
        keyframes: [
          { timeUs: 1_200_000, value: 0, easing: { kind: 'linear' } },
          { timeUs: 1_500_000, value: 1, easing: { kind: 'linear' } },
        ],
      },
    ];
    // The title's transform, lifetime, and animation, without the fields of a text.
    const textOnly = [
      'text',
      'number',
      'fontAssetId',
      'fontSize',
      'frame',
      'color',
      'style',
      'textAnimations',
    ];
    const group: Mutable = {
      ...Object.fromEntries(Object.entries(title).filter(([key]) => !textOnly.includes(key))),
      id: 'card-group',
      type: 'group',
      children: [{ ...child, id: 'card-group-photo' }],
    };
    definition.nodes = [background, photo, group];
    definition.template.bindings[2] = {
      id: 'card-title-cue',
      kind: 'cue',
      nodeId: 'card-group',
      inputId: 'cue',
    };
    const valid = validated(document);
    const shown = instanceDefinition(valid, instanceOf(valid, 'card-b'));
    const moved = shown?.nodes[2];
    if (moved?.type !== 'group') throw new Error('No group.');
    expect([moved.startUs, moved.animations[0]?.keyframes.map(({ timeUs }) => timeUs)]).toEqual([
      500_000,
      [500_000, 800_000],
    ]);
    const [inner] = moved.children;
    expect([inner?.startUs, inner?.animations[0]?.keyframes.map(({ timeUs }) => timeUs)]).toEqual([
      700_000,
      [700_000, 1_000_000],
    ]);
  });

  it('refuses a time that takes the cued node below 0, at the values', () => {
    const document = draft();
    const moved = sceneNode(document, 'card-b');
    moved['startUs'] = 1_000_000;
    moved['durationUs'] = 2_000_000;
    const errors = errorsOf(document);
    expect(errors.length).toBeGreaterThan(0);
    for (const error of errors) {
      expect(error).toEqual({ code: 'instance-input-invalid', path: '/scenes/0/nodes/2/inputs' });
    }
  });

  it('refuses a cue on an input that is no time input', () => {
    const document = draft();
    card(document).template.bindings[2] = {
      id: 'card-title-cue',
      kind: 'cue',
      nodeId: 'card-title',
      inputId: 'photo',
    };
    expect(errorsOf(document)).toContainEqual({
      code: 'binding-type-mismatch',
      path: '/definitions/0/template/bindings/2/inputId',
    });
  });

  it('refuses a cue on a captions node, whose words are bound by words', () => {
    const document = draft();
    const speech = (elementsComposition as Draft).definitions.find(({ id }) => id === 'speech');
    const words = speech?.nodes.find((node) => node['type'] === 'captions');
    if (words === undefined) throw new Error('No captions.');
    card(document).nodes.push({ ...structuredClone(words), id: 'card-words', startUs: 1_000_000 });
    card(document).template.bindings[2] = {
      id: 'card-title-cue',
      kind: 'cue',
      nodeId: 'card-words',
      inputId: 'cue',
    };
    expect(errorsOf(document).filter(({ code }) => code === 'binding-type-mismatch')).toEqual([
      { code: 'binding-type-mismatch', path: '/definitions/0/template/bindings/2/nodeId' },
    ]);
  });

  it('refuses a cued node whose start is not the default', () => {
    const document = draft();
    const title = card(document).nodes[2];
    if (title === undefined) throw new Error('No title.');
    title['startUs'] = 900_000;
    expect(errorsOf(document)).toContainEqual({
      code: 'binding-value-mismatch',
      path: '/definitions/0/template/bindings/2',
    });
  });

  it('refuses a time value that is no integer', () => {
    const document = draft();
    sceneNode(document, 'card-b')['inputs'] = [{ inputId: 'cue', type: 'time', value: 0.5 }];
    expect(errorsOf(document).length).toBeGreaterThan(0);
  });
});

describe('the instantiation of an element with media (D104.8)', () => {
  it('gives the same result whatever was asked before, and a value of its own each time', () => {
    const fresh = JSON.stringify(
      instanceDefinition(
        validated(elementMediaComposition),
        instanceOf(validated(elementMediaComposition), 'card-c'),
      ),
    );
    for (const id of ['card-a', 'card-b', 'card-c', 'card-a']) {
      instanceDefinition(media, instanceOf(media, id));
    }
    const first = instanceDefinition(media, instanceOf(media, 'card-c')) as unknown as Mutable;
    expect(JSON.stringify(first)).toBe(fresh);
    first['nodes'] = [];
    expect(JSON.stringify(instanceDefinition(media, instanceOf(media, 'card-c')))).toBe(fresh);
  });

  it('judges two instances whose times land alike by one verdict, and each by its own', () => {
    const document = draft();
    // card-c at 1.9 s of the definition; card-b given 1.9 s of the scene lands there too.
    sceneNode(document, 'card-b')['inputs'] = [
      { inputId: 'cue', type: 'time', value: 1_900_000 },
      { inputId: 'photo', type: 'asset', value: 'asset-photo-c' },
      { inputId: 'sound', type: 'asset', value: 'asset-tone-c' },
    ];
    const valid = validated(document);
    expect(timesOf(valid, 'card-b')[2]?.[1]).toBe(1_900_000);
    expect(timesOf(valid, 'card-c')[2]?.[1]).toBe(1_900_000);
  });
});
