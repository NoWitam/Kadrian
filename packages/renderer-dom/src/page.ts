/**
 * The entry point inside the page, and the entry of the runtime build artifact
 * (D21): `KadrionRuntime.load` (D27.1), `KadrionRuntime.mount`,
 * `KadrionRuntime.render`, `KadrionRuntime.synchronize` (D23.5),
 * `KadrionRuntime.frame` (D25.3), and `KadrionRuntime.layoutFacts` (D103.1). A
 * document that reaches the page as JSON or through `postMessage` has no brand,
 * so every call takes it as `unknown` and
 * validates it (D19). `load` and `mount` also take the host's Custom HTML
 * policy, which the artifact never assumes (D36). Nothing is kept between calls except the DOM under
 * `root` and the font set that `load` registers; the metrics of the fonts of
 * measured nodes, which `load` reads (D83.7), are kept on the stage of that DOM,
 * and every evaluation reads them back from there. Both hosts consume this
 * contract through `load` and `frame` (D25, D28); `mount` stays for the tests of
 * D21.
 */
import { evaluateComposition } from '@kadrion/runtime';
import { validateComposition, type Clear, type ValidationError } from '@kadrion/schema';

import { checkAssetUrls, type AssetUrls } from './assets.js';
import { measureFonts, readFontMetrics } from './fonts.js';
import {
  measureLayout,
  readElementText,
  type LayoutHost,
  type NodeLayout,
} from './layout-facts.js';
import { pageAssets, registerFonts, type FontHost } from './load.js';
import { mountComposition, mountMeasured } from './mount.js';
import { mountOptions } from './policy.js';
import { awaitMediaReady } from './ready.js';
import { renderState } from './render.js';
import { synchronizeCustomHtml, type CustomHtmlHost } from './synchronize.js';
import { applyVideoFrames } from './video.js';

export type PageResult =
  { readonly ok: true } | { readonly ok: false; readonly errors: readonly ValidationError[] };

/**
 * Validates `document` and mounts it into `root` under the host's Custom HTML
 * policy, which is required: no policy, or anything but exactly one of its
 * forms, throws the `RenderError` code `invalid-options` first (D36). An
 * invalid document is expected input and yields its errors; a problem with the
 * asset URLs throws a `RenderError` before the DOM is touched (D22.5). It
 * reads no font, so a document with a measured node, a text with a frame or
 * captions broken by width, throws the `EvaluationError` `font-metrics-missing`
 * here: such a document is mounted by `load` (D83.7).
 */
export function mount(
  root: Element,
  document: unknown,
  assetUrls: unknown,
  options: unknown,
): PageResult {
  const checked = mountOptions(options);
  const result = validateComposition(document);
  if (!result.ok) return { ok: false, errors: result.errors };
  // `mountComposition` checks the shape of the URLs before it reads them.
  mountComposition(root, result.composition, assetUrls as AssetUrls, checked);
  return { ok: true };
}

/**
 * The load step both hosts use (D27.1), in this order: check the host's Custom
 * HTML policy, which is required and has no default here (D36); validate `document`;
 * turn the asset bytes into `data:` URLs and check them against it (D22.5);
 * clear the font set; register every font a text node uses from its bytes,
 * through the constructor the host lends, and wait for the font set; read the
 * metrics of every font a measured node uses from the same bytes, with the
 * runtime's `fontMetrics` (D83.7); then mount, with those metrics. A problem
 * with the assets or a font rejects with a `RenderError` — a font a measured
 * node cannot be measured with is `font-unmeasurable`, or `font-invalid` for
 * a damaged WOFF or WOFF2 file (D84.6) — and nothing is mounted; an invalid
 * document yields its errors.
 */
export async function load(
  root: Element,
  document: unknown,
  assets: unknown,
  host: FontHost,
  options: unknown,
): Promise<PageResult> {
  const checked = mountOptions(options);
  const result = validateComposition(document);
  if (!result.ok) return { ok: false, errors: result.errors };
  const { urls, bytes } = pageAssets(assets);
  checkAssetUrls(result.composition, urls);
  await registerFonts(root, result.composition, bytes, host);
  const fonts = measureFonts(result.composition, bytes);
  mountMeasured(root, result.composition, urls, checked, fonts);
  return { ok: true };
}

/**
 * Validates `document`, evaluates it at `timeUs`, and renders the state into the
 * tree that `mount` built. The static properties come from that mount: a
 * document whose static properties changed must be mounted again (D22.4). A
 * time outside the composition throws an `EvaluationError` (D18, D19).
 */
export function render(root: Element, document: unknown, timeUs: number): PageResult {
  const result = validateComposition(document);
  if (!result.ok) return { ok: false, errors: result.errors };
  renderState(root, evaluateComposition(result.composition, timeUs, readFontMetrics(root)));
  return { ok: true };
}

/**
 * Validates `document`, evaluates it at `timeUs`, and pushes that time to the
 * Custom HTML elements of the tree that `mount` built (D23.4). Call it after
 * `render` with the same arguments, and capture a frame only after the promise
 * resolved. The host lends the window and the timer; a missing acknowledgement
 * rejects with the `RenderError` code `custom-html-timeout`. Like `render`, a
 * time outside the composition throws an `EvaluationError`.
 */
export function synchronize(
  root: Element,
  document: unknown,
  timeUs: number,
  host: CustomHtmlHost,
): Promise<PageResult> {
  const result = validateComposition(document);
  if (!result.ok) return Promise.resolve({ ok: false, errors: result.errors });
  const state = evaluateComposition(result.composition, timeUs, readFontMetrics(root));
  return synchronizeCustomHtml(root, state, host).then(() => ({ ok: true }) as const);
}

/**
 * The page's clear (D89.2): a transparent document sets the background colour
 * of the page's root, the `html` element of the document that holds `root`, to
 * `transparent`, and any other removes it, so that the white the page's style
 * states shows (D42.5). Both hosts run it through `frame`.
 */
function applyClear(root: Element, clear: Clear): void {
  const { style } = root.ownerDocument.documentElement;
  if (clear === 'transparent') style.setProperty('background-color', 'transparent');
  else style.removeProperty('background-color');
}

/**
 * One complete frame (D25.3), in the one order both hosts use: validate,
 * write the page's clear (D89.2), evaluate, write the frames of the active video nodes that the host supplies
 * (D50.4) — none when it passes none — render, and then push the time to the
 * Custom HTML elements while the media of the frame become ready. Resolves with `{ ok: true }` only when the
 * elements acknowledged, every image is decoded, and the font set has settled; a
 * host reports or captures a frame only then. Every failure rejects, including
 * a time outside the composition.
 */
export function frame(
  root: Element,
  document: unknown,
  timeUs: number,
  host: CustomHtmlHost,
  videoFrames: unknown = [],
): Promise<PageResult> {
  return new Promise<PageResult>((resolve, reject) => {
    const result = validateComposition(document);
    if (!result.ok) {
      resolve({ ok: false, errors: result.errors });
      return;
    }
    applyClear(root, result.composition.clear);
    const state = evaluateComposition(result.composition, timeUs, readFontMetrics(root));
    applyVideoFrames(root, state, videoFrames);
    renderState(root, state);
    Promise.all([synchronizeCustomHtml(root, state, host), awaitMediaReady(root)]).then(() => {
      resolve({ ok: true });
    }, reject);
  });
}

export type LayoutFactsResult =
  | { readonly ok: true; readonly nodes: readonly NodeLayout[] }
  | { readonly ok: false; readonly errors: readonly ValidationError[] };

/**
 * The layout facts of the frame at `timeUs` (D103.1, D103.2): validates
 * `document`, evaluates it at `timeUs` with the fonts the stage holds, as
 * `synchronize` does, and reads the tree that `frame` wrote for that instant,
 * after its capture; call it with the same document and time, and the same
 * host, with the computed styles of the render page's window besides
 * (`LayoutHost`). It writes nothing. Resolves with every node of the state but
 * a matte, in the order of paint; an invalid document yields its errors, and a
 * tree that is not the state's, or a time outside the composition, rejects.
 * Then it asks every drawn Custom HTML element for its runs of text with the
 * host's timer (D103.4); an element that does not answer in time, or answers
 * against the protocol, fails nothing.
 */
export function layoutFacts(
  root: Element,
  document: unknown,
  timeUs: number,
  host: LayoutHost,
): Promise<LayoutFactsResult> {
  // The executor runs synchronously; a check that throws in it rejects the promise.
  return new Promise<LayoutFactsResult>((resolve, reject) => {
    const result = validateComposition(document);
    if (!result.ok) {
      resolve({ ok: false, errors: result.errors });
      return;
    }
    const state = evaluateComposition(result.composition, timeUs, readFontMetrics(root));
    const nodes = measureLayout(root, state, host);
    readElementText(root, state, host, nodes).then((read) => {
      resolve({ ok: true, nodes: read });
    }, reject);
  });
}
