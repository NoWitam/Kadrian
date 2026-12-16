/**
 * The commands of elements with the host's media (D104.1, D104.2): the asset
 * and time values of an instance set, cleared, and undone to the same bytes;
 * an asset named by a value or a default is in use; and a move of an instance
 * that takes a cue out of its definition is refused, then accepted in one
 * transaction with the new value. The checks of the bus of their own come with
 * PR-137 (D104.6); until then the validator judges every value (D30.6).
 */
import type { ValidatedComposition } from '@kadrion/schema';
import { elementMediaComposition } from '@kadrion/test-fixtures';
import { describe, expect, it } from 'vitest';

import {
  applyCommand,
  createCommandBus,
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
    ['an asset nobody declares', { inputId: 'photo', type: 'asset', value: 'asset-missing' }],
    ['an asset of another type', { inputId: 'photo', type: 'asset', value: 'asset-tone-b' }],
    ['a time that is no integer', { inputId: 'cue', type: 'time', value: 1.5 }],
    ['a time of another type of input', { inputId: 'photo', type: 'time', value: 0 }],
  ])('refuses %s, and changes nothing', (_, input) => {
    const bus = createCommandBus(media, withFacts);
    const before = bus.getDocument();
    const code = codeOf(() =>
      bus.dispatch({ type: 'SetInstanceInput', instanceId: 'card-c', input }),
    );
    expect(code).not.toBe('did not throw');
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
