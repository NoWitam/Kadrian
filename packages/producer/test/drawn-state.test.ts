/**
 * The states the keys of segments read without making an instance again at
 * every frame (D92.7), against `evaluateComposition`, the one definition of a
 * state: on every fixture, on every fixture placed as an element by two
 * instances, on nested instances, in and out of order, and with nothing kept.
 * The keys themselves are compared with those written out from
 * `evaluateComposition` frame by frame, and with the keys of `v0.23.0`.
 */
import { evaluateComposition, fontMetrics, type FontMetrics } from '@kadrion/runtime';
import {
  frameCount,
  frameToTimeUs,
  instanceDefinition,
  validateComposition,
  type Composition,
  type ValidatedComposition,
} from '@kadrion/schema';
import * as fixtures from '@kadrion/test-fixtures';
import { describe, expect, it, vi } from 'vitest';

import { drawnStates, MAX_KEPT_CHARACTERS } from '../src/drawn-state.js';
import { canonicalJson, canonicalJsonWith, sha256 } from '../src/manifest.js';
import {
  documentTexts,
  drawnNodes,
  frameRecord,
  keyDocument,
  segmentKeyer,
  segmentKeysWith,
  type SegmentKeyPins,
} from '../src/segment-keys.js';
import { gridSpans, segmentGrid, spanSegments } from '../src/segments.js';

// Counted, not replaced: how often an instance is made is the point of D92.7.
vi.mock('@kadrion/schema', async (original) => {
  const schema = await original<typeof import('@kadrion/schema')>();
  return { ...schema, instanceDefinition: vi.fn(schema.instanceDefinition) };
});

const FONTS: ReadonlyMap<string, FontMetrics> = new Map(
  [
    ...fixtures.generateReferenceAssets().filter(({ id }) => id === 'asset-font'),
    fixtures.generateProportionalFontAsset(),
    fixtures.generateNumeralFontAsset(),
  ].map(({ id, bytes }) => [id, fontMetrics(bytes)]),
);

type Json = Record<string, unknown>;

function valid(document: unknown): ValidatedComposition {
  const result = validateComposition(document);
  if (!result.ok) throw new Error(JSON.stringify(result.errors.slice(0, 3)));
  return result.composition;
}

/** Every fixture document the runtime evaluates, by its name. */
const DOCUMENTS = Object.entries(fixtures as unknown as Json)
  .filter(([name]) => name.endsWith('Composition'))
  .flatMap(([name, document]): [string, ValidatedComposition][] => {
    const result = validateComposition(document);
    return result.ok ? [[name, result.composition]] : [];
  });

/**
 * The first scene of a document as an element of a map, placed by two
 * instances whose lifetimes overlap, the second from the middle of it: the
 * groups, masks, mattes, animations, transitions, and texts of the fixtures
 * inside an instance. `null` where a definition may not hold what the scene
 * holds (a background, D76.1).
 */
function placedTwice(source: ValidatedComposition): ValidatedComposition | null {
  const [scene] = source.scenes;
  if (scene === undefined) return null;
  const half = Math.floor(scene.durationUs / 2);
  const placed = valid(fixtures.nestedComposition);
  const instance = placed.scenes[0]?.nodes.find(({ type }) => type === 'instance');
  const [definition] = placed.definitions;
  if (instance === undefined || definition === undefined) throw new Error('no instance');
  const place = (id: string, startUs: number, sourceStartUs: number, durationUs: number) => ({
    ...instance,
    id,
    definitionId: 'placed-scene',
    ...('inputs' in instance ? { inputs: [] } : {}),
    startUs,
    sourceStartUs,
    durationUs,
  });
  const document = {
    ...(source as Composition),
    clips: [],
    transitions: [],
    durationUs: scene.durationUs,
    definitions: [
      ...source.definitions,
      {
        ...definition,
        id: 'placed-scene',
        width: source.width,
        height: source.height,
        durationUs: scene.durationUs,
        nodes: scene.nodes.filter(({ type }) => type !== 'background'),
        clips: [],
        transitions: scene.transitions,
        template: { inputs: [], bindings: [], conditions: [], repeats: [] },
      },
    ],
    scenes: [
      {
        ...scene,
        nodes: [
          place('placed-a', 0, 0, scene.durationUs - half),
          place('placed-b', half - 1, half, scene.durationUs - half),
        ],
        clips: [],
        transitions: [],
        effects: [],
      },
    ],
  };
  const result = validateComposition(document);
  return result.ok ? result.composition : null;
}

/** The times of `count` frames spread over a document, its first and last frame included. */
function times(composition: ValidatedComposition, count = 24): number[] {
  const frames = frameCount(composition.durationUs, composition.fps);
  const step = Math.max(1, Math.floor(frames / count));
  const found = new Set<number>([frames - 1]);
  for (let frame = 0; frame < frames; frame += step) found.add(frame);
  return [...found].map((frame) => frameToTimeUs(frame, composition.fps));
}

/** What a key reads of a state: its drawn nodes (D92.6), as canonical JSON. */
function read(state: ReturnType<typeof evaluateComposition>): string {
  return canonicalJson({
    ...state,
    scenes: state.scenes.map((scene) => ({ ...scene, nodes: drawnNodes(scene.nodes) })),
  });
}

function expectSameStates(composition: ValidatedComposition, at: readonly number[]): void {
  const kept = drawnStates(composition, FONTS);
  const nothingKept = drawnStates(composition, FONTS, 0);
  for (const timeUs of at) {
    const expected = read(evaluateComposition(composition, timeUs, FONTS));
    expect(read(kept(timeUs)) === expected, `kept, ${String(timeUs)}`).toBe(true);
    expect(read(nothingKept(timeUs)) === expected, `nothing kept, ${String(timeUs)}`).toBe(true);
  }
}

describe('drawnStates (D92.7)', () => {
  it.each(DOCUMENTS)('gives the states of evaluateComposition: %s', (_, composition) => {
    const at = times(composition);
    expectSameStates(composition, at);
    // Out of order: what was asked before changes no state.
    expectSameStates(composition, [...at].reverse());
  });

  it('gives them with the scene of a fixture placed by two instances', () => {
    const placed = DOCUMENTS.flatMap(([name, composition]): [string, ValidatedComposition][] => {
      const document = placedTwice(composition);
      return document === null ? [] : [[name, document]];
    });
    for (const [, document] of placed) expectSameStates(document, times(document));
    // Groups, masks and mattes, animations, transitions, text, and shapes among them.
    expect(placed.map(([name]) => name)).toEqual(
      expect.arrayContaining([
        'captionsComposition',
        'clipTransitionsComposition',
        'compositingComposition',
        'effectsComposition',
        'motionComposition',
        'nestedComposition',
        'shapesComposition',
        'textComposition',
      ]),
    );
  });

  it('modifies nothing of the document', () => {
    const composition = valid(structuredClone(fixtures.nestedComposition));
    const before = canonicalJson(composition);
    const stateAt = drawnStates(composition, FONTS);
    for (const timeUs of times(composition)) stateAt(timeUs);
    expect(canonicalJson(composition)).toBe(before);
  });
});

describe('the texts of the objects of a document (D92.7)', () => {
  it('writes the record of frameRecord, and remembers no object of a state', () => {
    for (const [, composition] of DOCUMENTS) {
      const document = keyDocument(composition);
      const written = documentTexts(document);
      for (const timeUs of times(composition, 4)) {
        const state = evaluateComposition(composition, timeUs, FONTS);
        expect(frameRecord(document, state, written)).toEqual(frameRecord(document, state));
        expect(written.textOf(state)).toBeUndefined();
        for (const scene of state.scenes) {
          for (const node of scene.nodes) expect(written.textOf(node)).toBeUndefined();
        }
      }
      for (const definition of composition.definitions) {
        expect(written.textOf(definition)).toBe(canonicalJson(definition));
      }
    }
  });
});

/** Pins of no build, so that these keys change with what a key reads of a document alone. */
const PINS: SegmentKeyPins = {
  runtime: 'runtime',
  browser: {
    playwrightCore: '1',
    chromiumRevision: '1',
    chromiumVersion: '1',
    args: [],
    locale: 'en-US',
    timezone: 'UTC',
    deviceScaleFactor: 1,
    image: 'image',
    capture: 'fast',
    clear: 'white',
  },
  ffmpeg: {
    release: '1',
    asset: '1',
    archiveSha256: '1',
    ffmpegSha256: '1',
    ffprobeSha256: '1',
    version: '1',
    configuration: '1',
  },
};

/**
 * The hash of the keys of a fixture as `v0.23.0` computed them, `keyVersion` 2
 * on `PINS`: a host reuses the segments it stored under those keys, so a change
 * of one of them needs a new `SEGMENT_KEY_VERSION`.
 */
const KEYS_OF_0_23: readonly (readonly [string, string])[] = [
  ['captionsComposition', '3390c1effae7495c'],
  ['clipTransitionsComposition', '09c08f2fa1eed753'],
  ['compositingComposition', '746fdff0c07d03a0'],
  ['customHtmlComposition', '517c231220777e3d'],
  ['elementMediaComposition', '2975283f2a0c0369'],
  ['elementsComposition', 'b7af341d514131ea'],
  ['motionComposition', 'd116641dae0a6ba6'],
  ['nestedComposition', '1b1a8f37fba7c3e5'],
  ['placedHtmlComposition', 'fe00a06d46003dfc'],
  ['referenceComposition', '1d9ad3923eb88d7e'],
  ['repeatsComposition', '3eddeb82f19ef9a7'],
  ['shapesComposition', '553d4d9f02875f04'],
  ['transitionsComposition', 'c15f156ab52e55fe'],
];

describe('the keys of an earlier version of the Producer (D92.7)', () => {
  it.each(KEYS_OF_0_23)('are those of v0.23.0: %s', (name, expected) => {
    const document = structuredClone((fixtures as unknown as Json)[name]) as Json;
    if (Math.min(document.width as number, document.height as number) < 720) {
      document.width = 1280;
      document.height = 720;
    }
    const { segments } = segmentKeysWith(
      valid(document),
      {},
      { preset: '720p', segmentFrames: 15, fonts: FONTS },
      PINS,
    );
    const text = segments.map(({ key, customHtmlNodeIds }) => key + customHtmlNodeIds.join());
    expect(sha256(text.join('\n')).slice('sha256:'.length, 'sha256:'.length + 16)).toBe(expected);
  });
});

/** The path of a coast of `count` points around the middle of a card, each a different one. */
function coast(count: number, shift = 0): unknown {
  const point = (at: number) => ({
    x: Math.round(160 + (100 + (at % 7)) * Math.cos((at / count) * 2 * Math.PI)) + shift,
    y: Math.round(90 + (60 + (at % 5)) * Math.sin((at / count) * 2 * Math.PI)),
  });
  return {
    kind: 'path',
    fillRule: 'evenodd',
    commands: Array.from({ length: count }, (_, at) => ({
      kind: at === 0 ? 'move' : 'line',
      ...point(at),
    })),
  };
}

/**
 * A film of maps: `count` elements, each three coasts of 1 000 points in a group
 * with a mask, one after another with an overlap, over 60 shapes of the scene
 * itself of which one mattes another.
 */
function filmOfMaps(change: { readonly map?: number } = {}): ValidatedComposition {
  const nested = fixtures.nestedComposition as Composition;
  const shapes = fixtures.shapesComposition as Composition;
  const compositing = fixtures.compositingComposition as Composition;
  const of = (document: Composition, wanted: string) => {
    const found = document.scenes[0]?.nodes.find(({ id }) => id === wanted);
    if (found === undefined) throw new Error(`no node ${wanted}`);
    return found as unknown as Json;
  };
  const [definition] = nested.definitions;
  const morph = { ...of(shapes, 'shape-morph'), animations: [], width: 320, height: 180 };
  const masked = of(compositing, 'mask-shape-photo');
  const group = of(compositing, 'matte-group');
  const durationUs = 4_000_000;
  const maps = [0, 1, 2, 3];
  const moved = {
    id: 'moves',
    property: 'position',
    keyframes: [
      { timeUs: 0, value: { x: 0, y: 0 }, easing: { kind: 'linear' }, ...tangents() },
      { timeUs: 1_000_000, value: { x: 40, y: 9 }, easing: { kind: 'linear' }, ...tangents() },
    ],
    orientToPath: false,
  };
  return valid({
    ...compositing,
    width: 1280,
    height: 720,
    durationUs,
    clips: [],
    transitions: [],
    definitions: maps.map((map) => ({
      ...definition,
      id: `map-${String(map)}`,
      width: 320,
      height: 180,
      durationUs: 2_000_000,
      clips: [],
      transitions: [],
      nodes: [
        {
          ...group,
          id: `land-${String(map)}`,
          startUs: 0,
          durationUs: 2_000_000,
          mask: { ...(masked.mask as Json), animations: [] },
          matte: { kind: 'none' },
          animations: [{ ...moved, id: `land-moves-${String(map)}` }],
          children: [0, 1, 2].map((part) => ({
            ...morph,
            id: `coast-${String(map)}-${String(part)}`,
            geometry: coast(1_000, part + (change.map === map ? 1 : 0)),
          })),
        },
      ],
    })),
    scenes: [
      {
        ...compositing.scenes[0],
        durationUs,
        clips: [],
        transitions: [],
        effects: [],
        nodes: [
          ...Array.from({ length: 60 }, (_, at) => ({
            ...morph,
            id: `mark-${String(at)}`,
            startUs: at * 50_000,
            durationUs: 500_000,
            geometry: coast(8, at),
            ...(at === 9 ? { matte: { ...matteOf(compositing), nodeId: 'mark-8' } } : {}),
          })),
          ...maps.map((map) => ({
            ...of(nested, 'card-left'),
            id: `shows-${String(map)}`,
            definitionId: `map-${String(map)}`,
            startUs: map * 800_000,
            durationUs: 1_000_000 - (map === 3 ? 200_000 : 0),
          })),
        ],
      },
    ],
  });
}

/** What a keyframe of a position holds besides its value (D94.1), as the fixtures write it. */
function tangents(): Json {
  const nodes = (fixtures.referenceComposition as Composition).scenes[0]?.nodes ?? [];
  for (const node of nodes) {
    if (!('animations' in node)) continue;
    const found = node.animations.find(({ property }) => property === 'position');
    const [keyframe] = (found?.keyframes ?? []) as readonly unknown[];
    if (keyframe === undefined) continue;
    return Object.fromEntries(
      Object.entries(keyframe as Json).filter(
        ([key]) => !['timeUs', 'value', 'easing'].includes(key),
      ),
    );
  }
  return {};
}

function matteOf(document: Composition): Json {
  for (const node of document.scenes[0]?.nodes ?? []) {
    if ('matte' in node && node.matte.kind === 'node') return node.matte;
  }
  throw new Error('no matte');
}

describe('the keys of a film of maps (D92.7)', () => {
  const settings = { preset: '720p', segmentFrames: 15, fonts: FONTS } as const;

  it('are the keys of the records written out frame by frame', () => {
    const composition = filmOfMaps();
    const document = keyDocument(composition);
    const { segments } = segmentKeysWith(composition, {}, settings, PINS);
    const whole = documentTexts(document);
    const stateAt = drawnStates(composition, FONTS);
    for (const { firstFrame } of segments) {
      const timeUs = frameToTimeUs(firstFrame, composition.fps);
      const state = evaluateComposition(composition, timeUs, FONTS);
      expect(
        canonicalJsonWith(frameRecord(document, stateAt(timeUs), whole), whole.textOf) ===
          canonicalJson(frameRecord(document, state)),
      ).toBe(true);
    }
  });

  it('change where a changed map is shown, and nowhere else', () => {
    const keys = (composition: ValidatedComposition) =>
      segmentKeysWith(composition, {}, settings, PINS).segments.map(({ key }) => key);
    const before = keys(filmOfMaps());
    expect(keys(filmOfMaps())).toEqual(before);
    const after = keys(filmOfMaps({ map: 2 }));
    // shows-2 lives from 1.6 s to 2.6 s: frames 48 to 77 at 30 fps, segments 3 to 5.
    expect(before.flatMap((key, at) => (key === after[at] ? [] : [at]))).toEqual([3, 4, 5]);
  });

  it('do not depend on which segment is asked for first', () => {
    const composition = filmOfMaps();
    const keyOf = segmentKeyer(composition, settings, PINS);
    const grid = segmentGrid(composition, settings.segmentFrames, {});
    const all = spanSegments(grid, gridSpans(composition, grid, undefined));
    const reversed = [...all].reverse().map((segment) => keyOf(segment).key);
    const inOrder = segmentKeysWith(composition, {}, settings, PINS).segments;
    expect(reversed.reverse()).toEqual(inOrder.map(({ key }) => key));
  });

  it('make an instance once while it is shown, and at every frame above the bound', () => {
    const composition = filmOfMaps();
    const made = (maxKept: number, at: readonly number[]) => {
      vi.mocked(instanceDefinition).mockClear();
      const stateAt = drawnStates(composition, FONTS, maxKept);
      for (const timeUs of at) stateAt(timeUs);
      // The runtime reads the document without the nodes of its definitions.
      return vi
        .mocked(instanceDefinition)
        .mock.calls.filter(([document]) => document === composition)
        .map(([, { id }]) => id);
    };
    const frames = Array.from({ length: 90 }, (_, frame) => frameToTimeUs(frame, 30));
    expect(made(MAX_KEPT_CHARACTERS, frames)).toEqual(['shows-0', 'shows-1', 'shows-2', 'shows-3']);
    // At 0.8 to 1 s two maps are shown: a bound one of them fits keeps the first only.
    const both = frames.filter((timeUs) => timeUs >= 800_000 && timeUs < 1_000_000);
    const characters = JSON.stringify(
      instanceDefinition(composition, shownFirst(composition))?.nodes,
    ).length;
    expect(made(characters, both)).toEqual(['shows-0', ...both.map(() => 'shows-1')]);
    expect(made(0, both)).toHaveLength(2 * both.length);
  });
});

function shownFirst(composition: ValidatedComposition) {
  const found = composition.scenes[0]?.nodes.find(({ id }) => id === 'shows-0');
  if (found?.type !== 'instance') throw new Error('no instance');
  return found;
}
