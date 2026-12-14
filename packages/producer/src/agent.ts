/**
 * The Producer's page agent (D28.3): its script inside the render page, next to
 * the runtime build. Like the Player's, it is serialised with `String(fn)`, so it
 * must stay self-contained. Its transport is CDP evaluation, not `postMessage`:
 * it exposes `kadrionProducer.load`, `kadrionProducer.frame`,
 * `kadrionProducer.imageSize` (D62.3), `kadrionProducer.mark` (D86.1), and
 * `kadrionProducer.layoutFacts` (D103.2),
 * which the Producer calls through Playwright, and nothing else. It holds no
 * pixel logic beyond the colour of the mark:
 * it decodes the base64 of the asset bytes and of the video frames that CDP
 * carries, and calls
 * `KadrionRuntime.load`, with the policy `trusted` stated explicitly (D36, decision 5),
 * `KadrionRuntime.frame` (D25.3, D27.1), and `KadrionRuntime.layoutFacts`
 * (D103.1), to which it lends the computed styles of its window. The
 * `FontFace` and `Image` constructors, `getComputedStyle`, and the timer are captured when it starts, so a page
 * whose clocks are replaced later still gets them (§6.1).
 */
export function producerAgent(): void {
  interface Result {
    ok: boolean;
    errors?: unknown;
  }
  interface Runtime {
    load(
      root: Element,
      document: unknown,
      assets: unknown,
      host: unknown,
      options: unknown,
    ): Promise<Result>;
    frame(
      root: Element,
      document: unknown,
      timeUs: number,
      host: unknown,
      videoFrames: unknown,
    ): Promise<Result>;
    layoutFacts(
      root: Element,
      document: unknown,
      timeUs: number,
      host: unknown,
    ): Promise<Result & { nodes?: unknown }>;
  }
  interface Outcome {
    ok: boolean;
    code: string | null;
    message: string | null;
    details: string[];
  }

  const runtime = (window as unknown as { KadrionRuntime?: Runtime }).KadrionRuntime;
  const page = document;
  const root = page.getElementById('kadrion-root');
  const startTimeout = window.setTimeout.bind(window);
  const stopTimeout = window.clearTimeout.bind(window);
  const Face = (window as unknown as { FontFace?: typeof FontFace }).FontFace;
  const Picture = (window as unknown as { Image?: typeof Image }).Image;
  const styleOf =
    typeof window.getComputedStyle === 'function' ? window.getComputedStyle.bind(window) : null;
  const fontHost =
    Face === undefined
      ? {}
      : { createFont: (family: string, bytes: ArrayBuffer): FontFace => new Face(family, bytes) };
  const state = { documentJson: null as string | null, loads: 0, frames: 0 };
  // The numbers of the mark run from 1; the page's white (0xffffff) is never one (D86.1).
  const LAST_MARK = 0xfffffe;
  const marks = { element: null as HTMLElement | null, count: 0 };

  const done = (result: Result): Outcome =>
    result.ok
      ? { ok: true, code: null, message: null, details: [] }
      : {
          ok: false,
          code: 'invalid-document',
          message: 'The document is not a valid composition.',
          details: Array.isArray(result.errors)
            ? result.errors.map(
                (error: { path?: unknown; message?: unknown }) =>
                  `${String(error.path)}: ${String(error.message)}`,
              )
            : [],
        };
  const failed = (reason: unknown): Outcome => {
    const code = (reason as { code?: unknown } | null)?.code;
    const message = (reason as { message?: unknown } | null)?.message;
    return {
      ok: false,
      code: typeof code === 'string' ? code : 'page-error',
      message: typeof message === 'string' ? message : String(reason),
      details: [],
    };
  };
  // The pinned Chromium decodes base64 natively (`Uint8Array.fromBase64`), to
  // the bytes that the loop below writes from `atob`, which stays for a page
  // without it.
  const fromBase64 = (Uint8Array as unknown as { fromBase64?: (text: string) => Uint8Array })
    .fromBase64;
  const bytesOf = (text: string): ArrayBuffer => {
    if (typeof fromBase64 === 'function')
      return fromBase64.call(Uint8Array, text).buffer as ArrayBuffer;
    const binary = atob(text);
    const bytes = new Uint8Array(binary.length);
    for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index);
    return bytes.buffer;
  };

  /** What the page lends the runtime for one call (D23.3): the messages of its window, a timer, and the request's number. */
  const hostOf = (requestId: number, ackTimeoutMs: number) => ({
    messageTarget: {
      addEventListener: (type: 'message', listener: (event: MessageEvent) => void): void => {
        window.addEventListener(type, listener);
      },
      removeEventListener: (type: 'message', listener: (event: MessageEvent) => void): void => {
        window.removeEventListener(type, listener);
      },
    },
    startTimer: (expire: () => void): (() => void) => {
      const handle = startTimeout(expire, ackTimeoutMs);
      return () => {
        stopTimeout(handle);
      };
    },
    requestId,
  });

  const api = {
    load(documentJson: string, assets: { id: string; mediaType: string; base64: string }[]) {
      state.loads += 1;
      const decoded = assets.map(({ id, mediaType, base64 }) => ({
        id,
        mediaType,
        bytes: bytesOf(base64),
      }));
      return (
        (runtime as Runtime)
          // The reference run trusts Custom HTML and states it: its isolation is the
          // container's --network none (D28.9), not the browser (D36, decision 5).
          .load(root as Element, JSON.parse(documentJson), decoded, fontHost, {
            customHtml: { mode: 'trusted' },
          })
          .then((result) => {
            if (result.ok) state.documentJson = documentJson;
            return done(result);
          }, failed)
      );
    },
    frame(
      timeUs: number,
      requestId: number,
      ackTimeoutMs: number,
      videoFrames: { nodeId: string; mediaType: string; base64: string }[],
    ) {
      if (state.documentJson === null) {
        return Promise.resolve(failed({ code: 'page-error', message: 'No document is loaded.' }));
      }
      state.frames += 1;
      const host = hostOf(requestId, ackTimeoutMs);
      // The source frames of the active video nodes, decoded by the Producer (D50.4, D50.5).
      const frames = videoFrames.map(({ nodeId, mediaType, base64 }) => ({
        nodeId,
        mediaType,
        bytes: bytesOf(base64),
      }));
      return (runtime as Runtime)
        .frame(root as Element, JSON.parse(state.documentJson), timeUs, host, frames)
        .then(done, failed);
    },
    /**
     * The layout facts of the frame the page shows (D103.2): called after
     * `frame` captured it, with the document `frame` rendered and the host it
     * lends `frame`, and the computed styles of this window. Writes nothing.
     */
    layoutFacts(timeUs: number, requestId: number, ackTimeoutMs: number) {
      if (state.documentJson === null || styleOf === null) {
        const message =
          state.documentJson === null
            ? 'No document is loaded.'
            : 'The page has no computed styles.';
        return Promise.resolve({ ...failed({ code: 'page-error', message }), nodes: null });
      }
      const style = styleOf;
      const host = {
        ...hostOf(requestId, ackTimeoutMs),
        computedStyle: (element: Element) => style(element),
      };
      return (runtime as Runtime)
        .layoutFacts(root as Element, JSON.parse(state.documentJson), timeUs, host)
        .then(
          (result) => ({ ...done(result), nodes: result.ok ? (result.nodes ?? null) : null }),
          (reason: unknown) => ({ ...failed(reason), nodes: null }),
        );
    },
    stats() {
      return { loads: state.loads, frames: state.frames };
    },
    /**
     * Sets the next number of the mark (D86.1): an element of 4 × 2 pixels at
     * the left edge, `top` pixels below the top of the render page, outside the
     * root and below the composition, coloured `rgb(n mod 256, n ÷ 256 mod 256,
     * n ÷ 65 536)`. Answers the number, or `null` once every number is used.
     */
    mark(top: number): number | null {
      if (marks.count >= LAST_MARK) return null;
      marks.count += 1;
      const number = marks.count;
      let element = marks.element;
      if (element === null) {
        element = page.createElement('div');
        element.style.setProperty('position', 'absolute');
        element.style.setProperty('left', '0px');
        element.style.setProperty('width', '4px');
        element.style.setProperty('height', '2px');
        element.style.setProperty('pointer-events', 'none');
        page.body.append(element);
        marks.element = element;
      }
      element.style.setProperty('top', `${String(top)}px`);
      element.style.setProperty(
        'background-color',
        `rgb(${String(number % 256)}, ${String(Math.floor(number / 256) % 256)}, ${String(Math.floor(number / 65_536))})`,
      );
      return number;
    },
    // The natural size the browser decodes an image to, or null when it cannot (D62.3).
    imageSize(
      mediaType: string,
      base64: string,
    ): Promise<{ width: number; height: number } | null> {
      if (Picture === undefined) return Promise.resolve(null);
      const image = new Picture();
      image.src = `data:${mediaType};base64,${base64}`;
      return image.decode().then(
        () => ({ width: image.naturalWidth, height: image.naturalHeight }),
        () => null,
      );
    },
  };

  if (runtime === undefined || root === null) {
    throw new Error('The render page has no KadrionRuntime or no root.');
  }
  Object.defineProperty(window, 'kadrionProducer', { value: Object.freeze(api) });
}

/** The agent as the script text of the render page (D25.2, D28.3). */
export const PRODUCER_AGENT_SCRIPT = `(${String(producerAgent)})();`;
