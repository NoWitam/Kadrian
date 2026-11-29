/**
 * Vector shapes in pinned Chromium (D73): a stroke trimmed to nothing draws
 * nothing, not even its caps; a stroke drawn on the edge of the box leaves the
 * box; the even-odd rule leaves a hole where a subpath lies inside another,
 * which the non-zero rule fills; dashes in pixels keep their length on
 * outlines of different lengths, and a trim of a shape measured by the runtime
 * ends where the browser's own measure puts it (D96.2); the frames of the
 * compositions of shapes and of heads meet their golden frames in the pinned
 * environment (D26.5, D96.4); and the tip of a head at a trim end lies within
 * half a pixel of the end of the stroke the browser draws, for lines,
 * quadratics, cubics, and arcs at 1080p (D96.6). The compositions have no
 * video, so no FFmpeg is needed.
 */
import { existsSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';

import {
  contextOptions,
  launchChromium,
  renderFrames,
  type LaunchedChromium,
} from '@kadrion/producer';
import { evaluateComposition, type ShapeNodeState } from '@kadrion/runtime';
import { validateComposition } from '@kadrion/schema';
import {
  headsComposition,
  headsGoldenTimestamps,
  shapesComposition,
  shapesGoldenTimestamps,
} from '@kadrion/test-fixtures';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { closeConformanceHost, openConformanceHost, seekAndCapture } from './conformance-host.js';
import {
  decodePng,
  difference,
  GOLDEN_DIRECTORY,
  OUTPUT_DIRECTORY,
  pinnedRun,
  pixel,
  pixelReport,
  referenceResolver,
  samePixels,
  writeReport,
} from './support.js';

const MANIFEST = join(GOLDEN_DIRECTORY, 'shapes.golden-frames.json');
const HEADS_MANIFEST = join(GOLDEN_DIRECTORY, 'heads.golden-frames.json');
/** The gate of the drift of D96.6, in composition pixels at 1080p. */
const DRIFT_GATE = 0.5;
/** The trim ends at which the drift is measured, in per mille. */
const DRIFT_ENDS = [100, 250, 500, 750, 900, 1000];
/** The outlines of the drift probe, in composition pixels of a 1080x1920 frame. */
const DRIFT_PROBES: readonly { name: string; commands: readonly Record<string, unknown>[] }[] = [
  {
    name: 'line',
    commands: [
      { kind: 'move', x: 90, y: 600 },
      { kind: 'line', x: 990, y: 900 },
    ],
  },
  {
    name: 'quadratic',
    commands: [
      { kind: 'move', x: 90, y: 900 },
      { kind: 'quadratic', x1: 540, y1: 300, x: 990, y: 900 },
    ],
  },
  {
    name: 'cubic',
    commands: [
      { kind: 'move', x: 90, y: 900 },
      { kind: 'cubic', x1: 290, y1: 200, x2: 790, y2: 1600, x: 990, y: 900 },
    ],
  },
  {
    name: 'cubic with a cusp',
    commands: [
      { kind: 'move', x: 90, y: 900 },
      { kind: 'cubic', x1: 990, y1: 300, x2: 90, y2: 300, x: 990, y: 900 },
    ],
  },
  {
    name: 'arc',
    commands: [
      { kind: 'move', x: 90, y: 900 },
      { kind: 'arc', rx: 450, ry: 300, rotation: 0, largeArc: false, sweep: true, x: 990, y: 900 },
    ],
  },
  {
    name: 'turned arc of more than a half turn',
    commands: [
      { kind: 'move', x: 290, y: 900 },
      { kind: 'arc', rx: 400, ry: 250, rotation: 30, largeArc: true, sweep: true, x: 790, y: 900 },
    ],
  },
  {
    name: 'path of every kind',
    commands: [
      { kind: 'move', x: 90, y: 900 },
      { kind: 'line', x: 300, y: 700 },
      { kind: 'quadratic', x1: 450, y1: 400, x: 600, y: 700 },
      { kind: 'cubic', x1: 700, y1: 900, x2: 800, y2: 300, x: 900, y: 600 },
      { kind: 'arc', rx: 80, ry: 80, rotation: 0, largeArc: false, sweep: true, x: 990, y: 760 },
    ],
  },
];
/** The background of the composition of shapes, #101828. */
const BACKGROUND: [number, number, number] = [16, 24, 40];

interface ShapeDraft {
  id: string;
  geometry?: { fillRule?: string };
  stroke?: { width: number };
  animations: { property: string; keyframes: { value: unknown }[] }[];
  children?: ShapeDraft[];
}

interface Draft {
  scenes: { nodes: ShapeDraft[] }[];
}

/** The composition with `edit` applied to a copy. */
function edited(edit: (draft: Draft) => void): unknown {
  const draft = structuredClone(shapesComposition) as Draft;
  edit(draft);
  return draft;
}

function nodeOf(draft: Draft, id: string): ShapeDraft {
  for (const node of draft.scenes.flatMap((scene) => scene.nodes)) {
    if (node.id === id) return node;
    const child = node.children?.find((item) => item.id === id);
    if (child !== undefined) return child;
  }
  throw new Error(`No node ${id}.`);
}

/** White, the stroke of the lines of D96.2. */
const WHITE: [number, number, number] = [255, 255, 255];

/**
 * The composition of shapes with only its background and `shapes`, each a
 * copy of shape-star at `x`, `y` with no animation, no fill, a white stroke of
 * width 6 and butt caps, and the geometry, dashes, and trim given (D96.2).
 */
function strokes(
  shapes: readonly {
    id: string;
    x: number;
    y: number;
    width: number;
    height: number;
    geometry: unknown;
    dash: unknown;
    trim?: { start: number; end: number };
  }[],
): unknown {
  const draft = structuredClone(shapesComposition) as {
    scenes: { nodes: Record<string, unknown>[] }[];
  };
  const scene = draft.scenes[0];
  const background = scene?.nodes[0];
  const star = scene?.nodes.find((node) => node['id'] === 'shape-star');
  if (scene === undefined || background === undefined || star === undefined) {
    throw new Error('No background or star.');
  }
  scene.nodes = [
    background,
    ...shapes.map((shape) => ({
      ...structuredClone(star),
      id: shape.id,
      position: { x: shape.x, y: shape.y },
      animations: [],
      width: shape.width,
      height: shape.height,
      geometry: shape.geometry,
      fill: { kind: 'none' },
      stroke: {
        color: '#ffffff',
        width: 6,
        dash: shape.dash,
        cap: 'butt',
        join: 'miter',
        heads: { start: { kind: 'none' }, end: { kind: 'none' } },
      },
      trim: shape.trim ?? { start: 0, end: 1000 },
    })),
  ];
  return draft;
}

/** A horizontal line of `length` pixels through the middle of a box 10 pixels high. */
function horizontal(length: number): unknown {
  return {
    kind: 'path',
    fillRule: 'nonzero',
    commands: [
      { kind: 'move', x: 0, y: 5 },
      { kind: 'line', x: length, y: 5 },
    ],
  };
}

/** The path data of absolute commands, as the renderer writes it (D22, D73). */
function pathDataOf(commands: readonly Record<string, unknown>[]): string {
  return commands
    .map((command) => {
      const n = (key: string): string => String(command[key]);
      switch (command['kind']) {
        case 'move':
          return `M ${n('x')} ${n('y')}`;
        case 'line':
          return `L ${n('x')} ${n('y')}`;
        case 'quadratic':
          return `Q ${n('x1')} ${n('y1')} ${n('x')} ${n('y')}`;
        case 'cubic':
          return `C ${n('x1')} ${n('y1')} ${n('x2')} ${n('y2')} ${n('x')} ${n('y')}`;
        case 'arc':
          return `A ${n('rx')} ${n('ry')} ${n('rotation')} ${command['largeArc'] === true ? '1' : '0'} ${command['sweep'] === true ? '1' : '0'} ${n('x')} ${n('y')}`;
        default:
          return 'Z';
      }
    })
    .join(' ');
}

/**
 * The line of the composition of heads, as a 1080x1920 composition, on
 * `commands` with an arrow at its end and the trim end `end`, at 0: the tip of
 * its head and the length along the outline the runtime ends its stroke at.
 */
function runtimeEnd(
  commands: readonly Record<string, unknown>[],
  end: number,
): { tip: { x: number; y: number }; length: number; at: number } {
  const draft = structuredClone(headsComposition) as {
    width: number;
    height: number;
    scenes: { nodes: Record<string, unknown>[] }[];
  };
  draft.width = 1080;
  draft.height = 1920;
  const scene = draft.scenes[0];
  const line = scene?.nodes[1];
  if (scene === undefined || line === undefined) throw new Error('No line.');
  scene.nodes = [scene.nodes[0] as Record<string, unknown>, line];
  line['position'] = { x: 0, y: 0 };
  line['width'] = 1080;
  line['height'] = 1920;
  line['animations'] = [];
  line['geometry'] = { kind: 'path', fillRule: 'nonzero', commands };
  line['stroke'] = {
    color: '#ffffff',
    width: 4,
    dash: { unit: 'permille', lengths: [] },
    cap: 'butt',
    join: 'miter',
    heads: { start: { kind: 'none' }, end: { kind: 'arrow', size: { unit: 'px', value: 24 } } },
  };
  const state = (trim: number): ShapeNodeState => {
    line['trim'] = { start: 0, end: trim };
    const result = validateComposition(draft);
    if (!result.ok) throw new Error(JSON.stringify(result.errors));
    const node = evaluateComposition(result.composition, 0).scenes[0]?.nodes[1];
    if (node?.type !== 'shape') throw new Error('Not a shape.');
    return node;
  };
  // A trim of half the outline gives the measured length in its last gap.
  const half = state(500).stroke?.dashArray;
  const length = (half?.at(-1) ?? Number.NaN) - 1000;
  const drawn = state(end);
  const tip = drawn.heads?.[0]?.path[1] as { x: number; y: number } | undefined;
  if (tip === undefined) throw new Error('No head.');
  return { tip, length, at: (end * length) / 1000 };
}

describe('vector shapes in pinned Chromium (D73)', () => {
  let chromium: LaunchedChromium;

  const frameAt = async (document: unknown, timeUs: number): Promise<Uint8Array> => {
    const { frames } = await renderFrames({
      document,
      resolveAsset: referenceResolver,
      timesUs: [timeUs],
      chromium,
    });
    const png = frames[0]?.png;
    if (png === undefined) throw new Error(`No frame at ${String(timeUs)}.`);
    return png;
  };

  beforeAll(async () => {
    chromium = await launchChromium();
  });

  afterAll(async () => {
    await chromium.browser.close();
  });

  it('draws nothing of a stroke trimmed to nothing, not even its round caps (D65.5)', async () => {
    // At 0 s the trim of shape-star ends at 0: its stroke, with round caps, is
    // left out, exactly as a stroke of width 0 is.
    const trimmed = await frameAt(shapesComposition, 0);
    const unstroked = await frameAt(
      edited((draft) => {
        const stroke = nodeOf(draft, 'shape-star').stroke;
        if (stroke !== undefined) stroke.width = 0;
      }),
      0,
    );
    expect(samePixels(trimmed, unstroked), pixelReport('trimmed', trimmed, unstroked)).toBe(true);
    // And the premise: at 1 s the whole stroke is drawn, which changes the frame.
    const drawn = await frameAt(shapesComposition, 1_000_000);
    const drawnUnstroked = await frameAt(
      edited((draft) => {
        const stroke = nodeOf(draft, 'shape-star').stroke;
        if (stroke !== undefined) stroke.width = 0;
      }),
      1_000_000,
    );
    expect(samePixels(drawn, drawnUnstroked)).toBe(false);
  });

  it('lets a stroke on the edge of the box leave the box', async () => {
    // shape-ellipse fills its box at x 250 to 390, y 30 to 130; its stroke of
    // width 4 at 0 s is centred on the outline, so it reaches 2 px beyond the
    // rightmost point of the box, at (390, 80).
    const stroked = decodePng(await frameAt(shapesComposition, 0));
    expect(pixel(stroked, 391, 80)).not.toEqual(BACKGROUND);
    expect(pixel(stroked, 395, 80)).toEqual(BACKGROUND);
  });

  it('leaves a hole by the even-odd rule, which the non-zero rule fills', async () => {
    // shape-morph at (40, 190): its second subpath, x 30 to 60 and y 80 to 105
    // at 0 s, lies inside the first one.
    const [x, y] = [40 + 45, 190 + 92];
    const evenOdd = decodePng(await frameAt(shapesComposition, 0));
    const nonZero = decodePng(
      await frameAt(
        edited((draft) => {
          const node = nodeOf(draft, 'shape-morph');
          for (const geometry of [
            node.geometry,
            ...node.animations.flatMap((animation) =>
              animation.keyframes.map((keyframe) => keyframe.value as { fillRule?: string }),
            ),
          ]) {
            if (geometry !== undefined) geometry.fillRule = 'nonzero';
          }
        }),
        0,
      ),
    );
    expect(pixel(evenOdd, x, y)).toEqual(BACKGROUND);
    expect(pixel(nonZero, x, y)).toEqual([0x2e, 0x90, 0xfa]);
  });

  it('keeps dashes in pixels at their length on lines of different lengths (D96.2)', async () => {
    // Dashes of 20 and gaps of 20 pixels from the start of each line: the line
    // of 200 and the line of 400 pixels show the same pattern where they
    // overlap, and dashes in per mille on the line of 400 would be twice as long.
    const frame = decodePng(
      await frameAt(
        strokes([
          {
            id: 'short',
            x: 20,
            y: 95,
            width: 200,
            height: 10,
            geometry: horizontal(200),
            dash: { unit: 'px', lengths: [20, 20] },
          },
          {
            id: 'long',
            x: 20,
            y: 195,
            width: 400,
            height: 10,
            geometry: horizontal(400),
            dash: { unit: 'px', lengths: [20, 20] },
          },
          {
            id: 'permille',
            x: 20,
            y: 295,
            width: 400,
            height: 10,
            geometry: horizontal(400),
            dash: { unit: 'permille', lengths: [50, 50] },
          },
        ]),
        0,
      ),
    );
    for (let at = 10; at < 200; at += 40) {
      expect(pixel(frame, 20 + at, 100), `short dash at ${String(at)}`).toEqual(WHITE);
      expect(pixel(frame, 20 + at + 20, 100), `short gap at ${String(at + 20)}`).toEqual(
        BACKGROUND,
      );
    }
    for (let at = 10; at < 400; at += 40) {
      expect(pixel(frame, 20 + at, 200), `long dash at ${String(at)}`).toEqual(WHITE);
      expect(pixel(frame, 20 + at + 20, 200), `long gap at ${String(at + 20)}`).toEqual(BACKGROUND);
    }
    // 50 per mille of 400 pixels is 20 pixels: the same pattern, by another unit.
    for (let at = 10; at < 400; at += 40) {
      expect(pixel(frame, 20 + at, 300), `per mille dash at ${String(at)}`).toEqual(WHITE);
    }
  });

  it("ends a trim of a measured shape where the browser's own measure puts it (D96.2)", async () => {
    // A line of 400 pixels trimmed to its first half draws its dashes up to
    // 200 pixels; a circle of radius 50 with one long dash, trimmed to its
    // first half, draws from its rightmost point clockwise through its bottom
    // to its leftmost point, its length measured by the runtime from arcs.
    const frame = decodePng(
      await frameAt(
        strokes([
          {
            id: 'line',
            x: 20,
            y: 95,
            width: 400,
            height: 10,
            geometry: horizontal(400),
            dash: { unit: 'px', lengths: [20, 20] },
            trim: { start: 0, end: 500 },
          },
          {
            id: 'circle',
            x: 470,
            y: 150,
            width: 100,
            height: 100,
            geometry: { kind: 'ellipse' },
            dash: { unit: 'px', lengths: [10_000, 10] },
            trim: { start: 0, end: 500 },
          },
        ]),
        0,
      ),
    );
    expect(pixel(frame, 20 + 170, 100)).toEqual(WHITE);
    expect(pixel(frame, 20 + 210, 100)).toEqual(BACKGROUND);
    expect(pixel(frame, 20 + 250, 100)).toEqual(BACKGROUND);
    expect(pixel(frame, 520, 250)).toEqual(WHITE);
    expect(pixel(frame, 520, 150)).toEqual(BACKGROUND);
    expect(pixel(frame, 470, 210)).toEqual(WHITE);
    expect(pixel(frame, 570, 210)).toEqual(WHITE);
    expect(pixel(frame, 470, 190)).toEqual(BACKGROUND);
  });

  it('renders the composition of shapes as its golden frames (D26.5)', async () => {
    const reportPath = 'shapes/golden-comparison.json';
    const environment = pinnedRun(chromium);
    const times = shapesGoldenTimestamps.map(({ timeUs }) => timeUs);
    const { frames } = await renderFrames({
      document: shapesComposition,
      resolveAsset: referenceResolver,
      timesUs: times,
      chromium,
    });
    const goldens = existsSync(MANIFEST)
      ? (JSON.parse(readFileSync(MANIFEST, 'utf8')) as {
          environment: { pinned: boolean };
          frames: { file: string; timeUs: number }[];
        })
      : null;
    const report = frames.map(({ timeUs, png }) => {
      const file = goldens?.frames.find((frame) => frame.timeUs === timeUs)?.file;
      return {
        timeUs,
        difference:
          file === undefined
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
    expect(report).toHaveLength(times.length);
    for (const { timeUs, difference: found } of report) {
      expect(found?.differingPixels, String(timeUs)).toBe(0);
    }
  });
  it('renders the composition of heads as its golden frames (D26.5, D96.4)', async () => {
    const reportPath = 'shapes/heads-golden-comparison.json';
    const environment = pinnedRun(chromium);
    const times = headsGoldenTimestamps.map(({ timeUs }) => timeUs);
    const { frames } = await renderFrames({
      document: headsComposition,
      resolveAsset: referenceResolver,
      timesUs: times,
      chromium,
    });
    const goldens = existsSync(HEADS_MANIFEST)
      ? (JSON.parse(readFileSync(HEADS_MANIFEST, 'utf8')) as {
          environment: { pinned: boolean };
          frames: { file: string; timeUs: number }[];
        })
      : null;
    const report = frames.map(({ timeUs, png }) => {
      const file = goldens?.frames.find((frame) => frame.timeUs === timeUs)?.file;
      return {
        timeUs,
        difference:
          file === undefined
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
    expect(report).toHaveLength(times.length);
    for (const { timeUs, difference: found } of report) {
      expect(found?.differingPixels, String(timeUs)).toBe(0);
    }
  });

  it('shows the composition of heads in the Player as its golden frames (D33.2, D96.4)', async () => {
    const reportPath = 'shapes/heads-player-comparison.json';
    const environment = pinnedRun(chromium);
    const goldens = existsSync(HEADS_MANIFEST)
      ? (JSON.parse(readFileSync(HEADS_MANIFEST, 'utf8')) as {
          frames: { file: string; timeUs: number }[];
        })
      : null;
    const report: { timeUs: number; differingPixels: number | null }[] = [];
    const host = await openConformanceHost(chromium, JSON.stringify(headsComposition), []);
    try {
      for (const { timeUs } of headsGoldenTimestamps) {
        const shown = await seekAndCapture(host, timeUs, null);
        const file = goldens?.frames.find((frame) => frame.timeUs === timeUs)?.file;
        report.push({
          timeUs,
          differingPixels:
            file === undefined
              ? null
              : difference(
                  decodePng(readFileSync(join(GOLDEN_DIRECTORY, file))),
                  decodePng(shown.png),
                ).differingPixels,
        });
      }
    } finally {
      await closeConformanceHost(host);
    }
    rmSync(join(OUTPUT_DIRECTORY, reportPath), { force: true });
    writeReport(reportPath, { environment, goldens: goldens !== null, report });
    if (!environment.pinned) {
      console.info(`Not the pinned environment: ${reportPath} is not asserted.`);
      return;
    }
    expect(report).toHaveLength(headsGoldenTimestamps.length);
    for (const { timeUs, differingPixels } of report) {
      expect(differingPixels, String(timeUs)).toBe(0);
    }
  }, 300_000);

  it('puts the tip of a head within half a pixel of the end of the stroke the browser draws (D96.6)', async () => {
    const reportPath = 'shapes/drift.json';
    const environment = pinnedRun(chromium);
    const context = await chromium.browser.newContext(contextOptions(1080, 1920));
    const rows: {
      probe: string;
      end: number;
      runtimeLength: number;
      browserLength: number;
      tip: { x: number; y: number };
      browserEnd: { x: number; y: number };
      drift: number;
    }[] = [];
    try {
      const page = await context.newPage();
      await page.setContent(
        '<!doctype html><svg xmlns="http://www.w3.org/2000/svg" width="1080" height="1920"><path id="probe"/></svg>',
      );
      for (const probe of DRIFT_PROBES) {
        const ends = DRIFT_ENDS.map((end) => ({ end, ...runtimeEnd(probe.commands, end) }));
        const measured = await page.evaluate(
          ([d, lengths]) => {
            const path = document.getElementById('probe') as unknown as SVGPathElement;
            path.setAttribute('d', d);
            return {
              total: path.getTotalLength(),
              points: lengths.map((length) => {
                const point = path.getPointAtLength(length);
                return { x: point.x, y: point.y };
              }),
            };
          },
          [pathDataOf(probe.commands), ends.map(({ at }) => at)] as const,
        );
        ends.forEach(({ end, tip, length }, index) => {
          const browserEnd = measured.points[index] ?? { x: Number.NaN, y: Number.NaN };
          rows.push({
            probe: probe.name,
            end,
            runtimeLength: length,
            browserLength: measured.total,
            tip,
            browserEnd,
            drift: Math.hypot(tip.x - browserEnd.x, tip.y - browserEnd.y),
          });
        });
      }
    } finally {
      await context.close();
    }
    const worst = Math.max(...rows.map(({ drift }) => drift));
    rmSync(join(OUTPUT_DIRECTORY, reportPath), { force: true });
    writeReport(reportPath, { environment, gate: DRIFT_GATE, worst, rows });
    expect(rows).toHaveLength(DRIFT_PROBES.length * DRIFT_ENDS.length);
    if (!environment.pinned) {
      console.info(`Not the pinned environment: ${reportPath} is not asserted.`);
      return;
    }
    for (const row of rows) {
      expect(row.drift, `${row.probe} at ${String(row.end)}`).toBeLessThan(DRIFT_GATE);
    }
  });
});
