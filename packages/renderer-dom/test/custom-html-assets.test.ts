/**
 * Assets and a list in the shell of a Custom HTML element (D94.3, D94.4): the
 * policy grows only by what the element lists; `kadrion.assets` holds the
 * `data:` URL of each image and SVG asset, `kadrion.data` each data asset,
 * parsed in the frame and frozen to its leaves; one script element per script
 * asset follows the managed clock, in the order of `assetIds`, before the
 * author's html; a list parameter is a frozen array of frozen objects and no
 * CSS property; and URLs of another kind, or bytes past the limits, are
 * refused before the frame exists.
 */
import type { Asset, CustomHtmlNode } from '@kadrion/schema';
import { JSDOM } from 'jsdom';
import { describe, expect, it } from 'vitest';

import {
  MAX_CUSTOM_HTML_ASSET_BYTES,
  MAX_CUSTOM_HTML_ELEMENT_BYTES,
  RenderError,
  RENDER_PAGE_POLICY,
} from '../src/index.js';
import { assetText } from '../src/resolve.js';
import {
  CONTENT_SECURITY_POLICY,
  elementPolicy,
  sandboxFrame,
  sandboxShell,
  shellHead,
  startsWithShell,
} from '../src/sandbox.js';

const ASSETS: readonly Pick<Asset, 'id' | 'type'>[] = [
  { id: 'asset-font', type: 'font' },
  { id: 'asset-image', type: 'image' },
  { id: 'asset-svg', type: 'svg' },
  { id: 'asset-data', type: 'data' },
  { id: 'asset-lib', type: 'script' },
  { id: 'asset-app', type: 'script' },
];

function dataUrl(mediaType: string, text: string): string {
  return `data:${mediaType};base64,${Buffer.from(text, 'utf8').toString('base64')}`;
}

const URLS: Readonly<Record<string, string>> = {
  'asset-font': 'data:font/ttf;base64,AAEAAA==',
  'asset-image': 'data:image/png;base64,iVBORw0KGgo=',
  'asset-svg': dataUrl('image/svg+xml', '<svg xmlns="http://www.w3.org/2000/svg"/>'),
  'asset-data': dataUrl('application/json', '{"rows":[{"label":"Zürich","value":3}],"total":3}'),
  'asset-lib': dataUrl('text/javascript', 'window.lib = 1;'),
  'asset-app': dataUrl('text/javascript', 'window.app = window.lib + 1;'),
};

function node(overrides: Partial<CustomHtmlNode> = {}): CustomHtmlNode {
  return {
    id: 'html-node',
    type: 'custom-html',
    startUs: 0,
    durationUs: 1_000_000,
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
    html: '<div id="author"></div>',
    fontAssetIds: [],
    assetIds: [],
    parameters: [],
    ...overrides,
  };
}

function codeOf(run: () => unknown): string | null {
  try {
    run();
  } catch (thrown) {
    expect(thrown).toBeInstanceOf(RenderError);
    return (thrown as RenderError).code;
  }
  return null;
}

/** The `kadrion` object a window gets from the managed clock of `head`. */
function kadrionOf(head: string): Record<string, unknown> {
  const dom = new JSDOM('<!doctype html><html><head></head><body></body></html>', {
    runScripts: 'outside-only',
  });
  const window = dom.window as unknown as Record<string, unknown> & { eval(code: string): void };
  window['TextDecoder'] ??= TextDecoder;
  const start = head.indexOf('<script>') + '<script>'.length;
  window.eval(head.slice(start, head.indexOf('</script>', start)));
  return window['kadrion'] as Record<string, unknown>;
}

describe('the policy of an element (D94.3)', () => {
  it('is the policy of D78 for an element without assets, and grows only by what it lists', () => {
    expect(elementPolicy([])).toBe(CONTENT_SECURITY_POLICY);
    expect(elementPolicy(['data'])).toBe(CONTENT_SECURITY_POLICY);
    expect(elementPolicy(['image'])).toBe(
      "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data:; font-src data:; base-uri 'none'; form-action 'none'",
    );
    expect(elementPolicy(['svg'])).toBe(elementPolicy(['image']));
    expect(elementPolicy(['script'])).toBe(
      "default-src 'none'; script-src 'unsafe-inline' data:; style-src 'unsafe-inline'; font-src data:; base-uri 'none'; form-action 'none'",
    );
    expect(elementPolicy(['script', 'image', 'data'])).toBe(
      "default-src 'none'; script-src 'unsafe-inline' data:; style-src 'unsafe-inline'; img-src data:; font-src data:; base-uri 'none'; form-action 'none'",
    );
  });

  it('is inherited from a render page that admits data: scripts and images', () => {
    expect(RENDER_PAGE_POLICY).toContain("script-src 'unsafe-inline' data:");
    expect(RENDER_PAGE_POLICY).toContain('img-src data:');
  });

  it('goes into the frame of the element first, before any byte of the author', () => {
    const dom = new JSDOM('<!doctype html><html><body></body></html>');
    const frame = sandboxFrame(
      dom.window.document,
      node({ assetIds: ['asset-image', 'asset-lib'] }),
      URLS,
      ASSETS,
    );
    const srcdoc = frame.getAttribute('srcdoc') ?? '';
    expect(srcdoc).toContain(
      `content="${elementPolicy(['image', 'script'])}"><meta name="kadrion-instance" content="html-node">`,
    );
    expect(srcdoc.endsWith('</head><div id="author"></div>')).toBe(true);
    const plain = sandboxFrame(dom.window.document, node(), {}, ASSETS);
    expect(plain.getAttribute('srcdoc')).toContain(`content="${CONTENT_SECURITY_POLICY}"`);
  });
});

describe('the shell a synchronization recognises (D23.4, D94.3)', () => {
  it('is the shell of the node under any policy an element can have, and nothing else', () => {
    const dom = new JSDOM('<!doctype html><html><body></body></html>');
    for (const assetIds of [[], ['asset-image'], ['asset-lib'], ['asset-svg', 'asset-lib']]) {
      const frame = sandboxFrame(dom.window.document, node({ assetIds }), URLS, ASSETS);
      expect(startsWithShell(frame.getAttribute('srcdoc') ?? '', 'html-node')).toBe(true);
      expect(startsWithShell(frame.getAttribute('srcdoc') ?? '', 'other-node')).toBe(false);
    }
    expect(startsWithShell(sandboxShell('html-node', 'default-src *'), 'html-node')).toBe(false);
  });
});

describe('the assets in the shell (D94.3)', () => {
  const head = shellHead(
    node({
      fontAssetIds: ['asset-font'],
      assetIds: ['asset-app', 'asset-image', 'asset-data', 'asset-svg', 'asset-lib'],
    }),
    URLS,
    ASSETS,
  );

  it('runs one script element per script asset after the managed clock, in the order of assetIds', () => {
    const tags = [...head.matchAll(/<script( src="([^"]*)")?>/g)].map((match) => match[2] ?? '');
    expect(tags).toEqual(['', URLS['asset-app'], URLS['asset-lib']]);
    expect(head.endsWith(`<script src="${String(URLS['asset-lib'])}"></script></head>`)).toBe(true);
  });

  it('gives kadrion.assets the URL of each image and SVG asset, and kadrion.data each data asset parsed', () => {
    const kadrion = kadrionOf(head);
    expect(kadrion['assets']).toEqual({
      'asset-image': URLS['asset-image'],
      'asset-svg': URLS['asset-svg'],
    });
    expect(kadrion['data']).toEqual({
      'asset-data': { rows: [{ label: 'Zürich', value: 3 }], total: 3 },
    });
    const data = kadrion['data'] as { 'asset-data': { rows: object[] } };
    expect(Object.isFrozen(kadrion['assets'])).toBe(true);
    expect(Object.isFrozen(data)).toBe(true);
    expect(Object.isFrozen(data['asset-data'])).toBe(true);
    expect(Object.isFrozen(data['asset-data'].rows)).toBe(true);
    expect(Object.isFrozen(data['asset-data'].rows[0])).toBe(true);
  });

  it('gives an element without assets empty, frozen objects', () => {
    const kadrion = kadrionOf(shellHead(node(), {}, ASSETS));
    expect(kadrion['assets']).toEqual({});
    expect(kadrion['data']).toEqual({});
    expect(Object.isFrozen(kadrion['data'])).toBe(true);
  });

  it('refuses a URL that is missing, no data: URL of base64 bytes, or of another media type', () => {
    const refused = (assetId: string, url: string | undefined): string | null => {
      const urls = Object.fromEntries(
        Object.entries({ ...URLS, [assetId]: url }).filter(
          (entry): entry is [string, string] => entry[1] !== undefined,
        ),
      );
      return codeOf(() => shellHead(node({ assetIds: [assetId] }), urls, ASSETS));
    };
    expect(refused('asset-lib', undefined)).toBe('asset-url-invalid');
    expect(refused('asset-lib', 'https://example.com/lib.js')).toBe('asset-url-invalid');
    expect(refused('asset-lib', 'data:text/javascript,alert(1)')).toBe('asset-url-invalid');
    expect(refused('asset-lib', 'data:application/json;base64,e30=')).toBe('asset-url-invalid');
    expect(refused('asset-data', 'data:text/javascript;base64,e30=')).toBe('asset-url-invalid');
    expect(refused('asset-image', 'data:image/svg+xml;base64,PHN2Zy8+')).toBe('asset-url-invalid');
    expect(refused('asset-svg', 'data:image/png;base64,iVBORw0KGgo=')).toBe('asset-url-invalid');
    expect(refused('asset-image', 'data:image/png;base64,iVBO"><script>')).toBe(
      'asset-url-invalid',
    );
    // An asset the document does not know is refused, never guessed.
    expect(codeOf(() => shellHead(node({ assetIds: ['asset-lib'] }), URLS, []))).toBe(
      'asset-url-invalid',
    );
  });

  it('refuses an asset past MAX_CUSTOM_HTML_ASSET_BYTES, and all of them past MAX_CUSTOM_HTML_ELEMENT_BYTES, before the frame exists; fonts count toward neither', () => {
    expect(MAX_CUSTOM_HTML_ASSET_BYTES * 2).toBeLessThanOrEqual(MAX_CUSTOM_HTML_ELEMENT_BYTES);
    const ofBytes = (bytes: number): string =>
      `data:text/javascript;base64,${Buffer.alloc(bytes, 0x20).toString('base64')}`;
    const assets: Pick<Asset, 'id' | 'type'>[] = [
      { id: 'a', type: 'script' },
      { id: 'b', type: 'script' },
      { id: 'c', type: 'script' },
    ];
    const at = MAX_CUSTOM_HTML_ASSET_BYTES;
    expect(codeOf(() => shellHead(node({ assetIds: ['a'] }), { a: ofBytes(at) }, assets))).toBe(
      null,
    );
    expect(codeOf(() => shellHead(node({ assetIds: ['a'] }), { a: ofBytes(at + 1) }, assets))).toBe(
      'custom-html-too-large',
    );
    const third = MAX_CUSTOM_HTML_ELEMENT_BYTES - 2 * at;
    const urls = { a: ofBytes(at), b: ofBytes(at), c: ofBytes(third) };
    expect(codeOf(() => shellHead(node({ assetIds: ['a', 'b', 'c'] }), urls, assets))).toBe(null);
    const over = { ...urls, c: ofBytes(third + 1) };
    const dom = new JSDOM('<!doctype html><html><body></body></html>');
    expect(
      codeOf(() =>
        sandboxFrame(dom.window.document, node({ assetIds: ['a', 'b', 'c'] }), over, assets),
      ),
    ).toBe('custom-html-too-large');
    expect(dom.window.document.querySelectorAll('iframe')).toHaveLength(0);
    // A font keeps the rule of D78: it counts toward neither limit.
    const font = `data:font/ttf;base64,${Buffer.alloc(MAX_CUSTOM_HTML_ELEMENT_BYTES + 1).toString('base64')}`;
    expect(
      codeOf(() =>
        shellHead(node({ fontAssetIds: ['f'], assetIds: ['a'] }), { f: font, a: ofBytes(at) }, [
          ...assets,
          { id: 'f', type: 'font' },
        ]),
      ),
    ).toBe(null);
  });
});

describe('a list parameter in the shell (D94.4)', () => {
  const custom = node({
    parameters: [
      { key: 'accent', type: 'color', value: '#f79009' },
      {
        key: 'rows',
        type: 'list',
        value: [
          [
            { key: 'label', type: 'text', value: 'A' },
            { key: 'value', type: 'number', value: 1 },
          ],
          [
            { key: 'label', type: 'text', value: 'B' },
            { key: 'value', type: 'number', value: 2 },
          ],
        ],
      },
    ],
  });

  it('is a frozen array of frozen objects of its fields by key', () => {
    const parameters = kadrionOf(shellHead(custom, {}))['parameters'] as {
      rows: { label: string; value: number }[];
    };
    expect(parameters).toEqual({
      accent: '#f79009',
      rows: [
        { label: 'A', value: 1 },
        { label: 'B', value: 2 },
      ],
    });
    expect(Object.isFrozen(parameters)).toBe(true);
    expect(Object.isFrozen(parameters.rows)).toBe(true);
    expect(Object.isFrozen(parameters.rows[1])).toBe(true);
  });

  it('is no CSS property', () => {
    expect(shellHead(custom, {}).startsWith('<style>:root{--accent:#f79009}</style>')).toBe(true);
  });
});

describe('the text of a data or script asset (D94.3)', () => {
  const bytes = (text: string): Uint8Array => new TextEncoder().encode(text);

  it('is UTF-8 without a byte-order mark, and for data one JSON value', () => {
    expect(assetText('data', bytes('{"a":[1,2]}'))).toBe('{"a":[1,2]}');
    expect(assetText('data', bytes(' "ł" '))).toBe(' "ł" ');
    expect(assetText('script', bytes('let a = "ł";'))).toBe('let a = "ł";');
    expect(assetText('data', bytes('{"a":1} {"b":2}'))).toBeNull();
    expect(assetText('data', bytes(''))).toBeNull();
    expect(assetText('script', Uint8Array.of(0xc3, 0x28))).toBeNull();
    expect(assetText('script', Uint8Array.of(0xef, 0xbb, 0xbf, 0x31))).toBeNull();
    expect(assetText('data', Uint8Array.of(0xef, 0xbb, 0xbf, 0x31))).toBeNull();
  });
});
