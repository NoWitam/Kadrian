/**
 * A motion path in pinned Chromium (D94.1, D65.8). The fixture of the motion
 * path holds an arrow turned to the direction of its S-shaped path, an image
 * along curves, a hold, and a straight segment, and a text turned to a path
 * whose timing overshoots and then steps. Its frames meet their golden frames
 * (D26.5); every probe is a frame that does not depend on the frames rendered
 * before it, the Player shows the Producer's frame exactly, and each host gives
 * the same frame twice. The centre of the arrow lands where `positionAt` of
 * `@kadrion/runtime` says, and the arrow points along its path. Every document
 * of 0.31 steps to zero tangents and `orientToPath: false`, which move as
 * before: the golden frames of the other compositions prove it, their PNG
 * files keep their bytes.
 */
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { launchChromium, renderFrames, type LaunchedChromium } from '@kadrion/producer';
import type { AssetResolver } from '@kadrion/renderer-dom';
import { positionAt } from '@kadrion/runtime';
import type { PositionAnimation } from '@kadrion/schema';
import {
  generateProportionalFontAsset,
  generateReferenceAssets,
  motionPathComposition,
  motionPathGoldenTimestamps,
} from '@kadrion/test-fixtures';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { closeConformanceHost, openConformanceHost, seekAndCapture } from './conformance-host.js';
import {
  decodePng,
  difference,
  differingPixels,
  GOLDEN_DIRECTORY,
  OUTPUT_DIRECTORY,
  pinnedRun,
  pixel,
  samePixels,
  writeReport,
  type Pixels,
} from './support.js';

const MANIFEST = join(GOLDEN_DIRECTORY, 'motion-path.golden-frames.json');
const TIMES = motionPathGoldenTimestamps.map(({ timeUs }) => timeUs);
/** The probes: the golden timestamps, the jump of the hold, and a step of the text. */
const PROBE_TIMES = [...TIMES, 1_066_666, 1_100_000, 1_333_333];
/** Another time, rendered or sought before a probe's time. */
const OTHER_US = 233_333;
/** The times at which the arrow's centre and direction are measured. */
const LANDING_TIMES = [200_000, 400_000, 600_000, 1_000_000, 1_400_000];

const FONT = generateProportionalFontAsset();
const IMAGE = generateReferenceAssets().find(({ id }) => id === 'asset-image');
if (IMAGE === undefined) throw new Error('No image asset.');
const ASSETS = [IMAGE, FONT];
const resolver: AssetResolver = ({ id }) => {
  const asset = ASSETS.find((candidate) => candidate.id === id);
  return asset === undefined ? null : { mediaType: asset.mediaType, bytes: asset.bytes };
};

type DraftNode = Record<string, unknown> & { id: string };
type Draft = { scenes: { nodes: DraftNode[] }[] };

/** The node of the fixture by ID, as the document stores it. */
function fixtureNode(id: string): DraftNode {
  const node = (motionPathComposition as Draft).scenes[0]?.nodes.find(
    (candidate) => candidate.id === id,
  );
  if (node === undefined) throw new Error(`No node ${id}.`);
  return node;
}

let chromium: LaunchedChromium;

beforeAll(async () => {
  chromium = await launchChromium();
}, 60_000);

afterAll(async () => {
  await chromium.browser.close();
});

/** The Producer's frame at `timeUs`, after the frames at `before` in the same render. */
async function produced(timeUs: number, before: readonly number[] = []): Promise<Uint8Array> {
  const { frames } = await renderFrames({
    document: motionPathComposition,
    resolveAsset: resolver,
    timesUs: [...before, timeUs],
    chromium,
  });
  const png = frames.at(-1)?.png;
  if (png === undefined) throw new Error(`No frame at ${String(timeUs)}.`);
  return png;
}

/** The PNGs and the differing pixels of two frames that should be equal, beside the report. */
function evidence(name: string, expected: Uint8Array, found: Uint8Array): void {
  const slug = name.replace(/[^a-z0-9]+/g, '-');
  mkdirSync(join(OUTPUT_DIRECTORY, 'motion-path'), { recursive: true });
  writeFileSync(join(OUTPUT_DIRECTORY, 'motion-path', `${slug}-expected.png`), expected);
  writeFileSync(join(OUTPUT_DIRECTORY, 'motion-path', `${slug}-found.png`), found);
  writeReport(join('motion-path', `${slug}-pixels.json`), {
    pixels: differingPixels(decodePng(expected), decodePng(found), 2000),
  });
}

describe('the motion path in pinned Chromium (D94.1)', () => {
  it('renders the fixture of the motion path as its golden frames (D26.5)', async () => {
    const reportPath = 'motion-path/golden-comparison.json';
    const environment = pinnedRun(chromium);
    const { frames } = await renderFrames({
      document: motionPathComposition,
      resolveAsset: resolver,
      timesUs: TIMES,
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
    expect(report).toHaveLength(TIMES.length);
    for (const { timeUs, difference: found } of report) {
      expect(found?.differingPixels, String(timeUs)).toBe(0);
    }
  }, 300_000);

  it('shows every probe in the Player as the Producer renders it, each host twice the same', async () => {
    const rows: {
      timeUs: number;
      producerTwice: boolean;
      afterAnotherFrame: boolean;
      playerTwice: boolean;
      differingPixels: number;
    }[] = [];
    const host = await openConformanceHost(chromium, JSON.stringify(motionPathComposition), ASSETS);
    try {
      for (const timeUs of PROBE_TIMES) {
        const first = await produced(timeUs);
        const second = await produced(timeUs);
        const later = await produced(timeUs, [OTHER_US]);
        const shown = await seekAndCapture(host, timeUs, null);
        await seekAndCapture(host, OTHER_US, null);
        const again = await seekAndCapture(host, timeUs, null);
        rows.push({
          timeUs,
          producerTwice: samePixels(first, second),
          afterAnotherFrame: samePixels(first, later),
          playerTwice: samePixels(shown.png, again.png),
          differingPixels: difference(decodePng(first), decodePng(shown.png)).differingPixels,
        });
        if (!samePixels(first, later)) evidence(`${String(timeUs)} after another`, first, later);
        if (!samePixels(first, shown.png)) evidence(`${String(timeUs)} player`, first, shown.png);
      }
    } finally {
      await closeConformanceHost(host);
    }
    writeReport(join('motion-path', 'probes.json'), { environment: pinnedRun(chromium), rows });
    expect(rows).toHaveLength(PROBE_TIMES.length);
    for (const row of rows) {
      expect(row, String(row.timeUs)).toEqual({
        timeUs: row.timeUs,
        producerTwice: true,
        afterAnotherFrame: true,
        playerTwice: true,
        differingPixels: 0,
      });
    }
  }, 900_000);

  it('puts the centre of the arrow where positionAt says, pointing along its path', async () => {
    // `path-arrow`: #f79009, 60 by 40 at 40, 140, turned about its centre; its
    // tip lies 30 px ahead of the centre, its tail 30 px behind.
    const node = fixtureNode('path-arrow') as unknown as {
      position: { x: number; y: number };
      animations: PositionAnimation[];
    };
    const animation = node.animations[0];
    if (animation === undefined) throw new Error('No animation.');
    const orange = (image: Pixels, x: number, y: number): boolean => {
      const [r, g, b] = pixel(image, Math.floor(x), Math.floor(y));
      return Math.abs(r - 0xf7) <= 2 && Math.abs(g - 0x90) <= 2 && Math.abs(b - 0x09) <= 2;
    };
    const rows = [];
    for (const timeUs of LANDING_TIMES) {
      const frame = decodePng(await produced(timeUs));
      const { offset, angle } = positionAt(animation, timeUs);
      const centre = { x: node.position.x + offset.x + 30, y: node.position.y + offset.y + 20 };
      const radians = (angle * Math.PI) / 180;
      const along = (distance: number): { x: number; y: number } => ({
        x: centre.x + Math.cos(radians) * distance,
        y: centre.y + Math.sin(radians) * distance,
      });
      const across = (distance: number): { x: number; y: number } => ({
        x: centre.x - Math.sin(radians) * distance,
        y: centre.y + Math.cos(radians) * distance,
      });
      const at = (point: { x: number; y: number }): boolean => orange(frame, point.x, point.y);
      rows.push({
        timeUs,
        angle,
        centre: at(centre),
        nearTip: at(along(24)),
        nearTail: at(along(-26)),
        beyondTip: at(along(36)),
        beyondTail: at(along(-36)),
        beside: at(across(16)),
      });
    }
    writeReport(join('motion-path', 'landing.json'), { environment: pinnedRun(chromium), rows });
    for (const row of rows) {
      expect(row, String(row.timeUs)).toEqual({
        timeUs: row.timeUs,
        angle: row.angle,
        centre: true,
        nearTip: true,
        nearTail: true,
        beyondTip: false,
        beyondTail: false,
        beside: false,
      });
    }
  }, 300_000);
});
