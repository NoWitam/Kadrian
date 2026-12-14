/**
 * `inspectLayout` before a page opens (D103.3, KL2 of D103.7): the limits of
 * the facts, `layoutInstants` checked before anything is read and
 * `layoutNodes` on the state the runtime evaluates without a browser, the
 * times on the grid, and the count of the nodes of a state at any depth. That
 * it renders and reads the facts in the pinned Chromium is `tests/pinned`'s
 * business.
 */
import { evaluateComposition } from '@kadrion/runtime';
import { validateComposition } from '@kadrion/schema';
import {
  generateReferenceAssets,
  nestedComposition,
  referenceComposition,
} from '@kadrion/test-fixtures';
import { describe, expect, it } from 'vitest';

import type { LaunchedChromium } from '../src/environment.js';
import {
  inspectLayout,
  LAYOUT_FACTS_VERSION,
  MAX_LAYOUT_INSTANTS,
  MAX_LAYOUT_NODES,
  stateNodeCount,
  type LayoutRequest,
} from '../src/layout.js';
import type { ProducerAssetResolver } from '../src/media-path.js';

const ASSETS = generateReferenceAssets();
const resolver: ProducerAssetResolver = ({ id }) => {
  const asset = ASSETS.find((candidate) => candidate.id === id);
  return asset === undefined ? null : { mediaType: asset.mediaType, bytes: asset.bytes };
};
/** A browser no test may reach: every refusal here comes before a page opens. */
const NO_BROWSER = new Proxy({} as LaunchedChromium, {
  get() {
    throw new Error('The browser was used.');
  },
});

async function refusal(
  request: Partial<LayoutRequest>,
): Promise<{ code: string; message: string }> {
  try {
    await inspectLayout({
      document: referenceComposition,
      resolveAsset: resolver,
      timesUs: [0],
      chromium: NO_BROWSER,
      ...request,
    });
  } catch (reason) {
    const { code, message } = reason as { code: string; message: string };
    return { code, message };
  }
  throw new Error('inspectLayout did not refuse.');
}

interface LooseNode {
  readonly type: string;
  readonly id: string;
}
interface LooseComposition {
  readonly fps: number;
  readonly scenes: readonly { readonly nodes: readonly LooseNode[] }[];
}
const REFERENCE = structuredClone(referenceComposition) as LooseComposition;

/** The reference composition with `extra` more text nodes in its scene. */
function crowded(extra: number): unknown {
  const scene = REFERENCE.scenes[0];
  if (scene === undefined) throw new Error('No scene.');
  const title = scene.nodes.find(({ type }) => type === 'text');
  if (title === undefined) throw new Error('No text node.');
  const copies = Array.from({ length: extra }, (_, index) => ({
    ...title,
    id: `copy-${String(index)}`,
    animations: [],
  }));
  return { ...REFERENCE, scenes: [{ ...scene, nodes: [...scene.nodes, ...copies] }] };
}

describe('inspectLayout before a page opens (D103.3)', () => {
  it('states the version of the facts and the limits of the ADR', () => {
    expect(LAYOUT_FACTS_VERSION).toBe(1);
    expect(MAX_LAYOUT_INSTANTS).toBe(64);
    expect(MAX_LAYOUT_NODES).toBe(512);
  });

  it('refuses more instants than the limit, naming layoutInstants, before it reads the document', async () => {
    const times = Array.from({ length: MAX_LAYOUT_INSTANTS + 1 }, (_, index) => index * 33_333);
    const { code, message } = await refusal({
      document: 'not a document',
      timesUs: times,
      resolveAsset: () => {
        throw new Error('An asset was read.');
      },
    });
    expect(code).toBe('limit-exceeded');
    expect(message).toContain('layoutInstants is 65, more than the limit of 64');
  });

  it('refuses a state of more nodes than the limit, naming layoutNodes, counted without a browser', async () => {
    // The reference scene has 6 nodes (a group of 2 included): 507 copies make 513.
    const { code, message } = await refusal({ document: crowded(507) });
    expect(code).toBe('limit-exceeded');
    expect(message).toContain('layoutNodes is 513, more than the limit of 512');
    // 506 copies are 512 nodes: the limit holds, and the refusal that follows is the browser's.
    await expect(
      inspectLayout({
        document: crowded(506),
        resolveAsset: resolver,
        timesUs: [0],
        chromium: NO_BROWSER,
      }),
    ).rejects.toThrow('The browser was used.');
  });

  it('refuses a time that is not on the grid, and the limits of the job', async () => {
    expect((await refusal({ timesUs: [1] })).code).toBe('frame-out-of-range');
    expect((await refusal({ timesUs: [0, 33_333], limits: { maxFrames: 1 } })).code).toBe(
      'limit-exceeded',
    );
    expect((await refusal({ document: { ...REFERENCE, fps: 0 } })).code).toBe('invalid-document');
  });

  it('counts the nodes of a state at any depth: a group with its children, an instance with its nodes', () => {
    const reference = validateComposition(referenceComposition);
    const nested = validateComposition(nestedComposition);
    if (!reference.ok || !nested.ok) throw new Error('A fixture is invalid.');
    const referenceState = evaluateComposition(reference.composition, 0);
    expect(stateNodeCount(referenceState.scenes[0]?.nodes ?? [])).toBe(6);
    const nestedState = evaluateComposition(nested.composition, 800_000);
    const nodes = nestedState.scenes.flatMap((scene) => scene.nodes);
    expect(stateNodeCount(nodes)).toBeGreaterThan(nodes.length);
  });
});
