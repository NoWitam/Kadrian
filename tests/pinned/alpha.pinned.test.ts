/**
 * A video node with alpha from a second video asset in the Producer and in
 * the Player (D99, PR-115 to PR-117), in pinned Chromium with the pinned
 * FFmpeg:
 *
 * - a cut-out alone in a transparent document is, in every frame, the picture
 *   the pinned FFmpeg decodes with the luma of the alpha asset as its alpha:
 *   the alpha of the page's frame equals the luma byte for byte, the colour
 *   is the picture's where the alpha is 255, and nothing where it is 0
 *   (D99.4, D99.5, D99.9);
 * - the reference composition of D99 meets its golden frames (D26.5), and its
 *   manifest records the decode of the alpha (D99.5);
 * - each wrong pair is refused with `video-alpha-invalid` and its reasons
 *   before a page opens (D99.3);
 * - an MP4 is the page drawn over white (D07, D89.2);
 * - a document without alpha records no decode of an alpha (D99.5);
 * - the Player merges every frame of the pair into the bytes the Producer
 *   merges and shows the Producer's page, refuses each wrong pair with the
 *   code, reasons, asset, and words of the Producer, on a load and on an
 *   update, as `inspectVideoAlpha` says beforehand (but for the one file it
 *   does not read at all, D79.3), merges in a worker, from two streams, the
 *   bytes of the sought path, and shows a playing frame of a node with alpha
 *   as the sought frame, at its own size over each background (PR-117); its
 *   parity on the composition of alpha is measured against the golden frames,
 *   and the frames per second of a film of 1080 × 1920 are recorded (D99.6,
 *   D99.9, D33).
 *
 * Skipped without `KADRION_FFMPEG` and `KADRION_FFPROBE`; required where the
 * run is pinned.
 */
import { execFile } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { promisify } from 'node:util';

import {
  awaitPresented,
  captureFrame,
  exportMp4,
  launchChromium,
  PINNED_IMAGE,
  PINNED_IMAGE_VARIABLE,
  renderFrames,
  sha256,
  type LaunchedChromium,
} from '@kadrion/producer';
import type { AssetResolver } from '@kadrion/renderer-dom';
import { frameToTimeUs, timeUsToFrame, validateComposition } from '@kadrion/schema';
import {
  ALPHA_FIXTURE,
  ALPHA_FIXTURE_SOURCE,
  alphaComposition,
  alphaGoldenTimestamps,
  generateReferenceAssets,
  ROTATED_VIDEO_FIXTURES,
  VIDEO_FIXTURE,
  videoComposition,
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
  type GoldenManifest,
  type ParityRow,
} from '../parity/parity.js';

import {
  alphaDecodeArgs,
  decodedLuma,
  encodedMatte,
  mergeRgba,
  pictureDecodeArgs,
  turned,
  withOption,
  withoutOption,
} from './alpha-probe.js';
import {
  closeConformanceHost,
  openConformanceHost,
  playback,
  playerFailure,
  playerWarnings,
  seekAndCapture,
  type ConformanceHost,
  type PlayerFailure,
} from './conformance-host.js';
import {
  decodePng,
  difference,
  GOLDEN_DIRECTORY,
  OUTPUT_DIRECTORY,
  pinnedRun,
  writeReport,
} from './support.js';
import {
  decodedFixtureFrames,
  makeAlphaFixture,
  makeVideoFixture,
  remuxed,
} from './video-fixture.ts';

const run = promisify(execFile);

const ffmpegPath = process.env.KADRION_FFMPEG;
const ffprobePath = process.env.KADRION_FFPROBE;
const available = ffmpegPath !== undefined && ffprobePath !== undefined;
const pinned = process.env[PINNED_IMAGE_VARIABLE] === PINNED_IMAGE;
const FFMPEG = { ffmpegPath: ffmpegPath ?? '', ffprobePath: ffprobePath ?? '' };
const ALPHA_MANIFEST = join(GOLDEN_DIRECTORY, 'alpha.golden-frames.json');
const TIMES = alphaGoldenTimestamps.map(({ timeUs }) => timeUs);
const SIZE = { width: VIDEO_FIXTURE.width, height: VIDEO_FIXTURE.height } as const;
const NODE = 'use-cut-out';
const RECORD = join('alpha-parity', 'alpha-parity-measurement.json');
const FAILED_RECORD = join('alpha-parity', 'alpha-parity-measurement.failed.json');

interface HostWindow {
  readonly conformance: {
    load(
      text: string,
      assets: readonly { id: string; mediaType: string; base64: string }[],
      blob: boolean,
    ): Promise<void>;
  };
}

interface Draft {
  width: number;
  height: number;
  clear: string;
  fps: number;
  durationUs: number;
  assets: { id: string; type: string; contentHash: string }[];
  transitions: unknown[];
  scenes: { durationUs: number; nodes: Record<string, unknown>[] }[];
}

/**
 * The cut-out of the reference composition alone, at the size of its source
 * and for its three seconds at 25 fps, in a transparent document of `width` by
 * `height`: film frame i shows source frame i, and nothing lies under it.
 * `pair` names other assets for the picture and the alpha, and `durationUs`
 * cuts the document short.
 */
function cutOut(
  size: { readonly width: number; readonly height: number } = SIZE,
  pair: { readonly picture?: string; readonly alpha?: string } = {},
  durationUs: number = VIDEO_FIXTURE.sourceDurationUs,
): Draft {
  const draft = structuredClone(alphaComposition) as Draft;
  const [scene] = draft.scenes;
  const node = scene?.nodes.find(({ id }) => id === NODE);
  if (scene === undefined || node === undefined) throw new Error('No cut-out.');
  Object.assign(draft, size, {
    clear: 'transparent',
    fps: 25,
    durationUs,
    transitions: [],
    scenes: [scene],
  });
  for (const asset of draft.assets) {
    if (asset.id === VIDEO_FIXTURE.id && pair.picture !== undefined) {
      asset.contentHash = pair.picture;
    }
    if (asset.id === ALPHA_FIXTURE.id && pair.alpha !== undefined) asset.contentHash = pair.alpha;
  }
  scene.durationUs = durationUs;
  scene.nodes = [{ ...node, ...SIZE, durationUs, position: { x: 0, y: 0 } }];
  return draft;
}

describe('the pinned FFmpeg for a video node with alpha (D99)', () => {
  it('is given wherever the run is pinned', () => {
    if (pinned) expect(available).toBe(true);
    if (!available) {
      console.info('The alpha tests are skipped: KADRION_FFMPEG and KADRION_FFPROBE are not set.');
    }
  });
});

describe.skipIf(!available)('a video node with alpha in the Producer and the Player (D99)', () => {
  const ffmpeg = ffmpegPath ?? '';
  let chromium: LaunchedChromium;
  let picture: Uint8Array;
  let alpha: Uint8Array;
  const generated = generateReferenceAssets();

  /** The assets of the pair, or other bytes for either, and the reference image. */
  const resolverOf =
    (given: { readonly picture?: Uint8Array; readonly alpha?: Uint8Array } = {}): AssetResolver =>
    ({ id }) =>
      id === VIDEO_FIXTURE.id
        ? { bytes: given.picture ?? picture, mediaType: VIDEO_FIXTURE.mediaType }
        : id === ALPHA_FIXTURE.id
          ? { bytes: given.alpha ?? alpha, mediaType: ALPHA_FIXTURE.mediaType }
          : (generated.find((asset) => asset.id === id) ?? null);

  interface WrongPair {
    name: string;
    reasons: string[];
    picture?: Uint8Array;
    alpha: Uint8Array;
    /**
     * The alpha is a file the Player does not show at all (D79.3): it refuses
     * the file as `video-unsupported` before a pair is checked (D99, PR-114).
     */
    unread?: true;
  }

  /** The pairs that do not fit, each with every reason of D99.3 it has. */
  const wrongPairs = async (): Promise<WrongPair[]> => {
    const clearedFlag = ['-bsf:v', 'h264_metadata=video_full_range_flag=0'];
    return [
      {
        name: 'an alpha asset of one frame less',
        reasons: ['frames'],
        alpha: await encodedMatte(
          ffmpeg,
          ALPHA_FIXTURE_SOURCE.replace('duration=3', 'duration=2.96'),
        ),
      },
      {
        name: 'the alpha fixture with another timescale',
        reasons: ['time-base'],
        alpha: await remuxed(ffmpeg, alpha, 'mp4', ['-video_track_timescale', '25600']),
      },
      {
        name: 'the alpha fixture, every frame one frame later',
        reasons: ['timestamps'],
        alpha: await remuxed(ffmpeg, alpha, 'mp4', ['-bsf:v', 'setts=pts=PTS+512:dts=DTS+512']),
      },
      {
        // No file differs in the duration of its last frame alone; at 30 fps it differs with the rest.
        name: 'the matte at 30 frames a second',
        reasons: ['frames', 'time-base', 'timestamps', 'last-duration'],
        alpha: await encodedMatte(ffmpeg, ALPHA_FIXTURE_SOURCE.replace('rate=25', 'rate=30')),
      },
      {
        name: 'the matte at half the size',
        reasons: ['size'],
        alpha: await encodedMatte(ffmpeg, ALPHA_FIXTURE_SOURCE.replace('320x180', '160x90')),
      },
      {
        name: 'the matte encoded in limited range',
        reasons: ['range'],
        alpha: await encodedMatte(ffmpeg, ALPHA_FIXTURE_SOURCE, withOption('-color_range', 'tv')),
      },
      {
        name: 'the alpha fixture, its flag cleared in the bitstream',
        reasons: ['range'],
        alpha: await remuxed(ffmpeg, alpha, 'mp4', clearedFlag),
      },
      {
        // Matroska still states full range; the frame the decoder reads does not (D99, PR-114).
        name: 'a pair in Matroska, the flag of the alpha cleared in the bitstream alone',
        reasons: ['range'],
        picture: await remuxed(ffmpeg, picture, 'mkv', []),
        alpha: await remuxed(ffmpeg, alpha, 'mkv', clearedFlag),
        unread: true,
      },
      {
        name: 'the picture fixture as its own alpha',
        reasons: ['range'],
        alpha: picture,
      },
    ];
  };

  beforeAll(async () => {
    chromium = await launchChromium();
    picture = await makeVideoFixture(ffmpeg);
    alpha = await makeAlphaFixture(ffmpeg);
  }, 300_000);

  afterAll(async () => {
    await chromium.browser.close();
  });

  it('draws every frame of a cut-out as the decoded picture with the decoded luma as its alpha (D99.4, D99.9)', async () => {
    const rgb = await decodedFixtureFrames(ffmpeg, picture);
    const luma = await decodedLuma(ffmpeg, alpha, 'mp4', SIZE);
    expect(rgb).toHaveLength(VIDEO_FIXTURE.frames);
    expect(luma).toHaveLength(ALPHA_FIXTURE.frames);
    const { frames, manifest } = await renderFrames({
      document: cutOut(),
      resolveAsset: resolverOf(),
      timesUs: Array.from({ length: VIDEO_FIXTURE.frames }, (_, frame) => frameToTimeUs(frame, 25)),
      chromium,
      ffmpeg: FFMPEG,
    });
    expect(frames).toHaveLength(VIDEO_FIXTURE.frames);
    const pixels = SIZE.width * SIZE.height;
    const total = {
      /** Pixels whose alpha is not the luma byte of the alpha asset. */
      differingAlpha: 0,
      /** Opaque pixels whose colour is not the picture's. */
      differingOpaque: 0,
      /** Transparent pixels that are not transparent black. */
      colouredTransparent: 0,
      /** Pixels in between whose colour is further from the picture's than the capture's rounding. */
      beyondRounding: 0,
      worstPartial: 0,
      levels: new Set<number>(),
      colourTypes: new Set<number>(),
    };
    for (const [index, { png }] of frames.entries()) {
      total.colourTypes.add(png[25] ?? -1);
      const image = decodePng(png);
      expect([image.width, image.height]).toEqual([SIZE.width, SIZE.height]);
      const [colour, matte] = [rgb[index], luma[index]];
      if (colour === undefined || matte === undefined) throw new Error('No source frame.');
      for (let at = 0; at < pixels; at += 1) {
        const level = matte[at] ?? -1;
        total.levels.add(level);
        if (image.data[at * 4 + 3] !== level) total.differingAlpha += 1;
        let worst = 0;
        for (let channel = 0; channel < 3; channel += 1) {
          const shown = image.data[at * 4 + channel] ?? -1;
          worst = Math.max(
            worst,
            Math.abs(shown - (level === 0 ? 0 : (colour[at * 3 + channel] ?? -1))),
          );
        }
        if (level === 255) total.differingOpaque += worst === 0 ? 0 : 1;
        else if (level === 0) total.colouredTransparent += worst === 0 ? 0 : 1;
        else {
          // A capture holds colour multiplied by alpha in a byte: what divides out is within this.
          if (worst > Math.ceil(255 / level) + 1) total.beyondRounding += 1;
          total.worstPartial = Math.max(total.worstPartial, worst);
        }
      }
    }
    const { levels, colourTypes, ...counts } = total;
    writeReport(join('alpha', 'merged.json'), {
      environment: { pinned: pinnedRun(chromium).pinned, chromium: chromium.reportedVersion },
      frames: frames.length,
      pixelsPerFrame: pixels,
      alphaLevels: levels.size,
      colourTypes: [...colourTypes],
      ...counts,
      video: manifest.video,
    });
    // The premise: the matte has every level, so the comparison covers each.
    expect(levels.size).toBe(256);
    expect([...colourTypes]).toEqual([6]);
    expect(counts.differingAlpha).toBe(0);
    expect(counts.differingOpaque).toBe(0);
    expect(counts.colouredTransparent).toBe(0);
    expect(counts.beyondRounding).toBe(0);
    expect(manifest.video?.sources.map(({ assetId }) => assetId)).toEqual([
      VIDEO_FIXTURE.id,
      ALPHA_FIXTURE.id,
    ]);
    expect(manifest.video?.alphaDecodeArgs?.join(' ')).toContain('-vf extractplanes=y -f rawvideo');
  }, 600_000);

  it('meets the golden frames of the composition of alpha in the pinned environment only (D26.5)', async () => {
    const environment = pinnedRun(chromium);
    const render = () =>
      renderFrames({
        document: alphaComposition,
        resolveAsset: resolverOf(),
        timesUs: TIMES,
        chromium,
        ffmpeg: FFMPEG,
      });
    const { frames, manifest } = await render();
    // A second pass, from new decoders, gives the same bytes.
    const again = await render();
    expect(again.frames.map(({ png }) => sha256(png))).toEqual(
      frames.map(({ png }) => sha256(png)),
    );
    const goldens = existsSync(ALPHA_MANIFEST)
      ? (JSON.parse(readFileSync(ALPHA_MANIFEST, 'utf8')) as {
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
    rmSync(join(OUTPUT_DIRECTORY, 'alpha', 'golden-comparison.json'), { force: true });
    writeReport(join('alpha', 'golden-comparison.json'), {
      environment,
      goldens: goldens !== null,
      report,
      video: manifest.video,
    });
    // The manifest records the decode of the alpha beside that of the picture (D99.5).
    expect(manifest.video?.alphaDecodeArgs?.join(' ')).toContain('-vf extractplanes=y -f rawvideo');
    expect(manifest.video?.sources.map(({ assetId }) => assetId)).toEqual([
      VIDEO_FIXTURE.id,
      ALPHA_FIXTURE.id,
    ]);
    if (!environment.pinned) {
      console.info('Not the pinned environment: the alpha golden frames are not asserted.');
      return;
    }
    expect(
      goldens,
      'Run "node --run goldens:update" in the pinned container first.',
    ).not.toBeNull();
    expect(goldens?.environment.pinned).toBe(true);
    expect(report).toHaveLength(TIMES.length);
    for (const { timeUs, difference: found } of report) {
      expect(found?.differingPixels, String(timeUs)).toBe(0);
    }
  }, 600_000);

  it('refuses each wrong pair with its reasons before a page opens (D99.3)', async () => {
    /** A browser that fails the test when anything is asked of it. */
    const untouched = new Proxy({} as LaunchedChromium, {
      get: (_, property) => {
        throw new Error(`The browser was asked for ${String(property)}: a page would open.`);
      },
    });
    const pairs = await wrongPairs();
    const rows: { name: string; code: unknown; details: unknown; asset: unknown }[] = [];
    for (const { name, alpha: matte, picture: shown } of pairs) {
      const document = cutOut(SIZE, {
        alpha: sha256(matte),
        ...(shown === undefined ? {} : { picture: sha256(shown) }),
      });
      const refused = await renderFrames({
        document,
        resolveAsset: resolverOf({
          alpha: matte,
          ...(shown === undefined ? {} : { picture: shown }),
        }),
        timesUs: [0],
        chromium: untouched,
        ffmpeg: FFMPEG,
      }).then(
        (): { code?: unknown; details?: unknown; asset?: unknown } => ({}),
        (reason: unknown) => reason as { code?: unknown; details?: unknown; asset?: unknown },
      );
      rows.push({
        name,
        code: refused.code ?? null,
        details: refused.details ?? null,
        asset: refused.asset ?? null,
      });
    }
    writeReport(join('alpha', 'pairs.json'), rows);
    expect(rows).toEqual(
      pairs.map(({ name, reasons, alpha: matte }) => ({
        name,
        code: 'video-alpha-invalid',
        details: reasons,
        asset: { id: ALPHA_FIXTURE.id, contentHash: sha256(matte) },
      })),
    );
    // The premise: the pair of the fixtures is drawn by the same call with a real browser.
    const drawn = await renderFrames({
      document: cutOut(),
      resolveAsset: resolverOf(),
      timesUs: [0],
      chromium,
      ffmpeg: FFMPEG,
    });
    expect(drawn.frames).toHaveLength(1);
    await expect(
      renderFrames({
        document: cutOut(),
        resolveAsset: resolverOf(),
        timesUs: [0],
        chromium: untouched,
        ffmpeg: FFMPEG,
      }),
    ).rejects.toThrow(/a page would open/);
  }, 600_000);

  it('exports an MP4 of the page drawn over white, whatever the clear of the document (D07, D89.2)', async () => {
    const directory = join(OUTPUT_DIRECTORY, 'alpha', 'exports');
    rmSync(directory, { recursive: true, force: true });
    mkdirSync(directory, { recursive: true });
    // At 1280x720, which the preset 720p draws without scaling.
    const canvas = { width: 1280, height: 720 };
    const video = (clear: string) =>
      exportMp4({
        document: { ...cutOut(canvas, {}, 400_000), clear },
        resolveAsset: resolverOf(),
        preset: '720p',
        outputPath: join(directory, `${clear}.mp4`),
        ffmpeg: FFMPEG,
        chromium,
      });
    const transparent = await video('transparent');
    const white = await video('white');
    const bytes = readFileSync(join(directory, 'transparent.mp4'));
    const whiteBytes = readFileSync(join(directory, 'white.mp4'));
    const { stdout } = await run(
      ffmpeg,
      [
        ...['-nostdin', '-v', 'error', '-i', join(directory, 'transparent.mp4')],
        ...['-frames:v', '1', '-pix_fmt', 'rgb24', '-f', 'rawvideo', 'pipe:1'],
      ],
      { encoding: 'buffer', maxBuffer: 64 * 1024 * 1024 },
    );
    // The videos are compared here and not kept: the run leaves only its report.
    rmSync(directory, { recursive: true, force: true });
    const at = (x: number, y: number): number[] => [
      ...stdout.subarray((y * canvas.width + x) * 3, (y * canvas.width + x) * 3 + 3),
    ];
    /*
     * In frame 0 the matte is 0 at (300, 20), outside its disc, and 255 at
     * (90, 72), the centre of the disc; nothing lies under the clip, and no
     * node at (1000, 600).
     */
    const outside = at(300, 20);
    const inside = at(90, 72);
    const uncovered = at(1000, 600);
    writeReport(join('alpha', 'export.json'), {
      clear: transparent.manifest.clear,
      sha256: sha256(bytes),
      white: sha256(whiteBytes),
      outside,
      inside,
      uncovered,
      video: transparent.manifest.video,
    });
    expect(transparent.manifest.clear).toBe('white');
    expect(white.manifest.clear).toBe('white');
    expect(sha256(bytes)).toBe(sha256(whiteBytes));
    expect(stdout).toHaveLength(canvas.width * canvas.height * 3);
    for (const channel of [...outside, ...uncovered]) expect(channel).toBeGreaterThanOrEqual(250);
    // The picture is not white under the disc: the clip is drawn where its alpha is 255.
    expect(Math.min(...inside)).toBeLessThan(200);
    expect(transparent.manifest.video?.alphaDecodeArgs).toBeDefined();
  }, 600_000);

  it('records no decode of an alpha for a document without a node with alpha (D99.5)', async () => {
    const { frames, manifest } = await renderFrames({
      document: videoComposition,
      resolveAsset: resolverOf(),
      timesUs: [0, 500_000, 1_000_000],
      chromium,
      ffmpeg: FFMPEG,
    });
    expect(frames).toHaveLength(3);
    // The three fields of D50.5, as before.
    expect(Object.keys(manifest.video ?? {})).toEqual(['decoder', 'decodeArgs', 'sources']);
    expect(manifest.video?.sources.map(({ assetId }) => assetId)).toEqual([VIDEO_FIXTURE.id]);
  }, 300_000);

  describe('a video node with alpha in the Player (D99.6)', () => {
    type Sent = { id: string; mediaType: string; bytes: Uint8Array }[];
    const sent = (
      given: { readonly picture?: Uint8Array; readonly alpha?: Uint8Array } = {},
    ): Sent =>
      [
        ...generated,
        {
          id: VIDEO_FIXTURE.id,
          mediaType: VIDEO_FIXTURE.mediaType,
          bytes: given.picture ?? picture,
        },
        { id: ALPHA_FIXTURE.id, mediaType: ALPHA_FIXTURE.mediaType, bytes: given.alpha ?? alpha },
      ].map(({ id, mediaType, bytes }) => ({ id, mediaType, bytes }));

    /** Loads a document into an open host; the Player's failure, or `null`. */
    const load = async (
      host: ConformanceHost,
      document: unknown,
      assets: Sent,
    ): Promise<PlayerFailure | null> => {
      await host.page
        .evaluate(
          ([text, given]) => (window as unknown as HostWindow).conformance.load(text, given, false),
          [
            JSON.stringify(document),
            assets.map(({ id, mediaType, bytes }) => ({
              id,
              mediaType,
              base64: Buffer.from(bytes).toString('base64'),
            })),
          ] as const,
        )
        .catch(() => undefined);
      return playerFailure(host);
    };

    /** The cut-out over white: a capture of the Player's page keeps no alpha (D89.2). */
    const overWhite = (): Draft => ({ ...cutOut(), clear: 'white' });

    /** The element of the cut-out in the render page: its tag and, for an image, its source. */
    const shownNode = (host: ConformanceHost): Promise<{ tag: string; source: string } | null> =>
      host.renderFrame.evaluate((id) => {
        const element = document.querySelector(`[data-kadrion-node="${id}"]`);
        return element === null
          ? null
          : { tag: element.localName, source: element.getAttribute('src') ?? '' };
      }, NODE);

    it("merges every frame of the pair into the bytes the Producer merges, in a PNG of colour type 6, and shows the Producer's page (D99.4, D99.6)", async () => {
      const rgb = await decodedFixtureFrames(ffmpeg, picture);
      const luma = await decodedLuma(ffmpeg, alpha, 'mp4', SIZE);
      const times = Array.from({ length: VIDEO_FIXTURE.frames }, (_, frame) =>
        frameToTimeUs(frame, 25),
      );
      const document = overWhite();
      const producer = await renderFrames({
        document,
        resolveAsset: resolverOf(),
        timesUs: times,
        chromium,
        ffmpeg: FFMPEG,
      });
      // The premise: the Producer merges the decodes the comparison below is made with.
      expect(producer.manifest.video?.decodeArgs).toEqual(pictureDecodeArgs('<input>'));
      expect(producer.manifest.video?.alphaDecodeArgs).toEqual(alphaDecodeArgs('<input>'));
      const host = await openConformanceHost(chromium, JSON.stringify(document), sent());
      const total = {
        frames: 0,
        /** Bytes of the Player's merged frame that are not the bytes of the Producer's merge. */
        differingBytes: 0,
        /** Pixels of the Player's page that are not the pixels of the Producer's. */
        differingPixels: 0,
        maxChannelDifference: 0,
        colourTypes: new Set<number>(),
        levels: new Set<number>(),
      };
      try {
        expect(await playerFailure(host)).toBeNull();
        // Backwards first for a third of the frames, so the cache of runs serves both assets.
        const order = [...times.slice(50).reverse(), ...times.slice(0, 50)];
        for (const timeUs of order) {
          const index = times.indexOf(timeUs);
          const shown = await seekAndCapture(host, timeUs, null);
          const node = await shownNode(host);
          expect(node?.tag, String(timeUs)).toBe('img');
          const source = node?.source ?? '';
          expect(source.startsWith('data:image/png;base64,'), String(timeUs)).toBe(true);
          const png = new Uint8Array(Buffer.from(source.slice(source.indexOf(',') + 1), 'base64'));
          total.colourTypes.add(png[25] ?? -1);
          const merged = decodePng(png);
          expect([merged.width, merged.height]).toEqual([SIZE.width, SIZE.height]);
          const [colour, matte] = [rgb[index], luma[index]];
          if (colour === undefined || matte === undefined) throw new Error('No source frame.');
          const expected = mergeRgba(colour, matte);
          expect(merged.data.length).toBe(expected.length);
          for (let at = 0; at < expected.length; at += 1) {
            if (merged.data[at] !== expected[at]) total.differingBytes += 1;
            if (at % 4 === 3) total.levels.add(merged.data[at] ?? -1);
          }
          const frame = producer.frames.find((candidate) => candidate.timeUs === timeUs)?.png;
          if (frame === undefined) throw new Error(`No Producer frame of ${String(timeUs)}.`);
          expect(shown.runtimeHash).toBe(producer.manifest.runtime.contentHash);
          const metric = measure(decodePng(shown.png), decodePng(frame));
          total.differingPixels += metric.differingPixels;
          total.maxChannelDifference = Math.max(
            total.maxChannelDifference,
            metric.maxChannelDifference,
          );
          total.frames += 1;
        }
      } finally {
        await closeConformanceHost(host);
      }
      const { colourTypes, levels, ...counts } = total;
      writeReport(join('alpha', 'player-merged.json'), {
        environment: { pinned: pinnedRun(chromium).pinned, chromium: chromium.reportedVersion },
        pixelsPerFrame: SIZE.width * SIZE.height,
        colourTypes: [...colourTypes],
        alphaLevels: levels.size,
        ...counts,
        video: producer.manifest.video,
      });
      expect(counts.frames).toBe(VIDEO_FIXTURE.frames);
      expect([...colourTypes]).toEqual([6]);
      expect(levels.size).toBe(256);
      expect(counts.differingBytes).toBe(0);
      expect(counts.differingPixels).toBe(0);
      expect(counts.maxChannelDifference).toBe(0);
    }, 900_000);

    it('refuses each wrong pair with the code, the reasons, the asset, and the words of the Producer, on a load and on an update (D99.3)', async () => {
      const untouched = new Proxy({} as LaunchedChromium, {
        get: (_, property) => {
          throw new Error(`The browser was asked for ${String(property)}: a page would open.`);
        },
      });
      const host = await openConformanceHost(chromium, JSON.stringify(overWhite()), sent());
      const rows: {
        name: string;
        producer: unknown;
        load: unknown;
        update: unknown;
        inspected: unknown;
      }[] = [];
      try {
        const pairs = await wrongPairs();
        for (const { name, alpha: matte, picture: shown } of pairs) {
          const document = cutOut(SIZE, {
            alpha: sha256(matte),
            ...(shown === undefined ? {} : { picture: sha256(shown) }),
          });
          const given = { alpha: matte, ...(shown === undefined ? {} : { picture: shown }) };
          const refused = await renderFrames({
            document,
            resolveAsset: resolverOf(given),
            timesUs: [0],
            chromium: untouched,
            ffmpeg: FFMPEG,
          }).then(
            () => null,
            (reason: unknown) => {
              const { code, message, details, asset } = reason as PlayerFailure;
              return { code, message, details, asset };
            },
          );
          const onLoad = await load(host, document, sent(given));
          // The pair that fits is shown again, and the update that brings the wrong pair is refused.
          expect(await load(host, overWhite(), sent()), name).toBeNull();
          await host.page
            .evaluate(
              ([text, assets]) =>
                (
                  window as unknown as {
                    conformance: {
                      update(text: string, assets: unknown): Promise<void>;
                    };
                  }
                ).conformance.update(text, assets),
              [
                JSON.stringify(document),
                sent(given).map(({ id, mediaType, bytes }) => ({
                  id,
                  mediaType,
                  base64: Buffer.from(bytes).toString('base64'),
                })),
              ] as const,
            )
            .catch(() => undefined);
          const onUpdate = await playerFailure(host);
          expect(await load(host, overWhite(), sent()), name).toBeNull();
          // What a host asks before it writes the document: the same reasons (D99.6).
          const inspected = await host.page.evaluate<{ fits: boolean; reasons: string[] }>(
            `(async () => {
              const args = ${JSON.stringify({
                picture: Buffer.from(shown ?? picture).toString('base64'),
                alpha: Buffer.from(matte).toString('base64'),
              })};
              const { inspectVideoAlpha } = await import('/pkg/player/index.js');
              const bytes = (text) => Uint8Array.from(atob(text), (character) => character.charCodeAt(0));
              const { fits, reasons } = await inspectVideoAlpha(bytes(args.picture), bytes(args.alpha));
              return { fits, reasons: [...reasons] };
            })()`,
          );
          rows.push({ name, producer: refused, load: onLoad, update: onUpdate, inspected });
        }
        writeReport(join('alpha', 'player-pairs.json'), rows);
        for (const [at, row] of rows.entries()) {
          const pair = pairs[at];
          if (pair === undefined) throw new Error('No pair.');
          expect(row.producer, row.name).toMatchObject({
            code: 'video-alpha-invalid',
            details: pair.reasons,
            asset: { id: ALPHA_FIXTURE.id, contentHash: sha256(pair.alpha) },
          });
          if (pair.unread === true) {
            // The one file the Producer reads and the Player does not: its own refusal, of the alpha asset.
            const unread = {
              code: 'video-unsupported',
              asset: { id: ALPHA_FIXTURE.id, contentHash: sha256(pair.alpha) },
            };
            expect(row.load, row.name).toMatchObject(unread);
            expect(row.update, row.name).toMatchObject(unread);
            expect(row.inspected, row.name).toEqual({ fits: false, reasons: [] });
            continue;
          }
          expect(row.load, row.name).toEqual(row.producer);
          expect(row.update, row.name).toEqual(row.producer);
          expect(row.inspected, row.name).toEqual({ fits: false, reasons: pair.reasons });
        }
        // The premise: the pair of the fixtures fits for the same question.
        const fitting = await host.page.evaluate<{ fits: boolean; reasons: string[] }>(
          `(async () => {
            const args = ${JSON.stringify({
              picture: Buffer.from(picture).toString('base64'),
              alpha: Buffer.from(alpha).toString('base64'),
            })};
            const { inspectVideoAlpha } = await import('/pkg/player/index.js');
            const bytes = (text) => Uint8Array.from(atob(text), (character) => character.charCodeAt(0));
            const { fits, reasons } = await inspectVideoAlpha(bytes(args.picture), bytes(args.alpha));
            return { fits, reasons: [...reasons] };
          })()`,
        );
        expect(fitting).toEqual({ fits: true, reasons: [] });
      } finally {
        await closeConformanceHost(host);
      }
    }, 900_000);

    it('merges in a worker, from two streams, every frame into the bytes of the sought path: MP4, Matroska, and turned (D99.6, D99.9)', async () => {
      const turnedBy = ROTATED_VIDEO_FIXTURES[0];
      if (turnedBy === undefined) throw new Error('No turned fixture.');
      const pairs = [
        { name: 'MP4', picture, alpha },
        {
          name: 'Matroska',
          picture: await remuxed(ffmpeg, picture, 'mkv', []),
          alpha: await remuxed(ffmpeg, alpha, 'mkv', []),
        },
        {
          name: turnedBy.name,
          picture: await turned(ffmpeg, picture, turnedBy.display),
          alpha: await turned(ffmpeg, alpha, turnedBy.display),
        },
      ];
      const rows: {
        name: string;
        frames: number;
        bytesPerFrame: number;
        /** Bytes of a worker's bitmap that are not the bytes its function gives. */
        differingFromFunction: number;
        /** Frames whose worker's bitmap is not the RGBA of the PNG of the sought path. */
        framesDifferingFromSought: number;
        alphaLevels: number;
        restarts: number[];
      }[] = [];
      for (const pair of pairs) {
        const hashes = { picture: sha256(pair.picture), alpha: sha256(pair.alpha) };
        const text = JSON.stringify(cutOut(SIZE, hashes));
        const host = await openConformanceHost(chromium, text, sent(pair));
        try {
          expect(await playerFailure(host), pair.name).toBeNull();
          // Run in the page as a string: the Player's own modules, as the host serves them.
          const shown = await host.page.evaluate<{
            error?: string;
            width: number;
            height: number;
            frames: { png: string; sha256: string; differing: number }[];
            restarts: number[];
          }>(`(async () => {
            const args = ${JSON.stringify({
              picture: Buffer.from(pair.picture).toString('base64'),
              alpha: Buffer.from(pair.alpha).toString('base64'),
              hashes,
              text,
            })};
            const player = await import('/pkg/player/video.js');
            const { VideoStream } = await import('/pkg/player/stream.js');
            const { createConversionPool } = await import('/pkg/player/pool.js');
            const { shownRgba } = await import('/pkg/player/convert.js');
            const schema = await import('/pkg/schema/index.js');
            const bytesOf = (text) => Uint8Array.from(atob(text), (character) => character.charCodeAt(0));
            const read = async (id, contentHash, bytes) =>
              player.readVideo(
                await player.verifyVideo({ id, type: 'video', contentHash }, () => ({ bytes, mediaType: 'video/mp4' }), Blob),
              );
            const picture = await read('asset-video', args.hashes.picture, bytesOf(args.picture));
            const alpha = await read('asset-video-alpha', args.hashes.alpha, bytesOf(args.alpha));
            const validated = schema.validateComposition(JSON.parse(args.text));
            if (!validated.ok) return { error: 'invalid document' };
            const composition = validated.composition;
            const sought = player.createVideoFrameSource(
              window,
              new Map([[picture.contentHash, picture], [alpha.contentHash, alpha]]),
              new player.RunCache(),
            );
            const pool = createConversionPool(window);
            if (pool === null || !(await pool.start())) return { error: 'no worker started' };
            const codecs = player.codecsOf(window);
            const count = picture.track.samples.length;
            const upcoming = (index) => [1, 2, 3, 4, 5, 6].map((ahead) => index + ahead).filter((at) => at < count);
            // The two streams of a playing node with alpha, as playback.ts makes them.
            const pictures = new VideoStream({ codecs, video: picture, upcoming, convert: (planes) => Promise.resolve(planes), release() {} });
            const mattes = new VideoStream({ codecs, video: alpha, upcoming, convert: (planes) => Promise.resolve(player.alphaPlaneOf(alpha, planes)), release() {} });
            // The bytes of a bitmap, exactly: a texture that keeps straight alpha, read back.
            const gl = new OffscreenCanvas(1, 1).getContext('webgl2');
            if (gl === null) return { error: 'no webgl2' };
            const texture = gl.createTexture();
            const target = gl.createFramebuffer();
            const bytesOfBitmap = (bitmap) => {
              gl.bindTexture(gl.TEXTURE_2D, texture);
              gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
              gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.NONE);
              gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
              gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, bitmap);
              gl.bindFramebuffer(gl.FRAMEBUFFER, target);
              gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, texture, 0);
              const out = new Uint8Array(bitmap.width * bitmap.height * 4);
              gl.readPixels(0, 0, bitmap.width, bitmap.height, gl.RGBA, gl.UNSIGNED_BYTE, out);
              return out;
            };
            const hex = async (bytes) =>
              [...new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))].map((byte) => byte.toString(16).padStart(2, '0')).join('');
            const base64 = (bytes) => {
              let text = '';
              for (let at = 0; at < bytes.length; at += 0x8000) text += String.fromCharCode(...bytes.subarray(at, at + 0x8000));
              return btoa(text);
            };
            const frames = [];
            let width = 0;
            let height = 0;
            for (let index = 0; index < count; index += 1) {
              const [planes, matte] = await Promise.all([pictures.frame(index), mattes.frame(index)]);
              const job = { ...player.jobOf(picture, planes), alpha: matte };
              // What the worker's function gives for copies of the planes the job transfers.
              const expected = shownRgba({ ...job, data: job.data.slice(), alpha: { ...matte, data: matte.data.slice() } }).rgba;
              const bitmap = await pool.convert(job);
              width = bitmap.width;
              height = bitmap.height;
              const given = bytesOfBitmap(bitmap);
              bitmap.close();
              let differing = given.length === expected.length ? 0 : -1;
              for (let at = 0; differing >= 0 && at < given.length; at += 1) {
                if (given[at] !== expected[at]) differing += 1;
              }
              const [entry] = await sought.framesAt(composition, schema.frameToTimeUs(index, composition.fps));
              frames.push({ png: base64(new Uint8Array(entry.bytes)), sha256: await hex(given), differing });
            }
            const restarts = [pictures.restarts, mattes.restarts];
            pictures.close();
            mattes.close();
            pool.close();
            return { width, height, frames, restarts };
          })()`);
          expect(shown.error, pair.name).toBeUndefined();
          const levels = new Set<number>();
          let differingFromFunction = 0;
          let framesDifferingFromSought = 0;
          for (const frame of shown.frames) {
            differingFromFunction += frame.differing === 0 ? 0 : Math.abs(frame.differing);
            const png = new Uint8Array(Buffer.from(frame.png, 'base64'));
            expect(png[25], pair.name).toBe(6);
            const image = decodePng(png);
            expect([image.width, image.height], pair.name).toEqual([shown.width, shown.height]);
            for (let at = 3; at < image.data.length; at += 4) levels.add(image.data[at] ?? -1);
            if (sha256(image.data) !== `sha256:${frame.sha256}`) framesDifferingFromSought += 1;
          }
          rows.push({
            name: pair.name,
            frames: shown.frames.length,
            bytesPerFrame: shown.width * shown.height * 4,
            differingFromFunction,
            framesDifferingFromSought,
            alphaLevels: levels.size,
            restarts: shown.restarts,
          });
        } finally {
          await closeConformanceHost(host);
        }
      }
      writeReport(join('alpha', 'player-worker.json'), rows);
      for (const row of rows) {
        expect(row.frames, row.name).toBe(VIDEO_FIXTURE.frames);
        expect(row.alphaLevels, row.name).toBe(256);
        // One decoder for each asset for the whole read.
        expect(row.restarts, row.name).toEqual([1, 1]);
        expect(row.differingFromFunction, row.name).toBe(0);
        expect(row.framesDifferingFromSought, row.name).toBe(0);
      }
    }, 900_000);

    /** The cut-out in a box, over what lies under it in a document of 640 by 360. */
    const playedDocument = (
      under: 'white' | 'colour' | 'image' | 'video',
      box: { readonly width: number; readonly height: number; readonly fit: string },
    ): Draft => {
      const draft = cutOut({ width: 640, height: 360 });
      const [scene] = draft.scenes;
      const [node] = scene?.nodes ?? [];
      const source = (structuredClone(alphaComposition) as Draft).scenes[0]?.nodes ?? [];
      const lower = (id: string, edit: Record<string, unknown> = {}): Record<string, unknown> => {
        const found = source.find((candidate) => candidate['id'] === id);
        if (found === undefined) throw new Error(`No node ${id}.`);
        return { ...found, durationUs: draft.durationUs, ...edit };
      };
      if (scene === undefined || node === undefined) throw new Error('No cut-out.');
      const beneath =
        under === 'colour'
          ? [lower('alpha-background')]
          : under === 'image'
            ? [lower('alpha-backdrop')]
            : under === 'video'
              ? // Another video under it: an opaque clip of the same picture, half a second ahead.
                [lower('use-clip', { ...SIZE, sourceStartUs: 0, position: { x: 0, y: 0 } })]
              : [];
      scene.nodes = [...beneath, { ...node, ...box }];
      return { ...draft, clear: 'white' };
    };

    it('shows a playing frame of a node with alpha as the page shows the sought frame: gated at its own size over each background, measured scaled (D99.9, D87.6)', async () => {
      const own = { ...SIZE, fit: 'fill' };
      const variants: {
        name: string;
        under: 'white' | 'colour' | 'image' | 'video';
        box: { width: number; height: number; fit: string };
        gated: boolean;
      }[] = [
        { name: 'own size, over white', under: 'white', box: own, gated: true },
        { name: 'own size, over a colour', under: 'colour', box: own, gated: true },
        { name: 'own size, over an image', under: 'image', box: own, gated: true },
        { name: 'own size, over another video', under: 'video', box: own, gated: true },
        {
          name: 'half its size',
          under: 'colour',
          box: { width: 160, height: 90, fit: 'fill' },
          gated: false,
        },
        {
          name: 'twice its size',
          under: 'colour',
          box: { width: 640, height: 360, fit: 'fill' },
          gated: false,
        },
        {
          name: 'cropped',
          under: 'colour',
          box: { width: 160, height: 160, fit: 'cover' },
          gated: false,
        },
      ];
      const rows: {
        name: string;
        timeUs: number;
        differingPixels: number;
        maxChannelDifference: number;
      }[] = [];
      const tagOf = (host: ConformanceHost, id: string): Promise<string | undefined> =>
        host.renderFrame.evaluate(
          (nodeId) => document.querySelector(`[data-kadrion-node="${nodeId}"]`)?.localName,
          id,
        );
      for (const { name, under, box } of variants) {
        const host = await openConformanceHost(
          chromium,
          JSON.stringify(playedDocument(under, box)),
          sent(),
          { manualClock: true },
        );
        try {
          expect(await playerFailure(host), name).toBeNull();
          // Source frames on both sides of the IDR samples at 1 s and 2 s.
          for (const frame of [2, 24, 26, 49, 51, 70]) {
            const timeUs = frameToTimeUs(frame, 25);
            await host.page.evaluate(
              (time) =>
                (
                  window as unknown as { conformance: { seek(t: number): Promise<void> } }
                ).conformance.seek(time),
              frameToTimeUs(frame - 1, 25),
            );
            await playback(host, 'play');
            await playback(host, { advanceMs: 0 });
            await playback(host, { advanceMs: 40 });
            await host.page.waitForFunction(
              (time) =>
                (
                  window as unknown as { conformance: { state(): { timeUs: number | null } } }
                ).conformance.state().timeUs === time,
              timeUs,
            );
            await awaitPresented(host.page, 5_000);
            // A bitmap on a canvas: the node with alpha has its streams and its worker's job.
            expect(await tagOf(host, NODE), `${name} ${String(timeUs)}`).toBe('canvas');
            const played = await captureFrame(host.page, host.width, host.height);
            await playback(host, 'pause');
            await host.page.waitForFunction(
              () =>
                (
                  window as unknown as { conformance: { state(): { status: string } } }
                ).conformance.state().status === 'ready',
            );
            await expect.poll(() => tagOf(host, NODE)).toBe('img');
            await awaitPresented(host.page, 5_000);
            const sought = await captureFrame(host.page, host.width, host.height);
            const metric = measure(decodePng(played), decodePng(sought));
            rows.push({
              name,
              timeUs,
              differingPixels: metric.differingPixels,
              maxChannelDifference: metric.maxChannelDifference,
            });
          }
          expect(await playerWarnings(host), name).toEqual([]);
        } finally {
          await closeConformanceHost(host);
        }
      }
      const file = writeReport(join('alpha', 'player-playing.json'), rows);
      console.info(`Playing frames of a node with alpha against sought frames: ${file}`);
      for (const row of rows) {
        if (variants.find((variant) => variant.name === row.name)?.gated !== true) continue;
        expect(row.differingPixels, `${row.name} ${String(row.timeUs)}`).toBe(0);
        expect(row.maxChannelDifference, `${row.name} ${String(row.timeUs)}`).toBe(0);
      }
    }, 900_000);

    it('records the frames per second of a film of 1080 × 1920 with an opaque clip and its cut-out, under the clock of the Player (D99.6)', async () => {
      const film = { width: 1080, height: 1920 } as const;
      // Eight seconds, as the film D87 measured its rates with: the start of the streams is a small part of it.
      const seconds = 8;
      const size = `${String(film.width)}x${String(film.height)}`;
      // Encoded with the assembly of this machine, so the bytes are not pinned; nothing is compared with them.
      const large = await encodedMatte(ffmpeg, '', (given) => [
        ...['-nostdin', '-v', 'error', '-y', '-f', 'lavfi'],
        ...['-i', `testsrc2=size=${size}:rate=25:duration=${String(seconds)}`, '-map', '0:v:0'],
        ...['-c:v', 'libx264', '-preset', 'veryfast', '-crf', '20', '-g', '25', '-bf', '2'],
        ...['-pix_fmt', 'yuv420p', '-map_metadata', '-1', '-movflags', '+faststart', '-f', 'mp4'],
        given.at(-1) ?? '',
      ]);
      const largeMatte = await encodedMatte(
        ffmpeg,
        `${ALPHA_FIXTURE_SOURCE.replace('duration=3', `duration=${String(seconds)}`)},scale=${String(film.width)}:${String(film.height)}:flags=bicubic`,
        (given) => withoutOption('-x264-params')(withoutOption('-cpuflags')(given)),
      );
      const pair = { picture: large, alpha: largeMatte };
      // At the rate of the source, which two workers of this container do not reach at this
      // size (D99, PR-114), and at a rate they do.
      const films = [25, 10].flatMap((fps) =>
        (['an opaque clip', 'its cut-out', 'an opaque clip and its cut-out'] as const).map(
          (kind) => {
            const draft = cutOut(
              film,
              { picture: sha256(large), alpha: sha256(largeMatte) },
              seconds * 1_000_000,
            );
            const [scene] = draft.scenes;
            const [node] = scene?.nodes ?? [];
            if (scene === undefined || node === undefined) throw new Error('No cut-out.');
            const cut = { ...node, ...film };
            const opaque = { ...cut, id: 'film-opaque', alpha: { kind: 'none' } };
            scene.nodes =
              kind === 'an opaque clip' ? [opaque] : kind === 'its cut-out' ? [cut] : [opaque, cut];
            return {
              name: `${kind}, a film of ${String(fps)} fps`,
              fps,
              document: { ...draft, fps, clear: 'white' },
            };
          },
        ),
      );
      const rows: {
        name: string;
        fps: number;
        /** Distinct film frames shown in each pass of the eight seconds. */
        framesShown: number[];
        framesPerSecond: number[];
        warnings: string[];
      }[] = [];
      for (const { name, fps, document } of films) {
        const host = await openConformanceHost(chromium, JSON.stringify(document), sent(pair));
        try {
          expect(await playerFailure(host), name).toBeNull();
          const pass = (): Promise<{ frames: number; milliseconds: number }> =>
            host.page.evaluate(
              `(async () => {
                const { conformance } = window;
                // After the pause of the pass before, the Player still shows the frame of its time.
                for (let attempt = 0; ; attempt += 1) {
                  try {
                    await conformance.seek(0);
                    break;
                  } catch (error) {
                    if (attempt === 400) throw error;
                    await new Promise((resolve) => setTimeout(resolve, 50));
                  }
                }
                const seen = new Set();
                const started = performance.now();
                conformance.play();
                let last = started;
                // Until the film ended: the clock shows the frames it has time for, to the last one.
                while (performance.now() - started < 60000) {
                  await new Promise((resolve) => requestAnimationFrame(resolve));
                  const { status, timeUs } = conformance.state();
                  if (timeUs !== null && !seen.has(timeUs)) {
                    seen.add(timeUs);
                    last = performance.now();
                  }
                  if (status !== 'playing' && status !== 'waiting' && seen.size > 1) break;
                }
                conformance.pause();
                return { frames: seen.size, milliseconds: last - started };
              })()`,
            );
          // Once to warm the decoders and the workers, then three times measured.
          await pass();
          const passes = [await pass(), await pass(), await pass()];
          rows.push({
            name,
            fps,
            framesShown: passes.map(({ frames }) => frames),
            framesPerSecond: passes.map(
              ({ frames, milliseconds }) =>
                Math.round(((frames - 1) / Math.max(milliseconds, 1)) * 100_000) / 100,
            ),
            warnings: await playerWarnings(host),
          });
        } finally {
          await closeConformanceHost(host);
        }
      }
      const file = writeReport(join('alpha', 'player-rate.json'), {
        environment: { pinned: pinnedRun(chromium).pinned, chromium: chromium.reportedVersion },
        film: { ...film, sourceFps: 25, seconds },
        rows,
      });
      console.info(`Frames per second of a film with a cut-out: ${file}`);
      // A record, not a gate: the times are those of this machine beside whatever else it did.
      for (const row of rows) {
        expect(row.warnings, row.name).toEqual([]);
        for (const frames of row.framesShown) expect(frames, row.name).toBeGreaterThan(1);
      }
    }, 900_000);

    it('measures parity of the composition of alpha against its committed golden frames, gated in the pinned environment (D33, D34, D51.6)', async () => {
      rmSync(join(OUTPUT_DIRECTORY, RECORD), { force: true });
      rmSync(join(OUTPUT_DIRECTORY, FAILED_RECORD), { force: true });
      const validated = validateComposition(alphaComposition);
      if (!validated.ok) throw new Error('The composition of alpha is not valid.');
      const { width, height, fps } = validated.composition;
      const producer = await renderFrames({
        document: alphaComposition,
        resolveAsset: resolverOf(),
        timesUs: TIMES,
        chromium,
        ffmpeg: FFMPEG,
      });
      const host = await openConformanceHost(chromium, JSON.stringify(alphaComposition), sent());
      try {
        expect(await playerFailure(host)).toBeNull();
        const manifestBytes = readFileSync(ALPHA_MANIFEST);
        const manifest = JSON.parse(manifestBytes.toString('utf8')) as GoldenManifest;
        const rows: ParityRow[] = [];
        for (const timeUs of TIMES) {
          const entry = manifest.frames.find((frame) => frame.timeUs === timeUs);
          if (entry === undefined) throw new Error(`No alpha golden frame of ${String(timeUs)}.`);
          const shown = await seekAndCapture(host, timeUs, null);
          // The gate of D28.5 first: the Producer's frame of this run, to the pixel.
          const frame = producer.frames.find((candidate) => candidate.timeUs === timeUs)?.png;
          if (frame === undefined) throw new Error(`No Producer frame of ${String(timeUs)}.`);
          const metric = measure(decodePng(shown.png), decodePng(frame));
          expect(metric.differingPixels, String(timeUs)).toBe(0);
          expect(metric.maxChannelDifference, String(timeUs)).toBe(0);
          rows.push(
            compareFrame(
              { width, height, frameIndex: timeUsToFrame(timeUs, fps) },
              { ...shown, compositionHash: host.compositionHash },
              {
                png: new Uint8Array(readFileSync(join(GOLDEN_DIRECTORY, entry.file))),
                file: entry.file,
                timeUs: entry.timeUs,
                index: entry.index,
                sha256: entry.sha256,
                runtimeHash: manifest.render.runtime.contentHash,
                compositionHash: manifest.render.compositionHash,
                prefix: 'alpha',
              },
            ),
          );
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
            goldenManifest: goldenManifestPath('alpha'),
            goldenManifestSha256: sha256(manifestBytes),
            runtimeHash: manifest.render.runtime.contentHash,
            compositionHash: manifest.render.compositionHash,
            width,
            height,
          },
          rows,
          { gate, playerDist: distManifest(host.servedFiles) },
        );
        const problems = recordProblems(
          JSON.parse(JSON.stringify(record)),
          {
            manifest,
            manifestSha256: sha256(manifestBytes),
            timestamps: TIMES,
            width,
            height,
            prefix: 'alpha',
          },
          { reference: false },
        );
        const file = writeReport(problems.length === 0 ? RECORD : FAILED_RECORD, record);
        console.info(`Alpha parity record (${gate ? 'gated' : 'report only'}): ${file}`);
        expect(problems).toEqual([]);
        if (gate) {
          // D34.1 holds inside a video node with alpha too (D99.6), stated here as literals.
          for (const row of rows) {
            expect(row.differingPixels, String(row.timeUs)).toBe(0);
            expect(row.maxChannelDifference, String(row.timeUs)).toBe(0);
          }
        }
      } finally {
        await closeConformanceHost(host);
      }
    }, 600_000);
  });
});
