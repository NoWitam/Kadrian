/**
 * The measurement that D99 makes the condition of a video node with alpha
 * (D99.11, PR-114), in pinned Chromium with the pinned FFmpeg, before any
 * package learns of alpha:
 *
 * - the luma plane the pinned FFmpeg returns for an alpha asset equals the Y
 *   plane WebCodecs gives the Player, byte for byte, by the sought path and by
 *   a stream, in every container and for a turned file (D99.5, D99.9);
 * - a bitmap with alpha on the canvas of a video node equals an image of the
 *   same RGBA as a PNG, pixel for pixel, at the clip's own size, over every
 *   background and with opacity, a blend mode, and a shadow (D99.9); a scaled
 *   clip is recorded as D87.6 recorded its own;
 * - a colour hidden under an alpha of 0 does not bleed (D99.9);
 * - what the recipe of the alpha fixture does to a flat 0 and 255 (D99.2), and
 *   what a second decode costs at 1080 × 1920 in both hosts, are recorded.
 *
 * The first three are the stop conditions of D99.11 and are gated at zero.
 * The frames reach the render page as the Player sends them, through the
 * probe of `alpha-probe.ts`; no package is changed. Skipped without
 * `KADRION_FFMPEG` and `KADRION_FFPROBE`; required where the run is pinned.
 */
import { join } from 'node:path';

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
import { frameToTimeUs } from '@kadrion/schema';
import {
  ALPHA_FIXTURE,
  ALPHA_FIXTURE_SOURCE,
  generateReferenceAssets,
  HIDDEN_COLOUR_FIXTURE,
  ROTATED_VIDEO_FIXTURES,
  VIDEO_FIXTURE,
  videoComposition,
} from '@kadrion/test-fixtures';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import {
  ALPHA_DECODE,
  alphaDecodeArgs,
  alphaSeekArgs,
  chromiumPssKb,
  colourRange,
  costRunScript,
  costSetupScript,
  decodedLuma,
  encodedMatte,
  encodePng,
  frameColourRange,
  LUMA_DECODES,
  lumaLoss,
  mergeRgba,
  pictureDecodeArgs,
  PREMULTIPLY_OPTIONS,
  PROBE_SCRIPT,
  showTimingScript,
  soughtLuma,
  sourceMatte,
  timedDecode,
  turned,
  withChromiumPeak,
  withFile,
  withOption,
  withoutOption,
  zeroByDistance,
  type CostResult,
  type CostRun,
  type ProbeEntry,
} from './alpha-probe.js';
import {
  closeConformanceHost,
  openConformanceHost,
  type ConformanceHost,
} from './conformance-host.js';
import {
  decodePng,
  difference,
  pinnedRun,
  writeReport,
  type Draft,
  type Pixels,
} from './support.js';
import {
  decodedFixtureFrames,
  makeAlphaFixture,
  makeHiddenColourFixture,
  makeVideoFixture,
  remuxed,
  REMUXES,
} from './video-fixture.ts';

const ffmpegPath = process.env.KADRION_FFMPEG;
const ffprobePath = process.env.KADRION_FFPROBE;
const available = ffmpegPath !== undefined && ffprobePath !== undefined;
const pinned = process.env[PINNED_IMAGE_VARIABLE] === PINNED_IMAGE;

const SIZE = { width: VIDEO_FIXTURE.width, height: VIDEO_FIXTURE.height } as const;
/** Where the probe's clip lies in the composition of 640 by 360. */
const AT = { x: 16, y: 12 } as const;
/** A time at which every node of the probe's documents is active. */
const TIME_US = 500_000;
const TOP = 'node-video-full';
const UNDER = 'node-video-under';
const BACKGROUND = '#203040';

interface HostWindow {
  readonly conformance: {
    load(
      text: string,
      assets: readonly { id: string; mediaType: string; base64: string }[],
      blob: boolean,
    ): Promise<void>;
    seek(timeUs: number): Promise<void>;
  };
  readonly alphaProbe: {
    put(name: string, base64: string, width: number, height: number): void;
    show(timeUs: number, entries: readonly ProbeEntry[]): Promise<string | null>;
  };
}

type Asset = { id: string; mediaType: string; bytes: Uint8Array };

describe('the pinned FFmpeg for the measurement of D99.11', () => {
  it('is given wherever the run is pinned, and its absence is stated elsewhere', () => {
    if (pinned) expect(available).toBe(true);
    if (!available) {
      console.info(
        'The measurement of D99.11 is skipped: KADRION_FFMPEG and KADRION_FFPROBE are not set.',
      );
    }
  });
});

describe.skipIf(!available)('what a video node with alpha rests on (D99.11)', () => {
  const ffmpeg = ffmpegPath ?? '';
  const ffprobe = ffprobePath ?? '';
  let chromium: LaunchedChromium;
  let picture: Uint8Array;
  let alpha: Uint8Array;
  let hidden: Uint8Array;
  /** The frames of the picture and of the picture with a hidden colour, as the Producer decodes them. */
  let pictureRgb: Uint8Array[];
  let hiddenRgb: Uint8Array[];
  /** The luma of the alpha fixture, by the decode D99 takes, and the matte before its encode. */
  let alphaLuma: Uint8Array[];
  let matte: Uint8Array[];
  let assets: Asset[];

  beforeAll(async () => {
    chromium = await launchChromium();
    picture = await makeVideoFixture(ffmpeg);
    alpha = await makeAlphaFixture(ffmpeg);
    hidden = await makeHiddenColourFixture(ffmpeg);
    pictureRgb = await decodedFixtureFrames(ffmpeg, picture);
    hiddenRgb = await decodedFixtureFrames(ffmpeg, hidden);
    alphaLuma = await decodedLuma(ffmpeg, alpha, 'mp4', SIZE);
    matte = await sourceMatte(ffmpeg, ALPHA_FIXTURE_SOURCE, SIZE);
    assets = [
      ...generateReferenceAssets(),
      { id: VIDEO_FIXTURE.id, mediaType: VIDEO_FIXTURE.mediaType, bytes: picture },
    ];
  }, 300_000);

  afterAll(async () => {
    await chromium.browser.close();
  });

  const environment = (): { pinned: boolean; chromium: string } => ({
    pinned: pinnedRun(chromium).pinned,
    chromium: chromium.reportedVersion,
  });

  const frameOf = (frames: readonly Uint8Array[], index: number): Uint8Array => {
    const frame = frames[index];
    if (frame === undefined) throw new Error(`No frame ${String(index)}.`);
    return frame;
  };

  /** A conformance host with the probe installed in its host page. */
  const openProbe = async (text: string, given: readonly Asset[]): Promise<ConformanceHost> => {
    const host = await openConformanceHost(chromium, text, given);
    await host.page.evaluate(PROBE_SCRIPT);
    return host;
  };

  const put = (
    host: ConformanceHost,
    name: string,
    bytes: Uint8Array,
    size: { readonly width: number; readonly height: number } = { width: 0, height: 0 },
  ): Promise<void> =>
    host.page.evaluate(
      ([kept, base64, width, height]) => {
        (window as unknown as HostWindow).alphaProbe.put(kept, base64, width, height);
      },
      [name, Buffer.from(bytes).toString('base64'), size.width, size.height] as const,
    );

  /** Loads another document into an open host and seeks to the probe's time. */
  const load = async (host: ConformanceHost, text: string): Promise<void> => {
    await host.page.evaluate(
      async ([documentText, sent, timeUs]) => {
        const { conformance } = window as unknown as HostWindow;
        await conformance.load(documentText, sent, false);
        await conformance.seek(timeUs);
      },
      [
        text,
        assets.map(({ id, mediaType, bytes }) => ({
          id,
          mediaType,
          base64: Buffer.from(bytes).toString('base64'),
        })),
        TIME_US,
      ] as const,
    );
  };

  /** Gives the video nodes the probe's frames, waits for the page to present, and captures it. */
  const shown = async (host: ConformanceHost, entries: readonly ProbeEntry[]): Promise<Pixels> => {
    const failure = await host.page.evaluate(
      ([timeUs, given]) => (window as unknown as HostWindow).alphaProbe.show(timeUs, given),
      [TIME_US, entries] as const,
    );
    if (failure !== null) throw new Error(`The page refused the probe's frames: ${failure}`);
    await awaitPresented(host.page, 5_000);
    return decodePng(await captureFrame(host.page, host.width, host.height));
  };

  const tagOf = (host: ConformanceHost, nodeId: string): Promise<string | undefined> =>
    host.renderFrame.evaluate(
      (id) => document.querySelector(`[data-kadrion-node="${id}"]`)?.localName,
      nodeId,
    );

  // --- the luma ------------------------------------------------------------

  /** A document that plays one video for its three seconds at 25 fps: film frame i is source frame i. */
  const sourceText = (contentHash: string): string => {
    const draft = structuredClone(videoComposition) as Draft;
    const asset = draft.assets.find((candidate) => candidate.id === VIDEO_FIXTURE.id);
    if (asset === undefined) throw new Error('No video asset.');
    asset.contentHash = contentHash;
    draft.fps = 25;
    draft.durationUs = VIDEO_FIXTURE.sourceDurationUs;
    const scene = draft.scenes[0] as Draft['scenes'][number] & { durationUs: number };
    scene.durationUs = VIDEO_FIXTURE.sourceDurationUs;
    scene.nodes = scene.nodes
      .filter((node) => node.id === 'node-background' || node.id === TOP)
      .map((node) => ({ ...node, durationUs: VIDEO_FIXTURE.sourceDurationUs }));
    return JSON.stringify(draft);
  };

  interface PlayerLuma {
    readonly refused?: string;
    readonly fullRange?: boolean;
    readonly frames?: number;
    readonly restarts?: number;
    /** By the name of the kept reference: the differing bytes of each frame, by each path. */
    readonly differing?: Record<string, { sought: number[]; stream: number[] }>;
  }

  /**
   * In the host page, with the Player's own modules: reads a kept video, and
   * compares the Y plane of every frame, as the sought path keeps it in the run
   * cache (D82.4) and as a stream gives it to its conversion (D87.1), with each
   * kept reference of `width × height` bytes a frame.
   */
  const playerLuma = (
    host: ConformanceHost,
    video: string,
    contentHash: string,
    references: readonly string[],
  ): Promise<PlayerLuma> =>
    host.page.evaluate<PlayerLuma>(`(async () => {
      const args = ${JSON.stringify({ video, contentHash, references, text: sourceText(contentHash) })};
      const player = await import('/pkg/player/video.js');
      const { VideoStream } = await import('/pkg/player/stream.js');
      const schema = await import('/pkg/schema/index.js');
      const { bytes } = window.alphaProbe.kept.get(args.video);
      let video;
      try {
        const verified = await player.verifyVideo(
          { id: 'asset-video', type: 'video', contentHash: args.contentHash },
          () => ({ bytes, mediaType: 'video/mp4' }),
          Blob,
        );
        video = await player.readVideo(verified);
      } catch (error) {
        return { refused: String(error.code ?? error) };
      }
      const { track } = video;
      const fullRange = track.colour.fullRange;
      if (args.references.length === 0) return { fullRange };
      const validated = schema.validateComposition(JSON.parse(args.text));
      if (!validated.ok) return { refused: 'invalid document' };
      const composition = validated.composition;
      const placed = schema.placedVideos(composition).find(({ node }) => node.id === 'node-video-full');
      const { timestamps, timeBase } = track;
      const indexAt = (frame) => {
        const sceneTimeUs = schema.videoSceneTimeUs(placed, schema.frameToTimeUs(frame, composition.fps));
        return schema.sourceFrameIndex(timestamps, timeBase, schema.sourceTimeUs(placed.node, sceneTimeUs));
      };
      const frames = schema.frameCount(composition.durationUs, composition.fps);
      const size = track.width * track.height;
      const kept = args.references.map((name) => [name, window.alphaProbe.kept.get(name).bytes]);
      const differing = Object.fromEntries(args.references.map((name) => [name, { sought: [], stream: [] }]));
      const compare = (planes, index, path) => {
        const { offset, stride } = planes.layout[0];
        for (const [name, reference] of kept) {
          let count = reference.length === frames * size ? 0 : -1;
          for (let row = 0; count >= 0 && row < track.height; row += 1) {
            const from = offset + row * stride;
            const to = index * size + row * track.width;
            for (let x = 0; x < track.width; x += 1) {
              if (planes.data[from + x] !== reference[to + x]) count += 1;
            }
          }
          differing[name][path].push(count);
        }
      };
      const cache = new player.RunCache();
      const sought = player.createVideoFrameSource(window, new Map([[video.contentHash, video]]), cache);
      for (let frame = 0; frame < frames; frame += 1) {
        const index = indexAt(frame);
        await sought.framesAt(composition, schema.frameToTimeUs(frame, composition.fps));
        const planes = cache.get(video.contentHash, index);
        if (planes === undefined) return { refused: 'no planes of frame ' + String(index) };
        compare(planes, index, 'sought');
      }
      const stream = new VideoStream({
        codecs: player.codecsOf(window),
        video,
        upcoming: (index) =>
          [1, 2, 3, 4, 5, 6].map((ahead) => index + ahead).filter((at) => at < track.samples.length),
        convert: async (planes, index) => {
          compare(planes, index, 'stream');
          return index;
        },
        release: () => undefined,
      });
      for (let frame = 0; frame < frames; frame += 1) await stream.frame(indexAt(frame));
      stream.close();
      return { fullRange, frames, restarts: stream.restarts, differing };
    })()`);

  const concatenated = (frames: readonly Uint8Array[]): Uint8Array =>
    new Uint8Array(Buffer.concat(frames.map((frame) => Buffer.from(frame))));

  it('reads from the pinned FFmpeg the luma plane WebCodecs gives the Player, byte for byte (D99.5, D99.9)', async () => {
    const quarter = ROTATED_VIDEO_FIXTURES.find(({ name }) => name === 'rotated-90');
    const mirrored = ROTATED_VIDEO_FIXTURES.find(({ name }) => name === 'rotated-180-mirrored');
    if (quarter === undefined || mirrored === undefined) throw new Error('No turned fixture.');
    const files: { name: string; bytes: Uint8Array; extension: string; fullRange: boolean }[] = [
      { name: 'the alpha fixture, MP4', bytes: alpha, extension: 'mp4', fullRange: true },
    ];
    for (const [name, extension, options] of REMUXES) {
      files.push({
        name: `the alpha fixture, ${name}`,
        bytes: await remuxed(ffmpeg, alpha, extension, options),
        extension,
        fullRange: true,
      });
    }
    for (const fixture of [quarter, mirrored]) {
      files.push({
        name: `the alpha fixture, ${fixture.name}`,
        bytes: await turned(ffmpeg, alpha, fixture.display),
        extension: 'mp4',
        fullRange: true,
      });
    }
    files.push(
      {
        // The matte as FFmpeg encodes grey when full range is not asked for: squeezed into 16 to 235.
        name: 'the matte encoded in limited range',
        bytes: await encodedMatte(ffmpeg, ALPHA_FIXTURE_SOURCE, withOption('-color_range', 'tv')),
        extension: 'mp4',
        fullRange: false,
      },
      {
        name: 'the picture fixture (limited range, no colour description)',
        bytes: picture,
        extension: 'mp4',
        fullRange: false,
      },
    );
    const host = await openProbe(sourceText(VIDEO_FIXTURE.contentHash), assets);
    const rows: {
      name: string;
      contentHash: string;
      ffprobeColourRange: string;
      playerFullRange: boolean | undefined;
      frames: number | undefined;
      decodes: { name: string; args: string[]; sought: number; stream: number }[];
    }[] = [];
    try {
      for (const [at, file] of files.entries()) {
        const references: string[] = [];
        for (const [candidate, decode] of LUMA_DECODES.entries()) {
          const name = `luma-${String(at)}-${String(candidate)}`;
          const luma = await decodedLuma(ffmpeg, file.bytes, file.extension, SIZE, decode);
          await put(host, name, concatenated(luma));
          references.push(name);
        }
        await put(host, `video-${String(at)}`, file.bytes);
        const contentHash = sha256(file.bytes);
        const read = await playerLuma(host, `video-${String(at)}`, contentHash, references);
        expect(read.refused, file.name).toBeUndefined();
        // One decoder for the whole read of a stream: 75 frames, three IDR samples.
        expect(read.restarts, file.name).toBe(1);
        const total = (counts: readonly number[] | undefined): number =>
          counts === undefined || counts.includes(-1)
            ? -1
            : counts.reduce((sum, count) => sum + count, 0);
        rows.push({
          name: file.name,
          contentHash,
          ffprobeColourRange: await colourRange(ffprobe, file.bytes, file.extension),
          playerFullRange: read.fullRange,
          frames: read.frames,
          decodes: LUMA_DECODES.map((decode, candidate) => ({
            name: decode.name,
            args: alphaDecodeArgs('<input>', decode),
            sought: total(read.differing?.[references[candidate] ?? '']?.sought),
            stream: total(read.differing?.[references[candidate] ?? '']?.stream),
          })),
        });
      }
    } finally {
      await closeConformanceHost(host);
    }
    // A decode that starts by a seek to the IDR picture at 1 s gives the frames from it on.
    const sought = await soughtLuma(ffmpeg, alpha, 'mp4', SIZE, '1.000000');
    const fromSecond = alphaLuma.slice(25);
    const soughtDiffering =
      sought.length === fromSecond.length
        ? sought.reduce(
            (sum, frame, at) => sum + (Buffer.from(frame).equals(frameOf(fromSecond, at)) ? 0 : 1),
            0,
          )
        : -1;
    writeReport(join('alpha-probe', 'luma.json'), {
      environment: environment(),
      alphaDecodeArgs: alphaDecodeArgs('<input>'),
      alphaSeekArgs: alphaSeekArgs('<input>', '<start>'),
      seek: { start: '1.000000', frames: sought.length, differingFrames: soughtDiffering },
      rows,
    });
    expect(sought).toHaveLength(ALPHA_FIXTURE.frames - 25);
    expect(soughtDiffering).toBe(0);
    for (const [at, row] of rows.entries()) {
      const file = files[at];
      if (file === undefined) throw new Error('A row without its file.');
      expect(row.frames, row.name).toBe(ALPHA_FIXTURE.frames);
      // The flag of D79.3 as both hosts read it: ffprobe's range and the Player's agree.
      expect(row.playerFullRange, row.name).toBe(file.fullRange);
      expect(row.ffprobeColourRange === 'pc', row.name).toBe(file.fullRange);
      // The stop condition of D99.11: the decode D99 takes, zero differing bytes by both paths.
      const taken = row.decodes.find(({ name }) => name === ALPHA_DECODE.name);
      expect(taken, row.name).toMatchObject({ sought: 0, stream: 0 });
      // In a full-range file every candidate returns the decoded plane.
      if (file.fullRange) {
        for (const decode of row.decodes) {
          expect(decode, `${row.name}, ${decode.name}`).toMatchObject({ sought: 0, stream: 0 });
        }
      }
    }
    // Why D99 does not take `-pix_fmt gray`: in a limited-range file it stretches the plane.
    const stretched = rows
      .filter((_, at) => files[at]?.fullRange === false)
      .map((row) => row.decodes.find(({ name }) => name === '-pix_fmt gray')?.stream ?? 0);
    expect(stretched.every((count) => count > 0)).toBe(true);
  }, 600_000);

  it('reads the flag of full range as ffprobe does, whatever writes it (D79.3, D99.2)', async () => {
    const files: { name: string; bytes: Uint8Array; extension: string }[] = [
      { name: 'the alpha fixture', bytes: alpha, extension: 'mp4' },
      {
        name: 'the alpha fixture, its flag cleared in the bitstream',
        bytes: await remuxed(ffmpeg, alpha, 'mp4', [
          '-bsf:v',
          'h264_metadata=video_full_range_flag=0',
        ]),
        extension: 'mp4',
      },
      { name: 'the picture fixture', bytes: picture, extension: 'mp4' },
      {
        name: 'the picture fixture, the flag set in the bitstream',
        bytes: await remuxed(ffmpeg, picture, 'mp4', [
          '-bsf:v',
          'h264_metadata=video_full_range_flag=1',
        ]),
        extension: 'mp4',
      },
      {
        name: 'the picture fixture, the flag set, in Matroska',
        bytes: await remuxed(
          ffmpeg,
          await remuxed(ffmpeg, picture, 'mp4', [
            '-bsf:v',
            'h264_metadata=video_full_range_flag=1',
          ]),
          'mkv',
          [],
        ),
        extension: 'mkv',
      },
      {
        // Copied from the fixture, so Matroska states full range, and the bitstream no longer does.
        name: 'the alpha fixture in Matroska, its flag cleared in the bitstream alone',
        bytes: await remuxed(ffmpeg, alpha, 'mkv', [
          '-bsf:v',
          'h264_metadata=video_full_range_flag=0',
        ]),
        extension: 'mkv',
      },
    ];
    const host = await openProbe(sourceText(VIDEO_FIXTURE.contentHash), assets);
    const rows: {
      name: string;
      ffprobeColourRange: string;
      ffprobeFrameColourRange: string;
      player: PlayerLuma;
    }[] = [];
    try {
      for (const [at, file] of files.entries()) {
        await put(host, `flag-${String(at)}`, file.bytes);
        rows.push({
          name: file.name,
          ffprobeColourRange: await colourRange(ffprobe, file.bytes, file.extension),
          ffprobeFrameColourRange: await frameColourRange(ffprobe, file.bytes, file.extension),
          player: await playerLuma(host, `flag-${String(at)}`, sha256(file.bytes), []),
        });
      }
    } finally {
      await closeConformanceHost(host);
    }
    writeReport(join('alpha-probe', 'range.json'), { environment: environment(), rows });
    for (const row of rows) {
      // A file the Player shows has the range ffprobe states; one it refuses has none to compare.
      if (row.player.refused !== undefined) continue;
      expect(row.player.fullRange, row.name).toBe(row.ffprobeColourRange === 'pc');
    }
    expect(rows.map(({ player }) => player.refused ?? player.fullRange)).toEqual([
      true,
      false,
      false,
      true,
      true,
      // A container and a bitstream that state other ranges: the Player refuses the file (D79.3).
      'video-unsupported',
    ]);
    // What ffprobe reads from a decoded frame is the bitstream's flag, in that file too, where
    // the stream's entry is the container's: the range the Producer must ask for (D99.3).
    expect(rows.map((row) => row.ffprobeFrameColourRange)).toEqual([
      'pc',
      'tv',
      'unknown',
      'pc',
      'pc',
      'tv',
    ]);
    expect(rows.at(-1)?.ffprobeColourRange).toBe('pc');
  }, 300_000);

  it('records what the recipe of the alpha fixture does to a flat 0, a flat 255, and a ramp (D99.2)', async () => {
    /** The loss inside rows `from` to `to` of every frame. */
    const band = (
      before: readonly Uint8Array[],
      after: readonly Uint8Array[],
      from: number,
      to: number,
    ): ReturnType<typeof lumaLoss> => {
      const cut = (frame: Uint8Array): Uint8Array =>
        frame.subarray(from * SIZE.width, to * SIZE.width);
      return lumaLoss(before.map(cut), after.map(cut));
    };
    const flat = async (colour: string): Promise<ReturnType<typeof lumaLoss>> => {
      const source = `color=c=${colour}:size=320x180:rate=25:duration=1,format=gray`;
      const encoded = await encodedMatte(ffmpeg, source);
      expect(await colourRange(ffprobe, encoded, 'mp4')).toBe('pc');
      return lumaLoss(
        await sourceMatte(ffmpeg, source, SIZE),
        await decodedLuma(ffmpeg, encoded, 'mp4', SIZE),
      );
    };
    const qualities: { crf: string; bytes: number; loss: ReturnType<typeof lumaLoss> }[] = [];
    for (const crf of ['20', '12', '4']) {
      const encoded =
        crf === '20'
          ? alpha
          : await encodedMatte(ffmpeg, ALPHA_FIXTURE_SOURCE, withOption('-crf', crf));
      qualities.push({
        crf,
        bytes: encoded.length,
        loss: lumaLoss(matte, await decodedLuma(ffmpeg, encoded, 'mp4', SIZE)),
      });
    }
    const report = {
      environment: environment(),
      fixture: {
        whole: lumaLoss(matte, alphaLuma),
        // Rows 0 to 143: a soft disc on 0; 144 to 159: the ramp; 160 to 179: a flat 0 beside a flat 255.
        disc: band(matte, alphaLuma, 0, 144),
        ramp: band(matte, alphaLuma, 144, 160),
        halves: band(matte, alphaLuma, 160, 180),
      },
      // By the distance from the disc's edge, 1 to 5 pixels and more, in four frames.
      zeroByDistanceFromTheDisc: zeroByDistance(
        [0, 20, 40, 74].map((index) => frameOf(matte, index)),
        [0, 20, 40, 74].map((index) => frameOf(alphaLuma, index)),
        { width: SIZE.width, rows: 144 },
        5,
      ),
      flatFrames: { zero: await flat('black'), full: await flat('white') },
      qualities,
    };
    writeReport(join('alpha-probe', 'recipe.json'), report);
    // A frame that is 0 everywhere, or 255 everywhere, comes back as it was.
    expect(report.flatFrames.zero).toMatchObject({ differingBytes: 0, zero: { highest: 0 } });
    expect(report.flatFrames.full).toMatchObject({ differingBytes: 0, full: { lowest: 255 } });
    expect(report.flatFrames.zero.zero.pixels).toBe(SIZE.width * SIZE.height * 25);
    expect(report.flatFrames.full.full.pixels).toBe(SIZE.width * SIZE.height * 25);
    // The encode keeps the range: the ramp still reaches both ends.
    expect(Math.min(...alphaLuma.map((frame) => Math.min(...frame)))).toBe(0);
    expect(Math.max(...alphaLuma.map((frame) => Math.max(...frame)))).toBe(255);
    // Lossy, as D99.2 says: recorded, and bounded here so that a change of the recipe shows.
    expect(report.fixture.whole.largestDifference).toBeLessThanOrEqual(32);
  }, 300_000);

  // --- the page --------------------------------------------------------------

  type BackgroundKind = 'white' | 'colour' | 'image' | 'video';

  interface Variant {
    readonly name: string;
    /** `pair`: frames of the picture with the fixture's alpha; `table`: every level of a colour at every alpha. */
    readonly frames: readonly string[];
    readonly box: { readonly width: number; readonly height: number; readonly fit: string };
    readonly at?: { readonly x: number; readonly y: number };
    readonly edit?: Readonly<Record<string, unknown>>;
    /** At the clip's own size: a stop condition of D99.11. */
    readonly ownSize: boolean;
  }

  /** The probe's document: one clip over a background of a kind, or over a colour. */
  const probeText = (variant: Variant, background: BackgroundKind, colour = BACKGROUND): string => {
    const draft = structuredClone(videoComposition) as Draft;
    const scene = draft.scenes[0];
    if (scene === undefined) throw new Error('No scene.');
    const node = (id: string): Draft['scenes'][number]['nodes'][number] => {
      const found = scene.nodes.find((candidate) => candidate.id === id);
      if (found === undefined) throw new Error(`No node ${id}.`);
      return found;
    };
    const nodes = [];
    if (background !== 'white') nodes.push({ ...node('node-background'), color: colour });
    if (background === 'image') {
      nodes.push({
        ...node('node-image-contain'),
        position: { x: 0, y: 0 },
        width: 400,
        height: 300,
        fit: 'cover',
      });
    }
    if (background === 'video') {
      // Another clip under the probe's, at its own size: an image when sought, a canvas when playing.
      nodes.push({
        ...node('node-video-cover'),
        id: UNDER,
        position: { x: 0, y: 0 },
        ...SIZE,
        fit: 'fill',
        sourceStartUs: 0,
      });
    }
    nodes.push({ ...node(TOP), position: variant.at ?? AT, ...variant.box, ...variant.edit });
    scene.nodes = nodes;
    return JSON.stringify(draft);
  };

  /** The frames of both paths for one document: an image, and a canvas for each option. */
  const bothPaths = async (
    host: ConformanceHost,
    frame: string,
    under: boolean,
  ): Promise<{ image: Pixels; canvas: Record<string, Pixels> }> => {
    const image = await shown(host, [
      ...(under ? [{ nodeId: UNDER, png: 'under.png' }] : []),
      { nodeId: TOP, png: `${frame}.png` },
    ]);
    expect(await tagOf(host, TOP)).toBe('img');
    const canvas: Record<string, Pixels> = {};
    for (const premultiplyAlpha of PREMULTIPLY_OPTIONS) {
      canvas[premultiplyAlpha] = await shown(host, [
        // An opaque clip under it plays as it does today (D87.2): alpha 255, not premultiplied.
        ...(under ? [{ nodeId: UNDER, rgba: 'under', premultiplyAlpha: 'none' }] : []),
        { nodeId: TOP, rgba: frame, premultiplyAlpha },
      ]);
      expect(await tagOf(host, TOP)).toBe('canvas');
    }
    return { image, canvas };
  };

  /** Keeps RGBA in the host page under `name`, and its PNG of colour type 6 under `name.png`. */
  const keepRgba = async (
    host: ConformanceHost,
    name: string,
    rgba: Uint8Array,
    size: { readonly width: number; readonly height: number },
  ): Promise<void> => {
    await put(host, name, rgba, size);
    await put(host, `${name}.png`, encodePng(size.width, size.height, 4, rgba));
  };

  /** 256 by 256: red is the row, green its complement, blue a third pattern, alpha the column. */
  const table = (): Uint8Array => {
    const rgba = new Uint8Array(256 * 256 * 4);
    for (let y = 0; y < 256; y += 1) {
      for (let x = 0; x < 256; x += 1) {
        rgba.set([y, 255 - y, (y * 7 + 3) & 255, x], (y * 256 + x) * 4);
      }
    }
    return rgba;
  };

  /**
   * Source-over in exact arithmetic, rounded to the nearest level, against the
   * capture inside the clip's box: the largest difference of a channel. It
   * shows that the image is drawn with its alpha, not how Chromium rounds.
   */
  const againstExact = (
    capture: Pixels,
    rgba: Uint8Array,
    size: { readonly width: number; readonly height: number },
    under: readonly [number, number, number],
  ): number => {
    let largest = 0;
    for (let y = 0; y < size.height; y += 1) {
      for (let x = 0; x < size.width; x += 1) {
        const from = (y * size.width + x) * 4;
        const to = ((y + AT.y) * capture.width + x + AT.x) * 4;
        const a = rgba[from + 3] as number;
        for (let channel = 0; channel < 3; channel += 1) {
          const exact = Math.round(
            ((rgba[from + channel] as number) * a + (under[channel] as number) * (255 - a)) / 255,
          );
          largest = Math.max(largest, Math.abs(exact - (capture.data[to + channel] as number)));
        }
      }
    }
    return largest;
  };

  const PAIR_FRAMES = [12, 40];
  const pairName = (index: number): string => `pair-${String(index)}`;

  it('shows a bitmap with alpha on a canvas as an image of the same RGBA: gated at its own size, measured scaled (D99.9)', async () => {
    const own = { ...SIZE, fit: 'fill' };
    const pair = PAIR_FRAMES.map(pairName);
    const variants: Variant[] = [
      { name: 'own size', frames: pair, box: own, ownSize: true },
      {
        name: 'own size, every level of a colour at every alpha',
        frames: ['table'],
        box: { width: 256, height: 256, fit: 'fill' },
        ownSize: true,
      },
      {
        name: 'own size, opacity 0.5',
        frames: pair,
        box: own,
        edit: { opacity: 0.5 },
        ownSize: true,
      },
      {
        name: 'own size, blend mode multiply',
        frames: pair,
        box: own,
        edit: { blendMode: 'multiply' },
        ownSize: true,
      },
      {
        name: 'own size, a shadow',
        frames: pair,
        box: own,
        edit: {
          effects: [
            {
              id: 'probe-shadow',
              kind: 'drop-shadow',
              color: '#000000',
              opacity: 0.6,
              offset: { x: 10, y: 12 },
              blur: 12,
              animations: [],
            },
          ],
        },
        ownSize: true,
      },
      {
        name: 'half its size',
        frames: pair,
        box: { width: 160, height: 90, fit: 'fill' },
        ownSize: false,
      },
      {
        name: 'twice its size',
        frames: pair,
        box: { width: 640, height: 360, fit: 'fill' },
        at: { x: 0, y: 0 },
        ownSize: false,
      },
      {
        name: 'cover in 160 by 160 (scaled by 8/9, cropped)',
        frames: pair,
        box: { width: 160, height: 160, fit: 'cover' },
        ownSize: false,
      },
    ];
    const backgrounds: BackgroundKind[] = ['white', 'colour', 'image', 'video'];
    const rows: {
      variant: string;
      ownSize: boolean;
      background: string;
      frame: string;
      canvas: Record<string, { differingPixels: number; maxChannelDifference: number }>;
      /** The image against exact source-over, where the document allows the comparison. */
      imageAgainstExact?: number;
    }[] = [];
    /** A canvas that drops the alpha, against the image that has it: the comparison must see it. */
    const control = { differingPixels: 0, maxChannelDifference: 0 };
    const host = await openProbe(probeText(variants[0] as Variant, 'colour'), assets);
    try {
      const kept = new Map<string, { rgba: Uint8Array; width: number; height: number }>();
      for (const index of PAIR_FRAMES) {
        kept.set(pairName(index), {
          rgba: mergeRgba(frameOf(pictureRgb, index), frameOf(alphaLuma, index)),
          ...SIZE,
        });
      }
      kept.set('table', { rgba: table(), width: 256, height: 256 });
      for (const [name, { rgba, width, height }] of kept) {
        await keepRgba(host, name, rgba, { width, height });
      }
      // The clip under the probe's: an opaque frame of the picture, as each path gives it today.
      const under = frameOf(pictureRgb, 30);
      await put(host, 'under.png', encodePng(SIZE.width, SIZE.height, 3, under));
      await put(host, 'under', mergeRgba(under, new Uint8Array(under.length / 3).fill(255)), SIZE);
      {
        const first = PAIR_FRAMES[0] ?? 0;
        const rgb = frameOf(pictureRgb, first);
        await put(host, 'opaque', mergeRgba(rgb, new Uint8Array(rgb.length / 3).fill(255)), SIZE);
        const image = await shown(host, [{ nodeId: TOP, png: `${pairName(first)}.png` }]);
        const dropped = await shown(host, [
          { nodeId: TOP, rgba: 'opaque', premultiplyAlpha: 'none' },
        ]);
        const { differingPixels, maxChannelDifference } = difference(dropped, image);
        Object.assign(control, { differingPixels, maxChannelDifference });
      }
      for (const variant of variants) {
        for (const background of backgrounds) {
          await load(host, probeText(variant, background));
          for (const frame of variant.frames) {
            const { image, canvas } = await bothPaths(host, frame, background === 'video');
            const plain =
              variant.edit === undefined &&
              variant.ownSize &&
              (background === 'white' || background === 'colour');
            const source = kept.get(frame);
            if (source === undefined) throw new Error(`Nothing kept as ${frame}.`);
            rows.push({
              variant: variant.name,
              ownSize: variant.ownSize,
              background,
              frame,
              canvas: Object.fromEntries(
                PREMULTIPLY_OPTIONS.map((option) => {
                  const { differingPixels, maxChannelDifference } = difference(
                    canvas[option] as Pixels,
                    image,
                  );
                  return [option, { differingPixels, maxChannelDifference }];
                }),
              ),
              ...(plain
                ? {
                    imageAgainstExact: againstExact(
                      image,
                      source.rgba,
                      source,
                      background === 'white' ? [255, 255, 255] : [0x20, 0x30, 0x40],
                    ),
                  }
                : {}),
            });
          }
        }
      }
    } finally {
      await closeConformanceHost(host);
    }
    const file = writeReport(join('alpha-probe', 'canvas.json'), {
      environment: environment(),
      control,
      rows,
    });
    console.info(`A canvas with alpha against an image of the same RGBA: ${file}`);
    expect(rows).toHaveLength(
      variants.reduce((sum, { frames }) => sum + frames.length, 0) * backgrounds.length,
    );
    // The gate can fail: without the alpha the canvas is another picture.
    expect(control.differingPixels).toBeGreaterThan(10_000);
    expect(control.maxChannelDifference).toBeGreaterThan(100);
    for (const row of rows) {
      const where = `${row.variant}, over ${row.background}, ${row.frame}`;
      // The image shows the frame with its alpha: source-over, within the rounding of two steps.
      if (row.imageAgainstExact !== undefined) {
        expect(row.imageAgainstExact, where).toBeLessThanOrEqual(2);
      }
      if (!row.ownSize) continue;
      // The stop condition of D99.11: at its own size, zero, for every option of the bitmap.
      for (const option of PREMULTIPLY_OPTIONS) {
        expect(row.canvas[option], `${where}, ${option}`).toEqual({
          differingPixels: 0,
          maxChannelDifference: 0,
        });
      }
    }
  }, 900_000);

  it('lets no colour from under an alpha of 0 into the frame, at any scale (D99.9)', async () => {
    const INDEX = 20;
    const variants: Variant[] = [
      { name: 'own size', frames: [], box: { ...SIZE, fit: 'fill' }, ownSize: true },
      {
        name: 'half its size',
        frames: [],
        box: { width: 160, height: 90, fit: 'fill' },
        ownSize: false,
      },
      {
        name: 'three quarters of its size',
        frames: [],
        box: { width: 240, height: 135, fit: 'fill' },
        ownSize: false,
      },
      {
        name: 'twice its size',
        frames: [],
        box: { width: 640, height: 360, fit: 'fill' },
        at: { x: 0, y: 0 },
        ownSize: false,
      },
      {
        name: 'cover in 160 by 160 (scaled by 8/9, cropped)',
        frames: [],
        box: { width: 160, height: 160, fit: 'cover' },
        ownSize: false,
      },
    ];
    // Exact: the matte before its encode, magenta under every 0 and green elsewhere.
    const source = frameOf(matte, INDEX);
    const exact = new Uint8Array(source.length * 4);
    source.forEach((level, at) => {
      exact.set(level === 0 ? [255, 0, 255, 0] : [0, 255, 0, level], at * 4);
    });
    // Decoded: the two fixtures as both hosts decode them, merged.
    const decoded = mergeRgba(frameOf(hiddenRgb, INDEX), frameOf(alphaLuma, INDEX));
    /** The most red or blue in a capture, and how many pixels have any: the hidden colour is both. */
    const magenta = (capture: Pixels): { most: number; pixels: number } => {
      let most = 0;
      let pixels = 0;
      for (let at = 0; at < capture.data.length; at += 4) {
        const level = Math.max(capture.data[at] as number, capture.data[at + 2] as number);
        if (level > 0) pixels += 1;
        most = Math.max(most, level);
      }
      return { most, pixels };
    };
    const rows: {
      frame: string;
      variant: string;
      background: string;
      image: { most: number; pixels: number };
      canvas: Record<string, { most: number; pixels: number }>;
    }[] = [];
    /** The same frame with the hidden colour under an alpha of 8, not 0: the measure must see it. */
    const CONTROL_ALPHA = 8;
    const leaking = exact.slice();
    for (let at = 3; at < leaking.length; at += 4) {
      if (leaking[at] === 0) leaking[at] = CONTROL_ALPHA;
    }
    const control: { image: number; canvas: Record<string, number> } = { image: 0, canvas: {} };
    const host = await openProbe(probeText(variants[0] as Variant, 'colour'), assets);
    try {
      await keepRgba(host, 'hidden-exact', exact, SIZE);
      await keepRgba(host, 'hidden-decoded', decoded, SIZE);
      await keepRgba(host, 'hidden-control', leaking, SIZE);
      {
        await load(host, probeText(variants[0] as Variant, 'colour', '#000000'));
        const { image, canvas } = await bothPaths(host, 'hidden-control', false);
        Object.assign(control, {
          image: magenta(image).most,
          canvas: Object.fromEntries(
            PREMULTIPLY_OPTIONS.map((option) => [option, magenta(canvas[option] as Pixels).most]),
          ),
        });
      }
      for (const variant of variants) {
        // Over black and over the shown green: neither has red or blue of its own.
        for (const colour of ['#000000', HIDDEN_COLOUR_FIXTURE.shown]) {
          await load(host, probeText(variant, 'colour', colour));
          for (const frame of ['hidden-exact', 'hidden-decoded']) {
            const { image, canvas } = await bothPaths(host, frame, false);
            rows.push({
              frame,
              variant: variant.name,
              background: colour,
              image: magenta(image),
              canvas: Object.fromEntries(
                PREMULTIPLY_OPTIONS.map((option) => [option, magenta(canvas[option] as Pixels)]),
              ),
            });
          }
        }
      }
    } finally {
      await closeConformanceHost(host);
    }
    // What the decode itself leaves of red and blue in the shown green, before any page: not bleed.
    let decodedGreen = 0;
    for (let at = 0; at < decoded.length; at += 4) {
      if ((decoded[at + 3] as number) > 0) {
        decodedGreen = Math.max(decodedGreen, decoded[at] as number, decoded[at + 2] as number);
      }
    }
    writeReport(join('alpha-probe', 'bleed.json'), {
      environment: environment(),
      hidden: HIDDEN_COLOUR_FIXTURE.hidden,
      shown: HIDDEN_COLOUR_FIXTURE.shown,
      mostRedOrBlueOfAShownPixelAsDecoded: decodedGreen,
      control: { alpha: CONTROL_ALPHA, ...control },
      rows,
    });
    expect(rows).toHaveLength(variants.length * 2 * 2);
    // The gate can fail: magenta under an alpha of 8 is seen, at its 8 levels over black.
    expect(control.image).toBe(CONTROL_ALPHA);
    for (const option of PREMULTIPLY_OPTIONS) expect(control.canvas[option]).toBe(CONTROL_ALPHA);
    for (const row of rows) {
      const where = `${row.frame}, ${row.variant}, over ${row.background}`;
      // The stop condition of D99.11. Exact pixels: no level of the hidden colour at all.
      // Decoded pixels: no more than the decode itself left in the shown colour.
      const threshold = row.frame === 'hidden-exact' ? 0 : decodedGreen;
      expect(row.image.most, `${where}, image`).toBeLessThanOrEqual(threshold);
      for (const option of PREMULTIPLY_OPTIONS) {
        expect(row.canvas[option]?.most, `${where}, ${option}`).toBeLessThanOrEqual(threshold);
      }
    }
  }, 600_000);

  // --- the cost --------------------------------------------------------------

  const COST = { width: 1080, height: 1920, frames: 75 } as const;
  const COST_PIXELS = COST.width * COST.height;

  /**
   * A pair of 1080 by 1920, three seconds at 25 fps with a key picture every
   * second, for the cost alone: `testsrc2`, and the matte of the alpha
   * fixture scaled up, by its recipe. Encoded with the assembly of this
   * machine, so the bytes are not pinned; nothing is compared with them.
   */
  const costPair = async (): Promise<{ picture: Uint8Array; alpha: Uint8Array }> => {
    const size = `${String(COST.width)}x${String(COST.height)}`;
    const picture = await encodedMatte(ffmpeg, '', (given) => [
      ...['-nostdin', '-v', 'error', '-y', '-f', 'lavfi'],
      ...['-i', `testsrc2=size=${size}:rate=25:duration=3`, '-map', '0:v:0'],
      ...['-c:v', 'libx264', '-preset', 'veryfast', '-crf', '20', '-g', '25', '-bf', '2'],
      ...['-pix_fmt', 'yuv420p', '-map_metadata', '-1', '-movflags', '+faststart', '-f', 'mp4'],
      given.at(-1) ?? '',
    ]);
    const alphaOfCost = await encodedMatte(
      ffmpeg,
      `${ALPHA_FIXTURE_SOURCE},scale=${String(COST.width)}:${String(COST.height)}:flags=bicubic`,
      (given) => withoutOption('-x264-params')(withoutOption('-cpuflags')(given)),
    );
    return { picture, alpha: alphaOfCost };
  };

  /** A film of 1080 by 1920 at 25 fps whose one clip fills the frame for its three seconds. */
  const costText = (contentHash: string): string => {
    const draft = JSON.parse(sourceText(contentHash)) as Draft;
    draft.width = COST.width;
    draft.height = COST.height;
    const scene = draft.scenes[0];
    if (scene === undefined) throw new Error('No scene.');
    scene.nodes = scene.nodes.map((node) =>
      node.id === TOP ? { ...node, width: COST.width, height: COST.height } : node,
    );
    return JSON.stringify(draft);
  };

  const averageMs = (times: number, work: () => unknown): number => {
    const started = process.hrtime.bigint();
    for (let at = 0; at < times; at += 1) work();
    return Number(process.hrtime.bigint() - started) / 1e6 / times;
  };

  it('records the cost of a second decode at 1080 × 1920 in the Producer (D99.5)', async () => {
    const pair = await costPair();
    expect(await colourRange(ffprobe, pair.alpha, 'mp4')).toBe('pc');
    const report = await withFile(pair.picture, 'mp4', (pictureFile) =>
      withFile(pair.alpha, 'mp4', async (alphaFile) => {
        const pictureArgs = pictureDecodeArgs(pictureFile);
        const lumaArgs = alphaDecodeArgs(alphaFile);
        // Once to warm the file cache, then each alone, then both at once as a node with alpha runs them.
        await timedDecode(ffmpeg, pictureArgs, COST_PIXELS * 3);
        const pictureAlone = await timedDecode(ffmpeg, pictureArgs, COST_PIXELS * 3);
        const alphaAlone = await timedDecode(ffmpeg, lumaArgs, COST_PIXELS);
        const started = process.hrtime.bigint();
        const [pictureBeside, alphaBeside] = await Promise.all([
          timedDecode(ffmpeg, pictureArgs, COST_PIXELS * 3),
          timedDecode(ffmpeg, lumaArgs, COST_PIXELS),
        ]);
        const together = Number(process.hrtime.bigint() - started) / 1e6;
        expect(pictureAlone.frames).toBe(COST.frames);
        expect(alphaAlone.frames).toBe(COST.frames);
        const rgb = pictureAlone.last;
        const rgba = mergeRgba(rgb, alphaAlone.last);
        const png2 = encodePng(COST.width, COST.height, 3, rgb);
        const png6 = encodePng(COST.width, COST.height, 4, rgba);
        const perFrame = ({
          milliseconds,
          frames,
        }: {
          milliseconds: number;
          frames: number;
        }): number => milliseconds / frames;
        return {
          decodeMsPerFrame: {
            pictureAlone: perFrame(pictureAlone),
            alphaAlone: perFrame(alphaAlone),
            bothAtOnce: together / COST.frames,
            pictureBesideAlpha: perFrame(pictureBeside),
            alphaBesidePicture: perFrame(alphaBeside),
          },
          peakRssKb: { picture: pictureAlone.peakRssKb, alpha: alphaAlone.peakRssKb },
          frameBytes: { rgb: COST_PIXELS * 3, luma: COST_PIXELS, rgba: COST_PIXELS * 4 },
          mergeMsPerFrame: averageMs(10, () => mergeRgba(rgb, alphaAlone.last)),
          png: {
            colourType2: {
              msPerFrame: averageMs(5, () => encodePng(COST.width, COST.height, 3, rgb)),
              bytes: png2.length,
            },
            colourType6: {
              msPerFrame: averageMs(5, () => encodePng(COST.width, COST.height, 4, rgba)),
              bytes: png6.length,
            },
          },
        };
      }),
    );
    // What a frame of this film costs the Producer today, the clip opaque: the measure of the rest.
    const contentHash = sha256(pair.picture);
    const given: Asset[] = [
      ...generateReferenceAssets(),
      { id: VIDEO_FIXTURE.id, mediaType: VIDEO_FIXTURE.mediaType, bytes: pair.picture },
    ];
    const render = async (frames: number): Promise<number> => {
      const started = process.hrtime.bigint();
      const rendered = await renderFrames({
        document: JSON.parse(costText(contentHash)) as unknown,
        resolveAsset: ({ id }) => given.find((asset) => asset.id === id) ?? null,
        timesUs: Array.from({ length: frames }, (_, frame) => frameToTimeUs(frame, 25)),
        chromium,
        ffmpeg: { ffmpegPath: ffmpeg, ffprobePath: ffprobe },
      });
      expect(rendered.frames).toHaveLength(frames);
      return Number(process.hrtime.bigint() - started) / 1e6;
    };
    // The frames between the fifth and the thirtieth: without the start of the page and the decoder.
    const five = await render(5);
    const thirty = await render(30);
    const file = writeReport(join('alpha-probe', 'cost-producer.json'), {
      environment: environment(),
      size: COST,
      ...report,
      renderFramesTodayMsPerFrame: (thirty - five) / 25,
    });
    console.info(`The cost of a second decode in the Producer: ${file}`);
    expect(report.decodeMsPerFrame.alphaAlone).toBeGreaterThan(0);
  }, 900_000);

  it('records the cost of a second stream at 1080 × 1920 in the Player (D99.6)', async () => {
    const pair = await costPair();
    const contentHash = sha256(pair.picture);
    const given: Asset[] = [
      ...generateReferenceAssets(),
      { id: VIDEO_FIXTURE.id, mediaType: VIDEO_FIXTURE.mediaType, bytes: pair.picture },
    ];
    const host = await openProbe(costText(contentHash), given);
    try {
      await put(host, 'cost-picture', pair.picture);
      await put(host, 'cost-alpha', pair.alpha);
      const facts = await host.page.evaluate<Record<string, unknown>>(
        costSetupScript({ picture: contentHash, alpha: sha256(pair.alpha) }),
      );
      expect(facts).toMatchObject({ ...COST, alphaFrames: COST.frames, alphaFullRange: true });
      const runs: { name: string; run: CostRun }[] = [
        { name: 'decoded only, the picture', run: { mode: 'decode', alpha: false } },
        { name: 'decoded only, the picture and the alpha', run: { mode: 'decode', alpha: true } },
        { name: "played opaque, the Player's pool", run: { mode: 'pool', alpha: false } },
        {
          name: "played opaque, the probe's workers",
          run: { mode: 'probe', alpha: false, premultiplyAlpha: 'none' },
        },
        {
          name: 'played with alpha, premultiplyAlpha none',
          run: { mode: 'probe', alpha: true, premultiplyAlpha: 'none' },
        },
        {
          name: 'played with alpha, premultiplyAlpha premultiply',
          run: { mode: 'probe', alpha: true, premultiplyAlpha: 'premultiply' },
        },
      ];
      const idlePssKb = chromiumPssKb();
      const rows: {
        name: string;
        framesPerSecond: number[];
        peakPssKb: number;
        workerMs?: number[];
      }[] = [];
      for (const { name, run } of runs) {
        // Once to warm the decoder and the workers, then three times measured.
        await host.page.evaluate<CostResult>(costRunScript(run));
        const results: CostResult[] = [];
        for (let pass = 0; pass < 3; pass += 1) {
          results.push(await host.page.evaluate<CostResult>(costRunScript(run)));
        }
        for (const result of results) expect(result.frames, name).toBe(COST.frames);
        // Memory in a pass of its own, not timed: reading it slows what it reads.
        const [, peakPssKb] = await withChromiumPeak(() =>
          host.page.evaluate<CostResult>(costRunScript(run)),
        );
        // The fastest pass: the least disturbed by whatever else the machine did.
        const workerMs = results.reduce((best, result) =>
          result.framesPerSecond > best.framesPerSecond ? result : best,
        ).workerMs;
        rows.push({
          name,
          framesPerSecond: results.map(({ framesPerSecond }) => framesPerSecond),
          peakPssKb,
          ...(workerMs === undefined ? {} : { workerMs: [...workerMs] }),
        });
      }
      // What the page takes to show one frame of each kind, from the message to its answer.
      await host.page.evaluate(() => {
        (
          window as unknown as { alphaCost: { canvas: HTMLCanvasElement } }
        ).alphaCost.canvas.remove();
      });
      const lumaOfCost = await decodedLuma(ffmpeg, pair.alpha, 'mp4', COST);
      const rgb = await withFile(pair.picture, 'mp4', async (file) => {
        const decoded = await timedDecode(ffmpeg, pictureDecodeArgs(file), COST_PIXELS * 3);
        return decoded.last;
      });
      const rgba = mergeRgba(rgb, frameOf(lumaOfCost, COST.frames - 1));
      await put(host, 'cost-rgb.png', encodePng(COST.width, COST.height, 3, rgb));
      await keepRgba(host, 'cost-rgba', rgba, COST);
      await put(host, 'cost-opaque', mergeRgba(rgb, new Uint8Array(COST_PIXELS).fill(255)), COST);
      const timeUs = frameToTimeUs(10, 25);
      await host.page.evaluate(
        (time) => (window as unknown as HostWindow).conformance.seek(time),
        timeUs,
      );
      const entries: { name: string; entry: ProbeEntry }[] = [
        { name: 'a PNG of colour type 2', entry: { nodeId: TOP, png: 'cost-rgb.png' } },
        { name: 'a PNG of colour type 6', entry: { nodeId: TOP, png: 'cost-rgba.png' } },
        {
          name: 'an opaque bitmap, none',
          entry: { nodeId: TOP, rgba: 'cost-opaque', premultiplyAlpha: 'none' },
        },
        {
          name: 'a bitmap with alpha, none',
          entry: { nodeId: TOP, rgba: 'cost-rgba', premultiplyAlpha: 'none' },
        },
        {
          name: 'a bitmap with alpha, premultiply',
          entry: { nodeId: TOP, rgba: 'cost-rgba', premultiplyAlpha: 'premultiply' },
        },
      ];
      const shownMs: { name: string; msPerFrame: number }[] = [];
      for (const { name, entry } of entries) {
        await host.page.evaluate<number>(showTimingScript(timeUs, entry, 2));
        shownMs.push({
          name,
          msPerFrame: await host.page.evaluate<number>(showTimingScript(timeUs, entry, 10)),
        });
      }
      const file = writeReport(join('alpha-probe', 'cost-player.json'), {
        environment: environment(),
        facts,
        // The planes of a frame as a stream copies them today, and the luma plane alone.
        planeBytes: { i420: (COST_PIXELS * 3) / 2, luma: COST_PIXELS },
        idlePssKb,
        rows,
        shownMs,
      });
      console.info(`The cost of a second stream in the Player: ${file}`);
    } finally {
      await closeConformanceHost(host);
    }
  }, 900_000);
});
