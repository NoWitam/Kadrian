/**
 * Painted, then captured (D28.5). A frame counts as painted when every frame of
 * the page — the host document, the render page, and every Custom HTML frame, on
 * whichever renderer process runs it — has produced two animation frames after
 * the runtime reported the frame ready. The wait runs in an isolated world that
 * the Producer creates in each frame through CDP: its globals are its own, so
 * neither code of an element nor a test that replaces the page's clocks can
 * answer in its place. Capture is `Page.captureScreenshot` on the page's own
 * target, which composites the out-of-process frames; Playwright's
 * `page.screenshot` is not used, because it injects a style sheet into every
 * frame. The Player's browser test measures through the same two functions.
 */
import { inflateSync } from 'node:zlib';

import type { Clear } from '@kadrion/schema';
import type { CDPSession, Page } from 'playwright-core';

import { ProducerError } from './errors.js';

const WORLD = 'kadrion-presentation';
const TWO_FRAMES =
  'new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve(true))))';

interface FrameTree {
  readonly frame: { readonly id: string };
  readonly childFrames?: readonly FrameTree[];
}

function frameIds(tree: FrameTree): string[] {
  return [tree.frame.id, ...(tree.childFrames ?? []).flatMap(frameIds)];
}

/** The CDP sessions of a page: its own target, and one per out-of-process frame. */
export interface PresentationSessions {
  readonly page: CDPSession;
  readonly all: readonly CDPSession[];
  /** How many frames of the page run in a process of their own (measured, D28). */
  readonly outOfProcessFrames: number;
  detach(): Promise<void>;
}

export async function presentationSessions(page: Page): Promise<PresentationSessions> {
  const context = page.context();
  const own = await context.newCDPSession(page);
  const others: CDPSession[] = [];
  for (const frame of page.frames()) {
    if (frame === page.mainFrame()) continue;
    try {
      others.push(await context.newCDPSession(frame));
    } catch {
      // An in-process frame has no target of its own; its parent's session reaches it.
    }
  }
  const all = [own, ...others];
  return {
    page: own,
    all,
    outOfProcessFrames: others.length,
    async detach() {
      await Promise.all(all.map((session) => session.detach().catch(() => undefined)));
    },
  };
}

/** Waits for two animation frames in an isolated world of every frame the session reaches. */
async function presentIn(session: CDPSession, waited: Set<string>): Promise<void> {
  const { frameTree } = (await session.send('Page.getFrameTree')) as { frameTree: FrameTree };
  await Promise.all(
    frameIds(frameTree).map(async (frameId) => {
      let contextId: number;
      try {
        ({ executionContextId: contextId } = await session.send('Page.createIsolatedWorld', {
          frameId,
          worldName: WORLD,
        }));
      } catch {
        // A frame of another process: the session of that process waits for it.
        return;
      }
      const result = await session.send('Runtime.evaluate', {
        contextId,
        expression: TWO_FRAMES,
        awaitPromise: true,
        returnByValue: true,
      });
      if (result.exceptionDetails !== undefined) {
        throw new ProducerError('presentation-timeout', 'A frame could not wait for its paint.');
      }
      waited.add(frameId);
    }),
  );
}

/**
 * Resolves with the number of frames that waited, once every frame of the page
 * has presented twice. The sessions are built again for every call, so a frame
 * that appeared since the last one is waited for too, and the call fails unless
 * it waited for exactly as many distinct frames as the page has: a frame that no
 * session reached is never captured unpainted. Rejects with
 * `presentation-timeout` after `timeoutMs`.
 *
 * The timer starts only once the sessions are open, inside the `try` that
 * clears it: a page closed meanwhile (a cancelled job closes it at once, D48.2)
 * fails the call without leaving a timer behind, whose rejection nobody would
 * handle and which would end the process with exit code 1 after the job ended.
 */
export async function awaitPresented(page: Page, timeoutMs: number): Promise<number> {
  const sessions = await presentationSessions(page);
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const timeout = new Promise<never>((_, reject) => {
      timer = setTimeout(() => {
        reject(new ProducerError('presentation-timeout', 'The page did not present in time.'));
      }, timeoutMs);
    });
    const waited = new Set<string>();
    await Promise.race([
      Promise.all(sessions.all.map((session) => presentIn(session, waited))),
      timeout,
    ]);
    const expected = page.frames().length;
    if (waited.size !== expected) {
      throw new ProducerError(
        'presentation-timeout',
        `Waited for ${String(waited.size)} of the ${String(expected)} frames of the page.`,
      );
    }
    return waited.size;
  } finally {
    clearTimeout(timer);
    await sessions.detach();
  }
}

/**
 * How a frame is captured (D88.1): `reference` is the capture of D28.5;
 * `fast` adds Chromium's `optimizeForSpeed`, whose PNG compresses less and
 * decodes to the same pixels. Only an export and a range job of D47 ask for
 * `fast`; every frame that leaves the Producer as PNG is a `reference` one.
 */
export type FrameCapture = 'reference' | 'fast';

/** The composition's area of the page as PNG bytes, at scale 1 (D28.5), by the reference capture. */
export function captureFrame(page: Page, width: number, height: number): Promise<Uint8Array> {
  return captureAs(page, width, height, 'reference');
}

/**
 * The default background colour of a capture that keeps alpha (D89.2):
 * transparent black, which `Emulation.setDefaultBackgroundColorOverride`
 * paints where the host document and the render page paint nothing.
 */
export const TRANSPARENT_BACKGROUND = Object.freeze({ r: 0, g: 0, b: 0, a: 0 });

/**
 * The composition's area of the page as PNG bytes, at scale 1, by the given
 * capture (D28.5, D88.1). For a transparent clear (D89.2) the session of the
 * capture first overrides the page's default background colour with
 * transparent black: an override ends when any CDP session of the page
 * detaches, as the sessions of the presentation and of the mark do before
 * every capture (measured in the pinned Chromium, PR-90), so it is set on the
 * session that captures, right before the capture.
 */
export async function captureAs(
  page: Page,
  width: number,
  height: number,
  capture: FrameCapture,
  clear: Clear = 'white',
): Promise<Uint8Array> {
  const session = await page.context().newCDPSession(page);
  try {
    if (clear === 'transparent') {
      await session.send('Emulation.setDefaultBackgroundColorOverride', {
        color: { ...TRANSPARENT_BACKGROUND },
      });
    }
    const { data } = await session.send('Page.captureScreenshot', {
      format: 'png',
      fromSurface: true,
      captureBeyondViewport: false,
      clip: { x: 0, y: 0, width, height, scale: 1 },
      ...(capture === 'fast' ? { optimizeForSpeed: true } : {}),
    });
    return new Uint8Array(Buffer.from(data, 'base64'));
  } finally {
    await session.detach().catch(() => undefined);
  }
}

const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

/**
 * The colour of the first pixel of a PNG of 8-bit RGB or RGBA without
 * interlacing (D86.2). For the first pixel of the first row every filter of
 * PNG predicts 0, so its bytes after the filter byte are its colour. Any other
 * PNG is refused with `page-error`.
 */
export function firstPixel(png: Uint8Array): readonly [number, number, number] {
  const refuse = (why: string): never => {
    throw new ProducerError(
      'page-error',
      `The capture of the mark is not a PNG it can read: ${why}.`,
    );
  };
  if (png.length < 8 || PNG_SIGNATURE.some((byte, index) => png[index] !== byte)) {
    refuse('no PNG signature');
  }
  const view = new DataView(png.buffer, png.byteOffset, png.byteLength);
  const data: Uint8Array[] = [];
  let header: { depth: number; colour: number; interlace: number } | null = null;
  for (let offset = 8; offset + 8 <= png.length;) {
    const length = view.getUint32(offset);
    const type = String.fromCharCode(...png.subarray(offset + 4, offset + 8));
    const body = png.subarray(offset + 8, offset + 8 + length);
    if (body.length !== length) refuse('a chunk ends early');
    if (type === 'IHDR') {
      header = { depth: body[8] ?? 0, colour: body[9] ?? 0, interlace: body[12] ?? 0 };
    } else if (type === 'IDAT') {
      data.push(body);
    } else if (type === 'IEND') {
      break;
    }
    offset += 12 + length;
  }
  if (header === null) return refuse('no IHDR');
  if (
    header.depth !== 8 ||
    (header.colour !== 2 && header.colour !== 6) ||
    header.interlace !== 0
  ) {
    refuse(`depth ${String(header.depth)}, colour type ${String(header.colour)}`);
  }
  const rows = inflateSync(Buffer.concat(data));
  if (rows.length < 4) refuse('no pixel');
  return [rows[1] ?? 0, rows[2] ?? 0, rows[3] ?? 0];
}

/**
 * One pixel of the page's surface (D86.2): `Page.captureScreenshot` on the
 * page's own target with the arguments of D28.5 and a clip of 1 × 1.
 */
export async function capturePixel(
  page: Page,
  x: number,
  y: number,
): Promise<readonly [number, number, number]> {
  const session = await page.context().newCDPSession(page);
  try {
    const { data } = await session.send('Page.captureScreenshot', {
      format: 'png',
      fromSurface: true,
      captureBeyondViewport: false,
      clip: { x, y, width: 1, height: 1, scale: 1 },
    });
    return firstPixel(new Uint8Array(Buffer.from(data, 'base64')));
  } finally {
    await session.detach().catch(() => undefined);
  }
}

/** The number a colour of the mark stands for (D86.1). */
export function markNumber([red, green, blue]: readonly [number, number, number]): number {
  return red + green * 256 + blue * 65_536;
}

/**
 * Step 4 of D86.2, as amended by the owner: one read of the mark's pixel, and
 * after a miss the barrier and another read, until the pixel shows `mark`. The
 * read is the proof; the barrier only paces the reads after a miss. Resolves
 * with the number of reads; rejects with `presentation-timeout` when the
 * number has not appeared within `timeoutMs`. The barrier and the read are
 * given, so a test can make the mark late.
 */
export async function awaitMark(
  mark: number,
  barrier: () => Promise<unknown>,
  read: () => Promise<readonly [number, number, number]>,
  timeoutMs: number,
  what: string,
): Promise<number> {
  const deadline = performance.now() + timeoutMs;
  for (let reads = 1; ; reads += 1) {
    if (reads > 1) await barrier();
    if (markNumber(await read()) === mark) return reads;
    if (performance.now() >= deadline) {
      throw new ProducerError(
        'presentation-timeout',
        `The mark of ${what} did not reach the surface within ${String(timeoutMs)} ms (D86.2).`,
      );
    }
  }
}

interface IdentifiedFrameTree {
  readonly frame: {
    readonly id: string;
    readonly parentId?: string;
    readonly loaderId: string;
    readonly url: string;
  };
  readonly childFrames?: readonly IdentifiedFrameTree[];
}

/** The document a frame of the page holds: CDP's loader ID and its URL (D29.7). */
export interface FrameDocument {
  readonly loaderId: string;
  readonly url: string;
}

/** The frames of the Custom HTML elements, and any frame below one of them (D29.7, D95.2). */
export interface CustomHtmlFrames {
  readonly documents: ReadonlyMap<string, FrameDocument>;
  /** The IDs of frames nested in an element's frame, sorted; a render refuses any. */
  readonly nested: readonly string[];
}

/**
 * What is wrong with the documents of the Custom HTML frames, or `null` (D29.7):
 * there must be exactly as many as the composition has Custom HTML nodes, each
 * must still hold its `srcdoc` shell, and each must hold the same document as at
 * the first frame. An empty tree is a problem, not an empty check: a frame the
 * Producer cannot see is a frame it cannot vouch for.
 */
export function documentsProblem(
  expected: number,
  baseline: ReadonlyMap<string, FrameDocument> | null,
  now: ReadonlyMap<string, FrameDocument>,
): string | null {
  if (now.size !== expected) {
    return `the page holds ${String(now.size)} Custom HTML frames, not the ${String(expected)} of the composition`;
  }
  for (const [id, { url }] of now) {
    if (url !== 'about:srcdoc') return `the frame ${id} shows ${url} instead of its shell`;
  }
  if (baseline === null) return null;
  for (const [id, { loaderId }] of baseline) {
    const current = now.get(id);
    if (current === undefined) return `the frame ${id} of the first frame is gone`;
    if (current.loaderId !== loaderId) return `the frame ${id} loaded another document`;
  }
  return null;
}

/**
 * The documents of the frames two levels below the page's main frame — the
 * frames of the Custom HTML elements inside the render page — keyed by frame ID
 * (D29.7), and the IDs of the frames below them, which a Custom HTML element
 * may not hold (D95.2). Every target of the page reports its own tree; a frame
 * that runs in a process of its own is taken from the tree whose root it is,
 * because that target knows its document first-hand.
 */
export async function customHtmlDocuments(page: Page): Promise<CustomHtmlFrames> {
  const sessions = await presentationSessions(page);
  try {
    const entries = new Map<
      string,
      { parentId: string | null; document: FrameDocument; root: boolean }
    >();
    for (const session of sessions.all) {
      const { frameTree } = (await session.send('Page.getFrameTree')) as {
        frameTree: IdentifiedFrameTree;
      };
      const walk = (tree: IdentifiedFrameTree, root: boolean): void => {
        const { id, parentId, loaderId, url } = tree.frame;
        const known = entries.get(id);
        // The root of an out-of-process target may not name its parent; its parent's tree does.
        const parent = parentId ?? known?.parentId ?? null;
        if (known === undefined || (root && !known.root)) {
          entries.set(id, { parentId: parent, document: { loaderId, url }, root });
        } else {
          entries.set(id, { ...known, parentId: parent });
        }
        for (const child of tree.childFrames ?? []) walk(child, false);
      };
      walk(frameTree, true);
    }
    const depth = (id: string): number => {
      let levels = 0;
      for (
        let current = entries.get(id);
        current?.parentId != null;
        current = entries.get(current.parentId)
      ) {
        levels += 1;
      }
      return levels;
    };
    const documents = new Map<string, FrameDocument>();
    const nested: string[] = [];
    for (const [id, entry] of entries) {
      const level = depth(id);
      if (level === 2) documents.set(id, entry.document);
      else if (level > 2) nested.push(id);
    }
    return { documents, nested: nested.sort() };
  } finally {
    await sessions.detach();
  }
}
