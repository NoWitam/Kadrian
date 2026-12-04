/**
 * A video node with alpha from a second video asset in the Producer (D99,
 * PR-115), in pinned Chromium with the pinned FFmpeg:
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
 * - the Player refuses a document with a node with alpha until it merges one
 *   itself (D99.6).
 *
 * Skipped without `KADRION_FFMPEG` and `KADRION_FFPROBE`; required where the
 * run is pinned.
 */
import { execFile } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { promisify } from 'node:util';

import {
  exportMp4,
  launchChromium,
  PINNED_IMAGE,
  PINNED_IMAGE_VARIABLE,
  renderFrames,
  sha256,
  type LaunchedChromium,
} from '@kadrion/producer';
import type { AssetResolver } from '@kadrion/renderer-dom';
import { frameToTimeUs } from '@kadrion/schema';
import {
  ALPHA_FIXTURE,
  ALPHA_FIXTURE_SOURCE,
  alphaComposition,
  alphaGoldenTimestamps,
  generateReferenceAssets,
  VIDEO_FIXTURE,
  videoComposition,
} from '@kadrion/test-fixtures';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { decodedLuma, encodedMatte, withOption } from './alpha-probe.js';
import {
  closeConformanceHost,
  openConformanceHost,
  playerState,
  type ConformanceHost,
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

describe.skipIf(!available)('a video node with alpha in the Producer (D99)', () => {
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
    const clearedFlag = ['-bsf:v', 'h264_metadata=video_full_range_flag=0'];
    const pairs: {
      name: string;
      reasons: string[];
      picture?: Uint8Array;
      alpha: Uint8Array;
    }[] = [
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
      },
      {
        name: 'the picture fixture as its own alpha',
        reasons: ['range'],
        alpha: picture,
      },
    ];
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

  describe('the Player until it merges an alpha itself (D99.6)', () => {
    let host: ConformanceHost;
    const sent = () =>
      [
        ...generated,
        { id: VIDEO_FIXTURE.id, mediaType: VIDEO_FIXTURE.mediaType, bytes: picture },
        { id: ALPHA_FIXTURE.id, mediaType: ALPHA_FIXTURE.mediaType, bytes: alpha },
      ].map(({ id, mediaType, bytes }) => ({ id, mediaType, bytes }));

    beforeAll(async () => {
      host = await openConformanceHost(chromium, JSON.stringify(videoComposition), sent());
    }, 300_000);

    afterAll(async () => {
      await closeConformanceHost(host);
    });

    it('refuses a document with a node with alpha with video-unsupported, and shows the same document without', async () => {
      const load = async (document: unknown): Promise<string | null> => {
        await host.page
          .evaluate(
            ([text, assets]) =>
              (window as unknown as HostWindow).conformance.load(text, assets, false),
            [
              JSON.stringify(document),
              sent().map(({ id, mediaType, bytes }) => ({
                id,
                mediaType,
                base64: Buffer.from(bytes).toString('base64'),
              })),
            ] as const,
          )
          .catch(() => undefined);
        return (await playerState(host)).error;
      };
      expect((await playerState(host)).status).toBe('ready');
      expect(await load(alphaComposition)).toBe('video-unsupported');
      expect(await load(cutOut())).toBe('video-unsupported');
      const opaque = cutOut();
      for (const node of opaque.scenes[0]?.nodes ?? []) node['alpha'] = { kind: 'none' };
      expect(await load(opaque)).toBeNull();
      expect((await playerState(host)).status).toBe('ready');
    }, 300_000);
  });
});
