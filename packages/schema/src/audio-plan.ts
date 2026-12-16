/**
 * The audio plan of a composition (D52.4, D54.3): which source is heard when, from
 * which source time, at which volume, and with which fades. It is a pure
 * function of the document, like the sampled source range of D49.5 beside it,
 * and everything that hears a document uses it: the Producer turns it into an
 * FFmpeg graph (D52.5), the Player plays it with Web Audio, and the command bus
 * checks the source ranges it hears (D53). It lives in the schema, the one
 * package all three may use (D12, D53); `@kadrion/runtime` re-exports it. It
 * knows no sample rate, no media fact, and no clock.
 *
 * Every time of an entry is an integer: a composition time, a source time, or
 * an offset from the entry's start. A sound at another speed or reversed
 * carries the exact map of its clip as well (D82.6), and a frozen video is not
 * heard (D82.3). A sound with a volume curve carries its keyframes in
 * composition time (D85.3). Nothing is ever added past the end of the
 * composition, so every value stays a safe integer however far a lifetime
 * reaches (the repair of the debt of D29.6, where the end of a clip was
 * computed as a sum).
 */
import { instanceDefinition } from './definitions.js';
import { scenePlacements } from './scenes.js';
import {
  clipTimeMap,
  shiftedTimeMap,
  sourceTimeOfMap,
  timeMapSourceRange,
  type ClipTimeMap,
  type TimeRange,
} from './time-map.js';
import type {
  AudioClip,
  Composition,
  DefinitionNode,
  SceneNode,
  ValidatedComposition,
  VideoNode,
  VolumeAnimation,
} from './types.js';

/** A keyframe of a sound's volume curve, moved into composition time (D85.3). */
export interface AudioPlanVolumeKey {
  /** Composition time; before 0 for a keyframe of a definition placed from after its time 0. */
  readonly timeUs: number;
  /** A linear factor of the amplitude, from 0 to 1. */
  readonly value: number;
  /** How the curve moves from this keyframe to the next (D85.2). */
  readonly easing: { readonly kind: 'linear' } | { readonly kind: 'hold' };
}

/** One sound of the plan: an audio clip, or the sound of a video node. */
export interface AudioPlanEntry {
  /** `clip` for an audio clip of the composition or of a scene, `video` for the sound of a video node. */
  readonly kind: 'clip' | 'video';
  /** The ID of the clip, or of the video node; inside an instance its path (D76.3, D104.3). */
  readonly id: string;
  readonly assetId: string;
  /** Composition time of the first instant heard, before the end of what holds it. */
  readonly startUs: number;
  /** How long it is heard, at least 1; it ends at or before the end of its scene, or of the composition. */
  readonly durationUs: number;
  /**
   * The source time heard at `startUs`: at speed 1 forwards the source plays
   * from it for `durationUs`; for a mapped sound it is the source time the map
   * shows at `startUs` (D82.6).
   */
  readonly sourceStartUs: number;
  /**
   * The time map of a sound at a speed other than 1 or reversed (D82.6), moved
   * into composition time (`shiftedTimeMap`): the map of its clip, never cut,
   * so a cut changes no sample heard. Absent at speed 1 forwards, whose entry is
   * that of D52.4 byte for byte.
   */
  readonly map?: ClipTimeMap;
  /** The linear factor of the amplitude, above 0 and at most 1. */
  readonly volume: number;
  /**
   * The length of the lifetime the fades are counted in, from `startUs`: the
   * rest of the clip's or the video node's `durationUs` from the first instant
   * heard, which may reach past the end of what holds it (D85.3).
   */
  readonly lifetimeUs: number;
  /** The gain rises linearly from 0 over `[0, fadeInUs)` of the lifetime. */
  readonly fadeInUs: number;
  /** The gain falls linearly to 0 over the last `fadeOutUs` of the lifetime. */
  readonly fadeOutUs: number;
  /**
   * The keyframes of the sound's volume curve (D85.3), moved into composition
   * time by the offset of what holds it: a factor multiplied with `volume` and
   * the fades. Absent without a curve, so such an entry is that of 0.25 byte
   * for byte.
   */
  readonly volumeKeys?: readonly AudioPlanVolumeKey[];
}

/**
 * What is heard of a composition: its entries — the composition's clips, then
 * the clips of each scene, then the clips of the definitions its instances
 * place (D76), then the videos of the scenes, then the videos the definitions
 * place, once per placement (D104.3) — each in document order. The ID of a
 * clip or a video of a definition is its path through the instances that place
 * it (D76.3).
 */
export interface AudioPlan {
  readonly durationUs: number;
  readonly entries: readonly AudioPlanEntry[];
}

/**
 * The end of `[startUs, startUs + durationUs)` cut to `limitUs`, computed by
 * subtraction only: `startUs + durationUs` may leave the safe integers, the
 * result never does.
 */
function cutEnd(startUs: number, durationUs: number, limitUs: number): number {
  if (startUs >= limitUs) return limitUs;
  return startUs + Math.min(durationUs, limitUs - startUs);
}

/** The group around a video node, whose lifetime cuts its sound (D42.4). */
type GroupSpan = Pick<SceneNode, 'startUs' | 'durationUs'>;

/** The video nodes of a scene or a definition with the lifetime of their group, if they have one. */
function videosOf(
  nodes: readonly (SceneNode | DefinitionNode)[],
): { readonly node: VideoNode; readonly group: GroupSpan | null }[] {
  const found: { node: VideoNode; group: GroupSpan | null }[] = [];
  for (const node of nodes) {
    if (node.type === 'video') found.push({ node, group: null });
    else if (node.type === 'group') {
      for (const child of node.children) {
        if (child.type === 'video') found.push({ node: child, group: node });
      }
    }
  }
  return found;
}

/**
 * The entry of a clip held by something that starts at `offsetUs` of the
 * composition and lasts `limitUs`: the composition itself (offset 0), or a
 * scene (D54.3). `null` when it is not heard.
 */
function clipEntry(clip: AudioClip, offsetUs: number, limitUs: number): AudioPlanEntry | null {
  if (clip.volume === 0 || clip.startUs >= limitUs) return null;
  const map = composedMap(clip, offsetUs);
  return {
    kind: 'clip',
    id: clip.id,
    assetId: clip.assetId,
    startUs: offsetUs + clip.startUs,
    durationUs: cutEnd(clip.startUs, clip.durationUs, limitUs) - clip.startUs,
    sourceStartUs:
      map === null ? clip.sourceStartUs : sourceTimeOfMap(map, offsetUs + clip.startUs),
    ...(map === null ? {} : { map }),
    volume: clip.volume,
    lifetimeUs: clip.durationUs,
    fadeInUs: clip.fadeInUs,
    fadeOutUs: clip.fadeOutUs,
    ...volumeKeysOf(clip, offsetUs),
  };
}

/**
 * The volume curve of a clip or a video node in composition time (D85.3): its
 * keyframes moved by `offsetUs`, the composition time of its holder's time 0,
 * each a new object; none without a curve.
 */
function volumeKeysOf(
  holder: AudioClip | VideoNode,
  offsetUs: number,
): { readonly volumeKeys?: readonly AudioPlanVolumeKey[] } {
  const animations: readonly { readonly property: string }[] = holder.animations;
  const curve = animations.find(
    (animation): animation is VolumeAnimation => animation.property === 'volume',
  );
  if (curve === undefined) return {};
  return {
    volumeKeys: curve.keyframes.map((keyframe) => ({
      timeUs: offsetUs + keyframe.timeUs,
      value: keyframe.value,
      easing: { kind: keyframe.easing.kind },
    })),
  };
}

/** Whether a clip plays its source at speed 1 forwards, the map of D49.5 (D82.1). */
function unmapped(clip: AudioClip | VideoNode): boolean {
  return clip.speed.num === 1 && clip.speed.den === 1 && !clip.reverse;
}

/**
 * The time map of a clip at another speed or reversed, moved into composition
 * time by `offsetUs`, the composition time of its holder's time 0 (D82.6);
 * `null` at speed 1 forwards.
 */
function composedMap(clip: AudioClip | VideoNode, offsetUs: number): ClipTimeMap | null {
  return unmapped(clip) ? null : shiftedTimeMap(clipTimeMap(clip), offsetUs);
}

/**
 * The source range an entry hears (D53.4, D82.6): `[sourceStartUs,
 * sourceStartUs + durationUs)` at speed 1 forwards, and the range its map shows
 * over `[startUs, startUs + durationUs)` otherwise. A host checks it against
 * the facts of the source.
 */
export function heardSourceRange(entry: AudioPlanEntry): TimeRange {
  if (entry.map === undefined) {
    return { startUs: entry.sourceStartUs, durationUs: entry.durationUs };
  }
  return timeMapSourceRange(entry.map, { startUs: entry.startUs, durationUs: entry.durationUs });
}

/**
 * The entry of the sound of a video node heard as `hearing` hears the time of
 * its holder (D52.4, D85.1): a scene's, from its start and cut to it, or a
 * definition's, through an instance (D104.3). It is heard only while its group
 * is active too (D42.4), from the source time its node shows at that instant
 * (D49.5); a fade-in only when it is heard from its start, and its fade-out
 * keeps its place. `null` when it is not heard: at volume 0, frozen (D82.3),
 * or outside what is heard.
 */
function videoEntry(
  node: VideoNode,
  group: GroupSpan | null,
  hearing: Hearing,
): AudioPlanEntry | null {
  // A freeze frame is not heard, whatever its volume (D82.3).
  if (node.volume === 0 || node.speed.num === 0) return null;
  let startUs = Math.max(node.startUs, hearing.fromUs);
  let endUs = cutEnd(node.startUs, node.durationUs, hearing.toUs);
  if (group !== null) {
    startUs = Math.max(startUs, group.startUs);
    endUs = Math.min(endUs, cutEnd(group.startUs, group.durationUs, hearing.toUs));
  }
  if (startUs >= endUs) return null;
  const durationUs = endUs - startUs;
  // Heard from its group's start, a video has no fade-in; its fade-out keeps its place (D85.1).
  const cutUs = startUs - node.startUs;
  const offset = hearing.offsetUs;
  const map = composedMap(node, offset);
  return {
    kind: 'video',
    id: node.id,
    assetId: node.assetId,
    startUs: offset + startUs,
    durationUs,
    // Within the node's lifetime, so a source time the schema keeps safe (D50.2, D82.1).
    sourceStartUs:
      map === null
        ? node.sourceStartUs + (startUs - node.startUs)
        : sourceTimeOfMap(map, offset + startUs),
    ...(map === null ? {} : { map }),
    volume: node.volume,
    lifetimeUs: node.durationUs - cutUs,
    fadeInUs: cutUs === 0 ? node.fadeInUs : 0,
    fadeOutUs: Math.min(node.fadeOutUs, node.durationUs - cutUs),
    ...volumeKeysOf(node, offset),
  };
}

/**
 * Where a definition is heard (D65.4, D76): the composition time of its time 0,
 * which may lie before the composition starts, and the part of its time an
 * instance shows, `[fromUs, toUs)`, already cut to whatever holds the
 * instance.
 */
interface Hearing {
  readonly offsetUs: number;
  readonly fromUs: number;
  readonly toUs: number;
}

/**
 * The entries of the clips of the definitions that the instances of `nodes`
 * place, heard as `hearing` hears the time of `nodes` (D76): each instance
 * shows `[sourceStartUs, sourceStartUs + durationUs)` of its definition from
 * its `startUs`, cut to the part of its holder that is heard, and a clip of
 * the definition is cut to that part. A clip the instance shows from after
 * its start is heard from that instant, its source and its fade-out moved
 * with the cut and its fade-in dropped, as the sound of a video starts where
 * its node is cut (D52). Instances inside the definition are heard the same
 * way, through their own paths of IDs (D76.3).
 */
function definitionEntries(
  composition: Pick<Composition, 'definitions'>,
  nodes: readonly (SceneNode | DefinitionNode)[],
  hearing: Hearing,
  entries: AudioPlanEntry[],
  videos: AudioPlanEntry[],
): void {
  for (const node of nodes) {
    if (node.type !== 'instance') continue;
    const definition = instanceDefinition(composition, node);
    if (definition === null) continue;
    // The instance's lifetime in the time of its holder, cut to the part heard.
    const fromUs = Math.max(node.startUs, hearing.fromUs);
    const toUs = cutEnd(node.startUs, node.durationUs, hearing.toUs);
    if (fromUs >= toUs) continue;
    // Definition time d is heard at holder time startUs + (d − sourceStartUs).
    const inner: Hearing = {
      offsetUs: hearing.offsetUs + node.startUs - node.sourceStartUs,
      fromUs: node.sourceStartUs + (fromUs - node.startUs),
      toUs: node.sourceStartUs + (toUs - node.startUs),
    };
    for (const clip of definition.clips) {
      if (clip.volume === 0) continue;
      const startUs = Math.max(clip.startUs, inner.fromUs);
      const endUs = cutEnd(clip.startUs, clip.durationUs, inner.toUs);
      if (startUs >= endUs) continue;
      const cutUs = startUs - clip.startUs;
      // A mapped clip keeps its whole map, so the cut changes no sample heard (D82.6).
      const map = composedMap(clip, inner.offsetUs);
      entries.push({
        kind: 'clip',
        id: clip.id,
        assetId: clip.assetId,
        startUs: inner.offsetUs + startUs,
        durationUs: endUs - startUs,
        sourceStartUs:
          map === null
            ? clip.sourceStartUs + cutUs
            : sourceTimeOfMap(map, inner.offsetUs + startUs),
        ...(map === null ? {} : { map }),
        volume: clip.volume,
        lifetimeUs: clip.durationUs - cutUs,
        fadeInUs: cutUs === 0 ? clip.fadeInUs : 0,
        fadeOutUs: Math.min(clip.fadeOutUs, clip.durationUs - cutUs),
        ...volumeKeysOf(clip, inner.offsetUs),
      });
    }
    // The sound of each video it places, heard once per placement, by its path (D104.3).
    for (const { node: video, group } of videosOf(definition.nodes)) {
      const entry = videoEntry(video, group, inner);
      if (entry !== null) videos.push(entry);
    }
    definitionEntries(composition, definition.nodes, inner, entries, videos);
  }
}

/**
 * The audio plan of D52.4 and D54.3. A clip or a video at volume 0 is not heard
 * and is not in the plan, so its source is never read; neither is one whose
 * lifetime lies wholly at or after the end of what holds it. A composition clip
 * is in composition time and cut to the composition; a scene's clip and the
 * sound of a scene's video are in scene time, cut to their scene, and placed at
 * the scene's start (D49.3). The sound of a video in a group is heard only while
 * the group is active too (D42.4), from the source time its node shows at that
 * instant (D49.5). A sound at another speed or reversed carries its clip's map
 * in composition time (D82.6); a frozen video is not heard (D82.3). A video a
 * definition places is heard as a clip of the definition is, cut to what each
 * instance shows (D76, D104.3). A video's
 * fades are counted in its node's lifetime, a fade-in only when it is heard
 * from its start (D85.1), and a sound's volume curve is carried in composition
 * time; a curve that is 0 everywhere keeps its sound in the plan (D85.3).
 */
export function audioPlan(composition: ValidatedComposition): AudioPlan {
  const end = composition.durationUs;
  const entries: AudioPlanEntry[] = [];
  for (const clip of composition.clips) {
    const entry = clipEntry(clip, 0, end);
    if (entry !== null) entries.push(entry);
  }
  const placements = scenePlacements(composition);
  composition.scenes.forEach((scene, index) => {
    const offset = placements[index]?.startUs ?? 0;
    for (const clip of scene.clips) {
      const entry = clipEntry(clip, offset, scene.durationUs);
      if (entry !== null) entries.push(entry);
    }
  });
  // The clips of the definitions the instances of each scene place (D76), and the
  // sounds of the videos they place, which follow the videos of the scenes (D104.3).
  const placed: AudioPlanEntry[] = [];
  composition.scenes.forEach((scene, index) => {
    const offsetUs = placements[index]?.startUs ?? 0;
    definitionEntries(
      composition,
      scene.nodes,
      { offsetUs, fromUs: 0, toUs: scene.durationUs },
      entries,
      placed,
    );
  });
  composition.scenes.forEach((scene, index) => {
    const offsetUs = placements[index]?.startUs ?? 0;
    const hearing: Hearing = { offsetUs, fromUs: 0, toUs: scene.durationUs };
    for (const { node, group } of videosOf(scene.nodes)) {
      const entry = videoEntry(node, group, hearing);
      if (entry !== null) entries.push(entry);
    }
  });
  entries.push(...placed);
  return { durationUs: end, entries };
}
