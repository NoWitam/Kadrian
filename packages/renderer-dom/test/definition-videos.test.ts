/**
 * Videos in a definition in the rendered tree (D104.3): each placement is a
 * video node of its own, named by its path, that takes the frame of the
 * instant while it and every instance around it are active, and no frame
 * otherwise; an inactive instance's nodes, evaluated at the nearest instant of
 * its lifetime, ask for none. The nodes that ask for a frame are exactly those
 * the Producer decodes one for (`videoSceneTimeUs` of `@kadrion/schema`).
 */
import { evaluateComposition } from '@kadrion/runtime';
import { placedVideos, videoSceneTimeUs } from '@kadrion/schema';
import { comparisonComposition, comparisonGoldenTimestamps } from '@kadrion/test-fixtures';
import { describe, expect, it } from 'vitest';

import { applyVideoFrames, mountComposition } from '../src/index.js';
import { RenderError } from '../src/errors.js';
import { createRoot, elementOf, TRUSTED, validated } from './support.js';

const composition = validated(comparisonComposition);
const urls = { 'asset-font': 'data:font/ttf,' };

function mounted(): HTMLElement {
  const root = createRoot();
  mountComposition(root, composition, urls, TRUSTED);
  return root;
}

function frame(nodeId: string): { nodeId: string; mediaType: string; bytes: ArrayBuffer } {
  return { nodeId, mediaType: 'image/png', bytes: new Uint8Array([1, 2, 3]).buffer };
}

/** The placements the Producer decodes a frame for at `timeUs`. */
function decoded(timeUs: number): string[] {
  return placedVideos(composition)
    .filter((video) => videoSceneTimeUs(video, timeUs) !== null)
    .map(({ node }) => node.id);
}

describe('the frames of videos in a definition (D104.3)', () => {
  it('mounts every placement as a video node of its own, by its path', () => {
    const root = mounted();
    for (const id of [
      'cmp-a/cmp-left',
      'cmp-b/cmp-right',
      'cmp-c/cmp-left-cut',
      'cmp-d/cmp-right-fast',
    ]) {
      expect(elementOf(root, id).localName, id).toBe('img');
    }
  });

  it('takes a frame for the placements of the active instances alone', () => {
    const root = mounted();
    const state = evaluateComposition(composition, 0);
    // cmp-b and cmp-d have not started: their nodes are evaluated at their first instant.
    expect(decoded(0)).toEqual([
      'cmp-a/cmp-left',
      'cmp-a/cmp-right',
      'cmp-c/cmp-left-cut',
      'cmp-c/cmp-right',
    ]);
    applyVideoFrames(root, state, decoded(0).map(frame));
    for (const id of decoded(0)) expect(elementOf(root, id).hasAttribute('src'), id).toBe(true);
    expect(elementOf(root, 'cmp-b/cmp-left').hasAttribute('src')).toBe(false);
    expect(() => {
      applyVideoFrames(root, state, [...decoded(0), 'cmp-b/cmp-left'].map(frame));
    }).toThrow(RenderError);
    expect(() => {
      applyVideoFrames(root, state, decoded(0).slice(1).map(frame));
    }).toThrow(/no frame for the active video nodes "cmp-a\/cmp-left"/);
  });

  it('asks for exactly the frames the Producer decodes, at every golden time and around every edge', () => {
    const times = [
      ...comparisonGoldenTimestamps.map(({ timeUs }) => timeUs),
      499_999,
      500_000,
      999_999,
      1_000_000,
      1_999_999,
      2_000_000,
      2_099_999,
      2_100_000,
      2_199_999,
      2_200_000,
      2_499_999,
      2_500_000,
      2_999_999,
    ];
    const root = mounted();
    for (const timeUs of times) {
      const state = evaluateComposition(composition, timeUs);
      expect(() => {
        applyVideoFrames(root, state, decoded(timeUs).map(frame));
      }, String(timeUs)).not.toThrow();
    }
    expect(decoded(2_100_000)).toEqual(['cmp-b/cmp-left', 'cmp-b/cmp-right', 'cmp-d/cmp-left']);
    expect(decoded(2_999_999)).toEqual([]);
  });
});
