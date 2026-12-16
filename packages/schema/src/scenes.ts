/**
 * The placement of scenes in a composition (D49.3, D54, D56): what the order and
 * the `durationUs` of the scenes, and the transitions between them, mean. A
 * scene has no `startUs`; its start follows from the order, the durations, and
 * the transitions, so reordering or resizing one scene can never leave two
 * starts that disagree. With `T(k)` the duration of the transition between
 * scene `k` and scene `k + 1`, or 0 where there is none:
 *
 * ```text
 * start(0)     = 0
 * start(k + 1) = start(k) + D(k) − T(k)
 * durationUs   = start(last) + D(last)
 * ```
 *
 * Like the frame grid (D13.3) and the source frame (D49.5), these are pure
 * functions every host shares: the runtime evaluates by them, the Producer and
 * the Player choose video frames and place sounds by them, and the command bus
 * checks by them. Every sum is exact: a validated document's start of every
 * scene is at most its own `durationUs`, a safe integer (D54.2, D56), and
 * `D(k) − T(k)` is never negative.
 */

import { instanceDefinition } from './definitions.js';
import { sampledSourceRange, type SourceRange } from './source-frame.js';
import { clipSourceRangeWithin } from './time-map.js';
import type {
  Composition,
  CustomHtmlNode,
  SceneNode,
  ValidatedComposition,
  VideoNode,
} from './types.js';

/** The part of a scene that places it. */
export interface SceneSpan {
  readonly id: string;
  readonly durationUs: number;
}

/** The part of a scene transition that places the scenes (D56). */
export interface TransitionSpan {
  readonly id: string;
  readonly fromSceneId: string;
  readonly toSceneId: string;
  readonly durationUs: number;
}

/** What places the scenes: their order and durations, and the transitions between them. */
export interface SceneSequence {
  readonly scenes: readonly SceneSpan[];
  readonly transitions: readonly TransitionSpan[];
}

/** Where one scene lies in composition time. */
export interface ScenePlacement {
  readonly id: string;
  /** Its index among the scenes. */
  readonly index: number;
  /** Composition time of its first instant (D49.3, D56). */
  readonly startUs: number;
  readonly durationUs: number;
}

/** A scene evaluated at one instant: which one, and its local time (D49.3). */
export interface SceneInstant {
  readonly placement: ScenePlacement;
  /** Scene time, `timeUs − startUs`: from 0 to less than the scene's duration. */
  readonly timeUs: number;
}

/**
 * The transition between scene `k` and scene `k + 1`, the one whose sides are
 * these two scenes; a validated document has at most one (D56).
 */
function transitionAfter(sequence: SceneSequence, index: number): TransitionSpan | undefined {
  const from = sequence.scenes[index];
  const to = sequence.scenes[index + 1];
  if (from === undefined || to === undefined) return undefined;
  return sequence.transitions.find(
    (transition) => transition.fromSceneId === from.id && transition.toSceneId === to.id,
  );
}

/** Every scene with its start, in their order (D49.3, D56). */
export function scenePlacements(sequence: SceneSequence): ScenePlacement[] {
  let startUs = 0;
  return sequence.scenes.map((scene, index) => {
    const placement = { id: scene.id, index, startUs, durationUs: scene.durationUs };
    // `D(k) − T(k)` first: never negative in a validated document, and the start it
    // leads to is at most the composition's durationUs.
    startUs += scene.durationUs - (transitionAfter(sequence, index)?.durationUs ?? 0);
    return placement;
  });
}

/**
 * The scenes evaluated at composition time `timeUs` (D49.3): scene `k` exactly
 * when `0 ≤ timeUs − start(k) < D(k)`. That is one scene inside the composition
 * outside the transitions, the two sides of a transition inside it (D49.4), in
 * their order, and none at or after the composition's end.
 */
export function scenesAt(sequence: SceneSequence, timeUs: number): SceneInstant[] {
  return scenePlacements(sequence)
    .filter(
      (placement) =>
        timeUs >= placement.startUs && timeUs - placement.startUs < placement.durationUs,
    )
    .map((placement) => ({ placement, timeUs: timeUs - placement.startUs }));
}

/** A scene transition at one instant (D49.4, D56). */
export interface TransitionInstant {
  readonly id: string;
  /** The index of the outgoing scene; the incoming one is the next. */
  readonly fromIndex: number;
  /** Time since the incoming scene started: from 0 to less than `durationUs`. */
  readonly elapsedUs: number;
  readonly durationUs: number;
}

/**
 * The scene transition under way at composition time `timeUs`, or `null`: the
 * one whose incoming scene started at most `durationUs` before (D49.4). Two
 * transitions never overlap, because the two of one scene together are at most
 * its duration (D56).
 */
export function sceneTransitionAt(
  sequence: SceneSequence,
  timeUs: number,
): TransitionInstant | null {
  const placements = scenePlacements(sequence);
  for (const [index, placement] of placements.entries()) {
    const transition = transitionAfter(sequence, index);
    const next = placements[index + 1];
    if (transition === undefined || next === undefined) continue;
    if (timeUs >= next.startUs && timeUs - next.startUs < transition.durationUs) {
      return {
        id: transition.id,
        fromIndex: placement.index,
        elapsedUs: timeUs - next.startUs,
        durationUs: transition.durationUs,
      };
    }
  }
  return null;
}

/**
 * How many videos the definitions of a document may place, counted over every
 * instance of every scene after instantiation (D104.3): each is a decoder of
 * the Producer and a stream of the Player of its own, and a nesting of 8
 * levels (D76.4) could otherwise multiply them without a bound. Only a video
 * that a definition places counts; a video node of a scene itself does not.
 * The value is that of the measurement of E1 (the Implementation notes of
 * PR-132 in D104).
 */
export const MAX_PLACED_VIDEOS = 16;

/**
 * How many Custom HTML elements the definitions of a document may place,
 * counted as videos are (D104.3, D104.4): each is a frame of its own, with its
 * shell and its assets. Only an element that a definition places counts; an
 * element of a scene itself does not. The value is that of the measurement of
 * E1 (the Implementation notes of PR-132 in D104).
 */
export const MAX_PLACED_CUSTOM_HTML = 32;

/** An instance around a placed video, with the times that place its definition (D65.4, D76). */
export interface PlacingInstance {
  /** Its path (D76.3): its ID in a scene, `outer/inner` inside another instance. */
  readonly id: string;
  readonly startUs: number;
  readonly durationUs: number;
  readonly sourceStartUs: number;
}

/**
 * A video with the scene it belongs to (D49.3, D54.3): a video node of the
 * scene itself, or a video node of a definition that an instance of the
 * scene places, at any depth (D104.3).
 */
export interface PlacedVideo {
  /**
   * The video node. For a placed one, its node of the instance's instantiated
   * definition (D77), every ID in it its path, `instance/node` or
   * `outer/inner/node` (D76.3), so its `id` names it.
   */
  readonly node: VideoNode;
  readonly scene: ScenePlacement;
  /** The instances that place it, outermost first; none for a video of the scene itself. */
  readonly instances: readonly PlacingInstance[];
  /**
   * The integer offset from scene time to the time of its holder, the sum of
   * `sourceStartUs − startUs` of `instances`: at scene time `t` an active
   * placement shows its holder at `t + offsetUs` (D104.3); 0 in a scene.
   */
  readonly offsetUs: number;
  /**
   * The part of its holder's time that the scene shows, `[fromUs, toUs)`: the
   * part of each definition its instance shows, cut to the instance's own
   * holder, at every level (D104.3); `[0, scene.durationUs)` in a scene.
   */
  readonly shown: { readonly fromUs: number; readonly toUs: number };
}

/**
 * A Custom HTML element with the scene it belongs to (D104.4): an element of
 * the scene itself, or one of a definition that an instance of the scene
 * places, at any depth, a frame of its own. Its fields are those of a
 * `PlacedVideo`.
 */
export interface PlacedCustomHtml {
  /**
   * The Custom HTML node. For a placed one, its node of the instance's
   * instantiated definition (D77), every ID in it its path (D76.3), so its `id`
   * names the frame (`kadrion.instanceId`, D104.4).
   */
  readonly node: CustomHtmlNode;
  readonly scene: ScenePlacement;
  /** The instances that place it, outermost first; none for an element of the scene itself. */
  readonly instances: readonly PlacingInstance[];
  /** The integer offset from scene time to the time of its holder (D104.3); 0 in a scene. */
  readonly offsetUs: number;
  /** The part of its holder's time that the scene shows, `[fromUs, toUs)` (D104.3). */
  readonly shown: { readonly fromUs: number; readonly toUs: number };
}

/** The node types a placed node lies in: a scene's or a definition's, a group, or an instance. */
type HeldNode = SceneNode | VideoNode;

/** The types of node that an instance places as one of its own, named by its path (D104.3, D104.4). */
type PlacedType = 'video' | 'custom-html';

/**
 * Whether a definition holds a node of `type`, itself, in a group, or through
 * the definitions its instances place; each definition is judged once, and a
 * cycle, which validation refuses (D76), holds none.
 */
function holdersOf(
  composition: Pick<Composition, 'definitions'>,
  type: PlacedType,
): ReadonlySet<string> {
  const byId = new Map(composition.definitions.map((definition) => [definition.id, definition]));
  const holds = new Map<string, boolean>();
  const visiting = new Set<string>();
  const judge = (id: string): boolean => {
    const known = holds.get(id);
    if (known !== undefined) return known;
    const definition = byId.get(id);
    if (definition === undefined || visiting.has(id)) return false;
    visiting.add(id);
    let found = false;
    for (const node of definition.nodes as readonly HeldNode[]) {
      if (node.type === type) found = true;
      else if (node.type === 'group') {
        found ||= (node.children as readonly { type: string }[]).some(
          (child) => child.type === type,
        );
      } else if (node.type === 'instance') found = judge(node.definitionId) || found;
    }
    visiting.delete(id);
    holds.set(id, found);
    return found;
  };
  return new Set(composition.definitions.map(({ id }) => id).filter(judge));
}

/** A node of `type` with its scene, the instances around it, and the time that places it. */
interface Placed<N> {
  readonly node: N;
  readonly scene: ScenePlacement;
  readonly instances: readonly PlacingInstance[];
  readonly offsetUs: number;
  readonly shown: { readonly fromUs: number; readonly toUs: number };
}

/**
 * Every node of `type` of a composition in document order, with its scene: the
 * nodes of each scene and of its groups, and, where an instance stands, those
 * of the definition it places, instantiated with its values (D77) and named by
 * their paths, at any depth (D104.3, D104.4). Only the instances of a
 * definition that holds a node of the type are instantiated, and an instance
 * that its holder never shows places nothing.
 */
function placedOf<N>(composition: Composition, type: PlacedType): Placed<N>[] {
  const placements = scenePlacements(composition);
  const holders = holdersOf(composition, type);
  const found: Placed<N>[] = [];
  composition.scenes.forEach((scene, index) => {
    const placement = placements[index];
    if (placement === undefined) return;
    const visit = (
      node: HeldNode,
      instances: readonly PlacingInstance[],
      offsetUs: number,
      shown: Placed<N>['shown'],
    ): void => {
      if (node.type === type) {
        found.push({ node: node as N, scene: placement, instances, offsetUs, shown });
      } else if (node.type === 'group') {
        for (const child of node.children) visit(child, instances, offsetUs, shown);
      } else if (node.type === 'instance' && holders.has(node.definitionId)) {
        const definition = instanceDefinition(composition, node);
        // Validation instantiates every instance of a document it accepts (D76, D77).
        if (definition === null) return;
        // The instance's lifetime in its holder's time, cut to the part shown, in definition time.
        const fromUs = Math.max(node.startUs, shown.fromUs);
        const toUs = cutEnd(node.startUs, node.durationUs, shown.toUs);
        if (fromUs >= toUs) return;
        const inner = {
          fromUs: node.sourceStartUs + (fromUs - node.startUs),
          toUs: node.sourceStartUs + (toUs - node.startUs),
        };
        const placing: PlacingInstance = {
          id: node.id,
          startUs: node.startUs,
          durationUs: node.durationUs,
          sourceStartUs: node.sourceStartUs,
        };
        for (const child of definition.nodes) {
          visit(
            child,
            [...instances, placing],
            offsetUs + node.sourceStartUs - node.startUs,
            inner,
          );
        }
      }
    };
    for (const node of scene.nodes) visit(node, [], 0, { fromUs: 0, toUs: scene.durationUs });
  });
  return found;
}

/**
 * Every video of a composition in document order, with its scene: the video
 * nodes of each scene and of its groups, and, where an instance stands, the
 * videos of the definition it places, instantiated with its values (D77) and
 * named by their paths, at any depth (D104.3). Only the instances of a
 * definition that holds a video are instantiated, so a document without a
 * video in a definition gives what it gave before 0.39. The Producer, the
 * Player, and the audio plan read this one function.
 */
export function placedVideos(composition: ValidatedComposition): PlacedVideo[] {
  return placedVideosOf(composition);
}

/**
 * `placedVideos` of a document whose definitions and instance values validation
 * has checked already, before it is a `ValidatedComposition`: what the bound of
 * `MAX_PLACED_VIDEOS` counts during validation (D104.3). Not exported from the
 * package.
 */
export function placedVideosOf(composition: Composition): PlacedVideo[] {
  return placedOf<VideoNode>(composition, 'video');
}

/**
 * Every Custom HTML element of a composition in document order, with its scene,
 * as `placedVideos` finds videos (D104.4): the elements of each scene, and those
 * of the definitions its instances place, instantiated with the instances'
 * values and named by their paths, at any depth, each a frame of its own. An
 * instance that its scene never shows places none. The bound, the Producer's
 * count of frames, and `check-custom-html` read this one function.
 */
export function placedCustomHtml(composition: ValidatedComposition): PlacedCustomHtml[] {
  return placedCustomHtmlOf(composition);
}

/** `placedCustomHtml` during validation, as `placedVideosOf` (D104.4). Not exported from the package. */
export function placedCustomHtmlOf(composition: Composition): PlacedCustomHtml[] {
  return placedOf<CustomHtmlNode>(composition, 'custom-html');
}

/**
 * The end of `[startUs, startUs + durationUs)` cut to `limitUs`, by
 * subtraction only, so that no sum leaves the safe integers.
 */
function cutEnd(startUs: number, durationUs: number, limitUs: number): number {
  if (startUs >= limitUs) return limitUs;
  return startUs + Math.min(durationUs, limitUs - startUs);
}

/**
 * The videos that the definitions of a composition place (D104.3): those of
 * `placedVideos` that an instance places, which `MAX_PLACED_VIDEOS` bounds.
 */
export function videosInDefinitions(composition: ValidatedComposition): PlacedVideo[] {
  return placedVideos(composition).filter(({ instances }) => instances.length > 0);
}

/**
 * The time of its holder at which a placed video shows a frame at composition
 * time `timeUs` (D49.3, D104.3), when its scene is evaluated then, every
 * instance around it is active, and the node's own lifetime contains that
 * time (D42.2), and `null` otherwise. For a video of a scene it is the scene
 * time, `timeUs` minus its scene's start. For a video a definition places it
 * is `t + offsetUs` for the scene time `t`, each instance turning the time of
 * its holder into definition time (D65.4); an instance outside its lifetime
 * shows nothing, so neither does a video it places, which is then sampled at
 * no time outside `shown`. The lifetime of a group is not consulted, as the
 * runtime's `active` of a child does not (D42.3).
 */
export function videoSceneTimeUs(video: PlacedVideo, timeUs: number): number | null {
  let local = timeUs - video.scene.startUs;
  if (local < 0 || local >= video.scene.durationUs) return null;
  for (const instance of video.instances) {
    if (local < instance.startUs || local - instance.startUs >= instance.durationUs) return null;
    local = instance.sourceStartUs + (local - instance.startUs);
  }
  const { node } = video;
  return local >= node.startUs && local - node.startUs < node.durationUs ? local : null;
}

/**
 * The source range a placed video ever samples (D49.6, D104.3): its node's
 * lifetime cut to the part of its holder's time the scene shows, mapped into
 * source time by its time map; `null` when nothing of it is shown. For a video
 * of a scene it is `sampledSourceRange` with the scene's duration.
 */
export function placedVideoSourceRange(video: PlacedVideo): SourceRange | null {
  if (video.instances.length === 0) return sampledSourceRange(video.node, video.scene.durationUs);
  return clipSourceRangeWithin(video.node, video.shown.fromUs, video.shown.toUs);
}
