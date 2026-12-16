/**
 * Videos in a definition in pinned Chromium with the pinned FFmpeg (D104.3,
 * D104.9): each card of the comparison composition, an instance that fills a
 * canvas of its definition's size with the values of that card, renders in the
 * Producer exactly the pixels of its definition instantiated with those values
 * and placed directly, its videos among them, at every time tried, the time of
 * its holder shifted by its source start; the MP4 of each card, its sound
 * among it, is the MP4 of the same nodes placed directly, byte for byte; a
 * range job of the composition renders the frames of the whole export; and the
 * frames of the composition, which places the element four times, meet their
 * golden frames in the pinned environment (D26.5). The Player shows every
 * placed video by its path (D104.3, PR-135): its sought frames are the
 * Producer's of the same run, to the pixel, forwards and backwards, at the
 * golden times and around every edge of a placement (D51.4); its parity
 * record against the golden frames is gated by D34.1 (D51.6); and its playing
 * frames of each card, whose videos are at their own size, are its sought
 * frames to the pixel (D87.6), those of the whole composition, which shows
 * them scaled, measured. Skipped without `KADRION_FFMPEG` and
 * `KADRION_FFPROBE`; required where the run is pinned.
 */
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import {
  awaitPresented,
  captureFrame,
  exportMp4,
  launchChromium,
  PINNED_IMAGE,
  PINNED_IMAGE_VARIABLE,
  renderFrames,
  renderSegments,
  type LaunchedChromium,
} from '@kadrion/producer';
import type { AssetResolver } from '@kadrion/renderer-dom';
import {
  frameToTimeUs,
  instanceDefinition,
  placedVideos,
  timeUsToFrame,
  validateComposition,
  videoSceneTimeUs,
} from '@kadrion/schema';
import {
  ALPHA_FIXTURE,
  comparisonComposition,
  comparisonGoldenTimestamps,
  generateReferenceAssets,
  GREEN_SCREEN_FIXTURE,
  VIDEO_FIXTURE,
  VIDEO_SOUND_FIXTURE,
} from '@kadrion/test-fixtures';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import {
  compareFrame,
  distManifest,
  goldenManifestPath,
  measure,
  parityMode,
  parityRecord,
  recordProblems,
  sha256,
  type GoldenManifest,
  type ParityRow,
} from '../parity/parity.js';

import {
  closeConformanceHost,
  openConformanceHost,
  playback,
  playerWarnings,
  seekAndCapture,
  type ConformanceHost,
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
import {
  makeAlphaFixture,
  makeGreenScreenFixture,
  makeVideoFixture,
  makeVideoSoundFixture,
} from './video-fixture.ts';

const ffmpegPath = process.env.KADRION_FFMPEG;
const ffprobePath = process.env.KADRION_FFPROBE;
const available = ffmpegPath !== undefined && ffprobePath !== undefined;
const pinned = process.env[PINNED_IMAGE_VARIABLE] === PINNED_IMAGE;
const FFMPEG = { ffmpegPath: ffmpegPath ?? '', ffprobePath: ffprobePath ?? '' };
const MANIFEST = join(GOLDEN_DIRECTORY, 'comparison.golden-frames.json');
const RECORD = join('comparison-parity', 'comparison-parity-measurement.json');
const FAILED_RECORD = join('comparison-parity', 'comparison-parity-measurement.failed.json');
const FPS = 30;

/** The cards of the fixture, each with the source start of its instance. */
const CARDS = [
  ['cmp-a', 0],
  ['cmp-b', 0],
  ['cmp-c', 0],
  ['cmp-d', 300_000],
] as const;

interface Draft {
  width: number;
  height: number;
  durationUs: number;
  scenes: { id: string; nodes: Record<string, unknown>[] }[];
  definitions: {
    id: string;
    width: number;
    height: number;
    durationUs: number;
    nodes: Record<string, unknown>[];
  }[];
  template: unknown;
}

function fileHash(file: string): string {
  return `sha256:${createHash('sha256').update(readFileSync(file)).digest('hex')}`;
}

/**
 * One card of the fixture as the only content of a scene of its canvas size,
 * from time 0: an instance at the definition's size that gives the card's
 * values and shows its definition from `sourceStartUs`, or the definition
 * instantiated with those values and placed directly (D104.3), whose time `t`
 * the instance shows at `t − sourceStartUs`. On the canvas `720p`, 1280x720,
 * the card lies at its own size in the top left corner, over a background of
 * the definition's own background in both forms, so that the MP4 presets of
 * D07, which never upscale, take it.
 */
function card(
  id: string,
  placed: 'directly' | 'instance',
  sourceStartUs: number,
  canvas: 'definition' | '720p' = 'definition',
): unknown {
  const draft = structuredClone(comparisonComposition) as Draft;
  const definition = draft.definitions[0];
  const original = draft.scenes[0]?.nodes.find((node) => node['id'] === id);
  if (definition === undefined || original === undefined) throw new Error(`No card ${id}.`);
  const instance = {
    ...original,
    startUs: 0,
    durationUs: definition.durationUs - sourceStartUs,
    sourceStartUs,
    position: { x: 0, y: 0 },
    width: definition.width,
    height: definition.height,
    fit: 'fill',
  };
  draft.width = definition.width;
  draft.height = definition.height;
  draft.durationUs = definition.durationUs - sourceStartUs;
  const scene = {
    id: 'scene-card',
    durationUs: draft.durationUs,
    nodes: [] as unknown[],
    clips: [] as unknown[],
    transitions: [] as unknown[],
    effects: [] as unknown[],
  };
  if (canvas === '720p') {
    draft.width = 1280;
    draft.height = 720;
  }
  if (placed === 'instance') {
    const background = definition.nodes[0];
    scene.nodes =
      canvas === '720p' && background !== undefined
        ? [{ ...background, id: 'card-background', durationUs: scene.durationUs }, instance]
        : [instance];
    draft.scenes = [scene] as unknown as Draft['scenes'];
    return draft;
  }
  const validated = validateComposition({
    ...draft,
    width: definition.width,
    height: definition.height,
    scenes: [{ ...scene, nodes: [instance] }],
  });
  if (!validated.ok) throw new Error(`The card ${id} does not validate.`);
  const holder = validated.composition.scenes[0]?.nodes[0];
  if (holder?.type !== 'instance') throw new Error(`No instance ${id}.`);
  const shown = instanceDefinition(validated.composition, holder);
  if (shown === null) throw new Error(`No definition of ${id}.`);
  // Inside the instance every ID is addressed by the path to it (D76).
  const unscoped = JSON.parse(JSON.stringify(shown).split(`"${id}/`).join('"')) as {
    nodes: unknown[];
    transitions: unknown[];
  };
  // Placed directly, the definition is shown from its time 0: the card shows it from its source start.
  draft.durationUs = definition.durationUs;
  scene.durationUs = definition.durationUs;
  scene.nodes = unscoped.nodes;
  scene.transitions = unscoped.transitions;
  draft.definitions = [];
  draft.template = { inputs: [], bindings: [], conditions: [], repeats: [] };
  draft.scenes = [scene] as unknown as Draft['scenes'];
  return draft;
}

describe('the pinned FFmpeg for the comparison composition (D104.3)', () => {
  it('is given wherever the run is pinned', () => {
    if (pinned) expect(available).toBe(true);
    if (!available) {
      console.info(
        'The comparison tests are skipped: KADRION_FFMPEG and KADRION_FFPROBE are not set.',
      );
    }
  });
});

describe.skipIf(!available)('videos in a definition in pinned Chromium (D104.3)', () => {
  let chromium: LaunchedChromium;
  let videos: Record<string, { bytes: Uint8Array; mediaType: string }>;
  /** The MP4 files and segments, outside the reports: only their hashes are evidence. */
  let EXPORTS: string;

  const resolveAsset: AssetResolver = (request) => videos[request.id] ?? referenceResolver(request);

  const framesOf = async (document: unknown, timesUs: number[]): Promise<Uint8Array[]> => {
    const { frames } = await renderFrames({
      document,
      resolveAsset,
      timesUs,
      chromium,
      ffmpeg: FFMPEG,
    });
    return frames.map(({ png }) => png);
  };

  beforeAll(async () => {
    chromium = await launchChromium();
    videos = {
      [VIDEO_FIXTURE.id]: {
        bytes: await makeVideoFixture(FFMPEG.ffmpegPath),
        mediaType: VIDEO_FIXTURE.mediaType,
      },
      [ALPHA_FIXTURE.id]: {
        bytes: await makeAlphaFixture(FFMPEG.ffmpegPath),
        mediaType: ALPHA_FIXTURE.mediaType,
      },
      [GREEN_SCREEN_FIXTURE.id]: {
        bytes: await makeGreenScreenFixture(FFMPEG.ffmpegPath),
        mediaType: GREEN_SCREEN_FIXTURE.mediaType,
      },
      [VIDEO_SOUND_FIXTURE.id]: {
        bytes: await makeVideoSoundFixture(FFMPEG.ffmpegPath),
        mediaType: VIDEO_SOUND_FIXTURE.mediaType,
      },
    };
    EXPORTS = mkdtempSync(join(tmpdir(), 'kadrion-comparison-'));
  }, 300_000);

  afterAll(async () => {
    rmSync(EXPORTS, { recursive: true, force: true });
    await chromium.browser.close();
  });

  it('renders each card as its definition instantiated with its values and placed directly', async () => {
    // From the first frame to past the end of the video at speed 2 in cmp-d.
    const times = [0, 10, 21, 30, 35].map((frame) => frameToTimeUs(frame, 30));
    const report: { card: string; timeUs: number; differingPixels: number }[] = [];
    const firsts: Uint8Array[] = [];
    for (const [id, sourceStartUs] of CARDS) {
      // An instance at scene time t shows its definition at t + sourceStartUs (D76).
      const direct = await framesOf(
        card(id, 'directly', sourceStartUs),
        times.map((timeUs) => timeUs + sourceStartUs),
      );
      const placed = await framesOf(card(id, 'instance', sourceStartUs), times);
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
    writeReport('comparison/placed.json', { environment: pinnedRun(chromium), report });
    // The premise: the cards show other videos, so equal frames are not empty ones.
    const [a, b, c, d] = firsts;
    if (a === undefined || b === undefined || c === undefined || d === undefined) {
      throw new Error('No frames.');
    }
    expect(samePixels(a, b)).toBe(false);
    expect(samePixels(a, c)).toBe(false);
    expect(samePixels(a, d)).toBe(false);
  }, 600_000);

  it('exports the MP4 of each card, its sound among it, as that of its nodes placed directly', async () => {
    const report: { card: string; instance: string; directly: string }[] = [];
    for (const [id] of CARDS) {
      const run = async (placed: 'directly' | 'instance') =>
        exportMp4({
          document: card(id, placed, 0, '720p'),
          resolveAsset,
          preset: '720p',
          outputPath: join(EXPORTS, `${id}-${placed}.mp4`),
          ffmpeg: FFMPEG,
          chromium,
        });
      const instance = await run('instance');
      const directly = await run('directly');
      report.push({
        card: id,
        instance: fileHash(instance.outputPath),
        directly: fileHash(directly.outputPath),
      });
      expect(instance.manifest.frames, id).toEqual(directly.manifest.frames);
      expect(fileHash(instance.outputPath), id).toBe(fileHash(directly.outputPath));
    }
    writeReport('comparison/mp4.json', report);
    // The premise: cmp-d is heard, its video at speed 2 placed by its path.
    const d = await exportMp4({
      document: card('cmp-d', 'instance', 0, '720p'),
      resolveAsset,
      preset: '720p',
      outputPath: join(EXPORTS, 'cmp-d-heard.mp4'),
      ffmpeg: FFMPEG,
      chromium,
    });
    expect(d.manifest.audio?.sounds.map(({ id }) => id)).toEqual(['cmp-d/cmp-right-fast']);
  }, 900_000);

  it('renders in a range job the frames of the whole export', async () => {
    // The composition on a canvas of 1280x720, which the preset 720p takes as it is.
    const document = { ...(comparisonComposition as object), width: 1280, height: 720 };
    const full = await exportMp4({
      document,
      resolveAsset,
      preset: '720p',
      segmentFrames: 15,
      outputPath: join(EXPORTS, 'comparison-full.mp4'),
      ffmpeg: FFMPEG,
      chromium,
    });
    const directory = join(EXPORTS, 'range');
    mkdirSync(directory, { recursive: true });
    // Frames 45 to 89: cmp-b and cmp-d after the start of the range, and both ends.
    const range = await renderSegments({
      document,
      resolveAsset,
      preset: '720p',
      segmentFrames: 15,
      range: { fromUs: 1_500_000, toUs: 3_000_000 },
      outputDirectory: directory,
      ffmpeg: FFMPEG,
      chromium,
    });
    const expected = full.manifest.frames.filter(({ index }) => index >= 45);
    expect(expected).toHaveLength(45);
    expect(range.manifest.frames).toEqual(expected);
    writeReport('comparison/range.json', {
      full: full.manifest.frames.length,
      range: range.manifest.frames.length,
      sounds: full.manifest.audio?.sounds.map(({ id }) => id) ?? [],
    });
  }, 600_000);

  it('renders the comparison composition as its golden frames (D26.5)', async () => {
    const reportPath = 'comparison/golden-comparison.json';
    const environment = pinnedRun(chromium);
    const times = comparisonGoldenTimestamps.map(({ timeUs }) => timeUs);
    const { frames } = await renderFrames({
      document: comparisonComposition,
      resolveAsset,
      timesUs: times,
      chromium,
      ffmpeg: FFMPEG,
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
  }, 300_000);

  // --- the Player (D104.3, PR-135) -------------------------------------------------

  /** What the conformance host gives the Player: the reference assets and the four videos. */
  const given = (): { id: string; mediaType: string; bytes: Uint8Array }[] => [
    ...generateReferenceAssets(),
    ...Object.entries(videos).map(([id, { bytes, mediaType }]) => ({ id, mediaType, bytes })),
  ];

  /** The paths of the placed videos of `document` that show a frame at `timeUs` (D104.3). */
  const shownPaths = (document: unknown, timeUs: number): string[] => {
    const validated = validateComposition(document);
    if (!validated.ok) throw new Error('The document does not validate.');
    return placedVideos(validated.composition)
      .filter((placed) => videoSceneTimeUs(placed, timeUs) !== null)
      .map(({ node }) => node.id);
  };

  /** The local names of the elements of `paths` in the render page: `img` sought, `canvas` playing. */
  const tagsOf = (host: ConformanceHost, paths: readonly string[]) =>
    host.renderFrame.evaluate(
      (ids) =>
        ids.map(
          (id) => document.querySelector(`[data-kadrion-node="${CSS.escape(id)}"]`)?.localName,
        ),
      [...paths],
    );

  it("shows in the Player's sought frames what the Producer renders, forwards and backwards, at the golden times and around every edge of a placement (D51.4, D104.3)", async () => {
    // The golden frames, and both sides of the start and the end of every card (cmp-b from
    // frame 15 to 75, cmp-d from 30 to 66, cmp-a and cmp-c to 60) and of cmp-d's fast video.
    const frames = [0, 14, 15, 18, 29, 30, 33, 34, 39, 45, 59, 60, 63, 65, 66, 74, 75, 89];
    const times = frames.map((frame) => frameToTimeUs(frame, FPS));
    const produced = await renderFrames({
      document: comparisonComposition,
      resolveAsset,
      timesUs: times,
      chromium,
      ffmpeg: FFMPEG,
    });
    const host = await openConformanceHost(
      chromium,
      JSON.stringify(comparisonComposition),
      given(),
    );
    const rows: {
      order: string;
      timeUs: number;
      placements: string[];
      differingPixels: number;
      maxChannelDifference: number;
    }[] = [];
    try {
      for (const [order, sequence] of [
        ['forwards', times],
        ['backwards', [...times].reverse()],
      ] as const) {
        for (const timeUs of sequence) {
          const shown = await seekAndCapture(host, timeUs, null);
          expect(shown.runtimeHash).toBe(produced.manifest.runtime.contentHash);
          const placements = shownPaths(comparisonComposition, timeUs);
          expect(await tagsOf(host, placements), String(timeUs)).toEqual(
            placements.map(() => 'img'),
          );
          const reference = produced.frames.find((frame) => frame.timeUs === timeUs)?.png;
          if (reference === undefined) throw new Error(`No frame of ${String(timeUs)}.`);
          const metric = measure(decodePng(shown.png), decodePng(reference));
          rows.push({
            order,
            timeUs,
            placements,
            differingPixels: metric.differingPixels,
            maxChannelDifference: metric.maxChannelDifference,
          });
        }
      }
      expect(await playerWarnings(host)).toEqual([]);
    } finally {
      await closeConformanceHost(host);
    }
    writeReport('comparison/player-sought.json', { environment: pinnedRun(chromium), rows });
    // The premise: every one of the eight placements was shown at some time tried.
    expect(new Set(rows.flatMap(({ placements }) => placements)).size).toBe(8);
    for (const row of rows) {
      expect(row.differingPixels, `${row.order} ${String(row.timeUs)}`).toBe(0);
      expect(row.maxChannelDifference, `${row.order} ${String(row.timeUs)}`).toBe(0);
    }
  }, 600_000);

  it('measures parity against the committed comparison golden frames, gated in the pinned environment (D33, D34, D51.6, D104.3)', async () => {
    rmSync(join(OUTPUT_DIRECTORY, RECORD), { force: true });
    rmSync(join(OUTPUT_DIRECTORY, FAILED_RECORD), { force: true });
    const manifestBytes = readFileSync(MANIFEST);
    const manifest = JSON.parse(manifestBytes.toString('utf8')) as GoldenManifest;
    const times = comparisonGoldenTimestamps.map(({ timeUs }) => timeUs);
    const validated = validateComposition(comparisonComposition);
    if (!validated.ok) throw new Error('The comparison composition does not validate.');
    const { width, height } = validated.composition;
    const host = await openConformanceHost(
      chromium,
      JSON.stringify(comparisonComposition),
      given(),
    );
    const rows: ParityRow[] = [];
    let playerDist: ReturnType<typeof distManifest>;
    try {
      for (const timeUs of times) {
        const entry = manifest.frames.find((frame) => frame.timeUs === timeUs);
        if (entry === undefined)
          throw new Error(`No comparison golden frame of ${String(timeUs)}.`);
        const shown = await seekAndCapture(host, timeUs, null);
        rows.push(
          compareFrame(
            { width, height, frameIndex: timeUsToFrame(timeUs, FPS) },
            { ...shown, compositionHash: host.compositionHash },
            {
              png: new Uint8Array(readFileSync(join(GOLDEN_DIRECTORY, entry.file))),
              file: entry.file,
              timeUs: entry.timeUs,
              index: entry.index,
              sha256: entry.sha256,
              runtimeHash: manifest.render.runtime.contentHash,
              compositionHash: manifest.render.compositionHash,
              prefix: 'comparison',
            },
          ),
        );
      }
      playerDist = distManifest(host.servedFiles);
    } finally {
      await closeConformanceHost(host);
    }
    const environment = pinnedRun(chromium);
    const gate =
      parityMode(
        process.env[PINNED_IMAGE_VARIABLE],
        PINNED_IMAGE,
        environment,
        manifest.environment,
      ) === 'gate';
    const record = parityRecord(
      environment,
      {
        goldenManifest: goldenManifestPath('comparison'),
        goldenManifestSha256: sha256(manifestBytes),
        runtimeHash: manifest.render.runtime.contentHash,
        compositionHash: manifest.render.compositionHash,
        width,
        height,
      },
      rows,
      { gate, playerDist },
    );
    const problems = recordProblems(
      JSON.parse(JSON.stringify(record)),
      {
        manifest,
        manifestSha256: sha256(manifestBytes),
        timestamps: times,
        width,
        height,
        prefix: 'comparison',
      },
      { reference: false },
    );
    const file = writeReport(problems.length === 0 ? RECORD : FAILED_RECORD, record);
    console.info(`Comparison parity record (${gate ? 'gated' : 'report only'}): ${file}`);
    expect(problems).toEqual([]);
    if (gate) {
      // D34.1 holds inside placed videos too (D51.6, D104.3), stated here as literals.
      for (const row of rows) {
        expect(row.differingPixels, String(row.timeUs)).toBe(0);
        expect(row.maxChannelDifference, String(row.timeUs)).toBe(0);
      }
    }
  }, 300_000);

  it('plays each placement from a stream of its own: a card at its own size as its sought frame, to the pixel, the whole composition scaled, measured (D87.6, D104.3)', async () => {
    /**
     * Film frames of 30 fps, each played from the frame before it, none the last of a
     * card (cmp-d's is 50), where a film that plays ends and shows its sought frame.
     */
    const PLAYED = [14, 31, 45];
    const subjects: { name: string; document: unknown; frames: number[]; gated: boolean }[] = [
      ...CARDS.map(([id, sourceStartUs]) => ({
        name: id,
        document: card(id, 'instance', sourceStartUs),
        frames: PLAYED,
        gated: true,
      })),
      {
        name: 'comparison',
        document: comparisonComposition,
        frames: [...PLAYED, 64],
        gated: false,
      },
    ];
    const rows: {
      name: string;
      timeUs: number;
      placements: string[];
      againstSought: { differingPixels: number; maxChannelDifference: number };
      againstProducer: { differingPixels: number; maxChannelDifference: number };
    }[] = [];
    const compared = (a: Uint8Array, b: Uint8Array) => {
      const { differingPixels, maxChannelDifference } = measure(decodePng(a), decodePng(b));
      return { differingPixels, maxChannelDifference };
    };
    for (const { name, document, frames, gated } of subjects) {
      const times = frames.map((frame) => frameToTimeUs(frame, FPS));
      const produced = await framesOf(document, times);
      const host = await openConformanceHost(chromium, JSON.stringify(document), given(), {
        manualClock: true,
      });
      try {
        for (const [position, frame] of frames.entries()) {
          const timeUs = times[position] as number;
          const placements = shownPaths(document, timeUs);
          await host.page.evaluate(
            (time) =>
              (
                window as unknown as { conformance: { seek(t: number): Promise<void> } }
              ).conformance.seek(time),
            frameToTimeUs(frame - 1, FPS),
          );
          await playback(host, 'play');
          await playback(host, { advanceMs: 0 });
          // More than one frame of 30 fps and less than two: the clock asks for the next frame.
          await playback(host, { advanceMs: 40 });
          await host.page.waitForFunction(
            (time) =>
              (
                window as unknown as { conformance: { state(): { timeUs: number | null } } }
              ).conformance.state().timeUs === time,
            timeUs,
          );
          await awaitPresented(host.page, 5_000);
          expect(await tagsOf(host, placements), `${name} ${String(timeUs)}`).toEqual(
            placements.map(() => 'canvas'),
          );
          const playing = await captureFrame(host.page, host.width, host.height);
          await playback(host, 'pause');
          await host.page.waitForFunction(
            () =>
              (
                window as unknown as { conformance: { state(): { status: string } } }
              ).conformance.state().status === 'ready',
          );
          await expect
            .poll(async () => (await tagsOf(host, placements)).every((tag) => tag === 'img'))
            .toBe(true);
          await awaitPresented(host.page, 5_000);
          const sought = await captureFrame(host.page, host.width, host.height);
          const reference = produced[position];
          if (reference === undefined) throw new Error(`No frame of ${String(timeUs)}.`);
          rows.push({
            name,
            timeUs,
            placements,
            againstSought: compared(playing, sought),
            againstProducer: compared(playing, reference),
          });
        }
        expect(await playerWarnings(host), name).toEqual([]);
      } finally {
        await closeConformanceHost(host);
      }
      if (!gated) continue;
      for (const row of rows.filter((candidate) => candidate.name === name)) {
        expect(row.placements.length, `${name} ${String(row.timeUs)}`).toBeGreaterThan(0);
        expect(row.againstSought, `${name} ${String(row.timeUs)}`).toEqual({
          differingPixels: 0,
          maxChannelDifference: 0,
        });
      }
    }
    const file = writeReport('comparison/player-playing.json', {
      environment: pinnedRun(chromium),
      rows,
    });
    console.info(`Playing frames of the placed videos: ${file}`);
  }, 900_000);
});
