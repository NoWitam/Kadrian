/**
 * A video node with alpha in the Producer (D99.3, D99.4, D99.5) on a fake
 * FFmpeg whose decoders log their reads: which assets are probed and for
 * what, each wrong pair refused before a decoder starts, the same index asked
 * of both decoders forwards, backwards, at a freeze frame, after a late start,
 * and after a skip ahead, a PNG of colour type 6 for a node with alpha alone,
 * and the two additive fields of the manifest. The pinned FFmpeg itself is
 * exercised in `tests/pinned/alpha.pinned.test.ts`.
 */
import { readFileSync } from 'node:fs';
import { inflateSync } from 'node:zlib';

import type { VerifiedAsset, VideoAlphaReason } from '@kadrion/renderer-dom';
import { validateComposition, type ValidatedComposition } from '@kadrion/schema';
import { VIDEO_FIXTURE, videoComposition } from '@kadrion/test-fixtures';
import { describe, expect, it } from 'vitest';

import {
  videoAlphaDecodeArgs,
  videoAlphaSeekArgs,
  videoDecodeArgs,
  videoSeekArgs,
  type AlphaProbe,
  type FfmpegTools,
  type VideoProbe,
} from '../src/ffmpeg.js';
import { ProducerError } from '../src/errors.js';
import { encodePng, prepareVideos } from '../src/video.js';

const WIDTH = 4;
const HEIGHT = 2;
/** The two files are told apart by their length: 4 bytes the picture, 5 the alpha. */
const PICTURE_BYTES = new Uint8Array(4);
const ALPHA_BYTES = new Uint8Array(5);
const ALPHA_ID = 'asset-video-alpha';
const ALPHA_HASH = `sha256:${'a'.repeat(64)}`;

const PICTURE_ASSET: VerifiedAsset = {
  id: VIDEO_FIXTURE.id,
  type: 'video',
  mediaType: VIDEO_FIXTURE.mediaType,
  contentHash: VIDEO_FIXTURE.contentHash,
  bytes: PICTURE_BYTES,
};
const ALPHA_ASSET: VerifiedAsset = {
  id: ALPHA_ID,
  type: 'video',
  mediaType: VIDEO_FIXTURE.mediaType,
  contentHash: ALPHA_HASH,
  bytes: ALPHA_BYTES,
};
const ASSETS = [PICTURE_ASSET, ALPHA_ASSET];

/** 1000 frames at 100 fps (10 s). */
const PROBE: VideoProbe = {
  width: WIDTH,
  height: HEIGHT,
  orientation: { rotation: 0, flipped: false },
  timeBase: VIDEO_FIXTURE.timeBase,
  timestamps: Array.from({ length: 1000 }, (_, at) => at * 128),
  lastDuration: 128,
};
const FULL: AlphaProbe = { colorRange: 'pc', pixelFormat: 'yuv420p' };
/** The picture has an IDR picture every 120 frames and the alpha every 50: each seeks by its own. */
const PICTURE_IDRS = PROBE.timestamps.filter((_, at) => at % 120 === 0);
const ALPHA_IDRS = PROBE.timestamps.filter((_, at) => at % 50 === 0);

/** The byte of every colour sample of picture frame `index`, and of every luma sample of alpha frame `index`. */
const colourOf = (index: number): number => index % 256;
const lumaOf = (index: number): number => 255 - (index % 256);

interface Draft {
  durationUs: number;
  assets: { id: string; type: string; contentHash: string }[];
  scenes: { durationUs: number; nodes: Record<string, unknown>[] }[];
}

/**
 * The video composition with the alpha asset, 5 s long, with `node-video-full`
 * alone: from source time 0 it shows frame t / 10 ms. `change` edits the node.
 */
function document(
  alpha: unknown = { kind: 'video', assetId: ALPHA_ID },
  change: Record<string, unknown> = {},
): ValidatedComposition {
  const draft = structuredClone(videoComposition) as Draft;
  draft.assets.push({ id: ALPHA_ID, type: 'video', contentHash: ALPHA_HASH });
  draft.durationUs = 5_000_000;
  for (const scene of draft.scenes) {
    scene.durationUs = 5_000_000;
    scene.nodes = scene.nodes.filter(
      ({ id }) => id === 'node-background' || id === 'node-video-full',
    );
    for (const node of scene.nodes) {
      node['durationUs'] = 5_000_000;
      if (node['id'] === 'node-video-full') Object.assign(node, { alpha }, change);
    }
  }
  const result = validateComposition(draft);
  if (!result.ok) throw new Error(JSON.stringify(result.errors));
  return result.composition;
}

interface FakeOptions {
  readonly picture?: VideoProbe;
  readonly alpha?: VideoProbe;
  readonly range?: AlphaProbe;
}

function fakeTools(options: FakeOptions = {}): { tools: FfmpegTools; log: string[] } {
  const log: string[] = [];
  const picture = options.picture ?? PROBE;
  const alpha = options.alpha ?? PROBE;
  /** Which of the two files a call was given. */
  const nameOf = (file: string): 'picture' | 'alpha' =>
    readFileSync(file).length === PICTURE_BYTES.length ? 'picture' : 'alpha';
  const frameAt = (probe: VideoProbe, startUs: number): number => {
    const { num, den } = probe.timeBase;
    const index = probe.timestamps.findIndex(
      (ticks) => Math.floor((ticks * num * 1_000_000) / den) === startUs,
    );
    if (index < 0) throw new Error(`No frame starts at ${String(startUs)} µs.`);
    return index;
  };
  const decoder = (
    plane: 'rgb' | 'luma',
    file: string,
    width: number,
    height: number,
    startUs?: number,
  ) => {
    const name = nameOf(file);
    const probe = name === 'picture' ? picture : alpha;
    let next = startUs === undefined ? 0 : frameAt(probe, startUs);
    log.push(`${plane} of ${name} from ${String(next)}`);
    return {
      next() {
        if (next >= probe.timestamps.length) return Promise.resolve(null);
        log.push(`${plane} ${String(next)}`);
        next += 1;
        return Promise.resolve(
          plane === 'rgb'
            ? new Uint8Array(width * height * 3).fill(colourOf(next - 1))
            : new Uint8Array(width * height).fill(lumaOf(next - 1)),
        );
      },
      close() {
        log.push(`close ${plane}`);
      },
    };
  };
  const tools = {
    identity: {
      ffmpegSha256: 'sha256:ff',
      ffprobeSha256: 'sha256:fp',
      version: 'n8.1.3-20260921',
      configuration: 'configured',
      encoders: ['libx264'],
    },
    probeVideo(file: string) {
      log.push(`probe ${nameOf(file)}`);
      return Promise.resolve(nameOf(file) === 'picture' ? picture : alpha);
    },
    probeAlpha(file: string) {
      log.push(`range of ${nameOf(file)}`);
      return Promise.resolve(options.range ?? FULL);
    },
    decodeVideo: (file: string, width: number, height: number, startUs?: number) =>
      decoder('rgb', file, width, height, startUs),
    decodeAlpha: (file: string, width: number, height: number, startUs?: number) =>
      decoder('luma', file, width, height, startUs),
    idrTimestamps(file: string) {
      log.push(`idrs of ${nameOf(file)}`);
      return Promise.resolve([...(nameOf(file) === 'picture' ? PICTURE_IDRS : ALPHA_IDRS)]);
    },
  } as unknown as FfmpegTools;
  return { tools, log };
}

/** The colour type of a PNG of `encodePng`, and the bytes of its first pixel. */
function pngOf(png: Uint8Array): { colourType: number; pixel: number[] } {
  const data = Buffer.from(png);
  const colourType = data[25] ?? -1;
  const idat = data.indexOf('IDAT');
  const rows = inflateSync(data.subarray(idat + 4, idat + 4 + data.readUInt32BE(idat - 4)));
  return { colourType, pixel: [...rows.subarray(1, colourType === 6 ? 5 : 4)] };
}

/** The frame the one node shows at `timeUs`, as its PNG reads. */
async function shown(
  source: { framesAt(timeUs: number): Promise<readonly { bytes: Uint8Array }[]> },
  timeUs: number,
): Promise<{ colourType: number; pixel: number[] }> {
  const [frame] = await source.framesAt(timeUs);
  if (frame === undefined) throw new Error('no frame');
  return pngOf(frame.bytes);
}

/** The pixel of the merge of picture frame `index` and alpha frame `index`. */
const merged = (index: number): { colourType: number; pixel: number[] } => ({
  colourType: 6,
  pixel: [colourOf(index), colourOf(index), colourOf(index), lumaOf(index)],
});

/** The indices each decoder read, in order, from the log. */
function readsOf(log: readonly string[], plane: 'rgb' | 'luma'): number[] {
  return log.flatMap((line) => {
    const match = new RegExp(`^${plane} (\\d+)$`).exec(line);
    return match === null ? [] : [Number(match[1])];
  });
}

async function opened(composition: ValidatedComposition, options: FakeOptions = {}) {
  const run = fakeTools(options);
  const library = await prepareVideos(composition, ASSETS, run.tools);
  if (library === null) throw new Error('no library');
  const source = await library.open();
  return { ...run, library, source };
}

describe('the checks of a pair before a page opens (D99.3, D99.5)', () => {
  it('probes both assets and reads the colour range of the alpha asset alone', async () => {
    const run = fakeTools();
    const library = await prepareVideos(document(), ASSETS, run.tools);
    expect(run.log).toEqual(['probe picture', 'probe alpha', 'range of alpha']);
    expect(library?.manifest.sources.map(({ assetId }) => assetId)).toEqual([
      VIDEO_FIXTURE.id,
      ALPHA_ID,
    ]);
  });

  it('leaves an asset no node names alone, and reads no range for a document without alpha', async () => {
    const run = fakeTools();
    const library = await prepareVideos(document({ kind: 'none' }), ASSETS, run.tools);
    expect(run.log).toEqual(['probe picture']);
    expect(library?.manifest.sources.map(({ assetId }) => assetId)).toEqual([VIDEO_FIXTURE.id]);
  });

  it('judges the same asset as picture and as alpha like any pair', async () => {
    const run = fakeTools();
    const same = document({ kind: 'video', assetId: VIDEO_FIXTURE.id });
    await expect(prepareVideos(same, ASSETS, run.tools)).resolves.not.toBeNull();
    expect(run.log).toEqual(['probe picture', 'range of picture']);
    const limited = fakeTools({ range: { colorRange: 'tv', pixelFormat: 'yuv420p' } });
    await expect(prepareVideos(same, ASSETS, limited.tools)).rejects.toMatchObject({
      code: 'video-alpha-invalid',
      details: ['range'],
      asset: { id: VIDEO_FIXTURE.id, contentHash: VIDEO_FIXTURE.contentHash },
    });
  });

  const wrong: readonly (readonly [VideoAlphaReason, FakeOptions])[] = [
    ['frames', { alpha: { ...PROBE, timestamps: PROBE.timestamps.slice(0, 999) } }],
    [
      'time-base',
      {
        alpha: {
          ...PROBE,
          timeBase: { num: PROBE.timeBase.num, den: PROBE.timeBase.den * 2 },
          timestamps: PROBE.timestamps.map((ticks) => ticks * 2),
          lastDuration: PROBE.lastDuration * 2,
        },
      },
    ],
    [
      'timestamps',
      {
        alpha: {
          ...PROBE,
          timestamps: PROBE.timestamps.map((ticks, at) => (at === 500 ? ticks + 1 : ticks)),
        },
      },
    ],
    ['last-duration', { alpha: { ...PROBE, lastDuration: PROBE.lastDuration + 1 } }],
    ['size', { alpha: { ...PROBE, width: WIDTH * 2 } }],
    ['range', { range: { colorRange: 'tv', pixelFormat: 'yuv420p' } }],
    ['range', { range: { colorRange: 'unknown', pixelFormat: 'yuv420p' } }],
  ];

  it.each(wrong)(
    'refuses a pair with the reason %s alone, before a decoder starts',
    async (reason, options) => {
      const run = fakeTools(options);
      const refused = await prepareVideos(document(), ASSETS, run.tools).catch(
        (error: unknown) => error,
      );
      expect(refused).toBeInstanceOf(ProducerError);
      expect(refused).toMatchObject({
        code: 'video-alpha-invalid',
        details: [reason],
        asset: { id: ALPHA_ID, contentHash: ALPHA_HASH },
      });
      expect((refused as ProducerError).message).toBe(
        `node-video-full: the alpha "${ALPHA_ID}" (${ALPHA_HASH}) does not fit the picture "${VIDEO_FIXTURE.id}": ${reason} (D99.3).`,
      );
      expect(run.log).toEqual(['probe picture', 'probe alpha', 'range of alpha']);
    },
  );

  it('names every reason of a pair at once, in the order of D99.3', async () => {
    const run = fakeTools({
      alpha: {
        ...PROBE,
        width: WIDTH * 2,
        timeBase: { num: 1, den: 1000 },
        timestamps: PROBE.timestamps.slice(0, 10),
        lastDuration: 7,
      },
      range: { colorRange: 'tv', pixelFormat: 'yuv420p' },
    });
    await expect(prepareVideos(document(), ASSETS, run.tools)).rejects.toMatchObject({
      code: 'video-alpha-invalid',
      details: ['frames', 'time-base', 'timestamps', 'last-duration', 'size', 'range'],
    });
  });

  it('fits a pair whose alpha is turned by its container to the size of the picture', async () => {
    const turned = {
      ...PROBE,
      width: HEIGHT,
      height: WIDTH,
      orientation: { rotation: 90, flipped: false },
    } as VideoProbe;
    const { source, log } = await opened(document(), { alpha: turned });
    expect(await shown(source, 0)).toEqual(merged(0));
    // The alpha is decoded at its coded size, and turned after.
    expect(log).toContain('luma of alpha from 0');
    await source.close();
  });
});

describe('one index for both decoders (D99.4, D99.5)', () => {
  it('reads the same frames forwards, and closes both decoders', async () => {
    const { source, log, library } = await opened(document());
    log.length = 0;
    expect(await shown(source, 0)).toEqual(merged(0));
    expect(await shown(source, 30_000)).toEqual(merged(3));
    expect(await shown(source, 1_000_000)).toEqual(merged(100));
    expect(readsOf(log, 'rgb')).toEqual(Array.from({ length: 101 }, (_, at) => at));
    expect(readsOf(log, 'luma')).toEqual(readsOf(log, 'rgb'));
    expect(log.filter((line) => line.includes(' of '))).toEqual([
      'rgb of picture from 0',
      'luma of alpha from 0',
    ]);
    expect(library.manifest).not.toHaveProperty('seekArgs');
    expect(library.manifest).not.toHaveProperty('alphaSeekArgs');
    await source.close();
    expect(log.slice(-2)).toEqual(['close rgb', 'close luma']);
  });

  it('goes back in both, each by a seek to its own IDR picture, and records both seeks', async () => {
    const { source, log, library } = await opened(document());
    expect(await shown(source, 1_300_000)).toEqual(merged(130));
    log.length = 0;
    expect(await shown(source, 1_250_000)).toEqual(merged(125));
    // The picture restarts at its IDR picture of frame 120, the alpha at its own of frame 100.
    expect(log.filter((line) => line.includes(' of '))).toEqual([
      'idrs of picture',
      'idrs of alpha',
      'rgb of picture from 120',
      'luma of alpha from 100',
    ]);
    expect(readsOf(log, 'rgb')).toEqual([120, 121, 122, 123, 124, 125]);
    expect(readsOf(log, 'luma').at(-1)).toBe(125);
    expect(library.manifest.seekArgs).toEqual(videoSeekArgs('<input>', '<start>'));
    expect(library.manifest.alphaSeekArgs).toEqual(videoAlphaSeekArgs('<input>', '<start>'));
    // Each keeps its own window from there: the frames before are not decoded again.
    log.length = 0;
    expect(await shown(source, 1_240_000)).toEqual(merged(124));
    expect(log).toEqual([]);
    await source.close();
  });

  it('shows a node played backwards from the same index of both', async () => {
    const reversed = document(undefined, { reverse: true, sourceStartUs: 1_000_000 });
    const { source, log } = await opened(reversed);
    const first = await shown(source, 0);
    const later = await shown(source, 500_000);
    const [from, to] = [first.pixel[0] ?? -1, later.pixel[0] ?? -1];
    expect(to).toBeLessThan(from);
    expect(first).toEqual(merged(from));
    expect(later).toEqual(merged(to));
    expect(readsOf(log, 'luma').at(-1)).toBe(readsOf(log, 'rgb').at(-1));
    await source.close();
  });

  it('decodes a freeze frame once in each decoder', async () => {
    const frozen = document(undefined, { speed: { num: 0, den: 1 }, sourceStartUs: 500_000 });
    const { source, log } = await opened(frozen);
    log.length = 0;
    for (const timeUs of [0, 1_000_000, 4_000_000]) {
      expect(await shown(source, timeUs)).toEqual(merged(50));
    }
    expect(readsOf(log, 'rgb')).toEqual(Array.from({ length: 51 }, (_, at) => at));
    expect(readsOf(log, 'luma')).toEqual(readsOf(log, 'rgb'));
    await source.close();
  });

  it('starts both late by a seek for a first frame at 256 or beyond', async () => {
    const late = document(undefined, { sourceStartUs: 3_000_000 });
    const { source, log, library } = await opened(late);
    log.length = 0;
    expect(await shown(source, 0)).toEqual(merged(300));
    expect(log.filter((line) => line.includes(' of '))).toEqual([
      'idrs of picture',
      'idrs of alpha',
      'rgb of picture from 240',
      'luma of alpha from 300',
    ]);
    expect(readsOf(log, 'rgb').at(-1)).toBe(300);
    expect(readsOf(log, 'luma')).toEqual([300]);
    expect(library.manifest.seekArgs).toEqual(videoSeekArgs('<input>', '<start>'));
    expect(library.manifest.alphaSeekArgs).toEqual(videoAlphaSeekArgs('<input>', '<start>'));
    await source.close();
  });

  it('skips ahead in both by a seek to a frame 256 or more ahead', async () => {
    const { source, log, library } = await opened(document());
    expect(await shown(source, 0)).toEqual(merged(0));
    log.length = 0;
    expect(await shown(source, 3_100_000)).toEqual(merged(310));
    expect(log.filter((line) => line.includes(' of ') || line.startsWith('close'))).toEqual([
      'idrs of picture',
      'idrs of alpha',
      'close rgb',
      'rgb of picture from 240',
      'close luma',
      'luma of alpha from 300',
    ]);
    expect(readsOf(log, 'rgb').at(-1)).toBe(310);
    expect(readsOf(log, 'luma').at(-1)).toBe(310);
    expect(library.manifest.alphaSeekArgs).toEqual(videoAlphaSeekArgs('<input>', '<start>'));
    await source.close();
  });

  it('refuses an alpha asset that decodes to fewer frames than it was probed with', async () => {
    const run = fakeTools();
    const library = await prepareVideos(document(), ASSETS, {
      ...run.tools,
      decodeAlpha: () => ({ next: () => Promise.resolve(null), close: () => undefined }),
    });
    const source = await library?.open();
    await expect(source?.framesAt(0)).rejects.toMatchObject({
      code: 'video-undecodable',
      message: expect.stringContaining(ALPHA_ID) as unknown,
    });
    await source?.close();
  });
});

describe('the PNG and the manifest of a node with alpha (D99.5)', () => {
  it('writes colour type 6 of straight RGBA for a node with alpha', async () => {
    const { source } = await opened(document());
    const [frame] = await source.framesAt(70_000);
    expect(frame?.bytes).toEqual(
      await encodePng(
        WIDTH,
        HEIGHT,
        new Uint8Array(WIDTH * HEIGHT * 4).map((_, at) => (at % 4 === 3 ? lumaOf(7) : colourOf(7))),
        4,
      ),
    );
    await source.close();
  });

  it('gives a node without alpha the PNG of colour type 2 it had, and starts no second decoder', async () => {
    const { source, log, library } = await opened(document({ kind: 'none' }));
    const [frame] = await source.framesAt(70_000);
    expect(frame?.bytes).toEqual(
      await encodePng(WIDTH, HEIGHT, new Uint8Array(WIDTH * HEIGHT * 3).fill(colourOf(7))),
    );
    expect(pngOf(frame?.bytes ?? new Uint8Array()).colourType).toBe(2);
    expect(log.some((line) => line.startsWith('luma') || line.startsWith('range'))).toBe(false);
    expect(Object.keys(library.manifest)).toEqual(['decoder', 'decodeArgs', 'sources']);
    await source.close();
  });

  it('records the arguments of the alpha decode for a document with a node with alpha alone', async () => {
    const { source, library } = await opened(document());
    expect(Object.keys(library.manifest)).toEqual([
      'decoder',
      'decodeArgs',
      'sources',
      'alphaDecodeArgs',
    ]);
    expect(library.manifest.decodeArgs).toEqual(videoDecodeArgs('<input>'));
    expect(library.manifest.alphaDecodeArgs).toEqual(videoAlphaDecodeArgs('<input>'));
    await source.close();
  });

  it('decodes the luma plane as it was decoded: one plane, raw, with no conversion', () => {
    const args = videoAlphaDecodeArgs('<input>');
    expect(args.join(' ')).toContain('-vf extractplanes=y -f rawvideo');
    expect(args).not.toContain('-pix_fmt');
    expect(args).toContain('-noautorotate');
    const seek = videoAlphaSeekArgs('<input>', '<start>');
    expect(seek.indexOf('-ss')).toBeLessThan(seek.indexOf('-i'));
    expect(seek.join(' ')).toContain('-vf extractplanes=y -f rawvideo');
  });
});
