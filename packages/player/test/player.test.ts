/**
 * The Player against its real render page (D25), in jsdom through `harness.ts`.
 * What only a real browser shows — sandbox, policy, decoding, fonts, pixels — is
 * P1's automated browser test in pinned Chromium (PR-06).
 */
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { RENDER_PAGE_POLICY } from '@kadrion/renderer-dom';
import {
  comparisonComposition,
  generateReferenceAssets,
  referenceComposition,
  referenceExpectedRender,
  videoComposition,
  type ExpectedElement,
  type ExpectedText,
} from '@kadrion/test-fixtures';
import type { DOMWindow } from 'jsdom';
import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  createPlayer,
  type Player,
  type PlayerAsset,
  type PlayerAssetRequest,
  type PlayerAssetResolver,
  type PlayerScheduler,
  type PlayerWarning,
} from '../src/index.js';
import { PAGE_AGENT_SCRIPT } from '../src/agent.js';
import { playerCode } from '../src/errors.js';
import { shownRgba, type ConvertJob } from '../src/convert.js';
import { encodePng } from '../src/video.js';
import { yuv420ToRgb } from '../src/yuv.js';
import { createHarness, sleep, type Harness } from './harness.js';
import { headerPng, installCodecs, testMp4 } from './media.js';

/** The document with one unbound input: a valid template, which no Player plays (D58.4). */
function templateOf(document: unknown): unknown {
  return {
    ...(document as object),
    template: {
      inputs: [{ id: 'flag', type: 'boolean', default: true }],
      bindings: [],
      conditions: [],
      repeats: [],
    },
  };
}

const buildDirectory = new URL('../../renderer-dom/dist/runtime-build/', import.meta.url);
const artifact = new Uint8Array(
  readFileSync(fileURLToPath(new URL('kadrion-runtime.js', buildDirectory))),
);
const manifest = JSON.parse(
  readFileSync(fileURLToPath(new URL('kadrion-runtime.json', buildDirectory)), 'utf8'),
) as { contentHash: string };
const runtime = { bytes: artifact, contentHash: manifest.contentHash };

const image = headerPng(1);
const bytesOf: Readonly<Record<string, PlayerAsset>> = {
  'asset-image': { bytes: image, mediaType: 'image/png' },
  'asset-font': { bytes: new Uint8Array([0, 1, 0, 0]), mediaType: 'font/ttf' },
  'asset-audio': { bytes: new Uint8Array([82, 73, 70, 70]), mediaType: 'audio/wav' },
};

async function hashOf(bytes: Uint8Array): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', bytes.slice());
  return `sha256:${Buffer.from(digest).toString('hex')}`;
}

/**
 * The reference composition pinned to the test bytes (D14). Its own hashes are
 * those of the generated fixture assets (D27.5), which one test below uses.
 */
async function pinnedTo(
  document: unknown,
  bytes: Readonly<Record<string, PlayerAsset>>,
): Promise<unknown> {
  const copy = structuredClone(document) as { assets: { id: string; contentHash: string }[] };
  for (const asset of copy.assets) {
    const given = bytes[asset.id];
    if (given !== undefined) asset.contentHash = await hashOf(given.bytes);
  }
  return copy;
}

const pinned = await pinnedTo(referenceComposition, bytesOf);

/** The content hash `document` gives asset `id`. */
function hashIn(document: unknown, id: string): string {
  const asset = (document as { assets: { id: string; contentHash: string }[] }).assets.find(
    (candidate) => candidate.id === id,
  );
  if (asset === undefined) throw new Error(`No asset ${id}.`);
  return asset.contentHash;
}

/** A resolver over a map, recording what it was asked for. */
function resolverOf(
  map: Readonly<Record<string, PlayerAsset | undefined>>,
  asked: PlayerAssetRequest[] = [],
): PlayerAssetResolver {
  return (request) => {
    asked.push(request);
    return map[request.id] ?? null;
  };
}

const resolve = resolverOf(bytesOf);
const imageUrl = `data:image/png;base64,${Buffer.from(image).toString('base64')}`;
const goldenTimes = referenceExpectedRender.golden.map(({ timeUs }) => timeUs);

let players: Player[] = [];
afterEach(() => {
  for (const player of players) player.destroy();
  players = [];
});

/**
 * A started Player. It trusts Custom HTML unless the test says otherwise: the
 * tests of D23 and D25 need the element, and the default, which never runs it,
 * has its own tests (D36).
 */
async function started(
  harness: Harness,
  options: Partial<Parameters<typeof createPlayer>[1]> = {},
) {
  const player = await createPlayer(harness.container, {
    runtime,
    customHtml: { mode: 'trusted' },
    ...options,
  });
  players.push(player);
  return player;
}

function pageFrame(harness: Harness): HTMLIFrameElement {
  const frame = harness.container.querySelector('iframe');
  if (frame === null) throw new Error('The Player made no frame.');
  return frame;
}

function pageView(harness: Harness): DOMWindow {
  return pageFrame(harness).contentWindow as unknown as DOMWindow;
}

/** The DOM below the render page's root, in the shape of the expected trees. */
function describe_(node: Node, view: DOMWindow): ExpectedElement | ExpectedText {
  if (node.nodeType === view.Node.TEXT_NODE) return { text: node.textContent ?? '' };
  const element = node as HTMLElement;
  return {
    tag: element.localName,
    attributes: Object.fromEntries(
      [...element.attributes]
        .filter(({ name }) => name !== 'style')
        .map(({ name, value }) => [name, value]),
    ),
    style: Object.fromEntries(
      Array.from({ length: element.style.length }, (_, index) => {
        const name = element.style.item(index);
        return [name, element.style.getPropertyValue(name)];
      }),
    ),
    children: [...element.childNodes].map((child) => describe_(child, view)),
  };
}

function shownTree(harness: Harness) {
  const view = pageView(harness);
  const root = view.document.getElementById('kadrion-root');
  if (root === null) throw new Error('The render page has no root.');
  return [...root.childNodes].map((child) => describe_(child, view));
}

/** The hand-derived tree, with the image URL that the page builds from the bytes. */
function expectedTree(timeUs: number) {
  const tree = referenceExpectedRender.golden.find((golden) => golden.timeUs === timeUs)?.tree;
  const text = JSON.stringify(tree).replace('https://assets.invalid/asset-image', imageUrl);
  return [JSON.parse(text) as ExpectedElement];
}

function barWidth(harness: Harness): string {
  const element = pageView(harness).document.querySelector('iframe');
  const view = element?.contentWindow as unknown as DOMWindow | null | undefined;
  return view?.document.getElementById('bar')?.style.width ?? 'no element';
}

describe('the render page the Player creates (D25.2, D25.5)', () => {
  it('is the renderer page with the verified runtime and the agent, in a sandboxed frame', async () => {
    const harness = createHarness();
    const player = await started(harness);
    const frame = pageFrame(harness);
    expect(frame.getAttributeNames()).toEqual(['sandbox', 'srcdoc', 'style']);
    expect(frame.getAttribute('sandbox')).toBe('allow-scripts');
    const srcdoc = frame.getAttribute('srcdoc') ?? '';
    expect(srcdoc).toContain(
      `<meta http-equiv="Content-Security-Policy" content="${RENDER_PAGE_POLICY}">`,
    );
    expect(srcdoc.split('<script>')).toHaveLength(3);
    expect(srcdoc.split(new TextDecoder().decode(artifact))).toHaveLength(2);
    expect(srcdoc).not.toMatch(/\ssrc=|\shref=/);
    expect(player.getState()).toEqual({
      status: 'empty',
      timeUs: null,
      runtimeHash: manifest.contentHash,
      error: null,
      playRange: null,
    });
  });

  it.each([
    ['another hash', { contentHash: `sha256:${'0'.repeat(64)}` }, 'runtime-hash-mismatch'],
    ['a malformed hash', { contentHash: 'sha256:abc' }, 'runtime-hash-mismatch'],
  ])('refuses a runtime build with %s, before any frame exists', async (_, change, code) => {
    const harness = createHarness();
    await expect(
      createPlayer(harness.container, { runtime: { ...runtime, ...change } }),
    ).rejects.toMatchObject({
      name: 'PlayerError',
      code,
    });
    expect(harness.container.childNodes).toHaveLength(0);
  });

  it.each([
    ['bytes that are not UTF-8', new Uint8Array([0xff, 0xfe, 0x00])],
    [
      'a runtime that would end its script element',
      new TextEncoder().encode('var a = "</script>";'),
    ],
  ])('refuses %s even with a matching hash', async (_, bytes) => {
    const harness = createHarness();
    const digest = Buffer.from(await crypto.subtle.digest('SHA-256', bytes)).toString('hex');
    await expect(
      createPlayer(harness.container, { runtime: { bytes, contentHash: `sha256:${digest}` } }),
    ).rejects.toMatchObject({ code: 'runtime-unsafe' });
    expect(harness.container.childNodes).toHaveLength(0);
  });

  it('fails typed when the page never starts', async () => {
    const harness = createHarness({ loadFrames: false });
    await expect(
      createPlayer(harness.container, { runtime, requestTimeoutMs: 50 }),
    ).rejects.toMatchObject({
      code: 'page-timeout',
    });
    expect(harness.container.childNodes).toHaveLength(0);
  });
});

describe('load and seek (P1, D25.3, D25.6)', () => {
  it('loads, shows frame 0, and reports ready only then', async () => {
    const harness = createHarness();
    const player = await started(harness);
    await player.load(pinned, resolve);
    expect(player.getState()).toMatchObject({ status: 'ready', timeUs: 0, error: null });
    expect(shownTree(harness)).toStrictEqual(expectedTree(0));
    expect(barWidth(harness)).toBe('0%');
    expect(pageFrame(harness).style.width).toBe('1080px');
    expect(pageFrame(harness).style.height).toBe('1920px');
  });

  it.each(goldenTimes)('shows the hand-derived frame at %i', async (timeUs) => {
    const harness = createHarness();
    const player = await started(harness);
    await player.load(pinned, resolve);
    await player.seek(timeUs);
    expect(player.getState()).toMatchObject({ status: 'ready', timeUs });
    expect(shownTree(harness)).toStrictEqual(expectedTree(timeUs));
    expect(barWidth(harness)).toBe(`${String(timeUs / 100_000)}%`);
  });

  it('shows the same frame whatever was shown before: fresh, after playing, after seeking back', async () => {
    const fresh = new Map<number, unknown>();
    for (const timeUs of goldenTimes) {
      const harness = createHarness();
      const player = await started(harness);
      await player.load(pinned, resolve);
      await player.seek(timeUs);
      fresh.set(timeUs, [shownTree(harness), barWidth(harness)]);
    }
    const harness = createHarness();
    const clock = manualScheduler();
    const player = await started(harness, { scheduler: clock.scheduler });
    await player.load(pinned, resolve);
    player.play();
    for (let step = 0; step < 5; step += 1) {
      clock.advance(40);
      await harness.settle();
    }
    player.pause();
    await harness.settle();
    for (const timeUs of [...goldenTimes].reverse()) {
      await player.seek(timeUs);
      expect([shownTree(harness), barWidth(harness)], String(timeUs)).toStrictEqual(
        fresh.get(timeUs),
      );
    }
  });

  it('lets a newer seek supersede a waiting one, and settles in order', async () => {
    const harness = createHarness();
    const player = await started(harness);
    await player.load(pinned, resolve);
    const order: string[] = [];
    const track = (name: string, promise: Promise<void>) =>
      promise.then(
        () => order.push(`${name} ready`),
        (error: unknown) => order.push(`${name} ${(error as { code: string }).code}`),
      );
    const all = [
      track('a', player.seek(2_500_000)),
      track('b', player.seek(5_000_000)),
      track('c', player.seek(7_500_000)),
    ];
    expect(player.getState().status).toBe('seeking');
    await Promise.all(all);
    expect(order).toEqual(['b superseded', 'a ready', 'c ready']);
    expect(player.getState()).toMatchObject({ status: 'ready', timeUs: 7_500_000 });
    expect(shownTree(harness)).toStrictEqual(expectedTree(7_500_000));
  });

  it.each([-1, 10_000_000, 0.5, Number.NaN])(
    'rejects the time %d before anything is sent',
    async (timeUs) => {
      const harness = createHarness();
      const player = await started(harness);
      await player.load(pinned, resolve);
      const before = harness.log.length;
      await expect(player.seek(timeUs)).rejects.toMatchObject({ code: 'time-out-of-range' });
      expect(harness.log).toHaveLength(before);
      expect(player.getState().status).toBe('ready');
    },
  );

  it('rejects a seek before a document was loaded', async () => {
    const harness = createHarness();
    const player = await started(harness);
    await expect(player.seek(0)).rejects.toMatchObject({ code: 'not-loaded' });
  });
});

describe('assets through the resolver of D14', () => {
  it('asks for every asset of the document once, in order, with its hash', async () => {
    const harness = createHarness();
    const player = await started(harness);
    const asked: PlayerAssetRequest[] = [];
    await player.load(pinned, resolverOf(bytesOf, asked));
    const declared = (pinned as { assets: { id: string; type: string; contentHash: string }[] })
      .assets;
    expect(asked).toEqual(declared);
    expect(asked.every((request) => Object.isFrozen(request))).toBe(true);
  });

  // The fixture's hashes are those of its generated bytes since PR-06 (D27.5):
  // exactly those bytes verify, and the test bytes of this file do not.
  it('verifies the fixture hashes with the generated bytes only', async () => {
    const harness = createHarness();
    const player = await started(harness);
    await expect(player.load(referenceComposition, resolve)).rejects.toMatchObject({
      code: 'asset-hash-mismatch',
    });
    const generated = Object.fromEntries(
      generateReferenceAssets().map(({ id, mediaType, bytes }) => [id, { mediaType, bytes }]),
    );
    await player.load(referenceComposition, resolverOf(generated));
    expect(player.getState()).toMatchObject({ status: 'ready', timeUs: 0 });
  });

  it('sends the page exactly the verified bytes, whatever the caller does later', async () => {
    const harness = createHarness();
    const player = await started(harness);
    const font = new Uint8Array([0, 1, 0, 0]);
    const handOver: PlayerAssetResolver = (request) => {
      if (request.id !== 'asset-font') return bytesOf[request.id] ?? null;
      // The caller changes the bytes right after handing them over.
      setTimeout(() => {
        font[0] = 9;
      }, 0);
      return { bytes: font, mediaType: 'font/ttf' };
    };
    const loading = player.load(pinned, handOver);
    await loading;
    const load = harness.log.find(
      (delivery) => (delivery.data as { type?: string }).type === 'kadrion-player:load',
    );
    const sent = (load?.data as { assets: { id: string; bytes: ArrayBuffer }[] }).assets;
    const fontBytes = sent.find((asset) => asset.id === 'asset-font')?.bytes;
    expect([...new Uint8Array(fontBytes ?? new ArrayBuffer(0))]).toEqual([0, 1, 0, 0]);
    expect(sent.map((asset) => asset.id)).toEqual(['asset-image', 'asset-audio', 'asset-font']);
  });
});

describe('fonts from the verified bytes (D27.1, D27.2)', () => {
  it('registers the font a text node uses, with its family and its verified bytes, once', async () => {
    const harness = createHarness();
    const player = await started(harness);
    await player.load(pinned, resolve);
    const faces = harness.fontsOf(pageView(harness) as unknown as Window);
    expect(faces.map(({ family }) => family)).toEqual(['kadrion-font-asset-font']);
    expect([...new Uint8Array(faces[0]?.bytes ?? new ArrayBuffer(0))]).toEqual([0, 1, 0, 0]);
    // A second load clears the set first, so the page never holds a face of an older document.
    await player.load(pinned, resolve);
    expect(harness.fontsOf(pageView(harness) as unknown as Window)).toHaveLength(1);
  });

  it('leaves the bytes to the artifact: the agent has no URL or base64 code of its own', () => {
    for (const fragment of ['btoa', 'base64', 'data:', 'fromCharCode', 'mount(']) {
      expect(PAGE_AGENT_SCRIPT).not.toContain(fragment);
    }
    expect(PAGE_AGENT_SCRIPT).toContain('.load(');
    expect(PAGE_AGENT_SCRIPT).toContain('createFont');
  });
});

describe('typed errors before the first frame, never ready (P1, D25.7)', () => {
  const tampered = {
    ...bytesOf,
    'asset-font': { bytes: new Uint8Array([7]), mediaType: 'font/ttf' },
  };
  const failing: PlayerAssetResolver = (request) => {
    if (request.id === 'asset-audio') throw new Error('storage is down');
    return bytesOf[request.id] ?? null;
  };

  it.each([
    [
      'a missing asset',
      pinned,
      resolverOf({ ...bytesOf, 'asset-image': undefined }),
      'asset-missing',
      'asset-image',
    ],
    ['a resolver that fails', pinned, failing, 'asset-missing', 'asset-audio'],
    ['bytes with another hash', pinned, resolverOf(tampered), 'asset-hash-mismatch', 'asset-font'],
    [
      'an asset without a media type',
      pinned,
      resolverOf({
        ...bytesOf,
        'asset-font': { bytes: new Uint8Array([0, 1, 0, 0]), mediaType: 'font' },
      }),
      'asset-invalid',
      'asset-font',
    ],
    ['an invalid document', { ...(pinned as object), fps: 0 }, resolve, 'invalid-document', null],
    ['a template (D58.4)', templateOf(pinned), resolve, 'invalid-document', null],
  ])('reports %s', async (_, document, given, code, assetId) => {
    const harness = createHarness();
    const player = await started(harness);
    await expect(player.load(document, given)).rejects.toMatchObject({ name: 'PlayerError', code });
    expect(player.getState()).toMatchObject({ status: 'error', timeUs: null, error: { code } });
    // The asset that failed is named, with the hash the document gives it (D61.4).
    expect(player.getState().error?.asset).toEqual(
      assetId === null ? null : { id: assetId, contentHash: hashIn(pinned, assetId) },
    );
    expect(shownTree(harness)).toEqual([]);
  });

  // D25.4: the Player refuses these itself; the page never sees them.
  it.each([
    ['a missing asset', pinned, resolverOf({ ...bytesOf, 'asset-image': undefined })],
    ['bytes with another hash', pinned, resolverOf(tampered)],
    ['an invalid document', { ...(pinned as object), fps: 0 }, resolve],
    ['a template (D58.4)', templateOf(pinned), resolve],
  ])('sends nothing to the page for %s', async (_, document, given) => {
    const harness = createHarness();
    const player = await started(harness);
    await player.load(document, given).catch(() => undefined);
    await harness.settle();
    const toPage = harness.log.filter(
      (delivery) => delivery.target === (pageView(harness) as unknown as Window),
    );
    expect(toPage).toEqual([]);
  });

  it('lists the validation errors of an invalid document', async () => {
    const harness = createHarness();
    const player = await started(harness);
    const error: unknown = await player
      .load({ ...(pinned as object), fps: 0 }, resolve)
      .catch((reason: unknown) => reason);
    expect((error as { details: string[] }).details.join('\n')).toContain('/fps');
  });

  it('reports a font that does not load before anything is mounted (D27.1)', async () => {
    const harness = createHarness({ font: 'reject' });
    const player = await started(harness);
    await expect(player.load(pinned, resolve)).rejects.toMatchObject({
      code: 'font-load-failed',
      // Named from the page's report of the runtime build (D61.4).
      asset: { id: 'asset-font', contentHash: hashIn(pinned, 'asset-font') },
    });
    expect(player.getState()).toMatchObject({ status: 'error', timeUs: null });
    expect(shownTree(harness)).toEqual([]);
    expect(harness.fontsOf(pageView(harness) as unknown as Window)).toEqual([]);
  });

  it('reports an image that cannot be decoded', async () => {
    const harness = createHarness({ decode: 'reject' });
    const player = await started(harness);
    await expect(player.load(pinned, resolve)).rejects.toMatchObject({
      code: 'asset-decode-failed',
      // The page names the image node; the Player names its asset (D61.4).
      asset: { id: 'asset-image', contentHash: hashIn(pinned, 'asset-image') },
    });
    expect(player.getState().status).toBe('error');
  });

  it('reports a Custom HTML element that never answers, and is never ready', async () => {
    const silent = structuredClone(pinned) as {
      scenes: { nodes: { id: string; html?: string }[] }[];
    };
    const node = silent.scenes[0]?.nodes.find((candidate) => candidate.id === 'node-custom-html');
    // It listens to messages, so the managed clock leaves the answer to it, and it never answers (D78).
    if (node !== undefined)
      node.html = '<script>addEventListener("message", function () {})</script>';
    const harness = createHarness();
    const player = await started(harness, { ackTimeoutMs: 20 });
    await expect(player.load(silent, resolve)).rejects.toMatchObject({
      code: 'custom-html-timeout',
    });
    expect(player.getState()).toMatchObject({ status: 'error', timeUs: null });
    // The frame was rendered, but it is not reported: preview may be stale, never ready.
    expect(shownTree(harness)).not.toEqual([]);
  });
});

describe('one request at a time (D25.4, D25.6)', () => {
  it('lets a load wait for the seek in flight, and settles both', async () => {
    const harness = createHarness();
    const player = await started(harness);
    await player.load(pinned, resolve);
    const seek = player.seek(5_000_000);
    const load = player.load(pinned, resolve);
    await expect(seek).resolves.toBeUndefined();
    await expect(load).resolves.toBeUndefined();
    expect(player.getState()).toMatchObject({ status: 'ready', timeUs: 0, error: null });
    expect(shownTree(harness)).toStrictEqual(expectedTree(0));
  });

  it('lets a load supersede a waiting seek while playing', async () => {
    const harness = createHarness();
    const clock = manualScheduler();
    const player = await started(harness, { scheduler: clock.scheduler });
    await player.load(pinned, resolve);
    player.play();
    clock.advance(100);
    const waiting = player.seek(7_500_000);
    const inFlight = player.seek(2_500_000);
    const load = player.load(pinned, resolve);
    const outcomes = await Promise.allSettled([waiting, inFlight, load]);
    expect(outcomes.map((outcome) => outcome.status)).toEqual([
      'rejected',
      'rejected',
      'fulfilled',
    ]);
    expect(clock.frames()).toBe(0);
    expect(player.getState()).toMatchObject({ status: 'ready', timeUs: 0 });
  });

  it('ignores the late result of a request that timed out', async () => {
    const silent = structuredClone(pinned) as {
      scenes: { nodes: { id: string; html?: string }[] }[];
    };
    const node = silent.scenes[0]?.nodes.find((candidate) => candidate.id === 'node-custom-html');
    // It listens to messages, so the managed clock leaves the answer to it, and it never answers (D78).
    if (node !== undefined)
      node.html = '<script>addEventListener("message", function () {})</script>';
    const harness = createHarness();
    const player = await started(harness, { ackTimeoutMs: 150, requestTimeoutMs: 50 });
    await expect(player.load(silent, resolve)).rejects.toMatchObject({ code: 'page-timeout' });
    await sleep(250);
    await harness.settle();
    // The page's own answer (custom-html-timeout) came late and changed nothing.
    expect(harness.log.some((delivery) => (delivery.data as { ok?: boolean }).ok === false)).toBe(
      true,
    );
    expect(player.getState()).toMatchObject({ status: 'error', error: { code: 'page-timeout' } });
  });
});

describe('messages from anyone but the page or the Player (D25.4)', () => {
  it('ignores a ready message from anyone but its own page', async () => {
    const harness = createHarness({ loadFrames: false });
    const stranger = harness.window.document.createElement('iframe');
    harness.window.document.body.append(stranger);
    const starting = createPlayer(harness.container, { runtime, requestTimeoutMs: 80 });
    await sleep(20);
    const ready = { type: 'kadrion-player:ready', version: 3 };
    await harness.deliver(harness.window as unknown as Window, ready, stranger.contentWindow);
    await harness.deliver(harness.window as unknown as Window, ready, harness.window);
    await expect(starting).rejects.toMatchObject({ code: 'page-timeout' });
  });

  it('ignores a forged result for the pending request', async () => {
    const harness = createHarness();
    const player = await started(harness);
    await player.load(pinned, resolve);
    const stranger = harness.window.document.createElement('iframe');
    harness.window.document.body.append(stranger);
    const pending = player.seek(5_000_000);
    const lastRequest = harness.log
      .filter((delivery) => delivery.target === (pageView(harness) as unknown as Window))
      .at(-1);
    const requestId = (lastRequest?.data as { requestId: number }).requestId;
    const failure = { code: 'custom-html-timeout', message: 'forged', details: [] };
    const forged = {
      type: 'kadrion-player:result',
      version: 3,
      requestId,
      ok: false,
      error: failure,
    };
    await harness.deliver(harness.window as unknown as Window, forged, stranger.contentWindow);
    await harness.deliver(harness.window as unknown as Window, forged, harness.window);
    await pending;
    expect(player.getState()).toMatchObject({ status: 'ready', timeUs: 5_000_000, error: null });
  });

  it.each([
    ['an extra key', { frame: 297 }],
    ['another version', { version: 1 }],
    ['a fractional time', { timeUs: 0.5 }],
    ['video frames that are not an array', { videoFrames: null }],
  ])('lets the page ignore a request from its parent with %s', async (_, change) => {
    const harness = createHarness();
    const player = await started(harness);
    await player.load(pinned, resolve);
    const view = pageView(harness) as unknown as Window;
    const seek = {
      type: 'kadrion-player:seek',
      version: 3,
      requestId: 98,
      timeUs: 9_900_000,
      videoFrames: [],
    };
    await harness.deliver(view, { ...seek, ...change }, harness.parentOf(view));
    await harness.settle();
    await sleep(10);
    expect(shownTree(harness)).toStrictEqual(expectedTree(0));
    // The same request without the change is served, so only the change was refused.
    await harness.deliver(view, seek, harness.parentOf(view));
    await harness.settle();
    await sleep(20);
    await harness.settle();
    expect(shownTree(harness)).toStrictEqual(expectedTree(9_900_000));
  });

  it('lets the page ignore a request whose source is not its parent', async () => {
    const harness = createHarness();
    const player = await started(harness);
    await player.load(pinned, resolve);
    const view = pageView(harness) as unknown as Window;
    const element = pageView(harness).document.querySelector('iframe')?.contentWindow;
    const seek = {
      type: 'kadrion-player:seek',
      version: 3,
      requestId: 99,
      timeUs: 9_900_000,
      videoFrames: [],
    };
    await harness.deliver(view, seek, element);
    await harness.deliver(view, seek, harness.window);
    await harness.settle();
    await sleep(10);
    expect(shownTree(harness)).toStrictEqual(expectedTree(0));
    expect(
      harness.log.some(
        (delivery) =>
          (delivery.data as { requestId?: number }).requestId === 99 && delivery.target !== view,
      ),
    ).toBe(false);
  });
});

function manualScheduler() {
  let now = 0;
  let callbacks = new Map<number, () => void>();
  let next = 1;
  const scheduler: PlayerScheduler = {
    now: () => now,
    requestFrame: (callback) => {
      callbacks.set(next, callback);
      return next++;
    },
    cancelFrame: (handle) => {
      callbacks.delete(handle);
    },
  };
  return {
    scheduler,
    frames: () => callbacks.size,
    advance(milliseconds: number) {
      now += milliseconds;
      const due = callbacks;
      callbacks = new Map();
      for (const callback of due.values()) callback();
    },
  };
}

describe('play and pause with the preview clock (D25.6)', () => {
  it('plays on the frame grid, skips ticks while a seek is in flight, and stops at the last frame', async () => {
    const harness = createHarness();
    const clock = manualScheduler();
    const player = await started(harness, { scheduler: clock.scheduler });
    await player.load(pinned, resolve);
    const seeks = () =>
      harness.log
        .filter((delivery) => (delivery.data as { type?: string }).type === 'kadrion-player:seek')
        .map((delivery) => (delivery.data as { timeUs: number }).timeUs);
    const before = seeks().length;
    player.play();
    expect(player.getState().status).toBe('playing');
    clock.advance(100);
    // 100 ms at 30 fps is frame 3, which starts at 100 000 µs (D13).
    clock.advance(1);
    await harness.settle();
    await sleep(5);
    expect(seeks().slice(before)).toEqual([100_000]);
    expect(player.getState()).toMatchObject({ status: 'playing', timeUs: 100_000 });
    clock.advance(20_000);
    await harness.settle();
    await sleep(5);
    await harness.settle();
    expect(seeks().at(-1)).toBe(9_966_666);
    expect(clock.frames()).toBe(0);
    expect(player.getState()).toMatchObject({ status: 'ended', timeUs: 9_966_666 });
  });

  it('stops when paused', async () => {
    const harness = createHarness();
    const clock = manualScheduler();
    const player = await started(harness, { scheduler: clock.scheduler });
    await player.load(pinned, resolve);
    player.play();
    player.pause();
    expect(clock.frames()).toBe(0);
    expect(player.getState().status).toBe('ready');
  });
});

/** A copy of `document` with `change` applied, re-pinned to `bytes`. */
async function edited(
  document: unknown,
  change: (copy: Composition) => void,
  bytes: Readonly<Record<string, PlayerAsset>> = bytesOf,
): Promise<unknown> {
  const copy = structuredClone(document) as Composition;
  change(copy);
  return pinnedTo(copy, bytes);
}

interface Composition {
  fps: number;
  durationUs: number;
  clips: { durationUs: number }[];
  scenes: { durationUs: number; nodes: CompositionNode[] }[];
}

interface CompositionNode {
  id: string;
  durationUs: number;
  text?: string;
  children?: CompositionNode[];
  animations?: { keyframes: { timeUs: number }[] }[];
}

function eachNode(copy: Composition, visit: (node: CompositionNode) => void): void {
  const walk = (node: CompositionNode): void => {
    visit(node);
    node.children?.forEach(walk);
  };
  for (const scene of copy.scenes) scene.nodes.forEach(walk);
}

/** The reference composition with another title. */
const retitled = await edited(pinned, (copy) => {
  eachNode(copy, (node) => {
    if (node.id === 'node-title') node.text = 'Edited';
  });
});

/** The reference composition cut to 5 s: every lifetime and keyframe ends there. */
const shortened = await edited(pinned, (copy) => {
  copy.durationUs = 5_000_000;
  for (const scene of copy.scenes) scene.durationUs = 5_000_000;
  for (const clip of copy.clips) clip.durationUs = 5_000_000;
  eachNode(copy, (node) => {
    node.durationUs = 5_000_000;
    for (const animation of node.animations ?? []) {
      for (const keyframe of animation.keyframes) {
        keyframe.timeUs = Math.min(keyframe.timeUs, 5_000_000);
      }
    }
  });
});

const typesSent = (harness: Harness, from = 0): string[] =>
  harness.log
    .slice(from)
    .filter((delivery) => delivery.target === (pageView(harness) as unknown as Window))
    .map((delivery) => (delivery.data as { type: string }).type)
    .filter((type) => type.startsWith('kadrion-player:'));

/** What a fresh Player shows for `document` at `timeUs`, and the bar of its element. */
async function freshly(document: unknown, timeUs: number) {
  const harness = createHarness();
  const player = await started(harness);
  await player.load(document, resolve);
  if (timeUs !== 0) await player.seek(timeUs);
  return [shownTree(harness), barWidth(harness)];
}

describe('update in the same page (D44)', () => {
  it('shows the edited document at the time shown, in one request, as a fresh load and seek would', async () => {
    const harness = createHarness();
    const player = await started(harness);
    await player.load(pinned, resolve);
    await player.seek(5_000_000);
    const frame = pageFrame(harness);
    const before = harness.log.length;
    const asked: PlayerAssetRequest[] = [];
    await player.update(retitled, resolverOf(bytesOf, asked));
    expect(player.getState()).toMatchObject({ status: 'ready', timeUs: 5_000_000, error: null });
    expect(typesSent(harness, before)).toEqual(['kadrion-player:update']);
    expect(pageFrame(harness)).toBe(frame);
    expect(asked).toEqual([]);
    expect([shownTree(harness), barWidth(harness)]).toStrictEqual(
      await freshly(retitled, 5_000_000),
    );
  });

  it('keeps the time on the new frame grid', async () => {
    const harness = createHarness();
    const player = await started(harness);
    await player.load(pinned, resolve);
    await player.seek(100_000);
    // Frame 3 at 30 fps starts at 100 000 µs; at 24 fps it falls in frame 2 (D13).
    const slower = await edited(pinned, (copy) => {
      copy.fps = 24;
    });
    await player.update(slower, resolve);
    expect(player.getState()).toMatchObject({ status: 'ready', timeUs: 83_333 });
    expect([shownTree(harness), barWidth(harness)]).toStrictEqual(await freshly(slower, 83_333));
  });

  it('shows the last frame when the document became shorter', async () => {
    const harness = createHarness();
    const player = await started(harness);
    await player.load(pinned, resolve);
    await player.seek(9_900_000);
    await player.update(shortened, resolve);
    expect(player.getState()).toMatchObject({ status: 'ready', timeUs: 4_966_666 });
    expect([shownTree(harness), barWidth(harness)]).toStrictEqual(
      await freshly(shortened, 4_966_666),
    );
    await expect(player.seek(5_000_000)).rejects.toMatchObject({ code: 'time-out-of-range' });
  });

  it('asks only for assets it has not verified for the document shown', async () => {
    const harness = createHarness();
    const player = await started(harness);
    await player.load(pinned, resolve);
    const other = headerPng(9);
    const otherBytes = { ...bytesOf, 'asset-image': { bytes: other, mediaType: 'image/png' } };
    const reimaged = await edited(pinned, () => undefined, otherBytes);
    const asked: PlayerAssetRequest[] = [];
    await player.update(reimaged, resolverOf(otherBytes, asked));
    expect(asked.map((request) => request.id)).toEqual(['asset-image']);
    // The first image is no longer verified: the document shown does not use it.
    asked.length = 0;
    await player.update(pinned, resolverOf(bytesOf, asked));
    expect(asked.map((request) => request.id)).toEqual(['asset-image']);
    expect([shownTree(harness), barWidth(harness)]).toStrictEqual(await freshly(pinned, 0));
  });

  it('rejects new bytes without their hash and leaves nothing loaded', async () => {
    const harness = createHarness();
    const player = await started(harness);
    await player.load(pinned, resolve);
    const other = headerPng(9);
    const reimaged = await edited(pinned, () => undefined, {
      ...bytesOf,
      'asset-image': { bytes: other, mediaType: 'image/png' },
    });
    const before = harness.log.length;
    await expect(player.update(reimaged, resolve)).rejects.toMatchObject({
      code: 'asset-hash-mismatch',
    });
    expect(typesSent(harness, before)).toEqual([]);
    expect(player.getState()).toMatchObject({
      status: 'error',
      timeUs: null,
      error: { code: 'asset-hash-mismatch' },
    });
    await expect(player.seek(0)).rejects.toMatchObject({ code: 'not-loaded' });
    await expect(player.update(pinned, resolve)).rejects.toMatchObject({ code: 'not-loaded' });
  });

  it('rejects an invalid document and an update before a load, sending nothing', async () => {
    const harness = createHarness();
    const player = await started(harness);
    await expect(player.update(pinned, resolve)).rejects.toMatchObject({ code: 'not-loaded' });
    await player.load(pinned, resolve);
    const before = harness.log.length;
    await expect(player.update({ schemaVersion: '0.2' }, resolve)).rejects.toMatchObject({
      code: 'invalid-document',
    });
    expect(typesSent(harness, before)).toEqual([]);
  });

  it('lets an update wait for the seek in flight and supersede a waiting one', async () => {
    const harness = createHarness();
    const player = await started(harness);
    await player.load(pinned, resolve);
    const inFlight = player.seek(2_500_000);
    const waiting = player.seek(7_500_000);
    const update = player.update(retitled, resolve);
    const outcomes = await Promise.allSettled([inFlight, waiting, update]);
    expect(outcomes.map((outcome) => outcome.status)).toEqual([
      'fulfilled',
      'rejected',
      'fulfilled',
    ]);
    expect(outcomes[1]).toMatchObject({ reason: { code: 'superseded' } });
    expect(player.getState()).toMatchObject({ status: 'ready', timeUs: 2_500_000 });
    expect([shownTree(harness), barWidth(harness)]).toStrictEqual(
      await freshly(retitled, 2_500_000),
    );
  });

  it('runs updates one after another, the last one shown', async () => {
    const harness = createHarness();
    const player = await started(harness);
    await player.load(pinned, resolve);
    await player.seek(5_000_000);
    await Promise.all([player.update(retitled, resolve), player.update(pinned, resolve)]);
    expect(player.getState()).toMatchObject({ status: 'ready', timeUs: 5_000_000 });
    expect([shownTree(harness), barWidth(harness)]).toStrictEqual(await freshly(pinned, 5_000_000));
  });

  it('plays on after an update', async () => {
    const harness = createHarness();
    const clock = manualScheduler();
    const player = await started(harness, { scheduler: clock.scheduler });
    await player.load(pinned, resolve);
    player.play();
    await player.update(retitled, resolve);
    expect(player.getState().status).toBe('playing');
    expect(clock.frames()).toBe(1);
    player.pause();
  });

  it('lets the page ignore an update with an extra key', async () => {
    const harness = createHarness();
    const player = await started(harness);
    await player.load(pinned, resolve);
    const view = pageView(harness) as unknown as Window;
    const update = {
      type: 'kadrion-player:update',
      version: 3,
      requestId: 97,
      document: JSON.stringify(retitled),
      assets: [],
      ackTimeoutMs: 1000,
      customHtml: { mode: 'trusted' },
      timeUs: 0,
      videoFrames: [],
    };
    await harness.deliver(view, { ...update, frame: 0 }, harness.parentOf(view));
    await harness.settle();
    await sleep(10);
    const answered = () =>
      harness.log.some(
        (delivery) =>
          delivery.target !== view && (delivery.data as { requestId?: number }).requestId === 97,
      );
    expect(answered()).toBe(false);
    // Without the key it is served, and answered (here: the assets are missing).
    await harness.deliver(view, update, harness.parentOf(view));
    await harness.settle();
    await sleep(20);
    await harness.settle();
    expect(answered()).toBe(true);
  });
});

describe('subscribe (D44)', () => {
  it('needs a handler for the errors of listeners', async () => {
    const harness = createHarness();
    const player = await started(harness);
    expect(() => player.subscribe(() => undefined)).toThrow(
      expect.objectContaining({ code: 'invalid-options' }) as Error,
    );
  });

  it('reports every change once, in order, until unsubscribed', async () => {
    const harness = createHarness();
    const player = await started(harness, { onListenerError: () => undefined });
    const seen: string[] = [];
    const stop = player.subscribe((state) => {
      seen.push(`${state.status} ${String(state.timeUs)}`);
      expect(Object.isFrozen(state)).toBe(true);
    });
    await player.load(pinned, resolve);
    await player.seek(2_500_000);
    await player.update(retitled, resolve);
    stop();
    await player.seek(5_000_000);
    expect(seen).toEqual([
      'loading null',
      'seeking null',
      'ready 0',
      'seeking 0',
      'ready 2500000',
      'loading 2500000',
      'ready 2500000',
    ]);
  });

  it('gives what a listener threw to the handler, and tells the other listeners all the same', async () => {
    const harness = createHarness();
    const failures: [unknown, string][] = [];
    const player = await started(harness, {
      onListenerError: (error, state) => {
        failures.push([error, state.status]);
        throw new Error('the handler broke its contract');
      },
    });
    const boom = new Error('listener');
    player.subscribe(() => {
      throw boom;
    });
    const seen: string[] = [];
    player.subscribe((state) => seen.push(state.status));
    await player.load(pinned, resolve);
    expect(seen).toEqual(['loading', 'seeking', 'ready']);
    expect(failures).toEqual([
      [boom, 'loading'],
      [boom, 'seeking'],
      [boom, 'ready'],
    ]);
  });
});

describe('destroy', () => {
  it('rejects what is pending and removes the page', async () => {
    const harness = createHarness();
    const player = await createPlayer(harness.container, { runtime });
    await player.load(pinned, resolve);
    const pending = player.seek(5_000_000);
    player.destroy();
    await expect(pending).rejects.toMatchObject({ code: 'destroyed' });
    expect(harness.container.childNodes).toHaveLength(0);
  });
});

describe('the Custom HTML policy of the host (D36)', () => {
  const typeOf = (data: unknown): string =>
    typeof data === 'object' && data !== null ? String((data as { type?: unknown }).type) : '';
  const loadsOf = (harness: Harness): unknown[] =>
    harness.log
      .filter(({ data }) => typeOf(data) === 'kadrion-player:load')
      .map(({ data }) => (data as { customHtml?: unknown }).customHtml);
  const timeMessages = (harness: Harness) =>
    harness.log.filter(({ data }) => typeOf(data).startsWith('kadrion:time'));
  const placeholderOf = (harness: Harness) =>
    pageView(harness).document.querySelector('[data-kadrion-node="node-custom-html"]');

  it('runs no Custom HTML when the host states no policy: no frame, no time message', async () => {
    const harness = createHarness();
    const player = await createPlayer(harness.container, { runtime });
    players.push(player);
    await player.load(pinned, resolve);
    await player.seek(5_000_000);
    expect(loadsOf(harness)).toEqual([{ mode: 'disabled' }]);
    expect(pageView(harness).document.querySelectorAll('iframe')).toHaveLength(0);
    expect(placeholderOf(harness)?.getAttribute('data-kadrion-custom-html')).toBe('disabled');
    expect(placeholderOf(harness)?.childNodes).toHaveLength(0);
    expect(timeMessages(harness)).toEqual([]);
    expect(player.getState()).toMatchObject({ status: 'ready', timeUs: 5_000_000, error: null });
  });

  it('treats an explicit disabled policy as the default', async () => {
    const harness = createHarness();
    const player = await started(harness, { customHtml: { mode: 'disabled' } });
    await player.load(pinned, resolve);
    expect(loadsOf(harness)).toEqual([{ mode: 'disabled' }]);
    expect(pageView(harness).document.querySelectorAll('iframe')).toHaveLength(0);
  });

  it('runs Custom HTML only when trusted explicitly: sandboxed, and on the time protocol', async () => {
    const harness = createHarness();
    const player = await started(harness, { customHtml: { mode: 'trusted' } });
    await player.load(pinned, resolve);
    await player.seek(2_500_000);
    expect(loadsOf(harness)).toEqual([{ mode: 'trusted' }]);
    const frames = pageView(harness).document.querySelectorAll('iframe');
    expect(frames).toHaveLength(1);
    expect(frames[0]?.getAttribute('sandbox')).toBe('allow-scripts');
    const answered = timeMessages(harness).map(({ data }) => {
      const { type, timeUs } = data as { type: string; timeUs: number };
      return `${type} ${String(timeUs)}`;
    });
    expect(answered).toContain('kadrion:time 2500000');
    expect(answered).toContain('kadrion:time-ack 2500000');
    expect(shownTree(harness)).toStrictEqual(expectedTree(2_500_000));
  });

  it.each<[string, unknown]>([
    ['null', null],
    ['a boolean', true],
    ['a string', 'trusted'],
    ['an empty object', {}],
    ['an unknown mode', { mode: 'all' }],
    ['an extra key', { mode: 'trusted', elementIds: [] }],
    ['an array', [{ mode: 'trusted' }]],
    [
      'a getter instead of a value',
      {
        get mode() {
          return 'trusted';
        },
      },
    ],
    ['a symbol key beside it', { mode: 'trusted', [Symbol('extra')]: 1 }],
  ])('refuses %s as the policy before the render page exists', async (_, customHtml) => {
    const harness = createHarness();
    await expect(
      createPlayer(harness.container, {
        runtime,
        customHtml: customHtml as { mode: 'trusted' },
      }),
    ).rejects.toMatchObject({ code: 'invalid-options' });
    expect(harness.container.childNodes).toHaveLength(0);
  });

  it.each<[string, (load: Record<string, unknown>) => void]>([
    ['no policy', (load) => delete load.customHtml],
    ['an unknown mode', (load) => (load.customHtml = { mode: 'all' })],
    ['an extra key in the policy', (load) => (load.customHtml = { mode: 'trusted', ids: [] })],
  ])('lets the page ignore a load with %s', async (_, change) => {
    const harness = createHarness();
    const player = await started(harness, { customHtml: { mode: 'disabled' } });
    await player.load(pinned, resolve);
    const view = pageView(harness) as unknown as Window;
    const sent = harness.log.find(({ data }) => typeOf(data) === 'kadrion-player:load');
    const load = { ...(sent?.data as Record<string, unknown>), requestId: 97 };
    change(load);
    await harness.deliver(view, load, harness.parentOf(view));
    await harness.settle();
    await sleep(20);
    await harness.settle();
    const answered = (requestId: number) =>
      harness.log.filter(
        ({ data }) =>
          typeOf(data) === 'kadrion-player:result' &&
          (data as { requestId?: number }).requestId === requestId,
      );
    expect(answered(97)).toEqual([]);
    expect(pageView(harness).document.querySelectorAll('iframe')).toHaveLength(0);
    // The same load without the change is served, so only the change was refused.
    await harness.deliver(
      view,
      { ...(sent?.data as Record<string, unknown>), requestId: 96 },
      harness.parentOf(view),
    );
    await harness.settle();
    await sleep(20);
    await harness.settle();
    expect(answered(96)).toHaveLength(1);
  });

  it('keeps invalid-options as its own code when the page reports it (D25.7)', () => {
    expect(playerCode('invalid-options')).toBe('invalid-options');
    expect(playerCode('custom-html-refused')).toBe('custom-html-refused');
    expect(playerCode('invalid-option')).toBe('page-error');
  });

  it('removes the page, the element frames, and its message listener on destroy', async () => {
    const harness = createHarness();
    const listeners = new Set<unknown>();
    const view = harness.window as unknown as Window;
    const add = view.addEventListener.bind(view);
    const remove = view.removeEventListener.bind(view);
    view.addEventListener = ((type: string, listener: unknown, ...rest: never[]) => {
      if (type === 'message') listeners.add(listener);
      add(type, listener as EventListener, ...rest);
    }) as typeof view.addEventListener;
    view.removeEventListener = ((type: string, listener: unknown, ...rest: never[]) => {
      if (type === 'message') listeners.delete(listener);
      remove(type, listener as EventListener, ...rest);
    }) as typeof view.removeEventListener;
    const player = await started(harness, { customHtml: { mode: 'trusted' } });
    await player.load(pinned, resolve);
    expect(pageView(harness).document.querySelectorAll('iframe')).toHaveLength(1);
    expect(listeners.size).toBe(1);
    player.destroy();
    expect(harness.container.childNodes).toHaveLength(0);
    expect(listeners.size).toBe(0);
    await expect(player.seek(0)).rejects.toMatchObject({ code: 'destroyed' });
  });
});

describe('video in the host window (D51)', () => {
  /** 75 frames at 25 fps, a sync sample every 25, luma 16 + the frame's index. */
  const samples = Array.from({ length: 75 }, (_, at) => ({
    data: new Uint8Array([16 + at, at]),
    duration: 40,
    sync: at % 25 === 0,
  }));
  const mp4 = testMp4({ width: 32, height: 16, timescale: 1000, samples });
  const videoBytes: Readonly<Record<string, PlayerAsset>> = {
    'asset-video': { bytes: mp4, mediaType: 'video/mp4' },
    'asset-image': { bytes: image, mediaType: 'image/png' },
  };
  const videoResolve = resolverOf(videoBytes);
  let videoDocument: unknown;

  const withVideoDocument = async (edit: (draft: VideoDraft) => void = () => undefined) => {
    const draft = (await pinnedTo(videoComposition, videoBytes)) as VideoDraft;
    edit(draft);
    return draft;
  };

  /** The luma of the flat frame the stand-in decoder gives for presentation frame `index`. */
  const expectedPng = async (index: number): Promise<string> => {
    const luma = 16 + index;
    const rgb = yuv420ToRgb(
      {
        width: 32,
        height: 16,
        y: new Uint8Array(32 * 16).fill(luma),
        yStride: 32,
        u: new Uint8Array(16 * 8).fill(128),
        uStride: 16,
        v: new Uint8Array(16 * 8).fill(128),
        vStride: 16,
      },
      'bt601',
      false,
    );
    const png = await encodePng({ CompressionStream }, 32, 16, rgb);
    return `data:image/png;base64,${Buffer.from(png).toString('base64')}`;
  };

  const sourceOf = (harness: Harness, nodeId: string): string | null =>
    pageView(harness)
      .document.querySelector(`[data-kadrion-node="${nodeId}"]`)
      ?.getAttribute('src') ?? null;

  const sent = (harness: Harness) =>
    harness.log.filter((delivery) => delivery.target === (pageView(harness) as unknown as Window));

  it('shows the source frame of every active video node, decoded and converted in the host window', async () => {
    videoDocument = await withVideoDocument();
    const harness = createHarness();
    const log = installCodecs(harness.window);
    const player = await started(harness);
    await player.load(videoDocument, videoResolve);
    await player.seek(1_000_000);
    // The rule of D49.5 at 25 fps: full 1.0 s → 25; cover 1.5 s → 37; contain 0.5 + 1.0 s → 37.
    expect(sourceOf(harness, 'node-video-full')).toBe(await expectedPng(25));
    expect(sourceOf(harness, 'node-video-cover')).toBe(await expectedPng(37));
    expect(sourceOf(harness, 'node-video-contain')).toBe(await expectedPng(37));
    expect(log.configured.at(-1)).toMatchObject({
      codec: 'avc1.42001e',
      codedWidth: 32,
      codedHeight: 16,
      hardwareAcceleration: 'prefer-software',
    });
    // The page received the frames with the seek, and the video bytes never.
    const seekMessage = sent(harness).at(-1)?.data as {
      videoFrames: { nodeId: string; mediaType: string }[];
    };
    expect(seekMessage.videoFrames.map(({ nodeId, mediaType }) => [nodeId, mediaType])).toEqual([
      ['node-video-full', 'image/png'],
      ['node-video-cover', 'image/png'],
      ['node-video-contain', 'image/png'],
    ]);
    const load = sent(harness).find(
      (delivery) => (delivery.data as { type?: string }).type === 'kadrion-player:load',
    )?.data as { assets: { id: string }[] };
    expect(load.assets.map(({ id }) => id)).toEqual(['asset-image']);
  });

  it('decodes from the sync sample before the frame, so a frame does not depend on the frames before it', async () => {
    videoDocument = await withVideoDocument();
    const harness = createHarness();
    const log = installCodecs(harness.window);
    const player = await started(harness);
    await player.load(videoDocument, videoResolve);
    await player.seek(1_500_000);
    const later = sourceOf(harness, 'node-video-full');
    log.decoded.length = 0;
    await player.seek(400_000);
    await player.seek(1_500_000);
    expect(sourceOf(harness, 'node-video-full')).toBe(later);
    // Frame 10 (0.4 s) decodes 0..10; frame 37 is kept from before and not decoded again.
    expect(
      log.decoded.filter(({ type }) => type === 'key').map(({ first }) => first - 16),
    ).toContain(0);
    const fresh = createHarness();
    const freshLog = installCodecs(fresh.window);
    const other = await started(fresh);
    await other.load(videoDocument, videoResolve);
    freshLog.decoded.length = 0;
    await other.seek(1_500_000);
    expect(sourceOf(fresh, 'node-video-full')).toBe(later);
    const keys = freshLog.decoded
      .filter(({ type }) => type === 'key')
      .map(({ first }) => first - 16);
    expect(keys).toEqual([25, 50]);
  });

  it('shows a clip backwards from the run cache, decoding each group of pictures once (D82.4)', async () => {
    videoDocument = await withVideoDocument();
    const harness = createHarness();
    const log = installCodecs(harness.window);
    const player = await started(harness);
    await player.load(videoDocument, videoResolve);
    log.decoded.length = 0;
    // node-video-full shows frame i at i · 40 ms; from frame 49 back to frame 25, as a reversed
    // clip asks; node-video-cover and node-video-contain show frame i + 12.
    for (let frame = 49; frame >= 25; frame -= 1) {
      await player.seek(frame * 40_000);
      expect(sourceOf(harness, 'node-video-full')).toBe(await expectedPng(frame));
      expect(sourceOf(harness, 'node-video-cover')).toBe(await expectedPng(frame + 12));
    }
    // One run from the IDR at 25 up to 49 and one from the IDR at 50 up to 61; every
    // other frame came from the cache, with the pixels of a frame decoded afresh.
    expect(log.decoded.filter(({ type }) => type === 'key').map(({ first }) => first - 16)).toEqual(
      [25, 50],
    );
    expect(log.decoded).toHaveLength(25 + 12);
  });

  it('passes over a sync sample that holds no IDR picture, for the IDR sample before it (D79.5)', async () => {
    // The sync sample at frame 25 is only a recovery point: a decode cannot start there.
    const recovery = testMp4({
      width: 32,
      height: 16,
      timescale: 1000,
      samples: samples.map((sample, at) => (at === 25 ? { ...sample, idr: false } : sample)),
    });
    const bytes: Readonly<Record<string, PlayerAsset>> = {
      ...videoBytes,
      'asset-video': { bytes: recovery, mediaType: 'video/mp4' },
    };
    const draft = (await pinnedTo(videoComposition, bytes)) as VideoDraft;
    const harness = createHarness();
    const log = installCodecs(harness.window);
    const player = await started(harness);
    await player.load(draft, resolverOf(bytes));
    log.decoded.length = 0;
    await player.seek(1_000_000);
    // Frame 25 of node-video-full decodes from frame 0, every chunk after the first a delta.
    const full = log.decoded.slice(0, 26);
    expect(full.map(({ first }) => first - 16)).toEqual(Array.from({ length: 26 }, (_, at) => at));
    expect(full.filter(({ type }) => type === 'key')).toHaveLength(1);
    expect(sourceOf(harness, 'node-video-full')).toBe(await expectedPng(25));
  });

  it('removes the frame of a video node that is not active', async () => {
    videoDocument = await withVideoDocument();
    const harness = createHarness();
    installCodecs(harness.window);
    const player = await started(harness);
    await player.load(videoDocument, videoResolve);
    await player.seek(1_000_000);
    expect(sourceOf(harness, 'node-video-contain')).not.toBeNull();
    await player.seek(1_600_000);
    expect(sourceOf(harness, 'node-video-contain')).toBeNull();
    const seekMessage = sent(harness).at(-1)?.data as { videoFrames: { nodeId: string }[] };
    expect(seekMessage.videoFrames.map(({ nodeId }) => nodeId)).toEqual([
      'node-video-full',
      'node-video-cover',
    ]);
  });

  it('takes a video as a Blob, verified chunk by chunk, and refuses a Blob for anything else', async () => {
    videoDocument = await withVideoDocument();
    const harness = createHarness();
    installCodecs(harness.window);
    const player = await started(harness);
    const blobs =
      (map: Readonly<Record<string, unknown>>): PlayerAssetResolver =>
      (request) =>
        (map[request.id] ?? null) as ReturnType<PlayerAssetResolver>;
    await player.load(
      videoDocument,
      blobs({
        ...videoBytes,
        'asset-video': {
          blob: new harness.window.Blob([mp4.slice().buffer]),
          mediaType: 'video/mp4',
        },
      }),
    );
    await player.seek(1_000_000);
    expect(sourceOf(harness, 'node-video-full')).toBe(await expectedPng(25));
    const tampered = mp4.slice();
    tampered[tampered.length - 1] = (tampered.at(-1) ?? 0) ^ 1;
    await expect(
      player.load(
        videoDocument,
        blobs({
          ...videoBytes,
          'asset-video': {
            blob: new harness.window.Blob([tampered.buffer]),
            mediaType: 'video/mp4',
          },
        }),
      ),
    ).rejects.toMatchObject({ code: 'asset-hash-mismatch' });
    await expect(
      player.load(
        videoDocument,
        blobs({
          ...videoBytes,
          'asset-image': {
            blob: new harness.window.Blob([image.slice().buffer]),
            mediaType: 'image/png',
          },
        }),
      ),
    ).rejects.toMatchObject({ code: 'asset-invalid' });
    await expect(
      player.load(
        videoDocument,
        blobs({
          ...videoBytes,
          'asset-video': {
            blob: new harness.window.Blob([mp4.slice().buffer]),
            mediaType: 'image/png',
          },
        }),
      ),
    ).rejects.toMatchObject({ code: 'asset-invalid' });
  });

  it.each([
    [
      'a source range past the end of the video',
      (draft: VideoDraft) => {
        nodeOf(draft, 'node-video-cover').sourceStartUs = 1_500_000;
      },
      'source-range-exceeded',
    ],
  ])('refuses %s before the first frame, sending the page nothing', async (_, edit, code) => {
    const document = await withVideoDocument(edit);
    const harness = createHarness();
    installCodecs(harness.window);
    const player = await started(harness);
    await expect(player.load(document, videoResolve)).rejects.toMatchObject({ code });
    await harness.settle();
    expect(sent(harness)).toEqual([]);
  });

  it('refuses video in a window without a decoder for it, before the first frame', async () => {
    videoDocument = await withVideoDocument();
    const bare = createHarness();
    const player = await started(bare);
    await expect(player.load(videoDocument, videoResolve)).rejects.toMatchObject({
      code: 'video-unsupported',
    });
    const refusing = createHarness();
    installCodecs(refusing.window, { supported: false });
    const other = await started(refusing);
    await expect(other.load(videoDocument, videoResolve)).rejects.toMatchObject({
      code: 'video-unsupported',
    });
    expect(sent(refusing)).toEqual([]);
  });

  it('verifies a video asset that no node shows, but does not read it', async () => {
    const junk = new Uint8Array([1, 2, 3]);
    const document = await withVideoDocument((draft) => {
      draft.assets.push({ id: 'asset-spare', type: 'video', contentHash: nodeHash(junk) });
    });
    const harness = createHarness();
    installCodecs(harness.window);
    const player = await started(harness);
    await player.load(
      document,
      resolverOf({ ...videoBytes, 'asset-spare': { bytes: junk, mediaType: 'video/mp4' } }),
    );
    expect(player.getState()).toMatchObject({ status: 'ready', timeUs: 0 });
  });

  it('prepares a video before any document uses it: its facts, and no second request (D51.5)', async () => {
    videoDocument = await withVideoDocument();
    const harness = createHarness();
    installCodecs(harness.window);
    const player = await started(harness);
    const contentHash = nodeHash(mp4);
    const asked: PlayerAssetRequest[] = [];
    const facts = await player.prepareVideo(
      { id: 'asset-video', type: 'video', contentHash },
      resolverOf(videoBytes, asked),
    );
    expect(facts).toEqual({
      type: 'video',
      durationUs: 3_000_000,
      width: 32,
      height: 16,
      frames: 75,
    });
    expect(Object.isFrozen(facts)).toBe(true);
    asked.length = 0;
    await player.load(videoDocument, resolverOf(videoBytes, asked));
    expect(asked.map(({ id }) => id)).toEqual(['asset-image']);
    asked.length = 0;
    await player.update(videoDocument, resolverOf(videoBytes, asked));
    expect(asked).toEqual([]);
    await expect(
      player.prepareVideo({ id: 'x', type: 'image', contentHash } as never, videoResolve),
    ).rejects.toMatchObject({ code: 'invalid-options' });
    await expect(
      player.prepareVideo(
        { id: 'x', type: 'video', contentHash: nodeHash(new Uint8Array([9])) },
        resolverOf({ x: { bytes: new Uint8Array([9]), mediaType: 'video/mp4' } }),
      ),
    ).rejects.toMatchObject({ code: 'video-unsupported' });
  });

  it('brings an edit of a video node to the preview at the time shown (D44)', async () => {
    videoDocument = await withVideoDocument();
    const harness = createHarness();
    installCodecs(harness.window);
    const player = await started(harness);
    await player.load(videoDocument, videoResolve);
    await player.seek(1_000_000);
    const moved = await withVideoDocument((draft) => {
      nodeOf(draft, 'node-video-full').sourceStartUs = 400_000;
    });
    await player.update(moved, videoResolve);
    expect(sourceOf(harness, 'node-video-full')).toBe(await expectedPng(35));
  });

  /** An alpha for the video above: as many frames on the same grid, full range, luma 200 - index. */
  const matteOf = (options: Partial<Parameters<typeof testMp4>[0]> = {}, count = 75) =>
    testMp4({
      width: 32,
      height: 16,
      timescale: 1000,
      samples: Array.from({ length: count }, (_, at) => ({
        data: new Uint8Array([200 - at, at]),
        duration: 40,
        sync: at % 25 === 0,
      })),
      sps: { vui: { fullRange: true } },
      ...options,
    });
  const matte = matteOf();

  /** The video document with `alphaOf` nodes cut out by the asset `asset-alpha` of `bytes`. */
  const cutOutDocument = async (bytes: Uint8Array, alphaOf: readonly string[]) => {
    const all = { ...videoBytes, 'asset-alpha': { bytes, mediaType: 'video/mp4' } };
    const draft = (await pinnedTo(videoComposition, videoBytes)) as VideoDraft;
    draft.assets.push({ id: 'asset-alpha', type: 'video', contentHash: nodeHash(bytes) });
    for (const id of alphaOf) {
      (nodeOf(draft, id) as { alpha?: unknown }).alpha = { kind: 'video', assetId: 'asset-alpha' };
    }
    return { document: draft as unknown, all };
  };

  /** The merged frame of D99.4 for frame `index` of the stand-in pair, as the page's source. */
  const expectedCutOut = async (index: number): Promise<string> => {
    const rgb = yuv420ToRgb(
      {
        width: 32,
        height: 16,
        y: new Uint8Array(32 * 16).fill(16 + index),
        yStride: 32,
        u: new Uint8Array(16 * 8).fill(128),
        uStride: 16,
        v: new Uint8Array(16 * 8).fill(128),
        vStride: 16,
      },
      'bt601',
      false,
    );
    const rgba = new Uint8Array(32 * 16 * 4);
    for (let at = 0; at < 32 * 16; at += 1) {
      rgba.set(rgb.subarray(at * 3, at * 3 + 3), at * 4);
      rgba[at * 4 + 3] = 200 - index;
    }
    const png = await encodePng({ CompressionStream }, 32, 16, rgba, 4);
    // Colour type 6: eight bits each of red, green, blue, and straight alpha.
    expect([png[24], png[25]]).toEqual([8, 6]);
    return `data:image/png;base64,${Buffer.from(png).toString('base64')}`;
  };

  it('merges the frame of a node with alpha from the picture and the luma of its alpha asset, in a PNG of colour type 6 (D99.6)', async () => {
    const { document, all } = await cutOutDocument(matte, [
      'node-video-full',
      'node-video-contain',
    ]);
    const harness = createHarness();
    const log = installCodecs(harness.window);
    const player = await started(harness);
    const asked: PlayerAssetRequest[] = [];
    await player.load(document, resolverOf(all, asked));
    // The alpha asset is asked for once and verified as any video, and is not sent to the page.
    expect(asked.map(({ id }) => id).sort()).toEqual(['asset-alpha', 'asset-image', 'asset-video']);
    expect(asked.find(({ id }) => id === 'asset-alpha')?.contentHash).toBe(nodeHash(matte));
    const load = sent(harness).find(
      (delivery) => (delivery.data as { type?: string }).type === 'kadrion-player:load',
    )?.data as { assets: { id: string }[] };
    expect(load.assets.map(({ id }) => id)).toEqual(['asset-image']);
    await player.seek(1_000_000);
    expect(sourceOf(harness, 'node-video-full')).toBe(await expectedCutOut(25));
    // One picture with and without alpha at one index: the frames are kept by the pair.
    expect(sourceOf(harness, 'node-video-cover')).toBe(await expectedPng(37));
    expect(sourceOf(harness, 'node-video-contain')).toBe(await expectedCutOut(37));
    const seekMessage = sent(harness).at(-1)?.data as {
      videoFrames: { nodeId: string; mediaType: string }[];
    };
    expect(seekMessage.videoFrames.map(({ nodeId, mediaType }) => [nodeId, mediaType])).toEqual([
      ['node-video-full', 'image/png'],
      ['node-video-cover', 'image/png'],
      ['node-video-contain', 'image/png'],
    ]);
    // Both assets were decoded: the picture's samples start at 16, the alpha's end at 200.
    const firsts = new Set(log.decoded.map(({ first }) => first));
    expect(firsts.has(16 + 25)).toBe(true);
    expect(firsts.has(200 - 25)).toBe(true);
    // A frame shown again, and a frame sought after others, are the same bytes.
    await player.seek(400_000);
    expect(sourceOf(harness, 'node-video-full')).toBe(await expectedCutOut(10));
    await player.seek(1_000_000);
    expect(sourceOf(harness, 'node-video-full')).toBe(await expectedCutOut(25));
    expect(sourceOf(harness, 'node-video-cover')).toBe(await expectedPng(37));
  });

  it.each([
    ['one frame less', () => matteOf({}, 74), ['frames']],
    ['another size', () => matteOf({ width: 16, height: 8 }), ['size']],
    ['limited range', () => matteOf({ sps: {} }), ['range']],
    [
      'another size and limited range',
      () => matteOf({ width: 16, height: 8, sps: {} }),
      ['size', 'range'],
    ],
  ])(
    'refuses an alpha asset of %s on a load and on an update, with the reasons and the words of the Producer (D99.3)',
    async (_, make, reasons) => {
      const wrong = make();
      const { document, all } = await cutOutDocument(wrong, [
        'node-video-cover',
        'node-video-contain',
      ]);
      const failure = {
        code: 'video-alpha-invalid',
        message: `node-video-cover: the alpha "asset-alpha" (${nodeHash(wrong)}) does not fit the picture "asset-video": ${reasons.join(', ')} (D99.3).`,
        details: reasons,
        asset: { id: 'asset-alpha', contentHash: nodeHash(wrong) },
      };
      const harness = createHarness();
      installCodecs(harness.window);
      const player = await started(harness);
      await expect(player.load(document, resolverOf(all))).rejects.toMatchObject(failure);
      await harness.settle();
      expect(sent(harness)).toEqual([]);
      // The same document without alpha is shown, and an update that adds the pair is refused
      // as any update whose assets fail: nothing is sent, and nothing stays loaded (D44).
      videoDocument = await withVideoDocument();
      await player.load(videoDocument, videoResolve);
      await player.seek(1_000_000);
      const before = sourceOf(harness, 'node-video-cover');
      await expect(player.update(document, resolverOf(all))).rejects.toMatchObject(failure);
      expect(sourceOf(harness, 'node-video-cover')).toBe(before);
      expect(player.getState()).toMatchObject({
        status: 'error',
        timeUs: null,
        error: { code: 'video-alpha-invalid' },
      });
    },
  );

  it('names the alpha asset in what fails of it: missing, other bytes, a range past its end', async () => {
    const { document, all } = await cutOutDocument(matte, ['node-video-full']);
    const harness = createHarness();
    installCodecs(harness.window);
    const player = await started(harness);
    const asset = { id: 'asset-alpha', contentHash: nodeHash(matte) };
    await expect(player.load(document, videoResolve)).rejects.toMatchObject({
      code: 'asset-missing',
      asset,
    });
    const tampered = matte.slice();
    tampered[tampered.length - 1] = (tampered.at(-1) ?? 0) ^ 1;
    await expect(
      player.load(
        document,
        resolverOf({ ...all, 'asset-alpha': { bytes: tampered, mediaType: 'video/mp4' } }),
      ),
    ).rejects.toMatchObject({ code: 'asset-hash-mismatch', asset });
    const junk = new Uint8Array([1, 2, 3]);
    const unread = await cutOutDocument(junk, ['node-video-full']);
    await expect(player.load(unread.document, resolverOf(unread.all))).rejects.toMatchObject({
      code: 'video-unsupported',
      asset: { id: 'asset-alpha', contentHash: nodeHash(junk) },
    });
    expect(sent(harness)).toEqual([]);
  });

  /** A stand-in for `ImageBitmap`: its size and the red and the alpha of its first pixel. */
  class TestBitmap {
    readonly width: number;
    readonly height: number;
    readonly red: number;
    /** The alpha of its first pixel. */
    readonly alpha: number;
    closed = false;
    constructor(width: number, height: number, red: number, alpha: number) {
      this.width = width;
      this.height = height;
      this.red = red;
      this.alpha = alpha;
    }
    get [Symbol.toStringTag](): string {
      return 'ImageBitmap';
    }
    close(): void {
      this.closed = true;
    }
  }

  /** Workers that convert as the worker of D87.2 does, in this thread, or fail to start. */
  const installWorkers = (view: object, starts = true): ConvertJob[] => {
    const jobs: ConvertJob[] = [];
    class TestWorker {
      onmessage: ((event: { data: unknown }) => void) | null = null;
      onerror: ((event: Event) => void) | null = null;
      postMessage(message: { id: number; job?: ConvertJob }): void {
        const { id, job } = message;
        if (job !== undefined) jobs.push(job);
        queueMicrotask(() => {
          if (job === undefined) {
            if (starts) this.onmessage?.({ data: { id } });
            else this.onerror?.(new Event('error'));
            return;
          }
          const { width, height, rgba } = shownRgba(job);
          this.onmessage?.({
            data: { id, bitmap: new TestBitmap(width, height, rgba[0] ?? 0, rgba[3] ?? 0) },
          });
        });
      }
      terminate(): void {
        this.onmessage = null;
      }
    }
    Object.defineProperty(view, 'Worker', { configurable: true, value: TestWorker });
    return jobs;
  };

  /** Gives the page's canvases a bitmaprenderer context that records what each was handed. */
  const drawnBitmaps = (harness: Harness): Map<HTMLCanvasElement, TestBitmap> => {
    const drawn = new Map<HTMLCanvasElement, TestBitmap>();
    const page = pageView(harness) as unknown as {
      HTMLCanvasElement: { prototype: { getContext: unknown } };
    };
    page.HTMLCanvasElement.prototype.getContext = function getContext(
      this: HTMLCanvasElement,
      kind: string,
    ) {
      if (kind !== 'bitmaprenderer') return null;
      return {
        transferFromImageBitmap: (bitmap: TestBitmap) => {
          drawn.set(this, bitmap);
        },
      };
    };
    return drawn;
  };

  /** The red of the flat frame the stand-in decoder gives for presentation frame `index`. */
  const expectedRed = (index: number): number =>
    yuv420ToRgb(
      {
        width: 2,
        height: 2,
        y: new Uint8Array(4).fill(16 + index),
        yStride: 2,
        u: new Uint8Array([128]),
        uStride: 1,
        v: new Uint8Array([128]),
        vStride: 1,
      },
      'bt601',
      false,
    )[0] ?? -1;

  const seeksOf = (harness: Harness) =>
    sent(harness)
      .map(({ data }) => data as { type?: string; timeUs: number; videoFrames: object[] })
      .filter(({ type }) => type === 'kadrion-player:seek');

  /** Plays from 1 s for `ticks` frames of 30 fps, each let land. */
  const playing = async (
    harness: Harness,
    player: Player,
    clock: ReturnType<typeof manualScheduler>,
    ticks: number,
  ): Promise<void> => {
    await player.seek(1_000_000);
    player.play();
    for (let tick = 0; tick < ticks; tick += 1) {
      clock.advance(tick === 0 ? 0 : 100 / 3);
      await harness.settle();
      await sleep(5);
      await harness.settle();
    }
  };

  it('plays from streams converted in workers, draws their bitmaps in a canvas, and shows the sought frame after a pause (D87)', async () => {
    videoDocument = await withVideoDocument();
    const harness = createHarness();
    installCodecs(harness.window);
    const jobs = installWorkers(harness.window);
    const clock = manualScheduler();
    const warnings: PlayerWarning[] = [];
    const player = await started(harness, {
      scheduler: clock.scheduler,
      onWarning: (warning) => warnings.push(warning),
    });
    const drawn = drawnBitmaps(harness);
    await player.load(videoDocument, videoResolve);
    await playing(harness, player, clock, 5);
    expect(warnings).toEqual([]);
    expect(jobs.length).toBeGreaterThan(0);
    const played = seeksOf(harness).filter(({ videoFrames }) =>
      videoFrames.some((entry) => 'bitmap' in entry),
    );
    expect(played.length).toBeGreaterThan(0);
    for (const { videoFrames } of played) {
      expect(videoFrames.map((entry) => Object.keys(entry).sort().join())).toEqual([
        'bitmap,nodeId',
        'bitmap,nodeId',
        'bitmap,nodeId',
      ]);
    }
    // The canvas shows the frame of the rule of D49.5 at the time shown: 25 fps from 0 s.
    const shownAt = player.getState().timeUs ?? -1;
    const full = pageView(harness).document.querySelector(
      '[data-kadrion-node="node-video-full"]',
    ) as HTMLCanvasElement;
    expect(full.localName).toBe('canvas');
    expect([full.width, full.height]).toEqual([32, 16]);
    expect(drawn.get(full)?.red).toBe(expectedRed(Math.floor((shownAt * 25) / 1_000_000)));
    // A pause shows the frame of its time again by the path of D51, as an image.
    // The frame is decoded and encoded again, which takes as long as the machine needs.
    player.pause();
    await vi.waitFor(
      async () => {
        await harness.settle();
        expect(
          seeksOf(harness)
            .at(-1)
            ?.videoFrames.every((entry) => 'mediaType' in entry),
        ).toBe(true);
      },
      { timeout: 10_000, interval: 5 },
    );
    const last = seeksOf(harness).at(-1);
    expect(last?.timeUs).toBe(shownAt);
    expect(last?.videoFrames.every((entry) => 'mediaType' in entry)).toBe(true);
    expect(player.getState()).toMatchObject({ status: 'ready', timeUs: shownAt });
    expect(sourceOf(harness, 'node-video-full')).toBe(
      await expectedPng(Math.floor((shownAt * 25) / 1_000_000)),
    );
  });

  it.each([
    ['on the grid of the picture', 25],
    ['every 10 samples, a grid of its own', 10],
  ])(
    'plays a node with alpha from two streams and one job of a worker for both frames, the IDR samples of the alpha %s (D99.6)',
    async (_, gop) => {
      const own = testMp4({
        width: 32,
        height: 16,
        timescale: 1000,
        samples: Array.from({ length: 75 }, (__, at) => ({
          data: new Uint8Array([200 - at, at]),
          duration: 40,
          sync: at % gop === 0,
        })),
        sps: { vui: { fullRange: true } },
      });
      const { document, all } = await cutOutDocument(own, ['node-video-full']);
      const harness = createHarness();
      const log = installCodecs(harness.window);
      const jobs = installWorkers(harness.window);
      const clock = manualScheduler();
      const warnings: PlayerWarning[] = [];
      const player = await started(harness, {
        scheduler: clock.scheduler,
        onWarning: (warning) => warnings.push(warning),
      });
      const drawn = drawnBitmaps(harness);
      await player.load(document, resolverOf(all));
      log.decoded.length = 0;
      await playing(harness, player, clock, 8);
      expect(warnings).toEqual([]);
      const played = seeksOf(harness).filter(({ videoFrames }) =>
        videoFrames.some((entry) => 'bitmap' in entry),
      );
      expect(played.length).toBeGreaterThan(2);
      for (const { timeUs, videoFrames } of played) {
        // Every node is a bitmap: the node with alpha no longer takes the path of a sought frame.
        expect(
          videoFrames.map((entry) => [
            (entry as { nodeId: string }).nodeId,
            Object.keys(entry).sort().join(),
          ]),
        ).toEqual([
          ['node-video-full', 'bitmap,nodeId'],
          ['node-video-cover', 'bitmap,nodeId'],
          ['node-video-contain', 'bitmap,nodeId'],
        ]);
        // One index for the picture and its alpha: 25 fps from 0 s.
        const index = Math.floor((timeUs * 25) / 1_000_000);
        const [full, cover] = videoFrames as { bitmap: TestBitmap }[];
        expect([full?.bitmap.red, full?.bitmap.alpha], String(timeUs)).toEqual([
          expectedRed(index),
          200 - index,
        ]);
        expect(cover?.bitmap.alpha, String(timeUs)).toBe(255);
      }
      // One job carries both frames: the planes of the picture and the luma plane of the alpha.
      const withAlpha = jobs.filter((job) => job.alpha !== undefined);
      expect(withAlpha.length).toBeGreaterThan(2);
      for (const job of withAlpha) {
        expect(job.alpha).toMatchObject({ width: 32, height: 16 });
        expect(job.alpha?.data[0]).toBe(200 - ((job.data[0] ?? 0) - 16));
      }
      // Beyond the frame the seek before the play decoded (25), the stream over the
      // alpha asset decoded each sample once, forward.
      const beyond = log.decoded
        .map(({ first }) => first)
        .filter((first) => first > 120 && first < 200 - 25);
      expect(beyond.length).toBeGreaterThan(2);
      expect(beyond).toEqual([...new Set(beyond)].sort((x, y) => y - x));
      const shownAt = player.getState().timeUs ?? -1;
      const canvas = pageView(harness).document.querySelector(
        '[data-kadrion-node="node-video-full"]',
      ) as HTMLCanvasElement;
      expect(canvas.localName).toBe('canvas');
      expect(drawn.get(canvas)?.alpha).toBe(200 - Math.floor((shownAt * 25) / 1_000_000));
      // A pause shows the merged frame of its time by the path of a sought frame, as an image.
      player.pause();
      await vi.waitFor(
        async () => {
          await harness.settle();
          expect(
            seeksOf(harness)
              .at(-1)
              ?.videoFrames.every((entry) => 'mediaType' in entry),
          ).toBe(true);
        },
        { timeout: 10_000, interval: 5 },
      );
      expect(sourceOf(harness, 'node-video-full')).toBe(
        await expectedCutOut(Math.floor((shownAt * 25) / 1_000_000)),
      );
    },
  );

  it('keeps the path of a sought frame for a reversed clip with alpha while a film plays (D87.1, D99.6)', async () => {
    const { document, all } = await cutOutDocument(matte, ['node-video-full']);
    (nodeOf(document as VideoDraft, 'node-video-full') as { reverse?: boolean }).reverse = true;
    const harness = createHarness();
    installCodecs(harness.window);
    const jobs = installWorkers(harness.window);
    const clock = manualScheduler();
    const player = await started(harness, { scheduler: clock.scheduler });
    await player.load(document, resolverOf(all));
    await playing(harness, player, clock, 5);
    const played = seeksOf(harness).filter(({ videoFrames }) =>
      videoFrames.some((entry) => 'bitmap' in entry),
    );
    expect(played.length).toBeGreaterThan(0);
    for (const { videoFrames } of played) {
      expect(
        videoFrames.map((entry) => [
          (entry as { nodeId: string }).nodeId,
          Object.keys(entry).sort().join(),
        ]),
      ).toEqual([
        ['node-video-full', 'bytes,mediaType,nodeId'],
        ['node-video-cover', 'bitmap,nodeId'],
        ['node-video-contain', 'bitmap,nodeId'],
      ]);
      const [full] = videoFrames as { bytes: ArrayBuffer | Uint8Array }[];
      // Colour type 6: the merged frame of the sought path.
      expect(new Uint8Array(full?.bytes ?? new Uint8Array())[25]).toBe(6);
    }
    expect(jobs.some((job) => job.alpha !== undefined)).toBe(false);
  });

  it('plays by the path of D51 and warns once where the window makes no worker (D87.2)', async () => {
    videoDocument = await withVideoDocument();
    for (const install of [() => undefined, (view: object) => installWorkers(view, false)]) {
      const harness = createHarness();
      installCodecs(harness.window);
      install(harness.window);
      const clock = manualScheduler();
      const warnings: PlayerWarning[] = [];
      const player = await started(harness, {
        scheduler: clock.scheduler,
        onWarning: (warning) => {
          warnings.push(warning);
          throw new Error('A handler that throws changes nothing.');
        },
      });
      await player.load(videoDocument, videoResolve);
      await playing(harness, player, clock, 3);
      player.pause();
      await playing(harness, player, clock, 3);
      expect(warnings).toEqual([
        { code: 'video-workers-unavailable', message: expect.any(String) as string },
      ]);
      expect(player.getState().status).toBe('playing');
      const seeks = seeksOf(harness);
      expect(seeks.length).toBeGreaterThan(4);
      for (const { videoFrames } of seeks) {
        expect(videoFrames.every((entry) => 'mediaType' in entry)).toBe(true);
      }
    }
  });

  // --- a video a definition places (D104.3) ----------------------------------------

  /** A stand-in source of 75 frames at 25 fps whose luma is `base` + the frame's index. */
  const sourceOf75 = (base: number) =>
    testMp4({
      width: 32,
      height: 16,
      timescale: 1000,
      samples: Array.from({ length: 75 }, (_, at) => ({
        data: new Uint8Array([base + at, at]),
        duration: 40,
        sync: at % 25 === 0,
      })),
    });
  /** The lumas of the stand-ins: the fixture's video, the green screen, and the clip with sound. */
  const GREEN = 100;
  const SOUND = 50;
  const placedBytes: Readonly<Record<string, PlayerAsset>> = {
    ...bytesOf,
    'asset-video': { bytes: mp4, mediaType: 'video/mp4' },
    'asset-video-green': { bytes: sourceOf75(GREEN), mediaType: 'video/mp4' },
    'asset-video-alpha': { bytes: matte, mediaType: 'video/mp4' },
    'asset-video-sound': { bytes: sourceOf75(SOUND), mediaType: 'video/mp4' },
  };
  /** The eight placed videos of the comparison composition, in the order of `placedVideos`. */
  const PLACED = [
    'cmp-a/cmp-left',
    'cmp-a/cmp-right',
    'cmp-b/cmp-left',
    'cmp-b/cmp-right',
    'cmp-c/cmp-left-cut',
    'cmp-c/cmp-right',
    'cmp-d/cmp-left',
    'cmp-d/cmp-right-fast',
  ];
  const placedDocument = () => pinnedTo(comparisonComposition, placedBytes);

  /** The page's source of a flat frame of luma `luma` of the stand-in decoder. */
  const flatPng = async (luma: number): Promise<string> => expectedPng(luma - 16);

  it('shows every video a definition places, named by its path, at the source time of its holder (D104.3)', async () => {
    const harness = createHarness();
    installCodecs(harness.window);
    const player = await started(harness);
    const asked: PlayerAssetRequest[] = [];
    await player.load(await placedDocument(), resolverOf(placedBytes, asked));
    // Each asset is asked for once, however many placements show it; none reaches the page.
    expect(asked.map(({ id }) => id).sort()).toEqual([
      'asset-font',
      'asset-video',
      'asset-video-alpha',
      'asset-video-green',
      'asset-video-sound',
    ]);
    await player.seek(1_200_000);
    const seekMessage = sent(harness).at(-1)?.data as {
      videoFrames: { nodeId: string; mediaType: string }[];
    };
    expect(seekMessage.videoFrames.map(({ nodeId }) => nodeId)).toEqual(PLACED);
    // cmp-a and cmp-c show their definition at 1.2 s, cmp-b from 0.5 s at 0.7 s, and cmp-d
    // from 1 s with a source start of 0.3 s at 0.5 s, its right video at speed 2 at 1 s.
    expect(sourceOf(harness, 'cmp-a/cmp-left')).toBe(await expectedPng(30));
    expect(sourceOf(harness, 'cmp-a/cmp-right')).toBe(await flatPng(GREEN + 30));
    expect(sourceOf(harness, 'cmp-b/cmp-left')).toBe(await flatPng(GREEN + 17));
    expect(sourceOf(harness, 'cmp-b/cmp-right')).toBe(await expectedPng(17));
    expect(sourceOf(harness, 'cmp-c/cmp-left-cut')).toBe(await expectedCutOut(30));
    expect(sourceOf(harness, 'cmp-c/cmp-right')).toBe(await flatPng(GREEN + 30));
    expect(sourceOf(harness, 'cmp-d/cmp-left')).toBe(await flatPng(GREEN + 12));
    expect(sourceOf(harness, 'cmp-d/cmp-right-fast')).toBe(await flatPng(SOUND + 25));
    // Before cmp-d starts, its placements ask for no frame and show none.
    await player.seek(600_000);
    const before = sent(harness).at(-1)?.data as { videoFrames: { nodeId: string }[] };
    expect(before.videoFrames.map(({ nodeId }) => nodeId)).toEqual(PLACED.slice(0, 6));
    expect(sourceOf(harness, 'cmp-d/cmp-left')).toBeNull();
    expect(sourceOf(harness, 'cmp-d/cmp-right-fast')).toBeNull();
    expect(sourceOf(harness, 'cmp-b/cmp-right')).toBe(await expectedPng(2));
  });

  it('decodes a source that two placements show once for sought frames, and keeps the frames of each placement by its path (D82.4, D104.3)', async () => {
    const harness = createHarness();
    const log = installCodecs(harness.window);
    const player = await started(harness);
    await player.load(await placedDocument(), resolverOf(placedBytes));
    log.decoded.length = 0;
    await player.seek(1_200_000);
    /** How many samples of the fixture's video were decoded, by luma: 16 + the frame's index. */
    const ofVideo = (from: number, to: number) =>
      log.decoded.filter(({ first }) => first >= 16 + from && first <= 16 + to).length;
    // cmp-a/cmp-left and cmp-c/cmp-left-cut show frame 30 of one source: one run from the IDR
    // at 25; cmp-b/cmp-right shows its frame 17: one run from the IDR at 0.
    expect(ofVideo(25, 30)).toBe(6);
    expect(ofVideo(0, 17)).toBe(18);
    // Elsewhere and back: the frames each placement showed are kept by its path.
    await player.seek(1_240_000);
    const decoded = log.decoded.length;
    await player.seek(1_200_000);
    expect(log.decoded).toHaveLength(decoded);
    expect(sourceOf(harness, 'cmp-a/cmp-left')).toBe(await expectedPng(30));
    expect(sourceOf(harness, 'cmp-b/cmp-right')).toBe(await expectedPng(17));
    expect(sourceOf(harness, 'cmp-c/cmp-left-cut')).toBe(await expectedCutOut(30));
  });

  it('refuses a placement that samples past its source, named by its path, on a load and on an update (D49.6, D104.3)', async () => {
    // A clip of 1.6 s, where cmp-d's video at speed 2 samples up to 2.8 s of its source.
    const short = testMp4({
      width: 32,
      height: 16,
      timescale: 1000,
      samples: Array.from({ length: 40 }, (_, at) => ({
        data: new Uint8Array([SOUND + at, at]),
        duration: 40,
        sync: at % 25 === 0,
      })),
    });
    const bytes = { ...placedBytes, 'asset-video-sound': { bytes: short, mediaType: 'video/mp4' } };
    const document = await pinnedTo(comparisonComposition, bytes);
    const failure = {
      code: 'source-range-exceeded',
      message: expect.stringMatching(/^cmp-d\/cmp-right-fast: samples /) as string,
      asset: { id: 'asset-video-sound', contentHash: nodeHash(short) },
    };
    const harness = createHarness();
    installCodecs(harness.window);
    const player = await started(harness);
    await expect(player.load(document, resolverOf(bytes))).rejects.toMatchObject(failure);
    await player.load(await placedDocument(), resolverOf(placedBytes));
    await expect(player.update(document, resolverOf(bytes))).rejects.toMatchObject(failure);
  });

  it('plays every placement from a stream of its own, named by its path (D87.1, D104.3)', async () => {
    const harness = createHarness();
    installCodecs(harness.window);
    installWorkers(harness.window);
    const clock = manualScheduler();
    const warnings: PlayerWarning[] = [];
    const player = await started(harness, {
      scheduler: clock.scheduler,
      onWarning: (warning) => warnings.push(warning),
    });
    const drawn = drawnBitmaps(harness);
    await player.load(await placedDocument(), resolverOf(placedBytes));
    await playing(harness, player, clock, 5);
    expect(warnings).toEqual([]);
    const played = seeksOf(harness).filter(({ videoFrames }) =>
      videoFrames.some((entry) => 'bitmap' in entry),
    );
    expect(played.length).toBeGreaterThan(0);
    for (const { videoFrames } of played) {
      expect(
        videoFrames.map((entry) => [
          (entry as { nodeId: string }).nodeId,
          Object.keys(entry).sort().join(),
        ]),
      ).toEqual(PLACED.map((path) => [path, 'bitmap,nodeId']));
    }
    // One source at two times: cmp-a shows its definition at the film's time, cmp-b 0.5 s
    // behind, each from its own stream.
    const shownAt = player.getState().timeUs ?? -1;
    const canvasOf = (path: string) =>
      pageView(harness).document.querySelector(
        `[data-kadrion-node="${path}"]`,
      ) as HTMLCanvasElement;
    expect(canvasOf('cmp-a/cmp-left').localName).toBe('canvas');
    expect(drawn.get(canvasOf('cmp-a/cmp-left'))?.red).toBe(
      expectedRed(Math.floor((shownAt * 25) / 1_000_000)),
    );
    expect(drawn.get(canvasOf('cmp-b/cmp-right'))?.red).toBe(
      expectedRed(Math.floor(((shownAt - 500_000) * 25) / 1_000_000)),
    );
  });
});

interface VideoDraft {
  assets: { id: string; type: string; contentHash: string }[];
  scenes: {
    nodes: {
      id: string;
      sourceStartUs?: number;
      children?: { id: string; sourceStartUs?: number }[];
    }[];
  }[];
}

function nodeOf(draft: VideoDraft, id: string): { sourceStartUs?: number } {
  for (const node of draft.scenes[0]?.nodes ?? []) {
    if (node.id === id) return node;
    for (const child of node.children ?? []) if (child.id === id) return child;
  }
  throw new Error(`No node ${id}.`);
}

function nodeHash(bytes: Uint8Array): string {
  return `sha256:${createHash('sha256').update(bytes).digest('hex')}`;
}

describe('playback events (D61)', () => {
  /** The frame duration at 30 fps, in milliseconds of the injected clock. */
  const FRAME_MS = 100 / 3;

  const seekTimes = (harness: Harness): number[] =>
    harness.log
      .filter((delivery) => (delivery.data as { type?: string }).type === 'kadrion-player:seek')
      .map((delivery) => (delivery.data as { timeUs: number }).timeUs);

  /** Advances the clock and lets the frame that the tick asked for land. */
  async function step(clock: ReturnType<typeof manualScheduler>, harness: Harness, ms: number) {
    clock.advance(ms);
    await harness.settle();
    await sleep(5);
    await harness.settle();
  }

  async function loadedWithClock() {
    const harness = createHarness();
    const clock = manualScheduler();
    const states: string[] = [];
    const player = await started(harness, {
      scheduler: clock.scheduler,
      onListenerError: () => undefined,
    });
    player.subscribe((state) => states.push(`${state.status} ${String(state.timeUs)}`));
    await player.load(pinned, resolve);
    return { harness, clock, player, states };
  }

  /** Plays from now, one tick per frame for `ticks` frames, and returns the frames sought. */
  async function playFrames(
    player: Player,
    clock: ReturnType<typeof manualScheduler>,
    harness: Harness,
    ticks: number,
  ): Promise<number[]> {
    const before = seekTimes(harness).length;
    player.play();
    await step(clock, harness, 0);
    for (let tick = 1; tick < ticks; tick += 1) await step(clock, harness, FRAME_MS);
    return seekTimes(harness).slice(before);
  }

  const RANGE_FRAMES = [1_000_000, 1_033_333, 1_066_666, 1_100_000, 1_133_333, 1_166_666];

  it('reports ended once per play, at the last frame, and plays again from the start', async () => {
    const { harness, clock, player, states } = await loadedWithClock();
    player.play();
    await step(clock, harness, 20_000);
    expect(player.getState()).toMatchObject({ status: 'ended', timeUs: 9_966_666 });
    expect(states.filter((state) => state.startsWith('ended'))).toEqual(['ended 9966666']);
    // A pause after the end changes nothing; a seek leaves the end.
    player.pause();
    expect(player.getState().status).toBe('ended');
    player.play();
    expect(player.getState().status).toBe('playing');
    await step(clock, harness, 0);
    expect(seekTimes(harness).at(-1)).toBe(0);
    await step(clock, harness, 20_000);
    expect(states.filter((state) => state.startsWith('ended'))).toHaveLength(2);
    await player.seek(5_000_000);
    expect(player.getState().status).toBe('ready');
  });

  it('checks a play range against the document and its frame grid, and states it', async () => {
    const harness = createHarness();
    const player = await started(harness, { onListenerError: () => undefined });
    expect(() => {
      player.setPlayRange({ startUs: 0, endUs: 1_000_000, loop: false });
    }).toThrow(expect.objectContaining({ code: 'not-loaded' }) as Error);
    await player.load(pinned, resolve);
    const ranges: unknown[] = [];
    player.subscribe((state) => ranges.push(state.playRange));
    for (const invalid of [
      { startUs: 1, endUs: 1_000_000, loop: false },
      { startUs: 0, endUs: 1_000_001, loop: false },
      { startUs: 0, endUs: 10_033_333, loop: false },
      { startUs: 1_000_000, endUs: 1_000_000, loop: false },
      { startUs: -33_333, endUs: 1_000_000, loop: false },
      { startUs: 0, endUs: 1_000_000, loop: 'yes' },
      { startUs: 0, endUs: 1_000_000 },
    ]) {
      expect(() => {
        player.setPlayRange(invalid as never);
      }, JSON.stringify(invalid)).toThrow(
        expect.objectContaining({ code: 'invalid-play-range' }) as Error,
      );
    }
    expect(ranges).toEqual([]);
    const given = { startUs: 1_000_000, endUs: 10_000_000, loop: true };
    player.setPlayRange(given);
    const { playRange } = player.getState();
    expect(playRange).toEqual(given);
    expect(playRange).not.toBe(given);
    expect(Object.isFrozen(playRange)).toBe(true);
    player.setPlayRange(null);
    expect(ranges).toEqual([given, null]);
  });

  it('plays a range from its start and ends at its last frame', async () => {
    const { harness, clock, player, states } = await loadedWithClock();
    player.setPlayRange({ startUs: 1_000_000, endUs: 1_200_000, loop: false });
    expect(await playFrames(player, clock, harness, 6)).toEqual(RANGE_FRAMES);
    expect(player.getState()).toMatchObject({ status: 'ended', timeUs: 1_166_666 });
    expect(clock.frames()).toBe(0);
    expect(states.filter((state) => state.startsWith('ended'))).toEqual(['ended 1166666']);
  });

  it('presents the same frames in n passes of a loop as in n plays of the range', async () => {
    const plays = await loadedWithClock();
    plays.player.setPlayRange({ startUs: 1_000_000, endUs: 1_200_000, loop: false });
    const twice = [
      ...(await playFrames(plays.player, plays.clock, plays.harness, 6)),
      ...(await playFrames(plays.player, plays.clock, plays.harness, 6)),
      ...(await playFrames(plays.player, plays.clock, plays.harness, 6)),
    ];
    const looped = await loadedWithClock();
    looped.player.setPlayRange({ startUs: 1_000_000, endUs: 1_200_000, loop: true });
    const passes = await playFrames(looped.player, looped.clock, looped.harness, 18);
    expect(passes).toEqual([...RANGE_FRAMES, ...RANGE_FRAMES, ...RANGE_FRAMES]);
    expect(passes).toEqual(twice);
    // A loop never ends.
    expect(looped.player.getState().status).toBe('playing');
    expect(looped.states.some((state) => state.startsWith('ended'))).toBe(false);
  });

  it('plays on from a seek inside the range, and stops at a seek outside it', async () => {
    const { harness, clock, player } = await loadedWithClock();
    player.setPlayRange({ startUs: 1_000_000, endUs: 2_000_000, loop: true });
    player.play();
    await step(clock, harness, 0);
    await player.seek(1_500_000);
    expect(player.getState().status).toBe('playing');
    expect(clock.frames()).toBe(1);
    await player.seek(5_000_000);
    expect(player.getState()).toMatchObject({ status: 'ready', timeUs: 5_000_000 });
    expect(clock.frames()).toBe(0);
    // Played again, it starts at the range.
    player.play();
    await step(clock, harness, 0);
    expect(seekTimes(harness).at(-1)).toBe(1_000_000);
  });

  it('goes on inside a range set while playing, from the frame shown', async () => {
    const { harness, clock, player } = await loadedWithClock();
    await player.seek(1_500_000);
    player.play();
    await step(clock, harness, 0);
    player.setPlayRange({ startUs: 1_000_000, endUs: 2_000_000, loop: false });
    await step(clock, harness, 100);
    expect(seekTimes(harness).at(-1)).toBe(1_600_000);
    player.setPlayRange({ startUs: 3_000_000, endUs: 4_000_000, loop: false });
    await step(clock, harness, 0);
    expect(seekTimes(harness).at(-1)).toBe(3_000_000);
  });

  it('keeps a range across an update while the document holds it, cuts it, or clears it', async () => {
    const harness = createHarness();
    const player = await started(harness);
    await player.load(pinned, resolve);
    const kept = { startUs: 1_000_000, endUs: 2_000_000, loop: true };
    player.setPlayRange(kept);
    const before = player.getState().playRange;
    await player.update(shortened, resolve);
    expect(player.getState().playRange).toBe(before);
    await player.update(pinned, resolve);
    player.setPlayRange({ startUs: 4_000_000, endUs: 6_000_000, loop: false });
    await player.update(shortened, resolve);
    expect(player.getState().playRange).toEqual({
      startUs: 4_000_000,
      endUs: 5_000_000,
      loop: false,
    });
    await player.update(pinned, resolve);
    player.setPlayRange({ startUs: 6_000_000, endUs: 7_000_000, loop: false });
    await player.update(shortened, resolve);
    expect(player.getState().playRange).toBeNull();
    player.setPlayRange(kept);
    await player.load(pinned, resolve);
    expect(player.getState().playRange).toBeNull();
  });

  it('is waiting while the clock is ahead of the frame in flight, and playing once it is shown', async () => {
    const { harness, clock, player, states } = await loadedWithClock();
    player.play();
    const from = states.length;
    // Frame 3 is asked for; before it is shown, the clock is at frame 6.
    clock.advance(100);
    expect(player.getState().status).toBe('playing');
    clock.advance(100);
    expect(player.getState()).toMatchObject({ status: 'waiting', timeUs: 0 });
    await harness.settle();
    await sleep(5);
    await harness.settle();
    expect(player.getState()).toMatchObject({ status: 'playing', timeUs: 100_000 });
    await step(clock, harness, 1);
    expect(player.getState()).toMatchObject({ status: 'playing', timeUs: 200_000 });
    // The frames of the clock leave the status as it is: no seeking between them.
    expect(states.slice(from)).toEqual(['waiting 0', 'playing 100000', 'playing 200000']);
  });

  it('gives the same events for the same operations and the same answers', async () => {
    const run = async () => {
      const { harness, clock, player, states } = await loadedWithClock();
      player.setPlayRange({ startUs: 1_000_000, endUs: 1_200_000, loop: false });
      await playFrames(player, clock, harness, 6);
      player.play();
      clock.advance(0);
      clock.advance(100);
      await step(clock, harness, 0);
      player.pause();
      await harness.settle();
      return states;
    };
    expect(await run()).toEqual(await run());
  });
});

describe('prepareImage (D62)', () => {
  const request = (bytes: Uint8Array) =>
    hashOf(bytes).then(
      (contentHash) => ({ id: 'asset-image', type: 'image', contentHash }) as const,
    );

  it('verifies one image and reads its size from its header, and a load asks for it no more', async () => {
    const player = await started(createHarness());
    const asked: PlayerAssetRequest[] = [];
    const asset = await request(image);
    expect(asset.contentHash).toBe(hashIn(pinned, 'asset-image'));
    const facts = await player.prepareImage(asset, resolverOf(bytesOf, asked));
    expect(facts).toEqual({ width: 1, height: 1 });
    expect(Object.isFrozen(facts)).toBe(true);
    await expect(player.prepareImage(asset, () => null)).resolves.toEqual({ width: 1, height: 1 });
    expect(asked.map(({ id }) => id)).toEqual(['asset-image']);
    asked.length = 0;
    await player.load(pinned, resolverOf(bytesOf, asked));
    expect(asked.map(({ id }) => id)).not.toContain('asset-image');
  });

  it('refuses bytes that are not a whole file of their media type, naming the asset', async () => {
    const player = await started(createHarness());
    const cut = image.subarray(0, image.length - 4);
    const asset = await request(cut);
    await expect(
      player.prepareImage(asset, () => ({ bytes: cut, mediaType: 'image/png' })),
    ).rejects.toMatchObject({
      code: 'image-invalid',
      asset: { id: 'asset-image', contentHash: asset.contentHash },
    });
    // Mislabelled: PNG bytes served as JPEG.
    await expect(
      player.prepareImage(await request(image), () => ({ bytes: image, mediaType: 'image/jpeg' })),
    ).rejects.toMatchObject({ code: 'image-invalid' });
  });

  it('refuses a media type whose header it does not read, another hash, and what is not an image', async () => {
    const player = await started(createHarness());
    const asset = await request(image);
    await expect(
      player.prepareImage(asset, () => ({ bytes: image, mediaType: 'image/gif' })),
    ).rejects.toMatchObject({ code: 'image-unsupported', asset: { id: 'asset-image' } });
    await expect(
      player.prepareImage(asset, () => ({ bytes: headerPng(2), mediaType: 'image/png' })),
    ).rejects.toMatchObject({ code: 'asset-hash-mismatch' });
    await expect(player.prepareImage({ ...asset, type: 'video' }, resolve)).rejects.toMatchObject({
      code: 'invalid-options',
    });
    player.destroy();
    await expect(player.prepareImage(asset, resolve)).rejects.toMatchObject({ code: 'destroyed' });
  });
});
