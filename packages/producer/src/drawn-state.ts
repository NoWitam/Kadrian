/**
 * The states the key of a segment reads (D92.7): `evaluateComposition` of a
 * document at one frame after another, without making the nodes of an instance
 * again at every frame. `evaluateComposition` keeps nothing between two times
 * (D19), so it instantiates the definition of every instance (D77) and writes
 * the path of the instance into every ID of it (D76.3) at every frame, for a
 * definition of a map again and again the same value.
 *
 * Here the runtime evaluates two smaller documents instead: the document with
 * the nodes of every definition left out, and, for each instance a frame shows,
 * its definition as the one scene of a document of its canvas and duration, at
 * the definition time of the state. An instance evaluates the nodes of its
 * definition by the same function, on the same canvas, as a scene evaluates its
 * own (D76), so what comes back is the state `evaluateComposition` gives; the
 * runtime stays the only code that evaluates a node.
 */
import {
  evaluateComposition,
  type CompositionState,
  type FontMetrics,
  type NodeState,
} from '@kadrion/runtime';
import {
  instanceDefinition,
  type Composition,
  type Definition,
  type InstanceNode,
  type SceneNode,
  type ValidatedComposition,
} from '@kadrion/schema';

type Fonts = ReadonlyMap<string, FontMetrics>;

/**
 * How much of what the instances of a frame show is kept for the next frame,
 * in characters of its JSON: some tens of megabytes of objects. A map of a
 * country is a quarter of a million. What does not fit is made again at every
 * frame, as `evaluateComposition` makes it, so a document of many instances
 * takes longer and no more memory.
 */
export const MAX_KEPT_CHARACTERS = 8_000_000;

/** A definition as an instance shows it, ready to be evaluated as a scene. */
interface ShownInstance {
  readonly composition: ValidatedComposition;
  /** The instances among its nodes, by their paths. */
  readonly instances: ReadonlyMap<string, InstanceNode>;
  /** The length of the JSON of its nodes, what it counts towards the bound. */
  readonly characters: number;
}

/**
 * A part of a validated document as the document the runtime evaluates: the
 * one place besides the validator that attaches the brand of Q17 (D92.7).
 * Every node of `part` is one of the validated document, or one its validation
 * instantiated (D77), and only the runtime reads it, never a render.
 */
function partOfValidated(part: Composition): ValidatedComposition {
  return part as ValidatedComposition;
}

/** The instances among the nodes of a scene or of a definition; a group holds none (D76). */
function instancesOf(nodes: readonly SceneNode[]): ReadonlyMap<string, InstanceNode> {
  const found = new Map<string, InstanceNode>();
  for (const node of nodes) if (node.type === 'instance') found.set(node.id, node);
  return found;
}

/** The definitions with a Custom HTML element in them, or in a definition they place. */
function definitionsWithCustomHtml(definitions: readonly Definition[]): ReadonlySet<string> {
  const found = new Set<string>();
  // As many rounds as definitions hold each other: each finds the holders of the last.
  for (let size = -1; size !== found.size;) {
    size = found.size;
    for (const { id, nodes } of definitions) {
      const holds = nodes.some(
        (node) =>
          node.type === 'custom-html' || (node.type === 'instance' && found.has(node.definitionId)),
      );
      if (holds) found.add(id);
    }
  }
  return found;
}

/**
 * The state of a composition at a time, as `evaluateComposition` gives it,
 * except that an instance the frame does not show has no `nodes`, unless a
 * Custom HTML element is among them: a key leaves such an instance out (D92.6)
 * and reads only the lifetimes of the elements in it.
 *
 * The returned function keeps the definitions the instances of the last time
 * showed, and drops every other one: asked for the frames of a film in order,
 * it makes each once for as long as its instance is shown, within
 * `maxKeptCharacters`. They are values of the composition alone, so what was
 * asked before changes no state.
 */
export function drawnStates(
  composition: ValidatedComposition,
  fonts: Fonts,
  maxKeptCharacters: number = MAX_KEPT_CHARACTERS,
): (timeUs: number) => CompositionState {
  const withCustomHtml = definitionsWithCustomHtml(composition.definitions);
  const document: Composition = composition;
  const hollow: Composition = {
    ...document,
    definitions: composition.definitions.map((definition) => ({
      ...definition,
      nodes: [],
      transitions: [],
      template: { inputs: [], bindings: [], conditions: [], repeats: [] },
    })),
  };
  const outer = partOfValidated(hollow);
  const scenes = new Map(composition.scenes.map(({ id, nodes }) => [id, instancesOf(nodes)]));
  let kept = new Map<string, ShownInstance>();

  const shownBy = (instance: InstanceNode): ShownInstance | null => {
    const definition = instanceDefinition(composition, instance);
    const [scene] = composition.scenes;
    // Validation refuses a document without a scene, and an instance without its definition (D76).
    if (definition === null || scene === undefined) return null;
    const { width, height, durationUs, nodes, transitions } = definition;
    return {
      composition: partOfValidated({
        ...hollow,
        width,
        height,
        durationUs,
        scenes: [{ ...scene, durationUs, nodes, transitions, clips: [], effects: [] }],
        clips: [],
        transitions: [],
      }),
      instances: instancesOf(nodes),
      characters: JSON.stringify(nodes).length,
    };
  };

  return (timeUs) => {
    const used = new Map<string, ShownInstance>();
    let characters = 0;
    const filled = (
      nodes: readonly NodeState[],
      instances: ReadonlyMap<string, InstanceNode>,
    ): NodeState[] =>
      nodes.map((state) => {
        if (state.type !== 'instance') return state;
        const instance = instances.get(state.id);
        if (instance === undefined) return state;
        if (!state.active && !withCustomHtml.has(state.definitionId)) return state;
        const shown = kept.get(state.id) ?? shownBy(instance);
        if (shown === null) return state;
        if (characters + shown.characters <= maxKeptCharacters) {
          characters += shown.characters;
          used.set(state.id, shown);
        }
        const inner = evaluateComposition(shown.composition, state.definitionTimeUs, fonts);
        const own = inner.scenes[0]?.nodes ?? [];
        return { ...state, nodes: filled(own, shown.instances) };
      });
    const state = evaluateComposition(outer, timeUs, fonts);
    const result = {
      ...state,
      scenes: state.scenes.map((scene) => ({
        ...scene,
        nodes: filled(scene.nodes, scenes.get(scene.id) ?? new Map<string, InstanceNode>()),
      })),
    };
    kept = used;
    return result;
  };
}
