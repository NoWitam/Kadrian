/**
 * The capability lock of D95, run here in a window of its own as the shell
 * runs it before the author's html: the network globals that the element's
 * policy does not govern are gone for good, a nested document is removed
 * before it loads, a declared shadow root is refused at the mount, and a
 * refused element answers `kadrion:refused` and nothing else. Chromium is
 * measured by `tests/pinned/custom-html.pinned.test.ts` and
 * `tests/pinned/player.pinned.test.ts`.
 */
import type { CustomHtmlNode } from '@kadrion/schema';
import { JSDOM, type DOMWindow } from 'jsdom';
import { describe, expect, it } from 'vitest';

import { RenderError } from '../src/index.js';
import {
  declaresShadowRoot,
  NESTED_DOCUMENT_SELECTOR,
  REMOVED_GLOBALS,
  REMOVED_NAVIGATOR_MEMBERS,
  REMOVED_PARSERS,
  sandboxFrame,
  shellHead,
} from '../src/sandbox.js';

function node(overrides: Partial<CustomHtmlNode> = {}): CustomHtmlNode {
  return {
    id: 'html-node',
    type: 'custom-html',
    startUs: 0,
    durationUs: 9_000_000,
    position: { x: 0, y: 0 },
    scale: { x: 1, y: 1 },
    rotation: 0,
    origin: { x: 0, y: 0 },
    flip: { x: false, y: false },
    corners: {
      topLeft: { x: 0, y: 0 },
      topRight: { x: 0, y: 0 },
      bottomRight: { x: 0, y: 0 },
      bottomLeft: { x: 0, y: 0 },
    },
    opacity: 1,
    animations: [],
    width: 100,
    height: 100,
    html: '',
    fontAssetIds: [],
    assetIds: [],
    parameters: [],
    ...overrides,
  };
}

function clockScript(head: string): string {
  const start = head.indexOf('<script>') + '<script>'.length;
  return head.slice(start, head.indexOf('</script>', start));
}

interface Element {
  readonly window: DOMWindow;
  /** What the element posted to its parent. */
  readonly posted: { type?: string }[];
  /** How many time messages reached a listener of the author's. */
  readonly heard: { count: number };
  /** Whether the shell stopped the parser. */
  readonly stopped: { count: number };
  push(timeUs: number, requestId?: number): Promise<void>;
}

/** A window that runs the shell's script, after `before` and then `author`. */
function element(author = '', before: (window: DOMWindow) => void = () => undefined): Element {
  const dom = new JSDOM('<!doctype html><html><head></head><body></body></html>', {
    runScripts: 'outside-only',
  });
  const { window } = dom;
  const posted: { type?: string }[] = [];
  const heard = { count: 0 };
  const stopped = { count: 0 };
  // The window is its own parent here: the shell accepts its parent as the source.
  window.parent.postMessage = (message: unknown): void => {
    posted.push(message as { type?: string });
  };
  window.stop = (): void => {
    stopped.count += 1;
  };
  before(window);
  window.eval(clockScript(shellHead(node(), {})));
  // Through the prototype, so that the clock still answers (D78.1) while the test counts.
  window.EventTarget.prototype.addEventListener.call(window, 'message', () => {
    heard.count += 1;
  });
  if (author !== '') window.eval(author);
  window.document.dispatchEvent(new window.Event('DOMContentLoaded'));
  return {
    window,
    posted,
    heard,
    stopped,
    async push(timeUs, requestId = 0) {
      window.dispatchEvent(
        new window.MessageEvent('message', {
          source: window as unknown as Window,
          data: { type: 'kadrion:time', version: 1, instanceId: 'html-node', requestId, timeUs },
        }),
      );
      await new Promise((resolve) => setTimeout(resolve, 0));
    },
  };
}

/** Lets the mutation observer run: its records are delivered in a microtask. */
const settled = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));

describe('the globals of D95.1', () => {
  it('names the removed globals, members, and parsers', () => {
    expect(REMOVED_GLOBALS).toEqual([
      'RTCPeerConnection',
      'webkitRTCPeerConnection',
      'RTCDataChannel',
      'RTCIceCandidate',
      'RTCSessionDescription',
      'RTCRtpSender',
      'RTCRtpReceiver',
      'RTCRtpTransceiver',
      'RTCDtlsTransport',
      'RTCIceTransport',
      'RTCSctpTransport',
      'RTCCertificate',
      'WebTransport',
      'WebSocket',
      'EventSource',
      'Worker',
      'SharedWorker',
    ]);
    expect(REMOVED_NAVIGATOR_MEMBERS).toEqual(['mediaDevices', 'sendBeacon']);
    expect(REMOVED_PARSERS).toHaveLength(6);
    expect(NESTED_DOCUMENT_SELECTOR).toBe('iframe,frame,object,embed,fencedframe,portal');
  });

  it('defines each as undefined, not writable, and not configurable, before the author runs', () => {
    const { window } = element();
    for (const name of REMOVED_GLOBALS) {
      expect(Object.getOwnPropertyDescriptor(window, name), name).toEqual({
        value: undefined,
        writable: false,
        enumerable: false,
        configurable: false,
      });
    }
    const prototype = (window as unknown as { Navigator: { prototype: object } }).Navigator
      .prototype;
    for (const name of REMOVED_NAVIGATOR_MEMBERS) {
      for (const target of [prototype, window.navigator]) {
        expect(Object.getOwnPropertyDescriptor(target, name)?.configurable, name).toBe(false);
        expect((target as Record<string, unknown>)[name], name).toBeUndefined();
      }
    }
    const document = window.document as unknown as Record<string, unknown>;
    expect(document.write).toBeUndefined();
    expect(document.writeln).toBeUndefined();
    expect(document.open).toBeUndefined();
    expect((window.Element.prototype as unknown as Record<string, unknown>).setHTMLUnsafe).toBe(
      undefined,
    );
  });

  it('lets no author code put one back', () => {
    const outcome = element(`
      var r = {};
      try { WebSocket = function () {}; r.assign = typeof WebSocket } catch (e) { r.assign = e.name }
      try { Object.defineProperty(window, 'RTCPeerConnection', { value: function () {} }); r.define = 'defined' } catch (e) { r.define = e.name }
      r.deleted = delete window.Worker;
      try { Object.defineProperty(Navigator.prototype, 'sendBeacon', { value: function () {} }); r.member = 'defined' } catch (e) { r.member = e.name }
      try { Document.prototype.write = function () {}; r.write = typeof document.write } catch (e) { r.write = e.name }
      try { Element.prototype.attachShadow = function () {}; r.attach = 'replaced' } catch (e) { r.attach = e.name }
      window.result = r;
    `);
    expect((outcome.window as unknown as { result: unknown }).result).toEqual({
      assign: 'undefined',
      define: 'TypeError',
      deleted: false,
      member: 'TypeError',
      write: 'undefined',
      attach: 'replaced',
    });
    // The assignment in sloppy code fails silently; the shadow wrapper stays the shell's.
    expect(outcome.window.Element.prototype.attachShadow.name).toBe('attachShadow');
  });

  it('answers as before for an element that adds no nested document', async () => {
    const outcome =
      element(`var d = document.createElement('div'); d.innerHTML = '<p>x</p>'; document.body.appendChild(d);
      document.body.appendChild(document.createElement('div')).attachShadow({ mode: 'closed' }).innerHTML = '<b>y</b>';`);
    await settled();
    await outcome.push(1_000_000, 3);
    expect(outcome.posted).toEqual([
      {
        type: 'kadrion:time-ack',
        version: 1,
        instanceId: 'html-node',
        requestId: 3,
        timeUs: 1_000_000,
      },
    ]);
    expect(outcome.heard.count).toBe(1);
    expect(outcome.stopped.count).toBe(0);
  });
});

describe('nested documents of D95.2 and the refusal of D95.3', () => {
  it.each([
    ['a frame of the DOM', "document.body.appendChild(document.createElement('iframe'))"],
    [
      'a frame by innerHTML',
      "var d = document.createElement('div'); d.innerHTML = '<iframe srcdoc=x></iframe>'; document.body.appendChild(d)",
    ],
    [
      'a frame in a closed shadow root',
      "var h = document.body.appendChild(document.createElement('div')); h.attachShadow({ mode: 'closed' }).appendChild(document.createElement('iframe'))",
    ],
    [
      'a frame in an open shadow root added later',
      "var h = document.createElement('div'); h.attachShadow({ mode: 'open' }).innerHTML = '<p><iframe></iframe></p>'; document.body.appendChild(h)",
    ],
    ['an object', "document.body.appendChild(document.createElement('object'))"],
    ['an embed', "document.body.appendChild(document.createElement('embed'))"],
    ['a frame', "document.body.appendChild(document.createElement('frame'))"],
  ])('removes %s and refuses the element', async (_name, author) => {
    const outcome = element(author);
    await settled();
    expect(outcome.window.document.querySelectorAll(NESTED_DOCUMENT_SELECTOR)).toHaveLength(0);
    await outcome.push(2_000_000, 7);
    expect(outcome.posted).toEqual([
      {
        type: 'kadrion:refused',
        version: 1,
        instanceId: 'html-node',
        requestId: 7,
        timeUs: 2_000_000,
      },
    ]);
    // The author's listener never hears the time, so it cannot answer for itself.
    expect(outcome.heard.count).toBe(0);
  });

  it('stays refused for every later time, and answers nothing that is not a valid time', async () => {
    const outcome = element("document.body.appendChild(document.createElement('iframe'))");
    await settled();
    outcome.window.dispatchEvent(
      new outcome.window.MessageEvent('message', {
        source: outcome.window as unknown as Window,
        data: { type: 'kadrion:time', version: 2 },
      }),
    );
    await outcome.push(0, 1);
    await outcome.push(33_333, 2);
    expect(outcome.posted.map(({ type }) => type)).toEqual(['kadrion:refused', 'kadrion:refused']);
    expect(outcome.heard.count).toBe(0);
  });

  it('refuses the element and stops the parser when a global cannot be removed', async () => {
    const outcome = element('', (window) => {
      Object.defineProperty(window, 'WebSocket', {
        value: function WebSocket() {},
        writable: false,
        configurable: false,
      });
    });
    expect(outcome.stopped.count).toBe(1);
    await outcome.push(0, 0);
    expect(outcome.posted.map(({ type }) => type)).toEqual(['kadrion:refused']);
  });

  it('cannot be silenced by a prototype the author changes', async () => {
    const outcome = element(`
      Object.defineProperty(MessageEvent.prototype, 'data', { get: function () { return null } });
      Object.defineProperty(MutationRecord.prototype, 'addedNodes', { get: function () { return [] } });
      Element.prototype.remove = function () {};
      Element.prototype.querySelectorAll = function () { return [] };
      Function.prototype.call = function () {};
      document.body.appendChild(document.createElement('div')).appendChild(document.createElement('iframe'));
    `);
    await settled();
    expect(outcome.window.document.getElementsByTagName('iframe')).toHaveLength(0);
    await outcome.push(0, 4);
    expect(outcome.posted).toEqual([
      { type: 'kadrion:refused', version: 1, instanceId: 'html-node', requestId: 4, timeUs: 0 },
    ]);
  });
});

describe('a declared shadow root at the mount (D95.2)', () => {
  it('reads the attribute in any case, and nothing else', () => {
    expect(declaresShadowRoot('<template shadowrootmode="open"></template>')).toBe(true);
    expect(declaresShadowRoot('<template ShadowRootMode=closed>')).toBe(true);
    expect(declaresShadowRoot('<template shadowroot="open"></template>')).toBe(false);
    expect(declaresShadowRoot("var mode = 'shadow' + 'rootmode'")).toBe(false);
  });

  it('refuses the element before its frame exists', () => {
    const { window } = new JSDOM('<!doctype html><html><body></body></html>');
    const error = (() => {
      try {
        sandboxFrame(
          window.document,
          node({ html: '<div><template SHADOWROOTMODE="closed"><p>x</p></template></div>' }),
          {},
        );
      } catch (thrown) {
        return thrown;
      }
      return null;
    })();
    expect(error).toBeInstanceOf(RenderError);
    expect((error as RenderError).code).toBe('custom-html-refused');
    expect(window.document.querySelectorAll('iframe')).toHaveLength(0);
  });
});
