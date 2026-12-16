/**
 * Custom HTML in a definition in pinned Chromium (D104.4, D104.5, D104.10):
 * each placement of the chart of the composition of placed Custom HTML, an
 * instance that fills a canvas of its definition's size with the values of
 * that placement, renders exactly the pixels of its definition instantiated
 * with those values and placed directly, at every time tried, its series by
 * the asset its value names and its beats from the times its values give, in
 * the element's own time; the frames of the composition meet their golden
 * frames in the pinned environment (D26.5); each placement is a frame of its
 * own, named by its path; its layout facts are stable and answer runs of text
 * (D103.4); and the Player's sought frames are the Producer's (D51.4). The
 * composition has no video, so no FFmpeg is needed.
 */
import { existsSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';

import {
  inspectLayout,
  launchChromium,
  openRenderSession,
  renderFrames,
  sha256,
  type LaunchedChromium,
} from '@kadrion/producer';
import { resolveAssets, type AssetResolver } from '@kadrion/renderer-dom';
import { frameToTimeUs, instanceDefinition, validateComposition } from '@kadrion/schema';
import {
  generatePlacedHtmlAssets,
  generateReferenceAssets,
  placedHtmlComposition,
  placedHtmlGoldenTimestamps,
} from '@kadrion/test-fixtures';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { customHtmlNodes } from '../../packages/producer/dist/render.js';

import {
  closeConformanceHost,
  openConformanceHost,
  playerWarnings,
  seekAndCapture,
} from './conformance-host.js';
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

const FPS = 30;
const MANIFEST = join(GOLDEN_DIRECTORY, 'placed-html.golden-frames.json');
const PATHS = ['chart-a/card-chart', 'chart-b/card-chart'];

const media = Object.fromEntries(
  generatePlacedHtmlAssets().map(({ id, mediaType, bytes }) => [id, { mediaType, bytes }]),
);

/** The reference assets and the series of the placed Custom HTML. */
const resolveAsset: AssetResolver = (request) => media[request.id] ?? referenceResolver(request);

const given = (): { id: string; mediaType: string; bytes: Uint8Array }[] => [
  ...generateReferenceAssets(),
  ...generatePlacedHtmlAssets(),
];

interface Draft {
  width: number;
  height: number;
  durationUs: number;
  scenes: { id: string; nodes: Record<string, unknown>[] }[];
  definitions: { id: string; width: number; height: number; durationUs: number }[];
  template: unknown;
}

/**
 * One placement of the fixture as the only content of a scene of its canvas
 * size: an instance that gives the placement's values, its times kept, or the
 * definition instantiated with those values and placed directly (D104).
 */
function chart(id: string, placed: 'directly' | 'instance'): unknown {
  const validated = validateComposition(placedHtmlComposition);
  if (!validated.ok) throw new Error('The placed Custom HTML does not validate.');
  const draft = structuredClone(placedHtmlComposition) as Draft;
  const definition = draft.definitions[0];
  const instance = draft.scenes[0]?.nodes.find((node) => node['id'] === id);
  if (definition === undefined || instance === undefined) throw new Error(`No chart ${id}.`);
  draft.width = definition.width;
  draft.height = definition.height;
  draft.durationUs = definition.durationUs;
  const scene = {
    id: 'scene-chart',
    durationUs: definition.durationUs,
    nodes: [] as unknown[],
    clips: [] as unknown[],
    transitions: [] as unknown[],
    effects: [] as unknown[],
  };
  if (placed === 'instance') {
    // Its own times, so its beats convert as in the fixture, at the definition's own size.
    scene.nodes = [
      {
        ...instance,
        position: { x: 0, y: 0 },
        width: definition.width,
        height: definition.height,
        fit: 'fill',
      },
    ];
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

describe('Custom HTML in a definition in pinned Chromium (D104.4)', () => {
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

  it('renders each placement as its definition instantiated with its values and placed directly', async () => {
    // After chart-b starts (frame 9), around each beat, and inside a pulse.
    const times = [10, 18, 21, 24, 33, 39, 50].map((frame) => frameToTimeUs(frame, FPS));
    const report: { chart: string; timeUs: number; differingPixels: number }[] = [];
    const firsts: Uint8Array[] = [];
    for (const [id, startUs, sourceStartUs] of [
      ['chart-a', 0, 0],
      ['chart-b', 300_000, 100_000],
    ] as const) {
      // An instance at scene time t shows its definition at t - startUs + sourceStartUs (D76).
      const direct = await framesOf(
        chart(id, 'directly'),
        times.map((timeUs) => timeUs - startUs + sourceStartUs),
      );
      const placed = await framesOf(chart(id, 'instance'), times);
      times.forEach((timeUs, at) => {
        const a = direct[at];
        const b = placed[at];
        if (a === undefined || b === undefined) throw new Error(`No frame at ${String(timeUs)}.`);
        report.push({
          chart: id,
          timeUs,
          differingPixels: difference(decodePng(a), decodePng(b)).differingPixels,
        });
        expect(samePixels(a, b), pixelReport(`${id} at ${String(timeUs)}`, a, b)).toBe(true);
      });
      const first = placed[0];
      if (first === undefined) throw new Error('No frame.');
      firsts.push(first);
    }
    writeReport('placed-html/placed.json', { environment: pinnedRun(chromium), report });
    // The premise: the placements show other series, so equal frames are not empty ones.
    const [a, b] = firsts;
    if (a === undefined || b === undefined) throw new Error('No frames.');
    expect(samePixels(a, b)).toBe(false);
  });

  it('renders the placed Custom HTML as its golden frames (D26.5)', async () => {
    const reportPath = 'placed-html/golden-comparison.json';
    const environment = pinnedRun(chromium);
    const times = placedHtmlGoldenTimestamps.map(({ timeUs }) => timeUs);
    const { frames } = await renderFrames({
      document: placedHtmlComposition,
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

  it('mounts each placement as a frame of its own, named by its path (D104.4)', async () => {
    const validated = validateComposition(placedHtmlComposition);
    if (!validated.ok) throw new Error('The placed Custom HTML does not validate.');
    const composition = validated.composition;
    expect(customHtmlNodes(composition)).toBe(2);
    const session = await openRenderSession({
      chromium,
      width: composition.width,
      height: composition.height,
      customHtmlNodes: customHtmlNodes(composition),
    });
    try {
      const assets = await resolveAssets(composition, resolveAsset, (bytes) =>
        Promise.resolve(sha256(bytes)),
      );
      await session.load(JSON.stringify(composition), assets);
      await session.frame(24, frameToTimeUs(24, FPS));
      const elements = await Promise.all(
        session.renderFrame.childFrames().map((frame) =>
          frame.evaluate(() => {
            const kadrion = (
              window as unknown as {
                kadrion: { instanceId: string; parameters: Record<string, unknown> };
              }
            ).kadrion;
            return { instanceId: kadrion.instanceId, parameters: kadrion.parameters };
          }),
        ),
      );
      writeReport('placed-html/instances.json', { environment: pinnedRun(chromium), elements });
      expect(elements.map(({ instanceId }) => instanceId).sort()).toEqual(PATHS);
      // The asset each placement's value names, and its beats in the element's own time (D104.5).
      const byPath = Object.fromEntries(
        elements.map(({ instanceId, parameters }) => [instanceId, parameters]),
      );
      expect(byPath['chart-a/card-chart']?.['series']).toBe('asset-series-a');
      expect(byPath['chart-b/card-chart']?.['series']).toBe('asset-series-b');
      // A time of the holder, in definition time, less the element's start (D104.5):
      // chart-b starts at 300000 and shows its definition from 100000.
      expect(byPath['chart-a/card-chart']?.['zero']).toBe(-100_000);
      expect(byPath['chart-b/card-chart']?.['zero']).toBe(-300_000);
      expect(byPath['chart-b/card-chart']?.['beats']).toEqual([
        { timeUs: 400_000, level: 1 },
        { timeUs: 1_000_000, level: 0.5 },
      ]);
    } finally {
      await session.close();
    }
  });

  it('gives stable layout facts with the runs of text of each placement (D103.4)', async () => {
    const times = placedHtmlGoldenTimestamps.map(({ timeUs }) => timeUs);
    const request = { document: placedHtmlComposition, resolveAsset, timesUs: times, chromium };
    const first = await inspectLayout(request);
    const second = await inspectLayout(request);
    expect(JSON.stringify(second)).toBe(JSON.stringify(first));
    const placements = first.instants.map(({ timeUs, nodes }) => ({
      timeUs,
      nodes: nodes
        .filter((node) => node.type === 'custom-html')
        .map(({ id, path, drawn, textRuns }) => ({
          // Inside an instance the facts give the document ID and the instances around it (D76).
          id: [...path, id].join('/'),
          drawn,
          status: textRuns?.status ?? null,
          runs: textRuns?.runs.length ?? 0,
        })),
    }));
    writeReport('placed-html/layout-facts.json', {
      environment: pinnedRun(chromium),
      placements,
    });
    const drawn = placements.flatMap(({ nodes }) => nodes.filter((node) => node.drawn));
    expect(new Set(drawn.map(({ id }) => id))).toEqual(new Set(PATHS));
    for (const node of drawn) {
      expect(node.status, node.id).toBe('ok');
      expect(node.runs, node.id).toBeGreaterThan(0);
    }
  });

  it("shows in the Player's sought frames what the Producer renders, forwards and backwards (D51.4, D104.4)", async () => {
    // The golden frames, and both sides of the edges of chart-b (frames 9 and 54) and its element.
    const frames = [0, 8, 9, 12, 18, 24, 39, 53, 54, 59];
    const times = frames.map((frame) => frameToTimeUs(frame, FPS));
    const produced = await renderFrames({
      document: placedHtmlComposition,
      resolveAsset,
      timesUs: times,
      chromium,
    });
    const host = await openConformanceHost(
      chromium,
      JSON.stringify(placedHtmlComposition),
      given(),
    );
    const rows: { order: string; timeUs: number; differingPixels: number }[] = [];
    try {
      for (const [order, sequence] of [
        ['forwards', times],
        ['backwards', [...times].reverse()],
      ] as const) {
        for (const timeUs of sequence) {
          const shown = await seekAndCapture(host, timeUs, null);
          expect(shown.runtimeHash).toBe(produced.manifest.runtime.contentHash);
          const reference = produced.frames.find((frame) => frame.timeUs === timeUs)?.png;
          if (reference === undefined) throw new Error(`No frame of ${String(timeUs)}.`);
          rows.push({
            order,
            timeUs,
            differingPixels: difference(decodePng(shown.png), decodePng(reference)).differingPixels,
          });
        }
      }
      expect(await playerWarnings(host)).toEqual([]);
    } finally {
      await closeConformanceHost(host);
    }
    writeReport('placed-html/player-sought.json', { environment: pinnedRun(chromium), rows });
    for (const row of rows) {
      expect(row.differingPixels, `${row.order} ${String(row.timeUs)}`).toBe(0);
    }
  }, 600_000);
});
