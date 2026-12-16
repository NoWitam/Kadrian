/**
 * Custom HTML in a definition in the mounted tree (D104.4, D104.5): each
 * placement is a frame of its own, named by its path in its shell, its
 * `kadrion.instanceId`, and its `kadrion-instance` meta, seeded by its node's
 * document ID, with the parameters of its instance, an asset parameter's
 * asset among its own; the limits of D94.3 hold per placement, named by its
 * path; and the assets of all frames of a page are at most 32 MiB.
 */
import { PLACED_SERIES, placedHtmlComposition } from '@kadrion/test-fixtures';
import { describe, expect, it } from 'vitest';

import { MAX_CUSTOM_HTML_ASSET_BYTES, mountComposition, RenderError } from '../src/index.js';
import { MAX_CUSTOM_HTML_PAGE_BYTES } from '../src/sandbox.js';
import {
  createRoot,
  derived,
  draftNode,
  elementOf,
  reference,
  referenceUrls,
  TRUSTED,
  validated,
  type Draft,
} from './support.js';

function dataUrl(mediaType: string, text: string): string {
  return `data:${mediaType};base64,${Buffer.from(text, 'utf8').toString('base64')}`;
}

const URLS: Readonly<Record<string, string>> = {
  'asset-font': 'data:font/ttf;base64,AAEAAA==',
  'asset-series-a': dataUrl('application/json', JSON.stringify(PLACED_SERIES['asset-series-a'])),
  'asset-series-b': dataUrl('application/json', JSON.stringify(PLACED_SERIES['asset-series-b'])),
};

const composition = validated(placedHtmlComposition);

function srcdocOf(root: HTMLElement, id: string): string {
  const frame = elementOf(root, id).querySelector('iframe');
  if (frame === null) throw new Error(`No frame of ${id}.`);
  return frame.getAttribute('srcdoc') ?? '';
}

function thrown(run: () => unknown): RenderError {
  try {
    run();
  } catch (error) {
    if (error instanceof RenderError) return error;
    throw error;
  }
  throw new Error('Nothing was thrown.');
}

describe('the frames of Custom HTML in a definition (D104.4)', () => {
  it('mounts each placement as a frame of its own, named by its path and seeded by its document ID', () => {
    const root = createRoot();
    mountComposition(root, composition, URLS, TRUSTED);
    expect(root.querySelectorAll('iframe')).toHaveLength(2);
    // An element of a scene keeps its shell: its seed is its instance ID (D104.4).
    const scene = createRoot();
    mountComposition(scene, reference, referenceUrls, TRUSTED);
    expect(srcdocOf(scene, 'node-custom-html')).toContain('clock.seed=hash(INSTANCE,2166136261)');
    for (const [path, start] of [
      ['chart-a/card-chart', 100_000],
      ['chart-b/card-chart', 100_000],
    ] as const) {
      const srcdoc = srcdocOf(root, path);
      expect(srcdoc).toContain(`<meta name="kadrion-instance" content="${path}">`);
      expect(srcdoc).toContain(`var INSTANCE="${path}",START=${String(start)},PARAMETERS=`);
      expect(srcdoc).toContain('clock.seed=hash("card-chart",2166136261)');
    }
  });

  it('gives each placement the parameters and the asset of its instance, and no other (D104.5)', () => {
    const root = createRoot();
    mountComposition(root, composition, URLS, TRUSTED);
    const a = srcdocOf(root, 'chart-a/card-chart');
    const b = srcdocOf(root, 'chart-b/card-chart');
    expect(a).toContain(
      'PARAMETERS={"beats":[{"timeUs":400000,"level":1},{"timeUs":1100000,"level":0.6}],"series":"asset-series-a","zero":-100000}',
    );
    expect(b).toContain(
      'PARAMETERS={"beats":[{"timeUs":400000,"level":1},{"timeUs":1000000,"level":0.5}],"series":"asset-series-b","zero":-300000}',
    );
    // The asset of the parameter joins the element's data, as if assetIds listed it.
    expect(a).toContain('"asset-series-a"');
    expect(a).not.toContain('"asset-series-b"');
    expect(b).toContain('"asset-series-b"');
    expect(b).not.toContain('"asset-series-a"');
    expect(a).toContain(URLS['asset-series-a']);
    expect(b).toContain(URLS['asset-series-b']);
  });

  it('refuses a placement past the limits of an element, named by its path (D94.3)', () => {
    const big = 'x'.repeat(MAX_CUSTOM_HTML_ASSET_BYTES + 1);
    const error = thrown(() => {
      mountComposition(
        createRoot(),
        composition,
        { ...URLS, 'asset-series-b': dataUrl('application/json', JSON.stringify(big)) },
        TRUSTED,
      );
    });
    expect(error.code).toBe('custom-html-too-large');
    expect(error.message).toContain('"chart-b/card-chart"');
  });
});

describe('the assets of all Custom HTML frames of a page (D104.4)', () => {
  /** The reference with `count` elements, each with two images of 512 KiB: 1 MiB each. */
  function elements(count: number): {
    document: ReturnType<typeof validated>;
    urls: Record<string, string>;
  } {
    const document = derived((draft: Draft) => {
      draft.assets.push(
        { id: 'asset-big-1', type: 'image', contentHash: `sha256:${'1'.repeat(64)}` },
        { id: 'asset-big-2', type: 'image', contentHash: `sha256:${'2'.repeat(64)}` },
      );
      const element = draftNode(draft, 'node-custom-html');
      const scene = draft.scenes[0];
      if (element.type !== 'custom-html' || scene === undefined) throw new Error('No element.');
      element.assetIds = ['asset-big-1', 'asset-big-2'];
      for (let at = 1; at < count; at += 1) {
        scene.nodes.push({ ...structuredClone(element), id: `node-custom-html-${String(at)}` });
      }
    });
    const bytes = Buffer.alloc(MAX_CUSTOM_HTML_ASSET_BYTES, 7).toString('base64');
    return {
      document,
      urls: {
        ...referenceUrls,
        'asset-big-1': `data:image/png;base64,${bytes}`,
        'asset-big-2': `data:image/png;base64,${bytes}`,
      },
    };
  }

  it('is 32 MiB', () => {
    expect(MAX_CUSTOM_HTML_PAGE_BYTES).toBe(32 * 1024 * 1024);
  });

  it('mounts 32 elements of 1 MiB and refuses 33 with custom-html-too-large', () => {
    const fits = elements(32);
    expect(() => {
      mountComposition(createRoot(), fits.document, fits.urls, TRUSTED);
    }).not.toThrow();
    const over = elements(33);
    const error = thrown(() => {
      mountComposition(createRoot(), over.document, over.urls, TRUSTED);
    });
    expect(error.code).toBe('custom-html-too-large');
    expect(error.message).toBe(
      `The assets of the 33 Custom HTML frames of the page have ${String(33 * 1024 * 1024)} bytes; a page has at most ${String(32 * 1024 * 1024)} (D104.4).`,
    );
  });

  it('leaves a page whose Custom HTML is disabled alone', () => {
    const over = elements(33);
    expect(() => {
      mountComposition(createRoot(), over.document, over.urls, {
        customHtml: { mode: 'disabled' },
      });
    }).not.toThrow();
  });
});
