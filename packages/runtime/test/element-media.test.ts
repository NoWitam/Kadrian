/**
 * Elements with the host's media at one instant (D104.1, D104.2): an instance
 * whose values name assets and a cue carries the state of its definition
 * instantiated with those values, exactly the state of that instantiation
 * placed directly in a composition of the definition's canvas, IDs aside; a
 * time of the holder lands where the instance's own fields put it.
 */
import type { Composition, ValidatedComposition } from '@kadrion/schema';
import { definitionTimeUs, instanceDefinition } from '@kadrion/schema';
import { elementMediaComposition, elementMediaGoldenTimestamps } from '@kadrion/test-fixtures';
import { describe, expect, it } from 'vitest';

import { evaluateComposition, type InstanceNodeState, type NodeState } from '../src/index.js';
import { validated } from './support.js';

const composition = validated(elementMediaComposition);

type Instance = Extract<Composition['scenes'][number]['nodes'][number], { type: 'instance' }>;

const instances = (composition.scenes[0]?.nodes ?? []).filter(
  (node): node is Instance => node.type === 'instance',
);

function instanceState(timeUs: number, id: string): InstanceNodeState {
  const found = evaluateComposition(composition, timeUs).scenes[0]?.nodes.find(
    (node: NodeState) => node.id === id,
  );
  if (found?.type !== 'instance') throw new Error(`No instance ${id}.`);
  return found;
}

/** The definition of an instance as it shows it, placed directly in a composition of its canvas. */
function placedDirectly(instance: Instance): ValidatedComposition {
  const shown = instanceDefinition(composition, instance);
  if (shown === null) throw new Error(`No definition ${instance.definitionId}.`);
  // Inside the instance every ID is addressed by the path to it (D76).
  const unscoped = JSON.parse(JSON.stringify(shown).split(`"${instance.id}/`).join('"')) as {
    nodes: unknown[];
    clips: unknown[];
    transitions: unknown[];
  };
  return validated({
    ...(structuredClone(elementMediaComposition) as object),
    width: shown.width,
    height: shown.height,
    durationUs: shown.durationUs,
    scenes: [
      {
        id: 'scene-direct',
        durationUs: shown.durationUs,
        nodes: unscoped.nodes,
        clips: unscoped.clips,
        transitions: unscoped.transitions,
        effects: [],
      },
    ],
    clips: [],
    transitions: [],
    definitions: [],
    template: { inputs: [], bindings: [], conditions: [], repeats: [] },
  });
}

describe('an element instance with media in the state (D104)', () => {
  it('shows its definition instantiated with its assets and cue, as placed directly', () => {
    for (const instance of instances) {
      const direct = placedDirectly(instance);
      for (const { timeUs } of elementMediaGoldenTimestamps) {
        const state = instanceState(timeUs, instance.id);
        const definitionTime = definitionTimeUs(instance, timeUs);
        expect(state.definitionTimeUs).toBe(definitionTime);
        const nodes = evaluateComposition(direct, definitionTime).scenes[0]?.nodes;
        const unscoped = JSON.stringify(state.nodes).split(`"${instance.id}/`).join('"');
        expect(unscoped, `${instance.id} at ${String(timeUs)}`).toBe(JSON.stringify(nodes));
      }
    }
  });

  it('starts the title of each card at the time its cue gives', () => {
    const active = (timeUs: number, id: string) =>
      instanceState(timeUs, id).nodes.map((node) => node.active);
    // At 0.7 s: card-b's title is cued at 0.5 s of the scene, the others' later.
    expect(active(700_000, 'card-a')).toEqual([true, true, false]);
    expect(active(700_000, 'card-b')).toEqual([true, true, true]);
    // card-a's at its default, 1 s; card-c's at 1.7 s of the scene.
    expect(active(1_200_000, 'card-a')).toEqual([true, true, true]);
    expect(active(1_200_000, 'card-c')).toEqual([true, true, false]);
    expect(active(2_000_000, 'card-c')).toEqual([true, true, true]);
    // card-b's title, one second long, is gone at 2 s.
    expect(active(2_000_000, 'card-b')).toEqual([true, true, false]);
  });

  it('is the same state for the same time, whatever was evaluated before', () => {
    for (const { timeUs } of elementMediaGoldenTimestamps) {
      const first = JSON.stringify(evaluateComposition(composition, timeUs));
      evaluateComposition(composition, 2_999_999);
      expect(JSON.stringify(evaluateComposition(composition, timeUs))).toBe(first);
    }
  });
});
