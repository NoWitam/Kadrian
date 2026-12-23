/**
 * The measurement that D104 makes the condition of video and Custom HTML in a
 * definition (D104.10, PR-132), in pinned Chromium with the pinned FFmpeg,
 * before any package learns of a placed video or a placed element:
 *
 * - a placed video at its own size shows, in the Producer and in the Player's
 *   sought frames, the pixels of the same node placed directly (the stop
 *   condition of D104.10, gated at zero);
 * - the Player's playing frames of 4 placements against the Producer's are
 *   recorded, as D87.6 records its own;
 * - the wall time per frame and the memory of the Producer's decoders and of
 *   the render page, with 1, 4, 16, and 32 placements, are recorded;
 * - the bytes and memory of a page whose frames each hold 1 MiB are recorded.
 *
 * A definition cannot hold a video or a Custom HTML node before E3 and E5, so
 * the measurement stands in for a placement by what each host will make of it,
 * and no package is changed:
 *
 * - **Time.** A placed video at scene time `t` shows its node at definition
 *   time `t + offset` (D104.3), which is what the same node placed directly in
 *   the scene with the instance's times folded in shows at `t`, as
 *   `ExpandInstance` writes it (D76.8). The fold is compared with one node
 *   placed directly at `t + offset`.
 * - **Place.** Both hosts show a video as an image of the source frame they
 *   decode (D50.4, D51.4). An instance of a definition whose image node holds
 *   exactly those pixels shows them through the canvas of the instance at its
 *   own size (D76), where E3 is to mount a placed video; that frame is
 *   compared with the frame of the video nodes placed directly.
 * - **Cost.** One decoder per placed video (D104.3, D50.5) is one decoder per
 *   video node, and one frame per placed element (D104.4) is one frame per
 *   Custom HTML node, so N placements are measured as N nodes placed directly.
 *
 * Skipped without `KADRION_FFMPEG` and `KADRION_FFPROBE`; required where the
 * run is pinned.
 */
import { execFile } from 'node:child_process';
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';

import {
  awaitPresented,
  captureFrame,
  launchChromium,
  PINNED_IMAGE,
  PINNED_IMAGE_VARIABLE,
  renderFrames,
  sha256,
  type LaunchedChromium,
} from '@kadrion/producer';
import { MAX_CUSTOM_HTML_ASSET_BYTES, MAX_CUSTOM_HTML_ELEMENT_BYTES } from '@kadrion/renderer-dom';
import { frameToTimeUs, validateComposition } from '@kadrion/schema';
import {
  generateReferenceAssets,
  referenceComposition,
  VIDEO_FIXTURE,
  videoComposition,
} from '@kadrion/test-fixtures';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { measure } from '../parity/parity.js';

import { chromiumPssKb, encodePng, withChromiumPeak } from './alpha-probe.js';
import {
  closeConformanceHost,
  openConformanceHost,
  playback,
  playerWarnings,
  seekAndCapture,
} from './conformance-host.js';
import {
  decodePng,
  OUTPUT_DIRECTORY,
  pinnedRun,
  writeReport,
  type Draft,
  type DraftNode,
  type Pixels,
} from './support.js';
import { makeVideoFixture } from './video-fixture.ts';

const ffmpegPath = process.env.KADRION_FFMPEG;
const ffprobePath = process.env.KADRION_FFPROBE;
const available = ffmpegPath !== undefined && ffprobePath !== undefined;
const pinned = process.env[PINNED_IMAGE_VARIABLE] === PINNED_IMAGE;
const run = promisify(execFile);

type Asset = { id: string; mediaType: string; bytes: Uint8Array };

/** The composition of the comparison: 640 by 360 at 30 fps, four placements of 320 by 180. */
const FPS = 30;
const CLIP = { width: VIDEO_FIXTURE.width, height: VIDEO_FIXTURE.height } as const;
const COMPARISON = { width: 2 * CLIP.width, height: 2 * CLIP.height, durationUs: 2_000_000 };
const DEFINITION_US = VIDEO_FIXTURE.sourceDurationUs;

/**
 * The four placements: where each instance lies, when it starts (`startUs`),
 * and which time of the definition it shows then (`sourceStartUs`). Their
 * offsets, `sourceStartUs - startUs`, are 0, +500 ms, -300 ms, and +700 ms,
 * each a whole number of frames, so that `t + offset` is a frame time too.
 */
const PLACEMENTS = [
  { x: 0, y: 0, startUs: 0, sourceStartUs: 0 },
  { x: CLIP.width, y: 0, startUs: 0, sourceStartUs: 500_000 },
  { x: 0, y: CLIP.height, startUs: 300_000, sourceStartUs: 0 },
  { x: CLIP.width, y: CLIP.height, startUs: 200_000, sourceStartUs: 900_000 },
] as const;

/** The sought frames of the comparison, and the frames the Player plays to. */
const SOUGHT_FRAMES = [13, 30, 49, 59] as const;
const PLAYED_FRAMES = [14, 31, 50] as const;

const offsetOf = (placement: (typeof PLACEMENTS)[number]): number =>
  placement.sourceStartUs - placement.startUs;

// --- documents ----------------------------------------------------------------

const templateNode = (id: string): DraftNode => {
  const draft = structuredClone(videoComposition) as Draft;
  const node = draft.scenes[0]?.nodes.find((candidate) => candidate.id === id);
  if (node === undefined) throw new Error(`The video composition has no node ${id}.`);
  return node;
};

const BACKGROUND = templateNode('node-background');
const VIDEO = templateNode('node-video-full');
const IMAGE = templateNode('node-image-contain');
const ELEMENT = ((): DraftNode => {
  const draft = structuredClone(referenceComposition) as Draft;
  const node = draft.scenes[0]?.nodes.find((candidate) => candidate.type === 'custom-html');
  if (node === undefined) throw new Error('The reference composition has no Custom HTML node.');
  return node;
})();

/** A film of one scene with the background and `nodes`, the video asset pinned to `videoHash`. */
function film(
  size: { readonly width: number; readonly height: number; readonly durationUs: number },
  videoHash: string,
  nodes: readonly DraftNode[],
  extra: {
    readonly assets?: readonly Draft['assets'][number][];
    readonly definitions?: readonly unknown[];
  } = {},
): string {
  const draft = structuredClone(videoComposition) as Draft;
  draft['width'] = size.width;
  draft['height'] = size.height;
  draft['fps'] = FPS;
  draft['durationUs'] = size.durationUs;
  draft.assets = [
    { id: VIDEO_FIXTURE.id, type: 'video', contentHash: videoHash },
    ...(extra.assets ?? []),
  ];
  draft['definitions'] = [...(extra.definitions ?? [])];
  const scene = draft.scenes[0] as Draft['scenes'][number] & { durationUs: number };
  scene.durationUs = size.durationUs;
  scene.nodes = [{ ...BACKGROUND, durationUs: size.durationUs }, ...nodes];
  return JSON.stringify(draft);
}

interface Box {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

function videoNode(
  id: string,
  box: Box,
  times: { startUs: number; durationUs: number; sourceStartUs: number },
): DraftNode {
  return {
    ...structuredClone(VIDEO),
    id,
    position: { x: box.x, y: box.y },
    width: box.width,
    height: box.height,
    fit: 'fill',
    ...times,
  };
}

function imageNode(id: string, assetId: string, box: Box, durationUs: number): DraftNode {
  return {
    ...structuredClone(IMAGE),
    id,
    assetId,
    position: { x: box.x, y: box.y },
    width: box.width,
    height: box.height,
    fit: 'fill',
    startUs: 0,
    durationUs,
  };
}

/** An instance of `definitionId` at its own size, with the times of a placement (D76). */
function instanceNode(
  id: string,
  definitionId: string,
  box: Box,
  times: { startUs: number; durationUs: number; sourceStartUs: number },
): DraftNode {
  return {
    id,
    type: 'instance',
    startUs: times.startUs,
    durationUs: times.durationUs,
    position: { x: box.x, y: box.y },
    scale: { x: 1, y: 1 },
    rotation: 0,
    origin: { x: 0, y: 0 },
    flip: { x: false, y: false },
    corners: {
      topLeft: { x: 0, y: 0 },
      topRight: { x: 0, y: 0 },
      bottomRight: { x: 0, y: 0 },
      bottomLeft: { x: 0, y: 0 },
    },
    opacity: 1,
    animations: [],
    definitionId,
    inputs: [],
    sourceStartUs: times.sourceStartUs,
    width: box.width,
    height: box.height,
    fit: 'fill',
    effects: [],
    mask: { kind: 'none' },
    matte: { kind: 'none' },
    blendMode: 'normal',
  };
}

function definition(id: string, nodes: readonly DraftNode[]): unknown {
  return {
    id,
    sourceHash: '',
    width: CLIP.width,
    height: CLIP.height,
    durationUs: DEFINITION_US,
    nodes,
    clips: [],
    transitions: [],
    template: { inputs: [], bindings: [], conditions: [], repeats: [] },
  };
}

const placementBox = (index: number): Box => {
  const placement = PLACEMENTS[index];
  if (placement === undefined) throw new Error(`No placement ${String(index)}.`);
  return { x: placement.x, y: placement.y, ...CLIP };
};

/** The times of a placement's instance: from its start to the end of the film. */
const placementTimes = (
  index: number,
): { startUs: number; durationUs: number; sourceStartUs: number } => {
  const placement = PLACEMENTS[index];
  if (placement === undefined) throw new Error(`No placement ${String(index)}.`);
  return {
    startUs: placement.startUs,
    durationUs: COMPARISON.durationUs - placement.startUs,
    sourceStartUs: placement.sourceStartUs,
  };
};

/**
 * One video node placed directly at the top left for the whole source: at time
 * `d` it shows what the node of a definition shows at definition time `d`.
 */
const directText = (videoHash: string): string =>
  film({ ...COMPARISON, durationUs: DEFINITION_US }, videoHash, [
    videoNode(
      'clip',
      { x: 0, y: 0, ...CLIP },
      {
        startUs: 0,
        durationUs: DEFINITION_US,
        sourceStartUs: 0,
      },
    ),
  ]);

/**
 * The four placements of a definition whose one node is that video at
 * definition time 0, folded into the scene as `ExpandInstance` writes them: the
 * node starts with its instance and shows from the instance's `sourceStartUs`.
 */
const foldedText = (videoHash: string): string =>
  film(
    COMPARISON,
    videoHash,
    PLACEMENTS.map((_, index) =>
      videoNode(`placed-${String(index)}`, placementBox(index), placementTimes(index)),
    ),
  );

/**
 * The four placements as instances of four definitions, each of which holds
 * an image node of the pixels its video shows at `timeUs`: the canvas of an
 * instance at its own size, where E3 mounts a placed video.
 */
const placedText = (videoHash: string, frames: readonly Uint8Array[]): string =>
  film(
    COMPARISON,
    videoHash,
    PLACEMENTS.map((_, index) =>
      instanceNode(`placed-${String(index)}`, `def-${String(index)}`, placementBox(index), {
        ...placementTimes(index),
      }),
    ),
    {
      assets: frames.map((png, index) => ({
        id: `frame-${String(index)}`,
        type: 'image',
        contentHash: sha256(png),
      })),
      definitions: frames.map((_, index) =>
        definition(`def-${String(index)}`, [
          imageNode(
            `clip-${String(index)}`,
            `frame-${String(index)}`,
            { x: 0, y: 0, ...CLIP },
            DEFINITION_US,
          ),
        ]),
      ),
    },
  );

// --- pixels -------------------------------------------------------------------

/** The RGB of a box of a frame, row by row. */
function cropRgb(image: Pixels, box: Box): Uint8Array {
  const rgb = new Uint8Array(box.width * box.height * 3);
  for (let row = 0; row < box.height; row += 1) {
    for (let column = 0; column < box.width; column += 1) {
      const from = ((box.y + row) * image.width + box.x + column) * 4;
      const to = (row * box.width + column) * 3;
      rgb[to] = image.data[from] as number;
      rgb[to + 1] = image.data[from + 1] as number;
      rgb[to + 2] = image.data[from + 2] as number;
    }
  }
  return rgb;
}

const asPixels = (rgb: Uint8Array, box: { width: number; height: number }): Pixels => {
  const data = new Uint8Array(box.width * box.height * 4);
  for (let at = 0, to = 0; at < rgb.length; at += 3, to += 4) {
    data[to] = rgb[at] as number;
    data[to + 1] = rgb[at + 1] as number;
    data[to + 2] = rgb[at + 2] as number;
    data[to + 3] = 255;
  }
  return { width: box.width, height: box.height, data };
};

interface Compared {
  readonly differingPixels: number;
  readonly maxChannelDifference: number;
}

const compared = (a: Pixels, b: Pixels): Compared => {
  const metric = measure(a, b);
  return {
    differingPixels: metric.differingPixels,
    maxChannelDifference: metric.maxChannelDifference,
  };
};

// --- memory -------------------------------------------------------------------

/** A number of a file of `/proc/<pid>`, in kibibytes, or 0 where the process is gone. */
function procKb(pid: string, file: string, name: string): number {
  try {
    const line = readFileSync(`/proc/${pid}/${file}`, 'utf8')
      .split('\n')
      .find((candidate) => candidate.startsWith(`${name}:`));
    return line === undefined ? 0 : Number(/\d+/.exec(line)?.[0] ?? 0);
  } catch {
    return 0;
  }
}

/** The processes of the pinned FFmpeg now: how many, and their proportional and resident memory. */
function decoders(): { count: number; pssKb: number; rssKb: number; largestRssKb: number } {
  let count = 0;
  let pssKb = 0;
  let rssKb = 0;
  let largestRssKb = 0;
  for (const entry of readdirSync('/proc')) {
    if (!/^\d+$/.test(entry)) continue;
    let command: string;
    try {
      command = readFileSync(`/proc/${entry}/cmdline`, 'utf8');
    } catch {
      continue;
    }
    if (!/(^|\/)ffmpeg$/.test(command.split('\0')[0] ?? '')) continue;
    count += 1;
    pssKb += procKb(entry, 'smaps_rollup', 'Pss');
    const rss = procKb(entry, 'status', 'VmRSS');
    rssKb += rss;
    largestRssKb = Math.max(largestRssKb, rss);
  }
  return { count, pssKb, rssKb, largestRssKb };
}

interface Peaks {
  readonly chromiumPssKb: number;
  readonly decoders: number;
  readonly decodersPssKb: number;
  readonly decodersRssKb: number;
  readonly largestDecoderRssKb: number;
}

/** Runs `work` and samples Chromium and the decoders every 50 ms meanwhile. */
async function withPeaks<T>(work: () => Promise<T>): Promise<[T, Peaks]> {
  let peaks: Peaks = {
    chromiumPssKb: chromiumPssKb(),
    decoders: 0,
    decodersPssKb: 0,
    decodersRssKb: 0,
    largestDecoderRssKb: 0,
  };
  const sample = (): void => {
    const now = decoders();
    peaks = {
      chromiumPssKb: Math.max(peaks.chromiumPssKb, chromiumPssKb()),
      decoders: Math.max(peaks.decoders, now.count),
      decodersPssKb: Math.max(peaks.decodersPssKb, now.pssKb),
      decodersRssKb: Math.max(peaks.decodersRssKb, now.rssKb),
      largestDecoderRssKb: Math.max(peaks.largestDecoderRssKb, now.largestRssKb),
    };
  };
  // Reading the memory of every process is synchronous, and on some hosts one
  // sample takes longer than 50 ms: at a fixed interval the samples would leave
  // the render no time. The next one waits as long as this one took.
  let timer: NodeJS.Timeout | undefined;
  const next = (waitMs: number): void => {
    timer = setTimeout(() => {
      const started = performance.now();
      sample();
      next(Math.max(50, performance.now() - started));
    }, waitMs);
  };
  next(50);
  try {
    const result = await work();
    sample();
    return [result, peaks];
  } finally {
    clearTimeout(timer);
  }
}

// --- the cost documents ---------------------------------------------------------

const COUNTS = [1, 4, 16, 32] as const;
const COST = { width: 1080, height: 1920, durationUs: 2_000_000 } as const;
const HOST_CLIP = { width: 1280, height: 720 } as const;

/** A bar that grows over two seconds, by CSS the managed clock holds (D78). */
const BAR_HTML =
  "<!doctype html><meta charset='utf-8'><style>html,body{margin:0;height:100%;background:#1d2939}#bar{height:100%;background:#f79009;animation:grow 2s linear both}@keyframes grow{from{width:0}to{width:100%}}</style><div id='bar'></div>";

const elementNode = (index: number, assetIds: readonly string[], html = BAR_HTML): DraftNode => ({
  ...structuredClone(ELEMENT),
  id: `element-${String(index)}`,
  position: { x: (index % 3) * 360, y: 1300 + Math.floor(index / 3) * 55 },
  width: 300,
  height: 40,
  startUs: 0,
  durationUs: COST.durationUs,
  html,
  fontAssetIds: [],
  assetIds: [...assetIds],
  parameters: [],
});

/** N placed videos of a source of `size` in boxes of `box`, each from its own source time. */
const costVideos = (count: number, box: { width: number; height: number }): DraftNode[] =>
  Array.from({ length: count }, (_, index) => {
    const columns = Math.max(1, Math.floor(COST.width / box.width));
    return videoNode(
      `video-${String(index)}`,
      {
        x: (index % columns) * Math.floor(COST.width / columns),
        y: Math.floor(index / columns) * 110,
        ...box,
      },
      { startUs: 0, durationUs: COST.durationUs, sourceStartUs: (index % 10) * 100_000 },
    );
  });

// --- the measurement ----------------------------------------------------------

describe('the pinned FFmpeg for the measurement of D104.10', () => {
  it('is given wherever the run is pinned, and its absence is stated elsewhere', () => {
    if (pinned) expect(available).toBe(true);
    if (!available) {
      console.info(
        'The measurement of D104.10 is skipped: KADRION_FFMPEG and KADRION_FFPROBE are not set.',
      );
    }
  });
});

describe('the documents of the measurement of D104.10', () => {
  it('are valid documents of the schema of main, so that no package learns of a placement', () => {
    const hash = VIDEO_FIXTURE.contentHash;
    const frame = encodePng(
      CLIP.width,
      CLIP.height,
      3,
      new Uint8Array(CLIP.width * CLIP.height * 3),
    );
    for (const text of [
      directText(hash),
      foldedText(hash),
      placedText(
        hash,
        PLACEMENTS.map(() => frame),
      ),
      film(COST, hash, [
        ...costVideos(32, { width: 540, height: 304 }),
        ...Array.from({ length: 32 }, (_, index) => elementNode(index, [])),
      ]),
    ]) {
      const result = validateComposition(JSON.parse(text));
      expect(result.ok ? [] : result.errors).toEqual([]);
    }
  });
});

describe.skipIf(!available)('placements of video and Custom HTML, measured (D104.10)', () => {
  const ffmpeg = ffmpegPath ?? '';
  const ffprobe = ffprobePath ?? '';
  let chromium: LaunchedChromium;
  let video: Uint8Array;
  let videoHash: string;

  const environment = (): { pinned: boolean; chromium: string } => ({
    pinned: pinnedRun(chromium).pinned,
    chromium: chromium.reportedVersion,
  });

  const givenWith = (extra: readonly Asset[] = [], bytes: Uint8Array = video): Asset[] => [
    ...generateReferenceAssets(),
    { id: VIDEO_FIXTURE.id, mediaType: VIDEO_FIXTURE.mediaType, bytes },
    ...extra,
  ];

  const produce = async (
    text: string,
    given: readonly Asset[],
    timesUs: readonly number[],
  ): Promise<Map<number, Pixels>> => {
    const rendered = await renderFrames({
      document: JSON.parse(text) as unknown,
      resolveAsset: ({ id }) => given.find((asset) => asset.id === id) ?? null,
      timesUs,
      chromium,
      ffmpeg: { ffmpegPath: ffmpeg, ffprobePath: ffprobe },
    });
    return new Map(rendered.frames.map(({ timeUs, png }) => [timeUs, decodePng(png)]));
  };

  const at = <T>(frames: ReadonlyMap<number, T>, timeUs: number): T => {
    const frame = frames.get(timeUs);
    if (frame === undefined) throw new Error(`No frame at ${String(timeUs)}.`);
    return frame;
  };

  const keep = (name: string, png: Uint8Array): void => {
    const directory = join(OUTPUT_DIRECTORY, 'placements-probe');
    mkdirSync(directory, { recursive: true });
    writeFileSync(join(directory, name), png);
  };

  beforeAll(async () => {
    chromium = await launchChromium();
    video = await makeVideoFixture(ffmpeg);
    videoHash = sha256(video);
  });

  afterAll(async () => {
    await chromium.browser.close();
  });

  // --- the stop condition --------------------------------------------------------

  const SOUGHT = SOUGHT_FRAMES.map((frame) => frameToTimeUs(frame, FPS));
  const PLAYED = PLAYED_FRAMES.map((frame) => frameToTimeUs(frame, FPS));
  /** The definition time each placement shows at scene time `t`. */
  const shownAt = (timeUs: number, index: number): number => {
    const placement = PLACEMENTS[index];
    if (placement === undefined) throw new Error(`No placement ${String(index)}.`);
    return timeUs + offsetOf(placement);
  };

  /** Producer's frames, kept for the playing frames of the next test. */
  let producerFolded: Map<number, Pixels> | null = null;

  it("shows a placed video at its own size as the same node placed directly, in the Producer and in the Player's sought frames (the stop condition of D104.10)", async () => {
    const directTimes = [
      ...new Set(SOUGHT.flatMap((timeUs) => PLACEMENTS.map((_, index) => shownAt(timeUs, index)))),
    ].sort((a, b) => a - b);
    // Every definition time is a frame time of the film placed directly.
    for (const timeUs of directTimes) {
      expect(frameToTimeUs(Math.round((timeUs * FPS) / 1e6), FPS)).toBe(timeUs);
    }
    const direct = await produce(directText(videoHash), givenWith(), directTimes);
    const folded = await produce(foldedText(videoHash), givenWith(), [...SOUGHT, ...PLAYED]);
    producerFolded = folded;

    const rows: {
      host: string;
      timeUs: number;
      what: string;
      differingPixels: number;
      maxChannelDifference: number;
    }[] = [];
    const record = (host: string, timeUs: number, what: string, metric: Compared): void => {
      rows.push({ host, timeUs, what, ...metric });
    };

    // The frames each placement shows: the node placed directly, at its definition time.
    const framesOf = (timeUs: number): Uint8Array[] =>
      PLACEMENTS.map((_, index) =>
        encodePng(
          CLIP.width,
          CLIP.height,
          3,
          cropRgb(at(direct, shownAt(timeUs, index)), { x: 0, y: 0, ...CLIP }),
        ),
      );

    // The Producer: time, by the fold, then place, by the instance's canvas.
    for (const timeUs of SOUGHT) {
      const frame = at(folded, timeUs);
      PLACEMENTS.forEach((_, index) => {
        record(
          'producer',
          timeUs,
          `placement ${String(index)}: folded against the node placed directly at t + offset`,
          compared(
            asPixels(cropRgb(frame, placementBox(index)), CLIP),
            asPixels(cropRgb(at(direct, shownAt(timeUs, index)), { x: 0, y: 0, ...CLIP }), CLIP),
          ),
        );
      });
      const frames = framesOf(timeUs);
      const placed = await produce(
        placedText(videoHash, frames),
        givenWith(
          frames.map((bytes, index) => ({
            id: `frame-${String(index)}`,
            mediaType: 'image/png',
            bytes,
          })),
        ),
        [timeUs],
      );
      const metric = compared(at(placed, timeUs), frame);
      record('producer', timeUs, 'four instances against four video nodes placed directly', metric);
      if (metric.differingPixels > 0) {
        keep(
          `producer-placed-${String(timeUs)}.png`,
          encodePng(COMPARISON.width, COMPARISON.height, 4, at(placed, timeUs).data),
        );
      }
    }

    // The Player's sought frames, the same documents.
    const playerDirect = new Map<number, Pixels>();
    const host = await openConformanceHost(chromium, directText(videoHash), givenWith());
    try {
      for (const timeUs of directTimes) {
        playerDirect.set(timeUs, decodePng((await seekAndCapture(host, timeUs, null)).png));
      }
      expect(await playerWarnings(host)).toEqual([]);
    } finally {
      await closeConformanceHost(host);
    }
    for (const timeUs of directTimes) {
      record(
        'player',
        timeUs,
        'one node placed directly against the Producer',
        compared(at(playerDirect, timeUs), at(direct, timeUs)),
      );
    }
    const playerFolded = new Map<number, Pixels>();
    const foldedHost = await openConformanceHost(chromium, foldedText(videoHash), givenWith());
    try {
      for (const timeUs of SOUGHT) {
        playerFolded.set(timeUs, decodePng((await seekAndCapture(foldedHost, timeUs, null)).png));
      }
      expect(await playerWarnings(foldedHost)).toEqual([]);
    } finally {
      await closeConformanceHost(foldedHost);
    }
    for (const timeUs of SOUGHT) {
      const frame = at(playerFolded, timeUs);
      record(
        'player',
        timeUs,
        'four video nodes placed directly against the Producer',
        compared(frame, at(folded, timeUs)),
      );
      PLACEMENTS.forEach((_, index) => {
        record(
          'player',
          timeUs,
          `placement ${String(index)}: folded against the node placed directly at t + offset`,
          compared(
            asPixels(cropRgb(frame, placementBox(index)), CLIP),
            asPixels(
              cropRgb(at(playerDirect, shownAt(timeUs, index)), { x: 0, y: 0, ...CLIP }),
              CLIP,
            ),
          ),
        );
      });
      // The pixels the Player shows for each placement, in the canvas of an instance.
      const frames = PLACEMENTS.map((_, index) =>
        encodePng(CLIP.width, CLIP.height, 3, cropRgb(frame, placementBox(index))),
      );
      const placedHost = await openConformanceHost(
        chromium,
        placedText(videoHash, frames),
        givenWith(
          frames.map((bytes, index) => ({
            id: `frame-${String(index)}`,
            mediaType: 'image/png',
            bytes,
          })),
        ),
      );
      try {
        const placed = decodePng((await seekAndCapture(placedHost, timeUs, null)).png);
        record(
          'player',
          timeUs,
          'four instances against four video nodes placed directly',
          compared(placed, frame),
        );
      } finally {
        await closeConformanceHost(placedHost);
      }
    }

    const file = writeReport(join('placements-probe', 'own-size.json'), {
      environment: environment(),
      placements: PLACEMENTS.map((placement) => ({ ...placement, offsetUs: offsetOf(placement) })),
      rows,
    });
    console.info(`A placed video at its own size against the node placed directly: ${file}`);
    // The stop condition of D104.10: zero, in the Producer and in the Player's sought frames.
    for (const row of rows) {
      expect(row.differingPixels, `${row.host} ${String(row.timeUs)} ${row.what}`).toBe(0);
    }
  }, 900_000);

  it("records the Player's playing frames of 4 placements against the Producer's (D87.6)", async () => {
    const producer = producerFolded ?? (await produce(foldedText(videoHash), givenWith(), PLAYED));
    const host = await openConformanceHost(chromium, foldedText(videoHash), givenWith(), {
      manualClock: true,
    });
    const rows: {
      timeUs: number;
      tags: (string | undefined)[];
      againstProducer: Compared;
      againstSought: Compared;
    }[] = [];
    try {
      const tags = (): Promise<(string | undefined)[]> =>
        host.renderFrame.evaluate((count) => {
          const found: (string | undefined)[] = [];
          for (let index = 0; index < count; index += 1) {
            found.push(
              document.querySelector(`[data-kadrion-node="placed-${String(index)}"]`)?.localName,
            );
          }
          return found;
        }, PLACEMENTS.length);
      for (const [position, frame] of PLAYED_FRAMES.entries()) {
        const timeUs = PLAYED[position] as number;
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
        const shownTags = await tags();
        const playing = decodePng(await captureFrame(host.page, host.width, host.height));
        await playback(host, 'pause');
        await host.page.waitForFunction(
          () =>
            (
              window as unknown as { conformance: { state(): { status: string } } }
            ).conformance.state().status === 'ready',
        );
        await expect.poll(async () => (await tags()).every((tag) => tag === 'img')).toBe(true);
        await awaitPresented(host.page, 5_000);
        const sought = decodePng(await captureFrame(host.page, host.width, host.height));
        rows.push({
          timeUs,
          tags: shownTags,
          againstProducer: compared(playing, at(producer, timeUs)),
          againstSought: compared(playing, sought),
        });
      }
      expect(await playerWarnings(host)).toEqual([]);
    } finally {
      await closeConformanceHost(host);
    }
    const file = writeReport(join('placements-probe', 'playing.json'), {
      environment: environment(),
      rows,
    });
    console.info(`Playing frames of four placements against the Producer: ${file}`);
    for (const row of rows) expect(row.tags).toEqual(PLACEMENTS.map(() => 'canvas'));
  }, 600_000);

  // --- the cost --------------------------------------------------------------------

  /** A host's clip: 1280 by 720, three seconds at 25 fps, a key picture every second. */
  const hostClip = async (): Promise<Uint8Array> => {
    const directory = mkdtempSync(join(tmpdir(), 'kadrion-placements-'));
    try {
      const output = join(directory, 'clip.mp4');
      await run(ffmpeg, [
        ...['-nostdin', '-v', 'error', '-y', '-f', 'lavfi'],
        ...[
          '-i',
          `testsrc2=size=${String(HOST_CLIP.width)}x${String(HOST_CLIP.height)}:rate=25:duration=3`,
        ],
        ...['-c:v', 'libx264', '-preset', 'veryfast', '-crf', '20', '-g', '25', '-bf', '2'],
        ...['-pix_fmt', 'yuv420p', '-map_metadata', '-1', '-movflags', '+faststart', output],
      ]);
      return new Uint8Array(readFileSync(output));
    } finally {
      rmSync(directory, { recursive: true, force: true });
    }
  };

  it('records the wall time per frame and the memory of 1, 4, 16, and 32 placements in the Producer', async () => {
    const clip = await hostClip();
    const sources = [
      { name: 'the fixture, 320 by 180', bytes: video, box: { width: 320, height: 180 } },
      { name: 'a host clip, 1280 by 720', bytes: clip, box: { width: 540, height: 304 } },
    ];
    const kinds: {
      name: string;
      bytes: Uint8Array;
      nodes: (count: number) => DraftNode[];
    }[] = [];
    for (const source of sources) {
      kinds.push({
        name: `videos: ${source.name}`,
        bytes: source.bytes,
        nodes: (count) => costVideos(count, source.box),
      });
    }
    kinds.push({
      name: 'Custom HTML elements',
      bytes: video,
      nodes: (count) => Array.from({ length: count }, (_, index) => elementNode(index, [])),
    });
    kinds.push({
      name: 'videos of the host clip and Custom HTML elements',
      bytes: clip,
      nodes: (count) => [
        ...costVideos(count, { width: 540, height: 304 }),
        ...Array.from({ length: count }, (_, index) => elementNode(index, [])),
      ],
    });
    const idleChromiumPssKb = chromiumPssKb();
    const rows: {
      kind: string;
      placements: number;
      msPerFrame: number;
      firstFramesMs: number;
      peaks: Peaks;
    }[] = [];
    const render = async (text: string, bytes: Uint8Array, frames: number): Promise<number> => {
      const given = givenWith([], bytes);
      const started = process.hrtime.bigint();
      const rendered = await renderFrames({
        document: JSON.parse(text) as unknown,
        resolveAsset: ({ id }) => given.find((asset) => asset.id === id) ?? null,
        timesUs: Array.from({ length: frames }, (_, frame) => frameToTimeUs(frame, FPS)),
        chromium,
        ffmpeg: { ffmpegPath: ffmpeg, ffprobePath: ffprobe },
      });
      expect(rendered.frames).toHaveLength(frames);
      return Number(process.hrtime.bigint() - started) / 1e6;
    };
    for (const kind of kinds) {
      for (const count of COUNTS) {
        const text = film(COST, sha256(kind.bytes), kind.nodes(count));
        // Once to warm the file cache; the frames between the fifth and the thirty-fifth, without the start.
        await render(text, kind.bytes, 2);
        const five = await render(text, kind.bytes, 5);
        const thirtyFive = await render(text, kind.bytes, 35);
        // Memory in a pass of its own, not timed: reading it slows what it reads.
        const [, peaks] = await withPeaks(() => render(text, kind.bytes, 15));
        rows.push({
          kind: kind.name,
          placements: count,
          msPerFrame: (thirtyFive - five) / 30,
          firstFramesMs: five,
          peaks,
        });
        console.info(JSON.stringify(rows.at(-1)));
      }
    }
    const file = writeReport(join('placements-probe', 'cost-producer.json'), {
      environment: environment(),
      size: COST,
      fps: FPS,
      idleChromiumPssKb,
      rows,
    });
    console.info(`The cost of placements in the Producer: ${file}`);
    expect(rows).toHaveLength(kinds.length * COUNTS.length);
  }, 1_800_000);

  it('records the bytes and the memory of a page whose frames each hold 1 MiB', async () => {
    // Two data assets at the limit of one, together at the limit of an element (D94.3).
    const size = MAX_CUSTOM_HTML_ASSET_BYTES;
    expect(2 * size).toBe(MAX_CUSTOM_HTML_ELEMENT_BYTES);
    const data = (fill: number): Uint8Array => {
      const bytes = new Uint8Array(size).fill(fill);
      bytes[0] = 0x22;
      bytes[size - 1] = 0x22;
      return bytes;
    };
    const assets: Asset[] = [
      { id: 'data-a', mediaType: 'application/json', bytes: data(0x61) },
      { id: 'data-b', mediaType: 'application/json', bytes: data(0x62) },
    ];
    const html =
      "<!doctype html><meta charset='utf-8'><style>html,body{margin:0;height:100%;background:#1d2939;color:#fff;font:16px monospace}</style><div id='n'></div><script>document.getElementById('n').textContent=String(kadrion.data['data-a'].length+kadrion.data['data-b'].length)</script>";
    const textOf = (count: number): string =>
      film(
        COST,
        videoHash,
        Array.from({ length: count }, (_, index) =>
          elementNode(
            index,
            assets.map(({ id }) => id),
            html,
          ),
        ),
        {
          assets: assets.map(({ id, bytes }) => ({ id, type: 'data', contentHash: sha256(bytes) })),
        },
      );
    const rows: Record<string, unknown>[] = [];
    for (const count of COUNTS) {
      const text = textOf(count);
      const given = givenWith(assets);
      const once = async (): Promise<number> => {
        const started = process.hrtime.bigint();
        await renderFrames({
          document: JSON.parse(text) as unknown,
          resolveAsset: ({ id }) => given.find((asset) => asset.id === id) ?? null,
          timesUs: [0],
          chromium,
        });
        return Number(process.hrtime.bigint() - started) / 1e6;
      };
      const row: Record<string, unknown> = {
        elements: count,
        assetBytes: count * 2 * size,
      };
      try {
        const idle = chromiumPssKb();
        const times = [await once(), await once(), await once()];
        const [, peak] = await withChromiumPeak(once);
        row['producer'] = {
          firstFrameMs: Math.min(...times),
          firstFrameMsRuns: times,
          idleChromiumPssKb: idle,
          peakChromiumPssKb: peak,
        };
      } catch (reason) {
        row['producer'] = { failure: String(reason) };
      }
      try {
        const before = chromiumPssKb();
        const started = process.hrtime.bigint();
        const host = await openConformanceHost(chromium, text, given);
        try {
          await seekAndCapture(host, 0, null);
          const loadedMs = Number(process.hrtime.bigint() - started) / 1e6;
          const page = await host.renderFrame.evaluate(() => {
            const frames = [...document.querySelectorAll('iframe')];
            return {
              frames: frames.length,
              srcdocCharacters: frames.reduce((sum, frame) => sum + frame.srcdoc.length, 0),
              largestSrcdocCharacters: Math.max(0, ...frames.map((frame) => frame.srcdoc.length)),
            };
          });
          expect(page.frames).toBe(count);
          const shown = await Promise.all(
            host.renderFrame
              .childFrames()
              .map((frame) =>
                frame.evaluate(() => document.getElementById('n')?.textContent ?? null),
              ),
          );
          row['player'] = {
            loadedAndSoughtMs: loadedMs,
            ...page,
            shown: [...new Set(shown)],
            chromiumPssKbBefore: before,
            chromiumPssKbLoaded: chromiumPssKb(),
          };
        } finally {
          await closeConformanceHost(host);
        }
      } catch (reason) {
        row['player'] = { failure: String(reason) };
      }
      rows.push(row);
      console.info(JSON.stringify(row));
    }
    const file = writeReport(join('placements-probe', 'frame-bytes.json'), {
      environment: environment(),
      maxAssetBytes: MAX_CUSTOM_HTML_ASSET_BYTES,
      maxElementBytes: MAX_CUSTOM_HTML_ELEMENT_BYTES,
      rows,
    });
    console.info(`The bytes of a page whose frames each hold 1 MiB: ${file}`);
    expect(rows).toHaveLength(COUNTS.length);
  }, 1_800_000);
});
