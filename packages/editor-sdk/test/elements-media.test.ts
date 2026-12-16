/**
 * The commands of elements with the host's media (D104.1, D104.2, D104.6): the
 * asset and time values of an instance set, cleared, and undone to the same
 * bytes; an asset named by a value or a default is in use; a move of an
 * instance that takes a cue out of its definition is refused, then accepted in
 * one transaction with the new value; and the checks of the bus of D104.6 —
 * the asset of a value, the media facts, sampled range, and alpha of a video a
 * value places, the bound of placements, and `binding-in-use` on a bound slot,
 * parameter, or cue — with the definition times `describeDocument` states.
 */
import type { ValidatedComposition } from '@kadrion/schema';
import {
  comparisonComposition,
  elementMediaComposition,
  placedHtmlComposition,
} from '@kadrion/test-fixtures';
import { describe, expect, it } from 'vitest';

import {
  applyCommand,
  createCommandBus,
  describeDocument,
  type Command,
  type MediaFactsLookup,
} from '../src/index.js';

import { codeOf, errorOf, json, validated } from './support.js';

const media = validated(elementMediaComposition);

/**
 * The facts of every sound of the fixture, 10 s each: a placed audio clip reads
 * source time, so a command that changes what it hears needs them (D49.6, D52.4).
 */
const SOUNDS = new Set(
  media.assets.filter(({ type }) => type === 'audio').map(({ contentHash }) => contentHash),
);
const mediaFacts: MediaFactsLookup = (contentHash) =>
  SOUNDS.has(contentHash) ? { type: 'audio', durationUs: 10_000_000 } : null;
const withFacts = { mediaFacts };

interface Instance {
  id: string;
  startUs: number;
  durationUs: number;
  inputs: { inputId: string; type: string; value: unknown }[];
}

function instance(document: unknown, id: string): Instance {
  const nodes = (document as { scenes: { nodes: Instance[] }[] }).scenes[0]?.nodes ?? [];
  const found = nodes.find((node) => node.id === id);
  if (found === undefined) throw new Error(`No instance ${id}.`);
  return found;
}

/** Applies a command and its inverse, checks the restored text, and returns the edited document. */
function roundTrip(document: ValidatedComposition, command: Command): ValidatedComposition {
  const result = applyCommand(document, command, withFacts);
  expect(result.inverse).not.toBeNull();
  const restored = applyCommand(result.document, result.inverse as Command, withFacts).document;
  expect(json(restored)).toBe(json(document));
  return result.document;
}

describe('SetInstanceInput and ClearInstanceInput with assets and times (D104)', () => {
  it('replaces an asset value, and undoes it to the same bytes', () => {
    const edited = roundTrip(media, {
      type: 'SetInstanceInput',
      instanceId: 'card-b',
      input: { inputId: 'photo', type: 'asset', value: 'asset-photo-c' },
    });
    expect(instance(edited, 'card-b').inputs).toEqual([
      { inputId: 'cue', type: 'time', value: 500_000 },
      { inputId: 'photo', type: 'asset', value: 'asset-photo-c' },
      { inputId: 'sound', type: 'asset', value: 'asset-tone-b' },
    ]);
  });

  it('inserts a time value in the order of the input IDs, and clears it as its inverse', () => {
    const command: Command = {
      type: 'SetInstanceInput',
      instanceId: 'card-a',
      input: { inputId: 'cue', type: 'time', value: 1_500_000 },
    };
    const result = applyCommand(media, command, withFacts);
    expect(instance(result.document, 'card-a').inputs).toEqual([
      { inputId: 'cue', type: 'time', value: 1_500_000 },
    ]);
    expect(result.inverse).toEqual({
      type: 'ClearInstanceInput',
      instanceId: 'card-a',
      inputId: 'cue',
    });
    roundTrip(media, command);
  });

  it('clears an asset and a time value, which take their defaults, and undoes both', () => {
    const bus = createCommandBus(media, withFacts);
    bus.dispatchTransaction([
      { type: 'ClearInstanceInput', instanceId: 'card-c', inputId: 'photo' },
      { type: 'ClearInstanceInput', instanceId: 'card-c', inputId: 'cue' },
    ]);
    expect(instance(bus.getDocument(), 'card-c').inputs).toEqual([
      { inputId: 'sound', type: 'asset', value: 'asset-tone-c' },
    ]);
    bus.undo();
    expect(json(bus.getDocument())).toBe(json(media));
  });

  it.each([
    [
      'an asset nobody declares',
      { inputId: 'photo', type: 'asset', value: 'asset-missing' },
      'unknown-asset',
    ],
    [
      'an asset of another type',
      { inputId: 'photo', type: 'asset', value: 'asset-tone-b' },
      'asset-type-mismatch',
    ],
    ['a time that is no integer', { inputId: 'cue', type: 'time', value: 1.5 }, 'invalid-result'],
    [
      'a time of another type of input',
      { inputId: 'photo', type: 'time', value: 0 },
      'invalid-result',
    ],
  ])('refuses %s, and changes nothing', (_, input, expected) => {
    const bus = createCommandBus(media, withFacts);
    const before = bus.getDocument();
    const code = codeOf(() =>
      bus.dispatch({ type: 'SetInstanceInput', instanceId: 'card-c', input }),
    );
    expect(code).toBe(expected);
    expect(bus.getDocument()).toBe(before);
  });

  it('needs the facts of a sound that a placed audio clip hears anew', () => {
    const error = errorOf(() =>
      applyCommand(media, {
        type: 'SetInstanceInput',
        instanceId: 'card-b',
        input: { inputId: 'sound', type: 'asset', value: 'asset-tone-c' },
      }),
    );
    expect(error.code).toBe('media-facts-missing');
  });
});

describe('RemoveAsset and the assets of elements (D104.1)', () => {
  it('names the instances whose values use an asset', () => {
    const error = errorOf(() =>
      applyCommand(media, { type: 'RemoveAsset', assetId: 'asset-photo-b' }),
    );
    expect(error.code).toBe('asset-in-use');
    expect(error.details).toEqual(['card-b']);
  });

  it('names the definition whose default uses an asset, and the bound node that holds it', () => {
    const error = errorOf(() =>
      applyCommand(media, { type: 'RemoveAsset', assetId: 'asset-image' }),
    );
    expect(error.code).toBe('asset-in-use');
    expect(error.details).toEqual(['card', 'card-photo']);
  });

  it('removes an asset once no value uses it, undone with the value', () => {
    const bus = createCommandBus(media, withFacts);
    bus.dispatchTransaction([
      { type: 'ClearInstanceInput', instanceId: 'card-c', inputId: 'sound' },
      { type: 'RemoveAsset', assetId: 'asset-tone-c' },
    ]);
    expect(
      (bus.getDocument() as unknown as { assets: { id: string }[] }).assets.map(({ id }) => id),
    ).not.toContain('asset-tone-c');
    bus.undo();
    expect(json(bus.getDocument())).toBe(json(media));
  });
});

describe('a move of an instance and its cue (D104.2)', () => {
  // card-b's cue is at 0.5 s of its scene; moved to start at 1 s, the cue
  // would be 0.5 s before the definition starts.
  const move: Command = {
    type: 'SetNodeLifetime',
    nodeId: 'card-b',
    startUs: 1_000_000,
    durationUs: 2_000_000,
  };

  it('is refused with instance-inputs-mismatch when the cue leaves the definition', () => {
    const error = errorOf(() => applyCommand(media, move, withFacts));
    expect(error.code).toBe('instance-inputs-mismatch');
    expect(error.details).toEqual(['card-b']);
  });

  it('is accepted in one transaction with the new value, and undone to the same bytes', () => {
    const bus = createCommandBus(media, withFacts);
    bus.dispatchTransaction([
      {
        type: 'SetInstanceInput',
        instanceId: 'card-b',
        input: { inputId: 'cue', type: 'time', value: 1_500_000 },
      },
      move,
    ]);
    const moved = instance(bus.getDocument(), 'card-b');
    expect([moved.startUs, moved.durationUs]).toEqual([1_000_000, 2_000_000]);
    expect(moved.inputs[0]).toEqual({ inputId: 'cue', type: 'time', value: 1_500_000 });
    bus.undo();
    expect(json(bus.getDocument())).toBe(json(media));
  });

  it('keeps the cue on its scene time when the instance moves within reach', () => {
    // card-c starts at 0 with 0.2 s of source skipped; its cue is at 1.7 s of the scene.
    const result = applyCommand(
      media,
      { type: 'SetNodeLifetime', nodeId: 'card-c', startUs: 200_000, durationUs: 2_600_000 },
      withFacts,
    );
    expect(instance(result.document, 'card-c').inputs[0]).toEqual({
      inputId: 'cue',
      type: 'time',
      value: 1_700_000,
    });
  });
});

/**
 * The comparison element (D104.3): four cards of `compare`, whose videos are
 * bound to the inputs `left`, `right`, and `matte`; `cmp-c` shows the left
 * video cut out by the matte.
 */
const comparison = validated(comparisonComposition);
const SHORT = 'asset-video-sound';
const hashOf = (assetId: string): string => {
  const asset = comparison.assets.find(({ id }) => id === assetId);
  if (asset === undefined) throw new Error(`No asset ${assetId}.`);
  return asset.contentHash;
};

/** Facts of every video of the comparison: 2 s each, or `shortUs` for asset-video-sound. */
function videoFacts(shortUs = 2_000_000): MediaFactsLookup {
  const short = hashOf(SHORT);
  const videos = new Set(
    comparison.assets.filter(({ type }) => type === 'video').map(({ contentHash }) => contentHash),
  );
  return (contentHash) =>
    videos.has(contentHash)
      ? {
          type: 'video',
          durationUs: contentHash === short ? shortUs : 2_000_000,
          audioDurationUs: contentHash === short ? shortUs : null,
        }
      : null;
}

const setLeft: Command = {
  type: 'SetInstanceInput',
  instanceId: 'cmp-a',
  input: { inputId: 'left', type: 'asset', value: SHORT },
};

describe('a video that a value places, against the media facts (D104.6)', () => {
  it('needs the facts of the video a value gives a placement', () => {
    const error = errorOf(() => applyCommand(comparison, setLeft));
    expect(error.code).toBe('media-facts-missing');
    expect(error.details).toEqual(['cmp-a/cmp-left']);
  });

  it('refuses a video too short for the range the placement samples, named by its path', () => {
    const error = errorOf(() =>
      applyCommand(comparison, setLeft, { mediaFacts: videoFacts(500_000) }),
    );
    expect(error.code).toBe('source-range-exceeded');
    expect(error.details).toEqual([
      'cmp-a/cmp-left: samples 0 to 2000000 µs of a source of 500000 µs',
    ]);
  });

  it('accepts a video long enough, and undoes it to the same bytes', () => {
    const facts = { mediaFacts: videoFacts() };
    const result = applyCommand(comparison, setLeft, facts);
    const restored = applyCommand(result.document, result.inverse as Command, facts).document;
    expect(json(restored)).toBe(json(comparison));
  });

  it('refuses an alpha that does not last as long as its picture, and needs the facts of both', () => {
    const setMatte: Command = {
      type: 'SetInstanceInput',
      instanceId: 'cmp-c',
      input: { inputId: 'matte', type: 'asset', value: SHORT },
    };
    expect(codeOf(() => applyCommand(comparison, setMatte))).toBe('media-facts-missing');
    const error = errorOf(() =>
      applyCommand(comparison, setMatte, { mediaFacts: videoFacts(500_000) }),
    );
    expect(error.code).toBe('video-alpha-invalid');
    expect(error.details).toEqual([
      'cmp-c/cmp-left-cut: a picture of 2000000 µs and an alpha of 500000 µs',
    ]);
  });

  it('needs no facts to make a run of a scene with a video a definition, or to expand it again', () => {
    // Every placement samples what the node placed directly sampled: nothing new is read.
    const bus = createCommandBus(comparison);
    bus.dispatch({
      type: 'ConvertToDefinition',
      fromNodeId: 'cmp-a',
      toNodeId: 'cmp-a',
      definitionId: 'cmp-a-holder',
      instanceId: 'cmp-a-holder-instance',
      index: 1,
    });
    bus.dispatch({ type: 'ExpandInstance', instanceId: 'cmp-a-holder-instance' });
    expect(json(bus.getDocument())).toBe(json(comparison));
  });
});

/** An instance node of a scene, copied under another ID. */
function copyOf(document: ValidatedComposition, id: string, copyId: string): Command {
  const nodes = (document as unknown as { scenes: { id: string; nodes: { id: string }[] }[] })
    .scenes[0];
  const node = nodes?.nodes.find((candidate) => candidate.id === id);
  if (nodes === undefined || node === undefined) throw new Error(`No node ${id}.`);
  return {
    type: 'AddNode',
    parentId: nodes.id,
    index: nodes.nodes.length,
    node: { ...node, id: copyId },
  };
}

describe('the bound of placements in the bus (D104.3, D104.4, D104.6)', () => {
  it('refuses with placements-exceeded the instance that places a 17th and 18th video', () => {
    // Four cards place 8 videos; four more reach the bound of 16.
    const bus = createCommandBus(comparison, { mediaFacts: videoFacts() });
    bus.dispatchTransaction(
      ['w', 'x', 'y', 'z'].map((suffix) => copyOf(comparison, 'cmp-b', `cmp-b-${suffix}`)),
    );
    const before = bus.getDocument();
    const error = errorOf(() => bus.dispatch(copyOf(before, 'cmp-b', 'cmp-b-over')));
    expect(error.code).toBe('placements-exceeded');
    expect(error.details).toEqual([
      'The definitions of the document place 18 videos, more than 16 (D104.3).',
    ]);
    expect(bus.getDocument()).toBe(before);
  });

  it('refuses with placements-exceeded the instance that places a 33rd Custom HTML element', () => {
    const placed = validated(placedHtmlComposition);
    const bus = createCommandBus(placed);
    bus.dispatchTransaction(
      Array.from({ length: 30 }, (_, at) => copyOf(placed, 'chart-a', `chart-a-${String(at)}`)),
    );
    const error = errorOf(() => bus.dispatch(copyOf(placed, 'chart-a', 'chart-a-over')));
    expect(error.code).toBe('placements-exceeded');
    expect(error.details).toEqual([
      'The definitions of the document place 33 Custom HTML elements, more than 32 (D104.4).',
    ]);
  });
});

describe('binding-in-use on what an element binds (D77.5, D104.6)', () => {
  it('names the binding of a bound video before its alpha, on SetVideoAsset', () => {
    const error = errorOf(() =>
      applyCommand(comparison, {
        type: 'SetVideoAsset',
        nodeId: 'cmp-left-cut',
        assetId: 'asset-video-green',
      }),
    );
    expect(error.code).toBe('binding-in-use');
    expect(error.details).toEqual(['cmp-left-cut-asset']);
  });

  it('names the binding of a bound alpha, on SetVideoAlpha', () => {
    const error = errorOf(() =>
      applyCommand(comparison, {
        type: 'SetVideoAlpha',
        nodeId: 'cmp-left-cut',
        alpha: { kind: 'none' },
      }),
    );
    expect(error.code).toBe('binding-in-use');
    expect(error.details).toEqual(['cmp-left-cut-alpha']);
  });

  it('names the cue of a cued node whose startUs a command moves', () => {
    const error = errorOf(() =>
      applyCommand(media, {
        type: 'SetNodeLifetime',
        nodeId: 'card-title',
        startUs: 1_200_000,
        durationUs: 1_000_000,
      }),
    );
    expect(error.code).toBe('binding-in-use');
    expect(error.details).toEqual(['card-title-cue']);
  });

  it('names the bindings of the parameters a command changes, on SetCustomHtml', () => {
    const placed = validated(placedHtmlComposition);
    const node = (
      placed as unknown as {
        definitions: {
          nodes: { id: string; html: string; fontAssetIds: string[]; assetIds: string[] }[];
        }[];
      }
    ).definitions[0]?.nodes.find(({ id }) => id === 'card-chart');
    if (node === undefined) throw new Error('No card-chart.');
    const error = errorOf(() =>
      applyCommand(placed, {
        type: 'SetCustomHtml',
        nodeId: 'card-chart',
        html: node.html,
        fontAssetIds: node.fontAssetIds,
        assetIds: node.assetIds,
        parameters: [],
      }),
    );
    expect(error.code).toBe('binding-in-use');
    expect(error.details).toEqual(['chart-beats', 'chart-series', 'chart-zero']);
  });
});

describe('describeDocument and the time values of instances (D104.6)', () => {
  /** The fields of an instance node of the first scene, as described. */
  function described(document: ValidatedComposition, id: string): Record<string, unknown> {
    const node = describeDocument(document).scenes[0]?.nodes.find(
      (candidate) => candidate.id === id,
    );
    if (node === undefined) throw new Error(`No node ${id}.`);
    return node.fields;
  }

  it('states the definition time of each time value after the values as stored', () => {
    expect(described(media, 'card-b')['definitionTimes']).toEqual([
      { inputId: 'cue', definitionUs: 500_000 },
    ]);
    // card-c starts at 0 and shows its definition from 0.2 s: the cue at 1.7 s lands at 1.9 s.
    const fields = described(media, 'card-c');
    expect(Object.keys(fields).indexOf('definitionTimes')).toBe(
      Object.keys(fields).indexOf('inputs') + 1,
    );
    expect(fields['definitionTimes']).toEqual([{ inputId: 'cue', definitionUs: 1_900_000 }]);
    expect(fields['inputs']).toEqual(instance(media, 'card-c').inputs);
  });

  it('states the time fields of a list by item and key, and a time before the definition', () => {
    // chart-b starts at 0.3 s and shows its definition from 0.1 s.
    expect(described(validated(placedHtmlComposition), 'chart-b')['definitionTimes']).toEqual([
      { inputId: 'beats', item: 0, key: 'timeUs', definitionUs: 500_000 },
      { inputId: 'beats', item: 1, key: 'timeUs', definitionUs: 1_100_000 },
      { inputId: 'zero', definitionUs: -200_000 },
    ]);
  });

  it('adds nothing to an instance that gives no time value', () => {
    expect(described(media, 'card-a')).not.toHaveProperty('definitionTimes');
  });
});
