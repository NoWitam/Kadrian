/**
 * Custom HTML for AI authors in pinned Chromium (D78): elements that hold no
 * protocol code — one of CSS animations alone, with a font and parameters, one
 * of script reading `Date.now`, `performance.now`, `Math.random`, and
 * `requestAnimationFrame` — render each frame from its time alone: the same
 * pixels forward, backward, and shuffled, in the Producer and in the Player,
 * and the frames of the fixture meet their golden frames (D26.5). The render
 * check of `check_custom_html` finds nothing in them, and finds the frames of an
 * element that counts its frames or reads the document timeline; so does the
 * command `kadrion check-custom-html` (D93). An element with an image, an SVG,
 * data, a script, and a list (D94.3, D94.4) renders the same way in both
 * hosts, and the time to its first frame is measured for growing assets.
 */
import { execFile } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { promisify } from 'node:util';

import { createHash } from 'node:crypto';

import {
  checkCustomHtml,
  launchChromium,
  renderFrames,
  type LaunchedChromium,
} from '@kadrion/producer';
import { MAX_CUSTOM_HTML_ASSET_BYTES, MAX_CUSTOM_HTML_ELEMENT_BYTES } from '@kadrion/renderer-dom';
import {
  customHtmlAssetsComposition,
  customHtmlComposition,
  customHtmlGoldenTimestamps,
  generateCustomHtmlAssets,
  generateReferenceAssets,
  generateSvgAsset,
} from '@kadrion/test-fixtures';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import {
  closeConformanceHost,
  openConformanceHost,
  seekAndCapture,
  type ConformanceHost,
} from './conformance-host.js';
import {
  decodePng,
  difference,
  GOLDEN_DIRECTORY,
  OUTPUT_DIRECTORY,
  pinnedRun,
  pixelReport,
  referenceResolver,
  repoRoot,
  samePixels,
  writeReport,
} from './support.js';

const MANIFEST = join(GOLDEN_DIRECTORY, 'custom-html.golden-frames.json');
const TIMES = customHtmlGoldenTimestamps.map(({ timeUs }) => timeUs);
const MORE = [...TIMES, 1_000_000, 1_033_333, 3_966_666, 6_000_000];
const CLI = join(repoRoot, 'packages', 'cli', 'dist', 'bin.js');
const COUNTING_HTML =
  '<div id="n" style="font:40px sans-serif;color:#fff"></div><script>var n=0;function draw(){n+=1;document.getElementById("n").style.width=String(n*20)+"px";document.getElementById("n").style.height="20px";document.getElementById("n").style.background="#fff";requestAnimationFrame(draw)}requestAnimationFrame(draw)</script>';

let chromium: LaunchedChromium;

beforeAll(async () => {
  chromium = await launchChromium();
}, 60_000);

afterAll(async () => {
  await chromium.browser.close();
});

async function framesAt(
  document: unknown,
  timesUs: readonly number[],
): Promise<Map<number, Uint8Array>> {
  const { frames } = await renderFrames({
    document,
    resolveAsset: referenceResolver,
    timesUs,
    chromium,
  });
  return new Map(frames.map(({ timeUs, png }) => [timeUs, png]));
}

/** The fixture with the html of `nodeId` replaced. */
function withHtml(nodeId: string, html: string): unknown {
  const draft = structuredClone(customHtmlComposition) as {
    scenes: { nodes: { id: string; html?: string }[] }[];
  };
  const node = draft.scenes[0]?.nodes.find(({ id }) => id === nodeId);
  if (node === undefined) throw new Error(`No node ${nodeId}.`);
  node.html = html;
  return draft;
}

describe('an element with no protocol code renders each frame from its time alone (D78)', () => {
  it('gives the same pixels forward, backward, and shuffled, and differs from frame to frame', async () => {
    const forward = await framesAt(customHtmlComposition, MORE);
    const backward = await framesAt(customHtmlComposition, [...MORE].reverse());
    const shuffled = await framesAt(customHtmlComposition, [
      ...MORE.filter((_, at) => at % 2 === 1),
      ...MORE.filter((_, at) => at % 2 === 0),
    ]);
    for (const timeUs of MORE) {
      const a = forward.get(timeUs);
      const b = backward.get(timeUs);
      const c = shuffled.get(timeUs);
      if (a === undefined || b === undefined || c === undefined) {
        throw new Error(`No frame at ${String(timeUs)}.`);
      }
      expect(samePixels(a, b), pixelReport(`backward at ${String(timeUs)}`, a, b)).toBe(true);
      expect(samePixels(a, c), pixelReport(`shuffled at ${String(timeUs)}`, a, c)).toBe(true);
    }
    // The premise: the elements move, so the comparison means something.
    const first = forward.get(1_000_000);
    const next = forward.get(1_033_333);
    if (first === undefined || next === undefined) throw new Error('No frames.');
    expect(samePixels(first, next)).toBe(false);
  }, 180_000);

  it('finds nothing in the elements of the fixture with the render check', async () => {
    for (const nodeId of ['html-css', 'html-script']) {
      const check = await checkCustomHtml({
        document: customHtmlComposition,
        nodeId,
        resolveAsset: referenceResolver,
        chromium,
      });
      expect(check.problems, nodeId).toEqual([]);
      expect(check.timesUs.length).toBe(5);
    }
  }, 180_000);

  it('finds an element that counts its frames, and one that reads the document timeline', async () => {
    const counting = withHtml('html-script', COUNTING_HTML);
    const timeline = withHtml(
      'html-script',
      '<div id="t" style="height:20px;background:#fff"></div><script>function draw(){document.getElementById("t").style.width=String(Math.round(document.timeline.currentTime%600))+"px";requestAnimationFrame(draw)}requestAnimationFrame(draw)</script>',
    );
    for (const [what, document] of [
      ['counting', counting],
      ['timeline', timeline],
    ] as const) {
      const check = await checkCustomHtml({
        document,
        nodeId: 'html-script',
        resolveAsset: referenceResolver,
        chromium,
      });
      expect(
        check.problems.some(({ code }) => code === 'frames-differ'),
        what,
      ).toBe(true);
    }
  }, 180_000);

  it('reports an element that listens to messages and never answers', async () => {
    const silent = withHtml(
      'html-script',
      '<script>addEventListener("message", function () {})</script>',
    );
    const check = await checkCustomHtml({
      document: silent,
      nodeId: 'html-script',
      resolveAsset: referenceResolver,
      chromium,
      ackTimeoutMs: 500,
    });
    expect(check.problems.map(({ code }) => code)).toEqual(['no-acknowledgement']);
  }, 60_000);
});

describe('kadrion check-custom-html (D93)', () => {
  const CHECK = join(OUTPUT_DIRECTORY, 'custom-html-ai', 'check');
  const run = promisify(execFile);

  /** The command on `document` with the fixture's font, as a host's worker runs it. */
  async function checked(name: string, document: unknown, nodeId: string): Promise<unknown[]> {
    writeFileSync(join(CHECK, `${name}.json`), JSON.stringify(document));
    const { stdout } = await run(process.execPath, [
      CLI,
      'check-custom-html',
      ...['--composition', join(CHECK, `${name}.json`)],
      ...['--assets', join(CHECK, 'assets.json')],
      ...['--node-id', nodeId],
      ...['--max-wall-ms', '120000'],
    ]);
    return stdout
      .trim()
      .split('\n')
      .map((line) => JSON.parse(line) as unknown);
  }

  beforeAll(() => {
    rmSync(CHECK, { recursive: true, force: true });
    mkdirSync(CHECK, { recursive: true });
    const map: Record<string, { path: string; mediaType: string }> = {};
    for (const asset of generateReferenceAssets().filter(({ id }) => id === 'asset-font')) {
      writeFileSync(join(CHECK, asset.id), asset.bytes);
      map[asset.id] = { path: asset.id, mediaType: asset.mediaType };
    }
    writeFileSync(join(CHECK, 'assets.json'), JSON.stringify(map));
  });

  it('reports ok on the fixture and the frames of an element that counts its frames, exiting 0', async () => {
    const fixture = await checked('fixture', customHtmlComposition, 'html-script');
    expect(fixture).toEqual([
      {
        event: 'check',
        nodeId: 'html-script',
        findings: [],
        render: { timesUs: expect.any(Array) as unknown, problems: [] },
        ok: true,
      },
      { event: 'done', manifest: null },
    ]);
    expect((fixture[0] as { render: { timesUs: unknown[] } }).render.timesUs).toHaveLength(5);

    const counting = await checked(
      'counting',
      withHtml('html-script', COUNTING_HTML),
      'html-script',
    );
    const [line, end] = counting as [
      { event: string; ok: boolean; render: { problems: { code: string }[] } },
      unknown,
    ];
    expect(line.event).toBe('check');
    expect(line.ok).toBe(false);
    expect(line.render.problems.some(({ code }) => code === 'frames-differ')).toBe(true);
    expect(end).toEqual({ event: 'done', manifest: null });
  }, 240_000);
});

describe('the Player shows the frames of the Producer (D33, D78)', () => {
  let host: ConformanceHost;

  beforeAll(async () => {
    host = await openConformanceHost(
      chromium,
      JSON.stringify(customHtmlComposition),
      generateReferenceAssets().filter(({ id }) => id === 'asset-font'),
    );
  }, 120_000);

  afterAll(async () => {
    await closeConformanceHost(host);
  });

  it('pixel for pixel at every time, seeking backward and forward', async () => {
    const produced = await framesAt(customHtmlComposition, MORE);
    const report: { timeUs: number; differingPixels: number }[] = [];
    for (const timeUs of [...MORE].reverse()) {
      const shown = await seekAndCapture(host, timeUs, null);
      const expected = produced.get(timeUs);
      if (expected === undefined) throw new Error(`No frame at ${String(timeUs)}.`);
      report.push({
        timeUs,
        differingPixels: difference(decodePng(expected), decodePng(shown.png)).differingPixels,
      });
    }
    writeReport('custom-html-ai/player-parity.json', { environment: pinnedRun(chromium), report });
    expect(report.filter(({ differingPixels }) => differingPixels > 0)).toEqual([]);
  }, 180_000);
});

describe('the golden frames of the Custom HTML fixture (D26.5)', () => {
  it('renders the fixture as its golden frames', async () => {
    const reportPath = 'custom-html-ai/golden-comparison.json';
    const environment = pinnedRun(chromium);
    const frames = await framesAt(customHtmlComposition, TIMES);
    const goldens = existsSync(MANIFEST)
      ? (JSON.parse(readFileSync(MANIFEST, 'utf8')) as {
          environment: { pinned: boolean };
          frames: { file: string; timeUs: number }[];
        })
      : null;
    const report = TIMES.map((timeUs) => {
      const png = frames.get(timeUs);
      const file = goldens?.frames.find((frame) => frame.timeUs === timeUs)?.file;
      return {
        timeUs,
        difference:
          file === undefined || png === undefined
            ? null
            : difference(decodePng(readFileSync(join(GOLDEN_DIRECTORY, file))), decodePng(png)),
      };
    });
    rmSync(join(OUTPUT_DIRECTORY, reportPath), { force: true });
    writeReport(reportPath, { environment, goldens: goldens !== null, report });
    if (!environment.pinned) {
      console.info(`Not the pinned environment: ${reportPath} is not asserted.`);
      return;
    }
    expect(
      goldens,
      'Run "node --run goldens:update" in the pinned container first.',
    ).not.toBeNull();
    expect(goldens?.environment.pinned).toBe(true);
    for (const { timeUs, difference: found } of report) {
      expect(found?.differingPixels, String(timeUs)).toBe(0);
    }
  }, 120_000);
});

/** The assets of `customHtmlAssetsComposition`: the reference image and font, the badge, data, and a script. */
const CHART_ASSETS = [
  ...generateReferenceAssets().filter(({ id }) => id !== 'asset-audio'),
  generateSvgAsset(),
  ...generateCustomHtmlAssets(),
];
const chartResolver = ({ id }: { readonly id: string }): (typeof CHART_ASSETS)[number] | null =>
  CHART_ASSETS.find((asset) => asset.id === id) ?? null;
const CHART_TIMES = [0, 200_000, 400_000, 800_000, 1_200_000, 1_566_666];

describe('an element with an image, an SVG, data, a script, and a list (D94.3, D94.4)', () => {
  async function chartFrames(timesUs: readonly number[]): Promise<Map<number, Uint8Array>> {
    const { frames } = await renderFrames({
      document: customHtmlAssetsComposition,
      resolveAsset: chartResolver,
      timesUs,
      chromium,
    });
    return new Map(frames.map(({ timeUs, png }) => [timeUs, png]));
  }

  it('gives the same pixels forward, backward, and shuffled, and its bars grow', async () => {
    const forward = await chartFrames(CHART_TIMES);
    const backward = await chartFrames([...CHART_TIMES].reverse());
    const shuffled = await chartFrames([
      ...CHART_TIMES.filter((_, at) => at % 2 === 1),
      ...CHART_TIMES.filter((_, at) => at % 2 === 0),
    ]);
    for (const timeUs of CHART_TIMES) {
      const a = forward.get(timeUs);
      const b = backward.get(timeUs);
      const c = shuffled.get(timeUs);
      if (a === undefined || b === undefined || c === undefined) {
        throw new Error(`No frame at ${String(timeUs)}.`);
      }
      expect(samePixels(a, b), pixelReport(`backward at ${String(timeUs)}`, a, b)).toBe(true);
      expect(samePixels(a, c), pixelReport(`shuffled at ${String(timeUs)}`, a, c)).toBe(true);
    }
    const early = forward.get(200_000);
    const late = forward.get(800_000);
    const end = forward.get(1_566_666);
    const settled = forward.get(1_200_000);
    if (early === undefined || late === undefined || end === undefined || settled === undefined) {
      throw new Error('No frames.');
    }
    // The bars grow over the first second, from the data and by the script, and then stay.
    expect(samePixels(early, late)).toBe(false);
    expect(samePixels(settled, end)).toBe(true);
    // The image, the badge, the title, and the rows are drawn from the first frame on.
    const first = decodePng(forward.get(0) ?? new Uint8Array());
    const background = decodePng(
      (
        await renderFrames({
          document: withChartHtml(''),
          resolveAsset: chartResolver,
          timesUs: [0],
          chromium,
        })
      ).frames[0]?.png ?? new Uint8Array(),
    );
    expect(difference(first, background).differingPixels).toBeGreaterThan(20_000);
  }, 240_000);

  it('finds nothing with the render check', async () => {
    const check = await checkCustomHtml({
      document: customHtmlAssetsComposition,
      nodeId: 'html-chart',
      resolveAsset: chartResolver,
      chromium,
    });
    expect(check.problems).toEqual([]);
  }, 120_000);

  it('is shown by the Player pixel for pixel as the Producer renders it, seeking backward', async () => {
    const host = await openConformanceHost(
      chromium,
      JSON.stringify(customHtmlAssetsComposition),
      CHART_ASSETS,
    );
    try {
      const produced = await chartFrames(CHART_TIMES);
      const report: { timeUs: number; differingPixels: number }[] = [];
      for (const timeUs of [...CHART_TIMES].reverse()) {
        const shown = await seekAndCapture(host, timeUs, null);
        const expected = produced.get(timeUs);
        if (expected === undefined) throw new Error(`No frame at ${String(timeUs)}.`);
        report.push({
          timeUs,
          differingPixels: difference(decodePng(expected), decodePng(shown.png)).differingPixels,
        });
      }
      writeReport('custom-html-ai/assets-player-parity.json', {
        environment: pinnedRun(chromium),
        report,
      });
      expect(report.filter(({ differingPixels }) => differingPixels > 0)).toEqual([]);
    } finally {
      await closeConformanceHost(host);
    }
  }, 180_000);
});

/** The fixture of Custom HTML assets with the html of its element replaced. */
function withChartHtml(html: string): unknown {
  const draft = structuredClone(customHtmlAssetsComposition) as {
    scenes: { nodes: { id: string; html?: string }[] }[];
  };
  const node = draft.scenes[0]?.nodes.find(({ id }) => id === 'html-chart');
  if (node === undefined) throw new Error('No element.');
  node.html = html;
  return draft;
}

/**
 * The limits of D94.3, measured (question 3 of D94): an element with one
 * script and one data asset of `size` bytes each, rendered at its first frame;
 * the time over that of the same element without assets.
 */
describe('the limits of the assets of an element (D94.3)', () => {
  function sized(size: number): {
    readonly document: unknown;
    readonly assets: readonly { id: string; mediaType: string; bytes: Uint8Array }[];
  } {
    if (size === 0) return { document: withChartHtml('<div></div>'), assets: [] };
    const script = new Uint8Array(size).fill(0x20);
    script.set(new TextEncoder().encode('/*'), 0);
    script.set(new TextEncoder().encode('*/'), size - 2);
    const data = new Uint8Array(size).fill(0x61);
    data[0] = 0x22;
    data[size - 1] = 0x22;
    const hash = (bytes: Uint8Array): string =>
      `sha256:${createHash('sha256').update(bytes).digest('hex')}`;
    const draft = structuredClone(customHtmlAssetsComposition) as {
      assets: { id: string; type: string; contentHash: string }[];
      scenes: { nodes: Record<string, unknown>[] }[];
    };
    draft.assets.push(
      { id: 'asset-big-script', type: 'script', contentHash: hash(script) },
      { id: 'asset-big-data', type: 'data', contentHash: hash(data) },
    );
    const node = draft.scenes[0]?.nodes.find(({ id }) => id === 'html-chart');
    if (node === undefined) throw new Error('No element.');
    node['html'] =
      '<div id="n"></div><script>document.getElementById("n").textContent=String(kadrion.data["asset-big-data"].length)</script>';
    node['fontAssetIds'] = [];
    node['assetIds'] = ['asset-big-script', 'asset-big-data'];
    return {
      document: draft,
      assets: [
        { id: 'asset-big-script', mediaType: 'text/javascript', bytes: script },
        { id: 'asset-big-data', mediaType: 'application/json', bytes: data },
      ],
    };
  }

  it('records the time to the first frame of growing assets, under a tenth of the acknowledgement timeout at the limits', async () => {
    const rows: { size: number; elementBytes: number; milliseconds: number }[] = [];
    const measure = async (size: number): Promise<number> => {
      const { document, assets } = sized(size);
      const times: number[] = [];
      // The least of seven runs: what the assets cost, without the noise of the machine.
      for (let run = 0; run < 7; run += 1) {
        const started = performance.now();
        await renderFrames({
          document,
          resolveAsset: ({ id }) =>
            assets.find((asset) => asset.id === id) ?? chartResolver({ id }),
          timesUs: [0],
          chromium,
        });
        times.push(performance.now() - started);
      }
      return Math.min(...times);
    };
    const baseline = await measure(0);
    for (const size of [
      MAX_CUSTOM_HTML_ASSET_BYTES / 4,
      MAX_CUSTOM_HTML_ASSET_BYTES / 2,
      MAX_CUSTOM_HTML_ASSET_BYTES,
    ]) {
      const milliseconds = (await measure(size)) - baseline;
      rows.push({ size, elementBytes: 2 * size, milliseconds: Math.round(milliseconds) });
    }
    writeReport('custom-html-ai/asset-limits.json', {
      environment: pinnedRun(chromium),
      baselineMilliseconds: Math.round(baseline),
      maxAssetBytes: MAX_CUSTOM_HTML_ASSET_BYTES,
      maxElementBytes: MAX_CUSTOM_HTML_ELEMENT_BYTES,
      rows,
    });
    expect(2 * MAX_CUSTOM_HTML_ASSET_BYTES).toBeLessThanOrEqual(MAX_CUSTOM_HTML_ELEMENT_BYTES);
    if (!pinnedRun(chromium).pinned) return;
    const atLimit = rows.find(({ size }) => size === MAX_CUSTOM_HTML_ASSET_BYTES);
    expect(atLimit?.milliseconds ?? Number.POSITIVE_INFINITY).toBeLessThan(200);
  }, 600_000);
});
