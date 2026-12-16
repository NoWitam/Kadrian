/**
 * Videos in a definition (D104.3): the placements of the comparison fixture,
 * named by their paths, with their offsets, the part of each definition shown,
 * the times at which they show a frame, the source they sample, their sound in
 * the audio plan, two levels of instances, and the bound on placements. The
 * expectations are derived by hand from the rules and the fixture, never from
 * the code.
 */
import { comparisonComposition } from '@kadrion/test-fixtures';
import { describe, expect, it } from 'vitest';

import {
  audioPlan,
  MAX_PLACED_VIDEOS,
  placedVideos,
  placedVideoSourceRange,
  validateComposition,
  videoSceneTimeUs,
  videosInDefinitions,
  type PlacedVideo,
  type ValidatedComposition,
} from '../src/index.js';

function validated(document: unknown): ValidatedComposition {
  const result = validateComposition(document);
  if (!result.ok) throw new Error(result.errors.map(({ message }) => message).join('\n'));
  return result.composition;
}

type Draft = {
  definitions: Record<string, unknown>[];
  scenes: { nodes: Record<string, unknown>[] }[];
};

function draft(): Draft {
  return structuredClone(comparisonComposition) as Draft;
}

const comparison = validated(comparisonComposition);

function placement(placed: readonly PlacedVideo[], id: string): PlacedVideo {
  const found = placed.find(({ node }) => node.id === id);
  if (found === undefined) throw new Error(`No placement ${id}.`);
  return found;
}

describe('the videos the definitions of a document place (D104.3)', () => {
  it('names each by its path, in document order, with the asset its instance gives it', () => {
    const placed = placedVideos(comparison);
    expect(
      placed.map(({ node, scene, instances }) => [
        node.id,
        node.assetId,
        node.alpha,
        scene.id,
        instances.map(({ id }) => id),
      ]),
    ).toEqual([
      ['cmp-a/cmp-left', 'asset-video', { kind: 'none' }, 'scene-compare', ['cmp-a']],
      ['cmp-a/cmp-right', 'asset-video-green', { kind: 'none' }, 'scene-compare', ['cmp-a']],
      ['cmp-b/cmp-left', 'asset-video-green', { kind: 'none' }, 'scene-compare', ['cmp-b']],
      ['cmp-b/cmp-right', 'asset-video', { kind: 'none' }, 'scene-compare', ['cmp-b']],
      [
        'cmp-c/cmp-left-cut',
        'asset-video',
        { kind: 'video', assetId: 'asset-video-alpha' },
        'scene-compare',
        ['cmp-c'],
      ],
      ['cmp-c/cmp-right', 'asset-video-green', { kind: 'none' }, 'scene-compare', ['cmp-c']],
      ['cmp-d/cmp-left', 'asset-video-green', { kind: 'none' }, 'scene-compare', ['cmp-d']],
      ['cmp-d/cmp-right-fast', 'asset-video-sound', { kind: 'none' }, 'scene-compare', ['cmp-d']],
    ]);
    expect(videosInDefinitions(comparison)).toEqual(placed);
  });

  it('gives each its offset to definition time and the part of the definition its scene shows', () => {
    const placed = placedVideos(comparison);
    const windows = placed.map(({ node, offsetUs, shown }) => [node.id, offsetUs, shown]);
    expect(windows).toEqual([
      ['cmp-a/cmp-left', 0, { fromUs: 0, toUs: 2_000_000 }],
      ['cmp-a/cmp-right', 0, { fromUs: 0, toUs: 2_000_000 }],
      // From 0.5 s of the scene for 2 s: the whole definition, 0.5 s later.
      ['cmp-b/cmp-left', -500_000, { fromUs: 0, toUs: 2_000_000 }],
      ['cmp-b/cmp-right', -500_000, { fromUs: 0, toUs: 2_000_000 }],
      ['cmp-c/cmp-left-cut', 0, { fromUs: 0, toUs: 2_000_000 }],
      ['cmp-c/cmp-right', 0, { fromUs: 0, toUs: 2_000_000 }],
      // From 1 s for 1.2 s, from 300 ms of the definition: 300 ms to 1.5 s of it.
      ['cmp-d/cmp-left', -700_000, { fromUs: 300_000, toUs: 1_500_000 }],
      ['cmp-d/cmp-right-fast', -700_000, { fromUs: 300_000, toUs: 1_500_000 }],
    ]);
  });

  it('shows a frame only while its scene, every instance around it, and its own lifetime contain the time', () => {
    const placed = placedVideos(comparison);
    const late = placement(placed, 'cmp-b/cmp-left');
    expect(videoSceneTimeUs(late, 499_999)).toBeNull();
    expect(videoSceneTimeUs(late, 500_000)).toBe(0);
    expect(videoSceneTimeUs(late, 2_499_999)).toBe(1_999_999);
    expect(videoSceneTimeUs(late, 2_500_000)).toBeNull();
    const fast = placement(placed, 'cmp-d/cmp-right-fast');
    expect(videoSceneTimeUs(fast, 999_999)).toBeNull();
    expect(videoSceneTimeUs(fast, 1_000_000)).toBe(300_000);
    expect(videoSceneTimeUs(fast, 2_099_999)).toBe(1_399_999);
    // Its own lifetime of 1.4 s ends before its instance does.
    expect(videoSceneTimeUs(fast, 2_100_000)).toBeNull();
    const left = placement(placed, 'cmp-d/cmp-left');
    expect(videoSceneTimeUs(left, 2_199_999)).toBe(1_499_999);
    // The instance ends, though the definition and the node go on.
    expect(videoSceneTimeUs(left, 2_200_000)).toBeNull();
  });

  it('samples only the source of the part of its definition the scene shows', () => {
    const placed = placedVideos(comparison);
    expect(placedVideoSourceRange(placement(placed, 'cmp-a/cmp-left'))).toEqual({
      startUs: 0,
      durationUs: 2_000_000,
    });
    expect(placedVideoSourceRange(placement(placed, 'cmp-d/cmp-left'))).toEqual({
      startUs: 300_000,
      durationUs: 1_200_000,
    });
    // Elapsed 300 000 to 1 399 999 at speed 2: source 600 000 to 2 799 998.
    expect(placedVideoSourceRange(placement(placed, 'cmp-d/cmp-right-fast'))).toEqual({
      startUs: 600_000,
      durationUs: 2_199_999,
    });
  });

  it('is heard by its path from where its instance shows it, cut to what is shown', () => {
    const videos = audioPlan(comparison).entries.filter(({ kind }) => kind === 'video');
    // Every other placement is silent; a video entry with volume 0 is still listed.
    const fast = videos.find(({ id }) => id === 'cmp-d/cmp-right-fast');
    expect(fast).toMatchObject({
      kind: 'video',
      assetId: 'asset-video-sound',
      startUs: 1_000_000,
      durationUs: 1_100_000,
      sourceStartUs: 600_000,
      volume: 0.5,
      // Heard from 300 ms of its 1.4 s, as a clip of a definition is: what is left of it.
      lifetimeUs: 1_100_000,
      fadeInUs: 0,
    });
    expect(videos.map(({ id }) => id)).toContain('cmp-d/cmp-right-fast');
    expect(videos.every(({ id }) => id.includes('/'))).toBe(true);
  });

  it('finds the videos of a definition two levels deep, its offsets and windows summed and cut', () => {
    const document = draft();
    const [, , , , cmpD] = document.scenes[0]?.nodes ?? [];
    if (cmpD === undefined) throw new Error('No cmp-d.');
    // `wall` places `compare` from 200 ms of its own time, from 100 ms of it, for 1 s.
    document.definitions.push({
      id: 'wall',
      sourceHash: '',
      width: 640,
      height: 360,
      durationUs: 2_000_000,
      nodes: [
        { ...cmpD, id: 'inner', startUs: 200_000, durationUs: 1_000_000, sourceStartUs: 100_000 },
      ],
      clips: [],
      transitions: [],
      template: { inputs: [], bindings: [], conditions: [], repeats: [] },
    });
    // The scene places `wall` from 500 ms, from its start, for 2 s.
    document.scenes[0]?.nodes.splice(1, 4, {
      ...cmpD,
      id: 'outer',
      definitionId: 'wall',
      inputs: [],
      startUs: 500_000,
      durationUs: 2_000_000,
      sourceStartUs: 0,
    });
    const placed = placedVideos(validated(document));
    expect(placed.map(({ node, instances }) => [node.id, instances.map(({ id }) => id)])).toEqual([
      ['outer/inner/cmp-left', ['outer', 'outer/inner']],
      ['outer/inner/cmp-right-fast', ['outer', 'outer/inner']],
    ]);
    const [video] = placed;
    if (video === undefined) throw new Error('No video.');
    // 0 − 500 000, then 100 000 − 200 000.
    expect(video.offsetUs).toBe(-600_000);
    // `wall` is shown whole, 0 to 2 s; `inner` from 200 ms to 1.2 s of it, 100 ms to 1.1 s of `compare`.
    expect(video.shown).toEqual({ fromUs: 100_000, toUs: 1_100_000 });
    expect(videoSceneTimeUs(video, 699_999)).toBeNull();
    expect(videoSceneTimeUs(video, 700_000)).toBe(100_000);
    expect(videoSceneTimeUs(video, 1_699_999)).toBe(1_099_999);
    expect(videoSceneTimeUs(video, 1_700_000)).toBeNull();
  });

  it('places nothing from an instance that starts after its scene ends', () => {
    const document = draft();
    const [, cmpA] = document.scenes[0]?.nodes ?? [];
    if (cmpA === undefined) throw new Error('No cmp-a.');
    cmpA['startUs'] = 3_000_000;
    const ids = placedVideos(validated(document)).map(({ node }) => node.id);
    expect(ids.filter((id) => id.startsWith('cmp-a/'))).toEqual([]);
    expect(ids).toHaveLength(6);
  });
});

describe('the bound on the videos in definitions (D104.3)', () => {
  it('is 16', () => {
    expect(MAX_PLACED_VIDEOS).toBe(16);
  });

  /** The comparison with `count` more copies of `cmp-a`, each placing two videos. */
  function withCopies(count: number): Draft {
    const document = draft();
    const nodes = document.scenes[0]?.nodes;
    const cmpA = nodes?.[1];
    if (nodes === undefined || cmpA === undefined) throw new Error('No cmp-a.');
    for (let index = 0; index < count; index += 1)
      nodes.push({ ...cmpA, id: `copy-${String(index)}` });
    return document;
  }

  it('accepts 16 placements and refuses 18 with placements-exceeded at /scenes', () => {
    expect(videosInDefinitions(validated(withCopies(4)))).toHaveLength(16);
    const result = validateComposition(withCopies(5));
    expect(result.ok ? [] : result.errors.map(({ code, path }) => ({ code, path }))).toEqual([
      { code: 'placements-exceeded', path: '/scenes' },
    ]);
  });

  it('counts no video node of a scene itself', () => {
    const document = withCopies(4);
    const video = (document.definitions[0]?.['nodes'] as Record<string, unknown>[])[1];
    if (video === undefined) throw new Error('No video.');
    const nodes = document.scenes[0]?.nodes;
    for (let index = 0; index < 20; index += 1)
      nodes?.push({ ...video, id: `own-${String(index)}` });
    const composition = validated(document);
    expect(placedVideos(composition)).toHaveLength(36);
    expect(videosInDefinitions(composition)).toHaveLength(16);
  });
});
