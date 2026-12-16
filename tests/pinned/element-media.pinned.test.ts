/**
 * An element with the host's media in pinned Chromium (D104.1, D104.2,
 * D104.11): each card of the composition of element media, an instance that
 * fills a canvas of its definition's size with the values of that card,
 * renders exactly the pixels of its definition instantiated with those values
 * and placed directly, at every time tried, its photo by the asset its value
 * names and its title from the time its cue gives; and the frames of the
 * composition, which places the element three times with other photos, sounds,
 * and cues, meet their golden frames in the pinned environment (D26.5). The
 * composition has no video, so no FFmpeg is needed.
 */
import { existsSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';

import { launchChromium, renderFrames, type LaunchedChromium } from '@kadrion/producer';
import type { AssetResolver } from '@kadrion/renderer-dom';
import { frameToTimeUs, instanceDefinition, validateComposition } from '@kadrion/schema';
import {
  elementMediaComposition,
  elementMediaGoldenTimestamps,
  generateElementMediaAssets,
} from '@kadrion/test-fixtures';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import {
  decodePng,
  difference,
  GOLDEN_DIRECTORY,
  OUTPUT_DIRECTORY,
  pinnedRun,
  pixelReport,
  referenceResolver,
  samePixels,
  writeReport,
} from './support.js';

const MANIFEST = join(GOLDEN_DIRECTORY, 'element-media.golden-frames.json');

const media = Object.fromEntries(
  generateElementMediaAssets().map(({ id, mediaType, bytes }) => [id, { mediaType, bytes }]),
);

/** The reference assets and the other photos and sounds of the element media. */
const resolveAsset: AssetResolver = (request) => media[request.id] ?? referenceResolver(request);

interface Draft {
  width: number;
  height: number;
  durationUs: number;
  scenes: { id: string; nodes: Record<string, unknown>[] }[];
  definitions: { id: string; width: number; height: number; durationUs: number }[];
  template: unknown;
}

/**
 * One card of the fixture as the only content of a scene of its canvas size:
 * an instance that gives the card's values, its times kept, or the definition
 * instantiated with those values and placed directly (D104).
 */
function card(id: string, placed: 'directly' | 'instance'): unknown {
  const validated = validateComposition(elementMediaComposition);
  if (!validated.ok) throw new Error('The element media does not validate.');
  const draft = structuredClone(elementMediaComposition) as Draft;
  const definition = draft.definitions[0];
  const instance = draft.scenes[0]?.nodes.find((node) => node['id'] === id);
  if (definition === undefined || instance === undefined) throw new Error(`No card ${id}.`);
  draft.width = definition.width;
  draft.height = definition.height;
  draft.durationUs = definition.durationUs;
  const scene = {
    id: 'scene-card',
    durationUs: definition.durationUs,
    nodes: [] as unknown[],
    clips: [] as unknown[],
    transitions: [] as unknown[],
    effects: [] as unknown[],
  };
  if (placed === 'instance') {
    // Its own times, so its cue converts as in the fixture.
    scene.nodes = [{ ...instance, position: { x: 0, y: 0 }, fit: 'fill' }];
    draft.scenes = [scene] as unknown as Draft['scenes'];
    return draft;
  }
  const holder = validated.composition.scenes[0]?.nodes.find((node) => node.id === id);
  if (holder?.type !== 'instance') throw new Error(`No instance ${id}.`);
  const shown = instanceDefinition(validated.composition, holder);
  if (shown === null) throw new Error(`No definition of ${id}.`);
  // Inside the instance every ID is addressed by the path to it (D76).
  const unscoped = JSON.parse(JSON.stringify(shown).split(`"${id}/`).join('"')) as {
    nodes: unknown[];
    transitions: unknown[];
  };
  scene.nodes = unscoped.nodes;
  scene.transitions = unscoped.transitions;
  draft.definitions = [];
  draft.template = { inputs: [], bindings: [], conditions: [], repeats: [] };
  draft.scenes = [scene] as unknown as Draft['scenes'];
  return draft;
}

describe('an element with the host media in pinned Chromium (D104)', () => {
  let chromium: LaunchedChromium;

  const framesOf = async (document: unknown, timesUs: number[]): Promise<Uint8Array[]> => {
    const { frames } = await renderFrames({ document, resolveAsset, timesUs, chromium });
    return frames.map(({ png }) => png);
  };

  beforeAll(async () => {
    chromium = await launchChromium();
  });

  afterAll(async () => {
    await chromium.browser.close();
  });

  it('renders each card as its definition instantiated with its values and placed directly', async () => {
    // Before, at, and after each cue, and inside the fade of a title.
    const times = [0, 15, 21, 36, 57, 66].map((frame) => frameToTimeUs(frame, 30));
    const report: { card: string; timeUs: number; differingPixels: number }[] = [];
    const firsts: Uint8Array[] = [];
    for (const [id, sourceStartUs] of [
      ['card-a', 0],
      ['card-b', 0],
      ['card-c', 200_000],
    ] as const) {
      // An instance at scene time t shows its definition at t + sourceStartUs (D76).
      const direct = await framesOf(
        card(id, 'directly'),
        times.map((timeUs) => timeUs + sourceStartUs),
      );
      const placed = await framesOf(card(id, 'instance'), times);
      times.forEach((timeUs, at) => {
        const a = direct[at];
        const b = placed[at];
        if (a === undefined || b === undefined) throw new Error(`No frame at ${String(timeUs)}.`);
        report.push({
          card: id,
          timeUs,
          differingPixels: difference(decodePng(a), decodePng(b)).differingPixels,
        });
        expect(samePixels(a, b), pixelReport(`${id} at ${String(timeUs)}`, a, b)).toBe(true);
      });
      const first = direct[0];
      if (first === undefined) throw new Error('No frame.');
      firsts.push(first);
    }
    writeReport('element-media/placed.json', { environment: pinnedRun(chromium), report });
    // The premise: the cards show other photos, so equal frames are not empty ones.
    const [a, b, c] = firsts;
    if (a === undefined || b === undefined || c === undefined) throw new Error('No frames.');
    expect(samePixels(a, b)).toBe(false);
    expect(samePixels(b, c)).toBe(false);
  });

  it('renders the element media as its golden frames (D26.5)', async () => {
    const reportPath = 'element-media/golden-comparison.json';
    const environment = pinnedRun(chromium);
    const times = elementMediaGoldenTimestamps.map(({ timeUs }) => timeUs);
    const { frames } = await renderFrames({
      document: elementMediaComposition,
      resolveAsset,
      timesUs: times,
      chromium,
    });
    const goldens = existsSync(MANIFEST)
      ? (JSON.parse(readFileSync(MANIFEST, 'utf8')) as {
          environment: { pinned: boolean };
          frames: { file: string; timeUs: number }[];
        })
      : null;
    const report = frames.map(({ timeUs, png }) => {
      const file = goldens?.frames.find((frame) => frame.timeUs === timeUs)?.file;
      return {
        timeUs,
        difference:
          file === undefined
            ? null
            : difference(decodePng(readFileSync(join(GOLDEN_DIRECTORY, file))), decodePng(png)),
      };
    });
    rmSync(join(OUTPUT_DIRECTORY, reportPath), { force: true });
    writeReport(reportPath, { environment, goldens: goldens !== null, report });
    if (!environment.pinned) {
      console.info(`Not the pinned environment: ${reportPath} is not asserted.`);
      return;
    }
    expect(
      goldens,
      'Run "node --run goldens:update" in the pinned container first.',
    ).not.toBeNull();
    expect(goldens?.environment.pinned).toBe(true);
    expect(report).toHaveLength(times.length);
    for (const { timeUs, difference: found } of report) {
      expect(found?.differingPixels, String(timeUs)).toBe(0);
    }
  });
});
