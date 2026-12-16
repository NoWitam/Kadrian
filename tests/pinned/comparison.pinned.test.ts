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
 * golden frames in the pinned environment (D26.5). The Player refuses the
 * composition until PR-135, so there is no Player row. Skipped without
 * `KADRION_FFMPEG` and `KADRION_FFPROBE`; required where the run is pinned.
 */
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import {
  exportMp4,
  launchChromium,
  PINNED_IMAGE,
  PINNED_IMAGE_VARIABLE,
  renderFrames,
  renderSegments,
  type LaunchedChromium,
} from '@kadrion/producer';
import type { AssetResolver } from '@kadrion/renderer-dom';
import { frameToTimeUs, instanceDefinition, validateComposition } from '@kadrion/schema';
import {
  ALPHA_FIXTURE,
  comparisonComposition,
  comparisonGoldenTimestamps,
  GREEN_SCREEN_FIXTURE,
  VIDEO_FIXTURE,
  VIDEO_SOUND_FIXTURE,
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
});
