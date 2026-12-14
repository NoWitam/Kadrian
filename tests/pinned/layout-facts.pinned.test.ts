/**
 * The layout facts of a rendered frame in pinned Chromium (D103.1, KL1 of
 * D103.7). The Producer's render session renders and captures each instant
 * (D86.2); the test then calls `KadrionRuntime.layoutFacts` in the render page
 * with the host a Producer lends, as the agent of KL2 will, on the reference
 * composition and on fixtures with captions (in one piece and in pieces), an
 * instance that cuts its definition, a rotated and a cornered node (D91), a
 * clip transition, a mask and a matte, and Custom HTML with text:
 *
 * - two runs in two fresh render sessions give byte-equal facts;
 * - the call writes nothing: a `MutationObserver` on the root records nothing;
 * - the axis box of every `quad` equals `getBoundingClientRect` of the node's
 *   element within 0.02 px;
 * - whether the pinned Chromium applies a CSS mask in its hit test is recorded
 *   (D103.8), from the masked nodes of the compositing fixture.
 *
 * KL2 adds `inspectLayout` (D103.3): its facts are the facts the page gives
 * the harness above, and its `frameSha256` of every instant is the hash
 * `renderFrames` records for that time. KL3 adds the runs of text of Custom
 * HTML (D103.4): every drawn element answers `ok`, and the label of the
 * Custom HTML fixture gives runs inside the element's box at its 40 px. KL4
 * adds regions (D103.5): on the captures of the facts they are the
 * statistics of the PNG `renderFrames` writes; a transparent clear measures
 * them over white; a `regionsDocument` measures them on its own frames, as
 * that document's own facts pass would. The compositions have no video, so no FFmpeg is needed.
 */
import {
  inspectLayout,
  launchChromium,
  LAYOUT_FACTS_VERSION,
  openRenderSession,
  renderFrames,
  sha256,
  type LaunchedChromium,
} from '@kadrion/producer';
import { resolveAssets, type AssetResolver, type NodeLayout } from '@kadrion/renderer-dom';
import { timeUsToFrame, validateComposition } from '@kadrion/schema';
import {
  captionsComposition,
  captionsGoldenTimestamps,
  captionsMotionComposition,
  captionsMotionGoldenTimestamps,
  clipTransitionsComposition,
  clipTransitionsGoldenTimestamps,
  compositingComposition,
  compositingGoldenTimestamps,
  cornersComposition,
  cornersGoldenTimestamps,
  customHtmlComposition,
  customHtmlGoldenTimestamps,
  generateProportionalFontAsset,
  generateReferenceAssets,
  goldenTimestamps,
  nestedComposition,
  nestedGoldenTimestamps,
  referenceComposition,
} from '@kadrion/test-fixtures';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { decodePng, regionStatistics } from '../../packages/producer/dist/png.js';

import { referenceResolver, writeReport } from './support.js';

/** The tolerance of the axis box of a quad against the browser's own rectangle (D103, Verification). */
const BOX_TOLERANCE_PX = 0.02;

const IMAGE = generateReferenceAssets().find(({ id }) => id === 'asset-image');
if (IMAGE === undefined) throw new Error('No image asset.');
const CORNERS_ASSETS = [IMAGE, generateProportionalFontAsset()];
const cornersResolver: AssetResolver = ({ id }) => {
  const asset = CORNERS_ASSETS.find((candidate) => candidate.id === id);
  return asset === undefined ? null : { mediaType: asset.mediaType, bytes: asset.bytes };
};

interface Fixture {
  readonly name: string;
  readonly document: unknown;
  readonly timesUs: readonly number[];
  readonly resolver: AssetResolver;
}

const FIXTURES: readonly Fixture[] = [
  {
    name: 'reference',
    document: referenceComposition,
    timesUs: goldenTimestamps.map(({ timeUs }) => timeUs),
  },
  {
    name: 'captions',
    document: captionsComposition,
    timesUs: captionsGoldenTimestamps.map(({ timeUs }) => timeUs),
  },
  {
    name: 'captions-motion',
    document: captionsMotionComposition,
    timesUs: captionsMotionGoldenTimestamps.map(({ timeUs }) => timeUs),
  },
  {
    name: 'nested',
    document: nestedComposition,
    timesUs: nestedGoldenTimestamps.map(({ timeUs }) => timeUs),
  },
  {
    name: 'corners',
    document: cornersComposition,
    timesUs: cornersGoldenTimestamps.map(({ timeUs }) => timeUs),
    resolver: cornersResolver,
  },
  {
    name: 'clip-transitions',
    document: clipTransitionsComposition,
    timesUs: clipTransitionsGoldenTimestamps.map(({ timeUs }) => timeUs),
  },
  {
    name: 'compositing',
    document: compositingComposition,
    timesUs: compositingGoldenTimestamps.map(({ timeUs }) => timeUs),
  },
  {
    name: 'custom-html',
    document: customHtmlComposition,
    timesUs: customHtmlGoldenTimestamps.map(({ timeUs }) => timeUs),
  },
].map((fixture) => ({ resolver: referenceResolver, ...fixture }));

/** The browser's own rectangle of a node element, relative to the stage. */
interface ElementRect {
  readonly address: string;
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

/** What one instant gives in the page. */
interface Instant {
  readonly timeUs: number;
  readonly nodes: readonly NodeLayout[];
  /** Mutations of the tree under the root during the call. */
  readonly mutations: number;
  readonly rects: readonly ElementRect[];
}

let chromium: LaunchedChromium;

beforeAll(async () => {
  chromium = await launchChromium();
}, 60_000);

afterAll(async () => {
  await chromium.browser.close();
});

interface CountedNode {
  readonly type: string;
  readonly children?: readonly CountedNode[];
}

/** The Custom HTML nodes of a list, groups included, as the Producer counts them (D29.7). */
function customHtmlCount(nodes: readonly CountedNode[]): number {
  return nodes.reduce(
    (total, node) =>
      total + (node.type === 'custom-html' ? 1 : 0) + customHtmlCount(node.children ?? []),
    0,
  );
}

/** Renders every instant of a fixture in one fresh render session and reads its facts. */
async function measured(fixture: Fixture): Promise<Instant[]> {
  const result = validateComposition(fixture.document);
  if (!result.ok) throw new Error(`The fixture ${fixture.name} is invalid.`);
  const { composition } = result;
  const session = await openRenderSession({
    chromium,
    width: composition.width,
    height: composition.height,
    customHtmlNodes: composition.scenes.reduce(
      (total, scene) => total + customHtmlCount(scene.nodes),
      0,
    ),
    clear: composition.clear,
  });
  try {
    const assets = await resolveAssets(composition, fixture.resolver, (bytes) =>
      Promise.resolve(sha256(bytes)),
    );
    const json = JSON.stringify(composition);
    await session.load(json, assets);
    const instants: Instant[] = [];
    for (const timeUs of fixture.timesUs) {
      const index = timeUsToFrame(timeUs, composition.fps);
      // Rendered and captured first (D86.2, D103.2).
      await session.frame(index, timeUs);
      const instant = await session.renderFrame.evaluate(
        async ([text, time, requestId]) => {
          interface Runtime {
            layoutFacts(
              root: Element,
              document: unknown,
              timeUs: number,
              host: unknown,
            ): Promise<{ ok: boolean; nodes?: unknown; errors?: unknown }>;
          }
          const runtime = (window as unknown as { KadrionRuntime: Runtime }).KadrionRuntime;
          const root = document.getElementById('kadrion-root');
          const stage = root?.firstElementChild;
          if (root === null || stage == null) throw new Error('No mounted root.');
          const observer = new MutationObserver(() => undefined);
          observer.observe(root, {
            subtree: true,
            childList: true,
            attributes: true,
            characterData: true,
          });
          // The host a Producer lends `frame`, and the computed styles of this window.
          const host = {
            messageTarget: window,
            startTimer: (expire: () => void) => {
              const handle = setTimeout(expire, 2_000);
              return () => {
                clearTimeout(handle);
              };
            },
            requestId,
            computedStyle: (element: Element) => getComputedStyle(element),
          };
          const facts = await runtime.layoutFacts(root, JSON.parse(text), time, host);
          const mutations = observer.takeRecords().length;
          observer.disconnect();
          if (!facts.ok) throw new Error(`layoutFacts: ${JSON.stringify(facts.errors)}`);
          const origin = stage.getBoundingClientRect();
          const rects = [...stage.querySelectorAll('[data-kadrion-node]')].map((element) => {
            const rect = element.getBoundingClientRect();
            return {
              address: element.getAttribute('data-kadrion-node') ?? '',
              x: rect.x - origin.x,
              y: rect.y - origin.y,
              width: rect.width,
              height: rect.height,
            };
          });
          return { nodes: facts.nodes, mutations, rects };
        },
        [json, timeUs, index] as const,
      );
      instants.push({ timeUs, ...(instant as Omit<Instant, 'timeUs'>) });
    }
    return instants;
  } finally {
    await session.close();
  }
}

/** The node's address in the tree: its path and ID, as `data-kadrion-node` holds it (D76). */
function addressOf(node: NodeLayout): string {
  return [...node.path, node.id].join('/');
}

describe('the layout facts of a rendered frame in pinned Chromium (D103.1)', () => {
  const runs = new Map<string, { first: Instant[]; second: Instant[] }>();

  beforeAll(async () => {
    for (const fixture of FIXTURES) {
      const first = await measured(fixture);
      const second = await measured(fixture);
      runs.set(fixture.name, { first, second });
      writeReport(`layout-facts/${fixture.name}.json`, first);
    }
  }, 600_000);

  const run = (name: string): { first: Instant[]; second: Instant[] } => {
    const found = runs.get(name);
    if (found === undefined) throw new Error(`No run of ${name}.`);
    return found;
  };

  it('gives byte-equal facts in two fresh render sessions', () => {
    const rows = FIXTURES.map(({ name }) => {
      const { first, second } = run(name);
      return {
        name,
        instants: first.length,
        nodes: first.reduce((total, instant) => total + instant.nodes.length, 0),
        equal:
          JSON.stringify(first.map(({ nodes }) => nodes)) ===
          JSON.stringify(second.map(({ nodes }) => nodes)),
      };
    });
    writeReport('layout-facts/twice.json', rows);
    for (const row of rows) {
      expect(row.equal, row.name).toBe(true);
      expect(row.nodes, row.name).toBeGreaterThan(0);
    }
  });

  it('writes nothing into the tree', () => {
    for (const { name } of FIXTURES) {
      for (const instant of run(name).first) {
        expect(instant.mutations, `${name} at ${String(instant.timeUs)}`).toBe(0);
      }
    }
  });

  it('puts the axis box of every quad on the browser rectangle of its element within 0.02 px', () => {
    const worst: { name: string; timeUs: number; address: string; error: number }[] = [];
    let compared = 0;
    for (const { name } of FIXTURES) {
      for (const { timeUs, nodes, rects } of run(name).first) {
        for (const node of nodes) {
          if (node.box === null) continue;
          const address = addressOf(node);
          const rect = rects.find((candidate) => candidate.address === address);
          expect(rect, `${name} ${address}`).toBeDefined();
          if (rect === undefined) continue;
          const error = Math.max(
            Math.abs(node.box.x - rect.x),
            Math.abs(node.box.y - rect.y),
            Math.abs(node.box.x + node.box.width - (rect.x + rect.width)),
            Math.abs(node.box.y + node.box.height - (rect.y + rect.height)),
          );
          compared += 1;
          worst.push({ name, timeUs, address, error });
        }
      }
    }
    worst.sort((a, b) => b.error - a.error);
    writeReport('layout-facts/boxes.json', { compared, worst: worst.slice(0, 20) });
    expect(compared).toBeGreaterThan(50);
    for (const row of worst) {
      expect(row.error, `${row.name} ${row.address} at ${String(row.timeUs)}`).toBeLessThanOrEqual(
        BOX_TOLERANCE_PX,
      );
    }
  });

  it('reports the facts each kind of node has', () => {
    const all = FIXTURES.flatMap(({ name }) =>
      run(name).first.flatMap(({ timeUs, nodes }) => nodes.map((node) => ({ name, timeUs, node }))),
    );
    for (const { node } of all) {
      if (node.type === 'group')
        expect([node.quad, node.box, node.coverage]).toEqual([null, null, null]);
      if (!node.drawn) expect([node.quad, node.box, node.coverage]).toEqual([null, null, null]);
      if (node.coverage !== null) {
        const { outsideFrame, cut, covered, visibleShare } = node.coverage;
        expect(Math.abs(outsideFrame + cut + covered + visibleShare - 1)).toBeLessThan(0.001);
      }
      if (node.type === 'custom-html') {
        if (node.drawn) expect(node.textRuns?.status).toBe('ok');
        else expect(node.textRuns).toBeNull();
      }
    }
    // A drawn text has its size in pixels and its lines; drawn captions with a page shown their words.
    const texts = all.filter(({ node }) => node.type === 'text' && node.drawn);
    expect(texts.length).toBeGreaterThan(0);
    for (const { node } of texts) {
      expect(node.fontPx).toBeGreaterThan(0);
      expect(node.lines?.length).toBeGreaterThan(0);
      expect(node.color).toHaveLength(4);
    }
    const shown = all.filter(
      ({ node }) => node.type === 'captions' && node.drawn && node.page !== null,
    );
    expect(shown.length).toBeGreaterThan(0);
    // A page whose entrance scales its lines to nothing has no rectangle yet (D70).
    expect(shown.filter(({ node }) => (node.words?.length ?? 0) > 0).length).toBeGreaterThan(
      shown.length / 2,
    );
    for (const { node } of shown) {
      expect((node.lines?.length ?? 0) > 0).toBe((node.words?.length ?? 0) > 0);
    }
    // The animated captions highlight their spoken word with a box (D70).
    expect(all.some(({ node }) => node.type === 'captions' && node.highlight != null)).toBe(true);
    // Inside instances, the nodes of one definition carry one ID under two paths (D76).
    const nested = run('nested').first[0]?.nodes ?? [];
    const photos = nested.filter((node) => node.id === 'card-photo').map(({ path }) => path);
    expect(photos).toEqual(expect.arrayContaining([['card-left'], ['card-right']]));
    // The paint order runs from 0 at the bottom.
    for (const { first } of runs.values()) {
      for (const { nodes } of first) {
        expect(nodes.map(({ paintOrder }) => paintOrder)).toEqual(nodes.map((_, index) => index));
      }
    }
  });

  it('records whether the pinned Chromium applies a CSS mask in its hit test (D103.8)', () => {
    const masked = run('compositing').first.flatMap(({ timeUs, nodes }) =>
      nodes
        .filter((node) => node.masked !== null && node.coverage !== null)
        .map((node) => ({
          timeUs,
          address: addressOf(node),
          masked: node.masked,
          cut: node.coverage?.cut ?? 0,
          outsideFrame: node.coverage?.outsideFrame ?? 0,
        })),
    );
    const maskInHitTest = masked.some(({ cut }) => cut > 0);
    // A disc of a definition: the corner points of its grid lie outside the disc,
    // so a hit test of its path would cut them; a hit test of its box does not.
    const discs = run('nested').first.flatMap(({ nodes }) =>
      nodes.filter((node) => node.id === 'badge-disc' && node.coverage !== null),
    );
    const shapePathInHitTest = discs.some((node) => (node.coverage?.cut ?? 0) > 0);
    writeReport('layout-facts/mask-hit-test.json', {
      maskInHitTest,
      shapePathInHitTest,
      masked,
    });
    expect(discs.length).toBeGreaterThan(0);
    // A sample point is a hit test of the box (D103.8): a shape's path cuts nothing.
    expect(shapePathInHitTest).toBe(false);
    expect(masked.length).toBeGreaterThan(0);
    // D103.8 as accepted: a CSS mask does not cut. If this fails, the pinned
    // Chromium applies masks in its hit test, and D103.8 is corrected.
    expect(maskInHitTest).toBe(false);
  });
});

describe('text inside Custom HTML in pinned Chromium (D103.4, KL3)', () => {
  it('reports the runs the element draws, inside its box, with their size and colour', async () => {
    const fixture = FIXTURES.find(({ name }) => name === 'custom-html');
    if (fixture === undefined) throw new Error('No fixture.');
    const instants = await measured(fixture);
    const labels = instants.flatMap(({ nodes }) =>
      nodes.filter(({ id, drawn }) => id === 'html-script' && drawn),
    );
    expect(labels.length).toBeGreaterThan(0);
    const runs = labels.flatMap((node) =>
      (node.textRuns?.runs ?? []).map((one) => ({ one, box: node.box })),
    );
    expect(runs.length).toBeGreaterThan(0);
    for (const { one, box } of runs) {
      if (box === null) throw new Error('A drawn element without a box.');
      expect(one.x).toBeGreaterThanOrEqual(box.x - 0.01);
      expect(one.y).toBeGreaterThanOrEqual(box.y - 0.01);
      expect(one.x + one.width).toBeLessThanOrEqual(box.x + box.width + 0.01);
      expect(one.y + one.height).toBeLessThanOrEqual(box.y + box.height + 0.01);
      // The label of the fixture: 40 px of the asset font, its colour a parameter.
      expect(one.fontPx).toBe(40);
      expect(one.color).toHaveLength(4);
    }
    // The reply carries no text.
    expect(JSON.stringify(labels)).not.toMatch(/dance/);
  }, 120_000);
});

describe('inspectLayout in pinned Chromium (D103.3, KL2)', () => {
  it('answers the facts of the harness, and the hash renderFrames records for each instant', async () => {
    for (const fixture of FIXTURES.filter(({ name }) =>
      ['reference', 'captions', 'nested'].includes(name),
    )) {
      const request = {
        document: fixture.document,
        resolveAsset: fixture.resolver,
        timesUs: fixture.timesUs,
        chromium,
      };
      const result = await inspectLayout(request);
      const frames = await renderFrames(request);
      const harness = await measured(fixture);
      expect(result.factsVersion).toBe(LAYOUT_FACTS_VERSION);
      expect(result.instants.map(({ timeUs }) => timeUs)).toEqual([...fixture.timesUs]);
      expect(
        result.instants.map(({ frameSha256 }) => frameSha256),
        fixture.name,
      ).toEqual(frames.manifest.frames.map(({ sha256: hash }) => hash));
      expect(result.manifest.frames).toEqual(frames.manifest.frames);
      expect(result.manifest.runtime).toEqual(frames.manifest.runtime);
      expect(JSON.stringify(result.instants.map(({ nodes }) => nodes)), fixture.name).toBe(
        JSON.stringify(harness.map(({ nodes }) => nodes)),
      );
      for (const instant of result.instants) expect(instant.regions).toEqual([]);
    }
  }, 600_000);
});

describe('regions in pinned Chromium (D103.5, KL4)', () => {
  const REGIONS = [
    { timeUs: 0, x: 0, y: 0, width: 1080, height: 1920 },
    { timeUs: 2_500_000, x: 90, y: 1760, width: 900, height: 40 },
    { timeUs: 0, x: 100, y: 200, width: 50, height: 60 },
  ];
  const TIMES = [0, 2_500_000];
  const request = (document: unknown) => ({
    document,
    resolveAsset: referenceResolver,
    timesUs: TIMES,
    chromium,
  });

  it('measures the captures of the facts as the PNG renderFrames writes', async () => {
    const result = await inspectLayout({ ...request(referenceComposition), regions: REGIONS });
    const frames = await renderFrames(request(referenceComposition));
    expect(result.instants.map(({ frameSha256 }) => frameSha256)).toEqual(
      frames.manifest.frames.map(({ sha256: hash }) => hash),
    );
    const [first, second] = frames.frames.map(({ png }) => decodePng(png));
    if (first === undefined || second === undefined) throw new Error('No frames.');
    const [whole, label, box] = REGIONS;
    if (whole === undefined || label === undefined || box === undefined)
      throw new Error('No regions.');
    expect(result.instants[0]?.regions).toEqual([
      regionStatistics(first, whole),
      regionStatistics(first, box),
    ]);
    expect(result.instants[1]?.regions).toEqual([regionStatistics(second, label)]);
  }, 300_000);

  it('measures a transparent clear over white, and keeps the hash of the transparent frame', async () => {
    const transparent = structuredClone(referenceComposition) as {
      clear: string;
      scenes: { nodes: { type: string }[] }[];
    };
    transparent.clear = 'transparent';
    for (const scene of transparent.scenes) {
      scene.nodes = scene.nodes.filter(({ type }) => type !== 'background');
    }
    const corner = { timeUs: 0, x: 0, y: 0, width: 20, height: 20 };
    const result = await inspectLayout({ ...request(transparent), regions: [corner] });
    const frames = await renderFrames(request(transparent));
    expect(result.instants[0]?.frameSha256).toBe(frames.manifest.frames[0]?.sha256);
    // Nothing is drawn in the corner: white, as export encodes it (D89.2).
    expect(result.instants[0]?.regions).toEqual([
      {
        rect: { x: 0, y: 0, width: 20, height: 20 },
        lumaP10: 255,
        lumaP50: 255,
        lumaP90: 255,
        meanRgb: [255, 255, 255],
      },
    ]);
    expect(result.instants[1]?.regions).toEqual([]);
  }, 300_000);

  it('measures a regionsDocument on its own frames, and the facts on the document', async () => {
    const withoutText = structuredClone(referenceComposition) as {
      scenes: { nodes: { type: string }[] }[];
    };
    for (const scene of withoutText.scenes) {
      scene.nodes = scene.nodes.filter(({ type }) => type !== 'text');
    }
    const derived = await inspectLayout({
      ...request(referenceComposition),
      regions: REGIONS,
      regionsDocument: withoutText,
    });
    const own = await inspectLayout({ ...request(withoutText), regions: REGIONS });
    const plain = await inspectLayout(request(referenceComposition));
    expect(derived.instants.map(({ regions }) => regions)).toEqual(
      own.instants.map(({ regions }) => regions),
    );
    expect(
      JSON.stringify(derived.instants.map(({ nodes, frameSha256 }) => ({ nodes, frameSha256 }))),
    ).toBe(
      JSON.stringify(plain.instants.map(({ nodes, frameSha256 }) => ({ nodes, frameSha256 }))),
    );
  }, 300_000);
});
