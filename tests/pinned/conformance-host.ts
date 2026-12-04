/**
 * The conformance host of D33.2: the smallest page that embeds the public,
 * built `@kadrion/player` and nothing else. It is what parity measures — the
 * Player's own surface at 1080x1920 and device pixel ratio 1, with no
 * application around it. The playground's preview scale and drag overlay belong
 * to the application (D25.2) and are deliberately absent.
 *
 * The page receives the document as JSON text and the asset bytes from Node, so
 * it needs no import of `@kadrion/test-fixtures`; it returns the exact text it
 * loaded, which the test hashes the Producer's way (D33.3).
 */
import { readFileSync } from 'node:fs';
import { extname, join, normalize, relative, sep } from 'node:path';

import {
  awaitPresented,
  captureFrame,
  canonicalJson,
  contextOptions,
  sha256,
  type LaunchedChromium,
} from '@kadrion/producer';
import { validateComposition } from '@kadrion/schema';
import type { BrowserContext, Frame, Page } from 'playwright-core';

import { HOST_ENTRIES, HOST_MODULES, HOST_PACKAGES } from '../parity/parity.js';

import { expectedTree, inSinglePrecision, repoRoot, shownTree } from './support.js';

const ORIGIN = 'http://localhost:4522';
/**
 * The host's policy; the render page is its `srcdoc` and inherits it (D23.6),
 * so it admits the `data:` scripts of Custom HTML too (D94.3).
 */
const POLICY = [
  "default-src 'none'",
  "script-src 'self' 'unsafe-inline' data:",
  "style-src 'unsafe-inline'",
  'img-src data:',
  'font-src data:',
  "connect-src 'self'",
  "base-uri 'none'",
  "form-action 'none'",
].join('; ');

/** `@kadrion/player` and the packages its build imports; never an application or a fixture. */
export { HOST_PACKAGES };
const TYPES: Readonly<Record<string, string>> = {
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
};

/** The host's only module script. It imports `@kadrion/player` and nothing else. */
export const HOST_SCRIPT = `import { createPlayer } from '@kadrion/player';
let player;
let loadedText = null;
let table = new Map();
const warnings = [];
// A clock the test advances, for frames of playback captured one at a time (D87.6).
const clock = { now: 0, next: 1, callbacks: new Map() };
const manual = {
  now: () => clock.now,
  requestFrame(callback) {
    clock.callbacks.set(clock.next, callback);
    return clock.next++;
  },
  cancelFrame(handle) {
    clock.callbacks.delete(handle);
  },
};
const bytesOf = (base64) => Uint8Array.from(atob(base64), (character) => character.charCodeAt(0));
window.conformance = {
  async start(manualClock) {
    const [bytes, manifest] = await Promise.all([
      fetch('/runtime/kadrion-runtime.js').then((response) => response.arrayBuffer()),
      fetch('/runtime/kadrion-runtime.json').then((response) => response.json()),
    ]);
    // The reference fixture is trusted content, and the host says so: parity is
    // measured with the element running, never on the Player's default (D36).
    player = await createPlayer(document.getElementById('stage'), {
      runtime: { bytes: new Uint8Array(bytes), contentHash: manifest.contentHash },
      customHtml: { mode: 'trusted' },
      onWarning: (warning) => warnings.push(warning.code),
      ...(manualClock ? { scheduler: manual } : {}),
    });
  },
  play: () => player.play(),
  pause: () => player.pause(),
  advance(milliseconds) {
    clock.now += milliseconds;
    const due = [...clock.callbacks.values()];
    clock.callbacks.clear();
    for (const callback of due) callback();
  },
  warnings: () => [...warnings],
  // A video can be delivered as a Blob, the way a host passes a file (D51.2).
  load(text, assets, videoAsBlob) {
    loadedText = text;
    table = new Map(assets.map((asset) => {
      const bytes = bytesOf(asset.base64);
      const blob = videoAsBlob && asset.mediaType.startsWith('video/');
      return [asset.id, blob ? { blob: new Blob([bytes]), mediaType: asset.mediaType } : { bytes, mediaType: asset.mediaType }];
    }));
    return player.load(JSON.parse(text), ({ id }) => table.get(id) ?? null);
  },
  // An update with the assets of its own, as a host that edits gives them (D44).
  update(text, assets) {
    loadedText = text;
    table = new Map(assets.map((asset) => [asset.id, { bytes: bytesOf(asset.base64), mediaType: asset.mediaType }]));
    return player.update(JSON.parse(text), ({ id }) => table.get(id) ?? null);
  },
  async prepare(id, contentHash) {
    try {
      return await player.prepareVideo({ id, type: 'video', contentHash }, (request) => table.get(request.id) ?? null);
    } catch (error) {
      return { code: error.code };
    }
  },
  loadedText: () => loadedText,
  // What the Player says of the load or the update it refused (D25.7), whole.
  failure() {
    const { error } = player.getState();
    return error && { code: error.code, message: error.message, details: [...error.details], asset: error.asset && { ...error.asset } };
  },
  seek: (timeUs) => player.seek(timeUs),
  state() {
    const state = player.getState();
    return { status: state.status, timeUs: state.timeUs, runtimeHash: state.runtimeHash, error: state.error && state.error.code };
  },
};
window.conformanceReady = true;`;

/** A deterministic reset and the one element the Player needs; no control, overlay, or scale. */
export const HOST_STYLE = 'html,body{margin:0;padding:0;overflow:hidden}';

export const HOST_PAGE = `<!doctype html><html><head><meta charset="utf-8">
<style>${HOST_STYLE}</style>
<script type="importmap">${JSON.stringify({
  imports: {
    ...Object.fromEntries(
      HOST_PACKAGES.map((name) => [`@kadrion/${name}`, `/pkg/${name}/index.js`]),
    ),
    // The entry points the packages import by name besides their indexes (D82.6).
    ...Object.fromEntries(
      Object.entries(HOST_ENTRIES).map(([name, file]) => [name, `/pkg/${file}`]),
    ),
    // The Player's external dependencies, each its installed bundle (D79.7).
    ...Object.fromEntries(Object.keys(HOST_MODULES).map((name) => [name, `/vendor/${name}.mjs`])),
  },
})}</script>
<script type="module">${HOST_SCRIPT}</script></head><body><div id="stage"></div></body></html>`;

interface HostWindow {
  readonly conformance: {
    start(manualClock: boolean): Promise<void>;
    play(): void;
    pause(): void;
    advance(milliseconds: number): void;
    warnings(): string[];
    load(text: string, assets: readonly HostAsset[], videoAsBlob: boolean): Promise<void>;
    prepare(id: string, contentHash: string): Promise<unknown>;
    loadedText(): string | null;
    seek(timeUs: number): Promise<void>;
    state(): { status: string; timeUs: number | null; runtimeHash: string; error: string | null };
  };
}

interface HostAsset {
  readonly id: string;
  readonly mediaType: string;
  readonly base64: string;
}

/**
 * A file of the built packages with its repository-relative POSIX path, or
 * `null` for anything the host does not serve. The page itself has no path: it
 * lives in Git, in this file (D33.10).
 */
function served(pathname: string): { body: Buffer; type: string; path: string | null } | null {
  if (pathname === '/') {
    return { body: Buffer.from(HOST_PAGE), type: 'text/html; charset=utf-8', path: null };
  }
  const runtime = /^\/runtime\/(kadrion-runtime\.(?:js|json))$/.exec(pathname);
  const pkg = /^\/pkg\/([a-z-]+)\/(.+)$/.exec(pathname);
  const vendor = /^\/vendor\/([a-z-]+)\.mjs$/.exec(pathname)?.[1];
  let file: string | null = null;
  if (vendor !== undefined && HOST_MODULES[vendor] !== undefined) {
    file = join(repoRoot, ...HOST_MODULES[vendor].split('/'));
  } else if (runtime?.[1] !== undefined) {
    // The files the Producer loads too (D28.2).
    file = join(repoRoot, 'packages', 'renderer-dom', 'dist', 'runtime-build', runtime[1]);
  } else if (
    pkg?.[1] !== undefined &&
    pkg[2] !== undefined &&
    (HOST_PACKAGES as readonly string[]).includes(pkg[1])
  ) {
    const base = join(repoRoot, 'packages', pkg[1], 'dist');
    const candidate = normalize(join(base, ...pkg[2].split('/')));
    if (candidate.startsWith(base + sep)) file = candidate;
  }
  const type = file === null ? undefined : TYPES[extname(file)];
  if (file === null || type === undefined) return null;
  return {
    body: readFileSync(file),
    type,
    path: relative(repoRoot, file).split(sep).join('/'),
  };
}

export interface ConformanceHost {
  readonly context: BrowserContext;
  readonly page: Page;
  readonly renderFrame: Frame;
  /** Every path the host served, in order. */
  readonly servedPaths: string[];
  /**
   * The exact bytes of every dist file the host served, by repository path
   * (D33.10). Serving one path with two different contents is an error.
   */
  readonly servedFiles: Map<string, Uint8Array>;
  /** Every request the host refused. */
  readonly refused: string[];
  readonly width: number;
  readonly height: number;
  /** Whether the document has a font asset, whose face the preflight requires. */
  readonly hasFont: boolean;
  /** `sha256(canonicalJson(validated document))` of the text the page says it loaded (D33.3). */
  readonly compositionHash: string;
}

/**
 * Opens the host, starts the Player with the runtime build, and loads the
 * document text with the given assets. The composition hash comes from the text
 * the page returns, not from `documentText`.
 */
export async function openConformanceHost(
  chromium: LaunchedChromium,
  documentText: string,
  assets: readonly { id: string; mediaType: string; bytes: Uint8Array }[],
  /** `manualClock`: the Player's clock moves only by `advanceClock` (D87.6). */
  options: { readonly videoAsBlob?: boolean; readonly manualClock?: boolean } = {},
): Promise<ConformanceHost> {
  const size = validateComposition(JSON.parse(documentText));
  if (!size.ok) throw new Error('The document to load is not valid.');
  const { width, height } = size.composition;
  const context = await chromium.browser.newContext(contextOptions(width, height));
  const servedPaths: string[] = [];
  const servedFiles = new Map<string, Uint8Array>();
  const refused: string[] = [];
  await context.route('**/*', (route) => {
    const url = new URL(route.request().url());
    const file = url.origin === ORIGIN ? served(url.pathname) : null;
    if (file === null) {
      refused.push(route.request().url());
      return route.abort('blockedbyclient');
    }
    servedPaths.push(url.pathname);
    if (file.path !== null) {
      const earlier = servedFiles.get(file.path);
      if (earlier !== undefined && !Buffer.from(earlier).equals(file.body)) {
        refused.push(`${file.path} changed while it was being served`);
        return route.abort('failed');
      }
      servedFiles.set(file.path, new Uint8Array(file.body));
    }
    return route.fulfill({
      status: 200,
      body: file.body,
      headers: {
        'content-type': file.type,
        'content-security-policy': POLICY,
        'cache-control': 'no-store',
      },
    });
  });
  const page = await context.newPage();
  await page.goto(`${ORIGIN}/`);
  await page.waitForFunction(() => 'conformanceReady' in window);
  await page.evaluate(
    (manualClock) => (window as unknown as HostWindow).conformance.start(manualClock),
    options.manualClock === true,
  );
  const renderFrame = page.mainFrame().childFrames()[0];
  if (renderFrame === undefined) throw new Error('The Player made no frame.');
  await page.evaluate(
    ([text, sent, blob]) => (window as unknown as HostWindow).conformance.load(text, sent, blob),
    [
      documentText,
      assets.map(({ id, mediaType, bytes }) => ({
        id,
        mediaType,
        base64: Buffer.from(bytes).toString('base64'),
      })),
      options.videoAsBlob === true,
    ] as const,
  );
  const echo = await page.evaluate(() =>
    (window as unknown as HostWindow).conformance.loadedText(),
  );
  if (echo === null) throw new Error('The host loaded no document.');
  const loaded = validateComposition(JSON.parse(echo));
  if (!loaded.ok) throw new Error('The host loaded an invalid document.');
  return {
    context,
    page,
    renderFrame,
    servedPaths,
    servedFiles,
    refused,
    width: loaded.composition.width,
    height: loaded.composition.height,
    hasFont: loaded.composition.assets.some((asset) => asset.type === 'font'),
    compositionHash: sha256(canonicalJson(loaded.composition)),
  };
}

export interface PlayerState {
  readonly status: string;
  readonly timeUs: number | null;
  readonly runtimeHash: string;
  readonly error: string | null;
}

/** The error of the Player's state, whole: its code, message, details, and asset, or `null`. */
export interface PlayerFailure {
  readonly code: string;
  readonly message: string;
  readonly details: readonly string[];
  readonly asset: { readonly id: string; readonly contentHash: string } | null;
}

export async function playerFailure(host: ConformanceHost): Promise<PlayerFailure | null> {
  return host.page.evaluate(() =>
    (
      window as unknown as { conformance: { failure(): PlayerFailure | null } }
    ).conformance.failure(),
  );
}

export async function playerState(host: ConformanceHost): Promise<PlayerState> {
  return host.page.evaluate(() => (window as unknown as HostWindow).conformance.state());
}

/**
 * Every condition of D33.2 that must hold before a capture, as a list of
 * violations (empty when the capture may happen). `tree` is the hand-derived
 * tree the render page must show, or `null` for a time that has none.
 */
export async function preflight(
  host: ConformanceHost,
  timeUs: number,
  tree: unknown,
): Promise<string[]> {
  const { width, height } = host;
  const problems: string[] = [];
  const state = await playerState(host);
  if (state.status !== 'ready' || state.timeUs !== timeUs || state.error !== null) {
    problems.push(`the Player is ${JSON.stringify(state)}, not ready at ${String(timeUs)}`);
  }
  problems.push(
    ...(await host.page.evaluate(
      ([w, h, sheet]) => {
        const found: string[] = [];
        if (devicePixelRatio !== 1) found.push(`host devicePixelRatio ${String(devicePixelRatio)}`);
        // The host's CSS is the reset and nothing else, in a style sheet or inline (D33.2).
        const sheets = [...document.querySelectorAll('style')].map((style) => style.textContent);
        if (
          document.styleSheets.length !== 1 ||
          JSON.stringify(sheets) !== JSON.stringify([sheet])
        ) {
          found.push(`the host's style sheets are ${JSON.stringify(sheets)}`);
        }
        for (const element of [
          document.documentElement,
          document.body,
          document.getElementById('stage'),
        ]) {
          if (element?.hasAttribute('style') === true)
            found.push(`${element.localName} has inline style`);
        }
        if (visualViewport !== null && visualViewport.scale !== 1) {
          found.push(`visual viewport scale ${String(visualViewport.scale)}`);
        }
        const frames = document.querySelectorAll('iframe');
        const frame = frames[0];
        if (frames.length !== 1 || frame === undefined) {
          found.push(`${String(frames.length)} frames in the host`);
          return found;
        }
        const rect = frame.getBoundingClientRect();
        if (rect.x !== 0 || rect.y !== 0 || rect.width !== w || rect.height !== h) {
          found.push(
            `the Player surface is ${JSON.stringify([rect.x, rect.y, rect.width, rect.height])}`,
          );
        }
        for (
          let element: Element | null = frame;
          element !== null;
          element = element.parentElement
        ) {
          const style = getComputedStyle(element);
          for (const [name, identity] of [
            ['transform', 'none'],
            ['scale', 'none'],
            ['rotate', 'none'],
            ['translate', 'none'],
            ['zoom', '1'],
            // Effects that change pixels without changing the size.
            ['filter', 'none'],
            ['backdrop-filter', 'none'],
            ['opacity', '1'],
            ['mix-blend-mode', 'normal'],
            ['clip-path', 'none'],
            ['mask-image', 'none'],
          ] as const) {
            const value = style.getPropertyValue(name);
            if (value !== identity) found.push(`${element.localName} has ${name}: ${value}`);
          }
        }
        const elements = [...document.body.querySelectorAll('*')].map((element) =>
          element.id === '' ? element.localName : `${element.localName}#${element.id}`,
        );
        if (JSON.stringify(elements) !== JSON.stringify(['div#stage', 'iframe'])) {
          found.push(`the host shows more than the Player: ${elements.join(', ')}`);
        }
        const selection = getSelection();
        if (selection !== null && selection.rangeCount > 0 && !selection.isCollapsed) {
          found.push('something is selected');
        }
        if (document.activeElement !== document.body) found.push('the focus is not on the body');
        return found;
      },
      [width, height, HOST_STYLE] as const,
    )),
  );
  problems.push(
    ...(await host.renderFrame.evaluate(
      ([w, h, font]) => {
        const found: string[] = [];
        if (devicePixelRatio !== 1)
          found.push(`render page devicePixelRatio ${String(devicePixelRatio)}`);
        const root = document.scrollingElement ?? document.documentElement;
        const sizes = {
          inner: [innerWidth, innerHeight],
          client: [document.documentElement.clientWidth, document.documentElement.clientHeight],
          scroll: [root.scrollWidth, root.scrollHeight],
        };
        for (const [name, [sw, sh]] of Object.entries(sizes)) {
          if (sw !== w || sh !== h)
            found.push(`render page ${name} size ${String(sw)}x${String(sh)}`);
        }
        if (document.getElementById('kadrion-root') === null) found.push('no #kadrion-root');
        for (const image of [...document.images]) {
          // An inactive video node has no source (D50.4): nothing to decode.
          if (!image.hasAttribute('src')) continue;
          if (!image.complete || image.naturalWidth === 0) found.push('an image is not decoded');
        }
        if (document.fonts.status !== 'loaded') found.push(`fonts are ${document.fonts.status}`);
        if (font && !document.fonts.check('16px "Kadrion Fixture"'))
          found.push('the fixture font is missing');
        return found;
      },
      [width, height, host.hasFont] as const,
    )),
  );
  if (tree !== null) {
    const shown = await shownTree(host.renderFrame, tree);
    if (JSON.stringify(inSinglePrecision(shown)) !== JSON.stringify(inSinglePrecision(tree))) {
      problems.push(`the render page does not show the tree of ${String(timeUs)}`);
    }
  }
  return problems;
}

export interface CapturedFrame {
  readonly png: Uint8Array;
  /** The time the Player confirmed, after the preflight proved the DOM shows it. */
  readonly timeUs: number;
  readonly runtimeHash: string;
}

/**
 * The one capture path of the measurement (D33.7): seek through the public API,
 * wait until every frame of the page has presented (D28.5), prove the preflight,
 * and capture the Player's surface at scale 1. Premise and rows both use it.
 */
export async function seekAndCapture(
  host: ConformanceHost,
  timeUs: number,
  tree: unknown = expectedTree(timeUs),
): Promise<CapturedFrame> {
  await host.page.evaluate(
    (time) => (window as unknown as HostWindow).conformance.seek(time),
    timeUs,
  );
  await awaitPresented(host.page, 5_000);
  const problems = await preflight(host, timeUs, tree);
  if (problems.length > 0) {
    throw new Error(`The preflight of ${String(timeUs)} failed:\n${problems.join('\n')}`);
  }
  const state = await playerState(host);
  const png = await captureFrame(host.page, host.width, host.height);
  return { png, timeUs: state.timeUs ?? -1, runtimeHash: state.runtimeHash };
}

/** Plays, pauses, or advances the manual clock of a host opened with `manualClock` (D87.6). */
export async function playback(
  host: ConformanceHost,
  action: 'play' | 'pause' | { readonly advanceMs: number },
): Promise<void> {
  await host.page.evaluate((given) => {
    const { conformance } = window as unknown as HostWindow;
    if (given === 'play') conformance.play();
    else if (given === 'pause') conformance.pause();
    else conformance.advance(given.advanceMs);
  }, action);
}

/** The warnings the Player gave the host, by code (D87.2). */
export async function playerWarnings(host: ConformanceHost): Promise<string[]> {
  return host.page.evaluate(() => (window as unknown as HostWindow).conformance.warnings());
}

export async function closeConformanceHost(host: ConformanceHost): Promise<void> {
  await host.context.close();
}

/** The media facts the Player reads for a video of the loaded document (D51.5), or `{ code }`. */
export async function preparedFacts(
  host: ConformanceHost,
  id: string,
  contentHash: string,
): Promise<unknown> {
  return host.page.evaluate(
    ([assetId, hash]) => (window as unknown as HostWindow).conformance.prepare(assetId, hash),
    [id, contentHash] as const,
  );
}
