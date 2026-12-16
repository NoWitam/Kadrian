/**
 * The Producer (D28): renders frame times of a document to PNG in the pinned
 * Chromium. A render is one fresh page, one load, and then the requested frames
 * in the requested order (D28.4). The page embeds the renderer's render page as
 * the Player does (D28.1), and every frame is captured only after it was ready
 * and painted (D28.5). Every problem is a typed `ProducerError` before the
 * first frame is delivered.
 */
import {
  RENDER_PAGE_FRAME_STYLE,
  type NodeLayout,
  RENDER_PAGE_SANDBOX,
  RenderError,
  fontFamily,
  imageSizeKnown,
  readImageSize,
  renderPageDocument,
} from '@kadrion/renderer-dom';
import {
  frameCount,
  frameToTimeUs,
  instanceDefinition,
  isTemplate,
  readSvg,
  timeUsToFrame,
  validateComposition,
  type Clear,
  type ValidatedComposition,
} from '@kadrion/schema';
import type { Frame, Page, Request } from 'playwright-core';

import { PRODUCER_AGENT_SCRIPT } from './agent.js';
import {
  awaitMark,
  awaitPresented,
  captureAs,
  capturePixel,
  customHtmlDocuments,
  documentsProblem,
  presentationSessions,
  type FrameCapture,
  type FrameDocument,
} from './capture.js';
import {
  CHROMIUM_CHANNEL,
  CHROMIUM_REVISION,
  CHROMIUM_VERSION,
  CHROMIUM_ARGS,
  PLAYWRIGHT_CORE_VERSION,
  contextOptions,
  environmentManifest,
  hostNetworkInterfaces,
  launchChromium,
  type LaunchedChromium,
} from './environment.js';
import { asProducerError, ProducerError, producerCode } from './errors.js';
import { pinnedFfmpeg, type FfmpegPaths } from './ffmpeg.js';
import {
  checkAssetLimits,
  checkDocumentLimits,
  failure,
  onCancel,
  throwIfCancelled,
  type JobLimits,
  type JobOptions,
} from './job.js';
import {
  canonicalJson,
  MANIFEST_VERSION,
  sha256,
  type ManifestAsset,
  type RenderManifest,
} from './manifest.js';
import {
  isBytesAsset,
  resolveProducerAsset,
  type ProducerAsset,
  type ProducerAssetResolver,
} from './media-path.js';
import { loadRuntimeBuild, type RuntimeBuild } from './runtime.js';
import {
  prepareVideos,
  videoNodes,
  type NodeVideoFrame,
  type VideoFrameSource,
  type VideoLibrary,
} from './video.js';

export interface RenderTimeouts {
  /** How long the page waits for a Custom HTML acknowledgement (D23.4). */
  readonly ackTimeoutMs?: number;
  /** How long the Producer waits for the page to answer one call. */
  readonly pageTimeoutMs?: number;
  /** How long the Producer waits for every frame of the page to present (D28.5). */
  readonly presentationTimeoutMs?: number;
}

export interface RenderSessionOptions extends RenderTimeouts {
  readonly chromium: LaunchedChromium;
  readonly width: number;
  readonly height: number;
  /**
   * How many Custom HTML nodes the document has (`customHtmlNodes` of the
   * composition): the Producer refuses a page that holds another number of
   * them, so that a frame it cannot see cannot pass unchecked (D29.7).
   */
  readonly customHtmlNodes: number;
  /** The runtime build; the one of `@kadrion/renderer-dom` unless a test passes another. */
  readonly runtime?: RuntimeBuild;
  /**
   * How `frame` captures (D88.1): `reference` (the default, D28.5) or `fast`,
   * which an export and a range job ask for. A test passes `fast` to read the
   * frames an export wrote.
   */
  readonly capture?: FrameCapture;
  /**
   * The clear of the document the session loads (D89.2): `white`, the default,
   * opens and captures the page as before; `transparent` states a transparent
   * background in the host document, and every capture of a frame overrides
   * the default background colour of the page with transparent black on its
   * own session, so that it keeps what no node covers as alpha.
   */
  readonly clear?: Clear;
}

/** What the page reports for a call of its agent. */
interface Outcome {
  readonly ok: boolean;
  readonly code: string | null;
  readonly message: string | null;
  readonly details: readonly string[];
}

interface AgentWindow {
  readonly kadrionProducer: {
    load(json: string, assets: unknown): Promise<Outcome>;
    frame(
      timeUs: number,
      requestId: number,
      ackTimeoutMs: number,
      videoFrames: readonly { nodeId: string; mediaType: string; base64: string }[],
    ): Promise<Outcome>;
    stats(): { loads: number; frames: number };
    imageSize(mediaType: string, base64: string): Promise<{ width: number; height: number } | null>;
    mark(top: number): number | null;
    layoutFacts(
      timeUs: number,
      requestId: number,
      ackTimeoutMs: number,
    ): Promise<Outcome & { readonly nodes: readonly NodeLayout[] | null }>;
  };
}

/** One page of the Producer, open between `openRenderSession` and `close` (D28.1). */
export interface RenderSession {
  readonly page: Page;
  /** The sandboxed frame that holds the render page. */
  readonly renderFrame: Frame;
  /**
   * Requests of the host document or the render page, each aborted; one fails the
   * render with `network-request`, because the runtime loads nothing (D28.1).
   */
  readonly requests: readonly string[];
  /**
   * Requests that a Custom HTML frame attempted: blocked by the page policy,
   * aborted as well, and recorded without failing the render, as in the Player (D28.1).
   */
  readonly blockedRequests: readonly string[];
  readonly runtime: RuntimeBuild;
  /**
   * Loads the document with its verified assets into the render page (D27.1);
   * only images and fonts enter it: video and audio assets stay outside the
   * page, however they were delivered (D50.5, D64.2).
   */
  load(documentJson: string, assets: readonly ProducerAsset[]): Promise<void>;
  /**
   * Renders, waits until painted, and captures one frame (D28.4, D28.5), with
   * the frame of every video node active at `timeUs` (D50.4).
   */
  frame(
    index: number,
    timeUs: number,
    videoFrames?: readonly NodeVideoFrame[],
  ): Promise<Uint8Array>;
  /**
   * The layout facts of the frame `frame` captured last (D103.2), read in the
   * render page without writing to it; the documents of the Custom HTML frames
   * are checked again after it (D29.7). Called before any frame: `page-error`.
   */
  layout(timeUs: number): Promise<readonly NodeLayout[]>;
  /** How often the agent was asked to load and to render, for the tests of D28.4. */
  stats(): Promise<{ loads: number; frames: number }>;
  /** How many frames of the page run in a process of their own (measured, D28). */
  outOfProcessFrames(): Promise<number>;
  close(): Promise<void>;
}

function escapeAttribute(text: string): string {
  return text.replaceAll('&', '&amp;').replaceAll('"', '&quot;');
}

/**
 * The strip below the composition that holds the mark of a frame (D86.1): the
 * frame of the render page and the window of a render session are this much
 * higher than the composition, and no capture of a frame includes it.
 */
export const MARK_STRIP_HEIGHT = 2;

/**
 * The host document of D28.1: one sandboxed frame with the render page, at
 * 0,0, as wide as the composition and `MARK_STRIP_HEIGHT` pixels higher (D86.1).
 * For a transparent clear it states a transparent background (D89.2); for a
 * white one it is the document it was before.
 */
export function hostDocument(
  runtimeScript: string,
  width: number,
  height: number,
  clear: Clear = 'white',
): string {
  let srcdoc: string;
  try {
    srcdoc = renderPageDocument([runtimeScript, PRODUCER_AGENT_SCRIPT]);
  } catch (reason) {
    throw new ProducerError(
      'runtime-unsafe',
      reason instanceof Error ? reason.message : String(reason),
    );
  }
  const style = Object.entries({
    ...RENDER_PAGE_FRAME_STYLE,
    width: `${String(width)}px`,
    height: `${String(height + MARK_STRIP_HEIGHT)}px`,
  })
    .map(([name, value]) => `${name}: ${value}`)
    .join('; ');
  return [
    '<!doctype html><html><head><meta charset="utf-8">',
    clear === 'transparent'
      ? '<style>html,body{margin:0;padding:0;overflow:hidden}html{background-color:transparent}</style>'
      : '<style>html,body{margin:0;padding:0;overflow:hidden}</style>',
    `</head><body><iframe sandbox="${RENDER_PAGE_SANDBOX}" style="${style}" srcdoc="${escapeAttribute(srcdoc)}"></iframe>`,
    '</body></html>',
  ].join('');
}

async function within<T>(work: Promise<T>, milliseconds: number, what: string): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      reject(new ProducerError('page-timeout', `The render page did not ${what} in time.`));
    }, milliseconds);
  });
  try {
    return await Promise.race([work, timeout]);
  } finally {
    clearTimeout(timer);
  }
}

function checked(outcome: Outcome): void {
  if (outcome.ok) return;
  const details = outcome.details.length > 0 ? ` ${outcome.details.join('; ')}` : '';
  throw new ProducerError(producerCode(outcome.code), `${outcome.message ?? 'Failed.'}${details}`);
}

function base64Of(bytes: Uint8Array): string {
  return Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength).toString('base64');
}

/** Opens a fresh page in the pinned context with the render page and its agent (D28.1). */
export async function openRenderSession(options: RenderSessionOptions): Promise<RenderSession> {
  const runtime = options.runtime ?? loadRuntimeBuild();
  const clear = options.clear ?? 'white';
  const html = hostDocument(runtime.script, options.width, options.height, clear);
  const ackTimeoutMs = options.ackTimeoutMs ?? 2_000;
  const pageTimeoutMs = options.pageTimeoutMs ?? 30_000;
  const presentationTimeoutMs = options.presentationTimeoutMs ?? 5_000;
  const capture = options.capture ?? 'reference';
  const context = await options.chromium.browser.newContext(
    // The window holds the strip of the mark below the composition (D86.1).
    contextOptions(options.width, options.height + MARK_STRIP_HEIGHT),
  );
  const attempts: { readonly url: string; readonly frame: Frame | null }[] = [];
  const seen = new Set<Request>();
  const record = (request: Request): void => {
    if (seen.has(request)) return;
    seen.add(request);
    let frame: Frame | null = null;
    try {
      frame = request.frame();
    } catch {
      // A request of a worker has no frame; it counts as the page's own.
    }
    attempts.push({ url: request.url(), frame });
  };
  let loaded = false;
  /** The frame `frame` captured last: `layout` reads the facts of that instant, with its index as the request ID. */
  let captured: { readonly index: number; readonly timeUs: number } | null = null;
  /** The documents of the Custom HTML frames at the first frame (D29.7). */
  let baseline: ReadonlyMap<string, FrameDocument> | null = null;
  // Closed once: a cancelled job closes the page while a call is in flight (D48.2).
  let closing: Promise<void> | null = null;
  const close = (): Promise<void> =>
    (closing ??= (async () => {
      await context.close();
    })());
  try {
    await context.route('**/*', (route) => {
      record(route.request());
      return route.abort('blockedbyclient');
    });
    context.on('request', record);
    const page = await context.newPage();
    page.on('websocket', (socket) => attempts.push({ url: socket.url(), frame: null }));
    await within(page.setContent(html, { waitUntil: 'load' }), pageTimeoutMs, 'start');
    const renderFrame = page.mainFrame().childFrames()[0];
    if (renderFrame === undefined)
      throw new ProducerError('page-error', 'The page has no render frame.');
    await within(
      renderFrame.waitForFunction(() => 'kadrionProducer' in window, undefined, {
        timeout: pageTimeoutMs,
      }),
      pageTimeoutMs,
      'start',
    );
    /** A frame below the render page: a Custom HTML element or something it opened. */
    const inElement = (frame: Frame | null): boolean => {
      for (
        let current = frame?.parentFrame() ?? null;
        current !== null;
        current = current.parentFrame()
      ) {
        if (current === renderFrame) return true;
      }
      return false;
    };
    /**
     * Every Custom HTML frame still holds the document it held at the first
     * frame, and that document is its shell (D23.9, D29.7).
     */
    const sameDocuments = async (): Promise<void> => {
      const { documents: now, nested } = await customHtmlDocuments(page);
      // The shell removes a nested document before it loads (D95.2); one that the
      // tree still holds ends the render as the shell's refusal would.
      if (nested.length > 0) {
        throw new ProducerError(
          'custom-html-refused',
          `Custom HTML: the frames ${nested.join(', ')} are nested in an element's frame (D95.2).`,
        );
      }
      const problem = documentsProblem(options.customHtmlNodes, baseline, now);
      if (problem !== null) {
        throw new ProducerError('custom-html-navigated', `Custom HTML: ${problem} (D23.9).`);
      }
      baseline ??= now;
    };
    const requests: string[] = [];
    const blockedRequests: string[] = [];
    const noRequests = (): void => {
      for (const { url, frame } of attempts.splice(0)) {
        (inElement(frame) ? blockedRequests : requests).push(url);
      }
      if (requests.length > 0) {
        throw new ProducerError(
          'network-request',
          `The page tried to load ${requests.join(', ')}.`,
        );
      }
    };
    return {
      page,
      renderFrame,
      requests,
      blockedRequests,
      runtime,
      async load(documentJson, assets) {
        const visual = assets
          .filter(isBytesAsset)
          .filter(({ type }) => type !== 'video' && type !== 'audio');
        const messages = visual.map(({ id, mediaType, bytes }) => ({
          id,
          mediaType,
          base64: base64Of(bytes),
        }));
        const outcome = await within(
          renderFrame.evaluate(
            ([json, given]) => (window as unknown as AgentWindow).kadrionProducer.load(json, given),
            [documentJson, messages] as const,
          ),
          pageTimeoutMs,
          'load',
        );
        checked(outcome);
        noRequests();
        // The size read from every image's header is the size the pinned Chromium
        // decodes (D62.3), and so is the size the sanitiser reads from an SVG (D74.6).
        for (const { id, type, mediaType, bytes } of visual) {
          let read: { readonly width: number; readonly height: number };
          if (type === 'svg') {
            const reading = readSvg(bytes);
            // Unreachable: the asset was resolved through the sanitiser.
            if (!reading.ok) throw new ProducerError('svg-refused', reading.error.message);
            read = reading.svg;
          } else if (type === 'image' && imageSizeKnown(mediaType)) {
            read = readImageSize(bytes, mediaType);
          } else {
            continue;
          }
          const decoded = await within(
            renderFrame.evaluate(
              ([given, data]) =>
                (window as unknown as AgentWindow).kadrionProducer.imageSize(given, data),
              [mediaType, base64Of(bytes)] as const,
            ),
            pageTimeoutMs,
            'decode an image',
          );
          if (decoded === null) {
            throw new ProducerError(
              'asset-decode-failed',
              `The image "${id}" could not be decoded.`,
            );
          }
          if (decoded.width !== read.width || decoded.height !== read.height) {
            throw new ProducerError(
              'image-size-mismatch',
              `The header of the image "${id}" states ${String(read.width)} x ${String(read.height)}, and the pinned Chromium decodes it to ${String(decoded.width)} x ${String(decoded.height)} (D62.3).`,
            );
          }
        }
        noRequests();
        loaded = true;
      },
      async frame(index, timeUs, videoFrames = []) {
        if (!loaded) throw new ProducerError('page-error', 'No document is loaded.');
        const frames = videoFrames.map(({ nodeId, mediaType, bytes }) => ({
          nodeId,
          mediaType,
          base64: base64Of(bytes),
        }));
        const outcome = await within(
          renderFrame.evaluate(
            ([time, requestId, ack, given]) =>
              (window as unknown as AgentWindow).kadrionProducer.frame(time, requestId, ack, given),
            [timeUs, index, ackTimeoutMs, frames] as const,
          ),
          pageTimeoutMs,
          'render a frame',
        );
        checked(outcome);
        await sameDocuments();
        // D28.5, then D86.2: the barrier gives a late element its frames; the mark,
        // set after it, is the last change of the page; the frame is captured once
        // the surface shows the mark's number.
        await awaitPresented(page, presentationTimeoutMs);
        const mark = await within(
          renderFrame.evaluate(
            (top) => (window as unknown as AgentWindow).kadrionProducer.mark(top),
            options.height,
          ),
          pageTimeoutMs,
          'set the mark of a frame',
        );
        if (mark === null) {
          throw new ProducerError(
            'page-error',
            'The render session has used every number of the mark (D86.1).',
          );
        }
        await awaitMark(
          mark,
          () => awaitPresented(page, presentationTimeoutMs),
          () => capturePixel(page, 0, options.height),
          presentationTimeoutMs,
          `frame ${String(index)}`,
        );
        const png = await captureAs(page, options.width, options.height, capture, clear);
        await sameDocuments();
        noRequests();
        captured = { index, timeUs };
        return png;
      },
      async layout(timeUs) {
        if (captured === null || captured.timeUs !== timeUs) {
          throw new ProducerError(
            'page-error',
            `The layout facts of ${String(timeUs)} are read after that frame is captured (D103.2).`,
          );
        }
        const outcome = await within(
          renderFrame.evaluate(
            ([time, requestId, ack]) =>
              (window as unknown as AgentWindow).kadrionProducer.layoutFacts(time, requestId, ack),
            [timeUs, captured.index, ackTimeoutMs] as const,
          ),
          pageTimeoutMs,
          'read the layout facts of a frame',
        );
        checked(outcome);
        await sameDocuments();
        noRequests();
        if (outcome.nodes === null) {
          throw new ProducerError('page-error', 'The page gave no layout facts.');
        }
        return outcome.nodes;
      },
      stats() {
        return renderFrame.evaluate(() =>
          (window as unknown as AgentWindow).kadrionProducer.stats(),
        );
      },
      async outOfProcessFrames() {
        const sessions = await presentationSessions(page);
        await sessions.detach();
        return sessions.outOfProcessFrames;
      },
      close,
    };
  } catch (reason) {
    await close();
    throw asProducerError(reason);
  }
}

export interface RenderRequest extends RenderTimeouts, JobOptions {
  readonly document: unknown;
  /** Bytes for every asset, or a path for a video or an audio asset (D14, D64.1). */
  readonly resolveAsset: ProducerAssetResolver;
  /** Frame times of the composition, rendered in this order (D28.4). */
  readonly timesUs: readonly number[];
  /** A browser from `launchChromium` to reuse; otherwise one is launched and closed. */
  readonly chromium?: LaunchedChromium;
  readonly runtime?: RuntimeBuild;
  /** The pinned executables; required when the document has video nodes (D50.5). */
  readonly ffmpeg?: FfmpegPaths;
}

export interface RenderedFrame {
  readonly index: number;
  readonly timeUs: number;
  readonly png: Uint8Array;
}

export interface RenderResult {
  readonly frames: readonly RenderedFrame[];
  readonly manifest: RenderManifest;
}

export function validated(document: unknown): ValidatedComposition {
  const result = validateComposition(document);
  if (!result.ok) {
    const details = result.errors.map(({ path, message }) => `${path}: ${message}`).join('; ');
    throw new ProducerError('invalid-document', `The document is not valid: ${details}`);
  }
  // A template is never rendered as it is; a host renders its instantiation (D58.4).
  if (isTemplate(result.composition)) {
    throw new ProducerError(
      'invalid-document',
      'The document is a template; instantiate it first with instantiateTemplate (D58.4).',
    );
  }
  return result.composition;
}

/** The frame index of a grid time, or `frame-out-of-range` (D13.2, D28.4). */
export function frameIndexOf(composition: ValidatedComposition, timeUs: number): number {
  const { fps, durationUs } = composition;
  if (!Number.isSafeInteger(timeUs) || timeUs < 0 || timeUs >= durationUs) {
    throw new ProducerError(
      'frame-out-of-range',
      `timeUs must be an integer in [0, ${String(durationUs)}), got ${String(timeUs)}.`,
    );
  }
  const index = timeUsToFrame(timeUs, fps);
  if (frameToTimeUs(index, fps) !== timeUs) {
    throw new ProducerError(
      'frame-out-of-range',
      `${String(timeUs)} is not a frame time at ${String(fps)} fps; frame ${String(index)} is at ${String(frameToTimeUs(index, fps))}.`,
    );
  }
  return index;
}

/**
 * Resolves and verifies every asset of the document, in its order, each asked
 * for once (D14, D27.3): bytes, or a file of a video or an audio asset, whose
 * size is checked against `maxAssetBytes` before it is read (D64.1).
 */
export async function verifiedAssets(
  composition: ValidatedComposition,
  resolveAsset: ProducerAssetResolver,
  limits?: JobLimits,
): Promise<ProducerAsset[]> {
  try {
    const verified: ProducerAsset[] = [];
    for (const asset of composition.assets) {
      verified.push(
        await resolveProducerAsset(
          asset,
          resolveAsset,
          (bytes) => Promise.resolve(sha256(bytes)),
          limits?.maxAssetBytes,
        ),
      );
    }
    return verified;
  } catch (reason) {
    if (reason instanceof RenderError)
      throw new ProducerError(producerCode(reason.code), reason.message);
    throw asProducerError(reason);
  }
}

/** Everything a render needs that can be checked before a page opens (D28, D29.3). */
export interface PreparedRender {
  readonly composition: ValidatedComposition;
  readonly assets: readonly ProducerAsset[];
  readonly runtime: RuntimeBuild;
  /** The checked videos of the document; absent or `null` without video nodes (D50.5). */
  readonly videos?: VideoLibrary | null;
}

/**
 * How many Custom HTML frames the page of a composition holds (D29.7): its
 * elements, groups included, and those of the definitions its instances place,
 * at any depth, each a frame of its own (D104.4), as the mount builds them.
 */
export function customHtmlNodes(composition: ValidatedComposition): number {
  type Held = ValidatedComposition['scenes'][number]['nodes'][number];
  const count = (nodes: readonly Held[]): number =>
    nodes.reduce((total, node) => {
      if (node.type === 'custom-html') return total + 1;
      if (node.type === 'group') return total + count(node.children);
      if (node.type === 'instance') {
        return total + count(instanceDefinition(composition, node)?.nodes ?? []);
      }
      return total;
    }, 0);
  return composition.scenes.reduce((total, scene) => total + count(scene.nodes), 0);
}

/** A frame of the grid: its index and its time (D13.2). */
export interface GridFrame {
  readonly index: number;
  readonly timeUs: number;
}

/** What a frame loop reports besides its frames (D28.1). */
export interface SequenceOutcome {
  readonly blockedRequests: readonly string[];
}

/**
 * The frame loop of D28.4, shared by `renderFrames` and `exportMp4` (D29.3): one
 * page, one `load`, and then each frame in the given order, rendered, painted,
 * and captured by `RenderSession.frame`, and handed to `deliver` before the
 * next one is rendered. The frames are pulled from `frames` one at a time, one
 * ahead of the frame rendered, so a caller that streams keeps none of them;
 * the video frames of that next frame are read meanwhile.
 */
export type FrameSequence = (
  prepared: PreparedRender,
  frames: Iterable<GridFrame>,
  deliver: (frame: RenderedFrame) => Promise<void>,
) => Promise<SequenceOutcome>;

/**
 * The document an opaque output renders (D89.2): a copy of `composition` with a
 * white clear, so that the page draws over its own white. A JPEG still and
 * every video job load it; their manifests keep the hash of the document as
 * given. A document whose clear is white is its own copy.
 */
export function withWhiteClear(composition: ValidatedComposition): ValidatedComposition {
  if (composition.clear === 'white') return composition;
  // The clear is the only change, and white is a clear of every document; the
  // copy is validated, as every document the Producer renders is (Q17).
  const copy = validateComposition(Object.assign({}, composition, { clear: 'white' }));
  if (!copy.ok) {
    throw new ProducerError(
      'invalid-document',
      'The copy of the document with a white clear is not valid.',
    );
  }
  return copy.composition;
}

/**
 * The loop of a frame sequence (D28.4): each frame of `frames` in order,
 * rendered with the video frames of its time and delivered before the next is
 * rendered. The video frames of the next frame (decode, turn, PNG; D50.5) are
 * read while this frame is rendered and delivered: the source still answers
 * one call at a time, in the order of the frames, so every frame gets the bytes
 * it got when they ran in turn, whatever the timing. A call still in flight
 * when the loop ends, by a failure, has ended before this returns.
 */
export async function framesInTurn(
  frames: Iterable<GridFrame>,
  source: Pick<VideoFrameSource, 'framesAt'> | null,
  render: (
    index: number,
    timeUs: number,
    videoFrames: readonly NodeVideoFrame[],
  ) => Promise<Uint8Array>,
  deliver: (frame: RenderedFrame) => Promise<void>,
  signal?: AbortSignal,
): Promise<void> {
  const iterator = frames[Symbol.iterator]();
  /** The video frames of the next frame, asked for while this one is rendered. */
  let ahead: Promise<readonly NodeVideoFrame[]> | null = null;
  try {
    for (let next = iterator.next(); next.done !== true;) {
      const { index, timeUs } = next.value;
      throwIfCancelled(signal);
      const videoFrames = source === null ? [] : await (ahead ?? source.framesAt(timeUs));
      ahead = null;
      next = iterator.next();
      if (source !== null && next.done !== true) {
        ahead = source.framesAt(next.value.timeUs);
        // Awaited by the next turn or below; never an unhandled rejection.
        ahead.catch(() => undefined);
      }
      await deliver({ index, timeUs, png: await render(index, timeUs, videoFrames) });
    }
  } finally {
    iterator.return?.();
    await ahead?.catch(() => undefined);
  }
}

/** The frame sequence of a browser from `launchChromium`. */
export function chromiumSequence(
  chromium: LaunchedChromium,
  options: RenderTimeouts &
    Pick<JobOptions, 'signal'> &
    Pick<RenderSessionOptions, 'capture'> & {
      /**
       * Called with the session after each frame is captured and before it is
       * delivered: the layout facts of `inspectLayout` read the page there (D103.2).
       */
      readonly afterCapture?: (session: RenderSession, frame: GridFrame) => Promise<void>;
    },
): FrameSequence {
  const { ackTimeoutMs, pageTimeoutMs, presentationTimeoutMs, signal, capture, afterCapture } =
    options;
  return async (prepared, frames, deliver) => {
    const { composition, assets, runtime, videos } = prepared;
    throwIfCancelled(signal);
    const session = await openRenderSession({
      ...(ackTimeoutMs === undefined ? {} : { ackTimeoutMs }),
      ...(pageTimeoutMs === undefined ? {} : { pageTimeoutMs }),
      ...(presentationTimeoutMs === undefined ? {} : { presentationTimeoutMs }),
      chromium,
      width: composition.width,
      height: composition.height,
      customHtmlNodes: customHtmlNodes(composition),
      runtime,
      ...(capture === undefined ? {} : { capture }),
      clear: composition.clear,
    });
    // A cancelled job closes its page at once, so a call in flight fails now
    // instead of after its timeout (D48.2).
    const stopListening = onCancel(signal, () => {
      session.close().catch(() => undefined);
    });
    let source: Awaited<ReturnType<VideoLibrary['open']>> | null = null;
    try {
      throwIfCancelled(signal);
      // A node's decoder may start late or skip ahead by a seek (D88.3, D97).
      source = (await videos?.open(signal === undefined ? {} : { signal })) ?? null;
      await session.load(JSON.stringify(composition), assets);
      await framesInTurn(
        frames,
        source,
        async (index, timeUs, videoFrames) => {
          const png = await session.frame(index, timeUs, videoFrames);
          await afterCapture?.(session, { index, timeUs });
          return png;
        },
        deliver,
        signal,
      );
      return { blockedRequests: [...session.blockedRequests] };
    } catch (reason) {
      throw asProducerError(failure(reason, signal));
    } finally {
      stopListening();
      await session.close().catch(() => undefined);
      await source?.close().catch(() => undefined);
    }
  };
}

/**
 * The part of the render manifest that describes the run, not its output
 * (D28.7). `networkInterfaces` are the host's (`hostNetworkInterfaces`) in a
 * render or an export, and a fixed list in their unit tests (D28.9).
 */
/** The assets of a document as a manifest records them (D28.7), a font with its family (D22.6). */
export function manifestAssets(assets: readonly ProducerAsset[]): ManifestAsset[] {
  return assets.map(({ id, type, mediaType, contentHash }) => ({
    id,
    type,
    mediaType,
    contentHash,
    ...(type === 'font' ? { family: fontFamily(id) } : {}),
  }));
}

export function manifestBase(
  prepared: PreparedRender,
  chromium: LaunchedChromium,
  networkInterfaces: readonly string[],
): Omit<RenderManifest, 'preset' | 'frames' | 'blockedRequests' | 'ffmpeg'> {
  const { composition, assets, runtime } = prepared;
  return {
    manifestVersion: MANIFEST_VERSION,
    compositionHash: sha256(canonicalJson(composition)),
    schemaVersion: composition.schemaVersion,
    runtime: {
      contentHash: runtime.contentHash,
      bundler: runtime.bundler,
      compiler: runtime.compiler,
    },
    chromium: {
      playwrightCore: PLAYWRIGHT_CORE_VERSION,
      revision: CHROMIUM_REVISION,
      expectedVersion: CHROMIUM_VERSION,
      reportedVersion: chromium.reportedVersion,
      channel: CHROMIUM_CHANNEL,
      args: CHROMIUM_ARGS,
    },
    environment: environmentManifest(chromium.reportedVersion, composition, { networkInterfaces }),
    assets: manifestAssets(assets),
    durationUs: composition.durationUs,
    frameCount: frameCount(composition.durationUs, composition.fps),
    video: prepared.videos?.manifest ?? null,
  };
}

/**
 * Renders `timesUs` of `document` to PNG frames and returns them with the
 * render manifest of D28.7. Everything that can be checked before the page
 * opens is checked first: the document, the times, the assets, and the runtime.
 */
export async function renderFrames(request: RenderRequest): Promise<RenderResult> {
  try {
    return await framesOf(request);
  } catch (reason) {
    throw failure(reason, request.signal);
  }
}

async function framesOf(request: RenderRequest): Promise<RenderResult> {
  const { signal, onProgress } = request;
  throwIfCancelled(signal);
  const composition = validated(request.document);
  const grid = request.timesUs.map((timeUs) => ({
    index: frameIndexOf(composition, timeUs),
    timeUs,
  }));
  checkDocumentLimits(request.limits, composition, grid.length);
  const assets = await verifiedAssets(composition, request.resolveAsset, request.limits);
  checkAssetLimits(request.limits, assets);
  const tools =
    request.ffmpeg !== undefined && videoNodes(composition).length > 0
      ? await pinnedFfmpeg(request.ffmpeg)
      : null;
  const prepared: PreparedRender = {
    composition,
    assets,
    runtime: request.runtime ?? loadRuntimeBuild(),
    videos: await prepareVideos(composition, assets, tools),
  };
  throwIfCancelled(signal);
  const chromium = request.chromium ?? (await launchChromium());
  try {
    onProgress?.({ event: 'start', frames: grid.length, segments: 0 });
    const frames: RenderedFrame[] = [];
    const { blockedRequests } = await chromiumSequence(chromium, {
      ...request,
      capture: 'reference',
    })(prepared, grid, (frame) => {
      frames.push(frame);
      onProgress?.({
        event: 'frame',
        frame: frame.index,
        done: frames.length,
        frames: grid.length,
      });
      return Promise.resolve();
    });
    const manifest: RenderManifest = {
      ...manifestBase(prepared, chromium, hostNetworkInterfaces()),
      preset: {
        name: 'frames-png',
        width: composition.width,
        height: composition.height,
        fps: composition.fps,
        deviceScaleFactor: 1,
      },
      frames: frames.map(({ index, timeUs, png }) => ({ index, timeUs, sha256: sha256(png) })),
      blockedRequests,
      ffmpeg: null,
    };
    return { frames, manifest };
  } finally {
    if (request.chromium === undefined) await chromium.browser.close();
  }
}
