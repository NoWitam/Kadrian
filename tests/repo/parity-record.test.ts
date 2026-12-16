/**
 * The committed parity record of the reference run (D33.6, D34.3) and the
 * spike report that quotes it. `check` cannot prove where a PNG hash came from
 * — the pinned test proves that — but it does prove that the record is a gated,
 * complete measurement against the golden frames and the environment that are
 * committed now, that it is current with the build (the runtime artifact, the
 * reference document, and the Player's dist tree), and that the report's
 * numbers are the record's numbers.
 */
import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';

import { canonicalJson } from '@kadrion/producer';
import {
  goldenTimestamps,
  referenceComposition,
  alphaComposition,
  alphaGoldenTimestamps,
  comparisonComposition,
  comparisonGoldenTimestamps,
  videoComposition,
  videoGoldenTimestamps,
} from '@kadrion/test-fixtures';
import { describe, expect, it } from 'vitest';

import {
  distManifest,
  recordProblems,
  reportRows,
  reportWorstCase,
  servedDist,
  tableIn,
  type GoldenManifest,
  type ParityRecord,
} from '../parity/parity.js';

import { readJson, readText, repoPath } from './repo.js';

const RECORD = repoPath('docs', 'spike', 'parity-measurement.json');
const MANIFEST = [
  'packages',
  'test-fixtures',
  'src',
  'golden-frames',
  'reference.golden-frames.json',
];

function sha256(bytes: Uint8Array | string): string {
  return `sha256:${createHash('sha256').update(bytes).digest('hex')}`;
}

const manifest = readJson(...MANIFEST) as GoldenManifest;
const golden = {
  manifest,
  manifestSha256: sha256(readFileSync(repoPath(...MANIFEST))),
  timestamps: goldenTimestamps.map(({ timeUs }) => timeUs),
  width: 1080,
  height: 1920,
};

describe('the committed parity record (D33.6, D34.3)', () => {
  it('exists: the reference run measured parity', () => {
    expect(
      existsSync(RECORD),
      'Copy /out/parity-measurement-1.json of "pinned-run.sh reference" to docs/spike/.',
    ).toBe(true);
  });

  const record = readJson('docs', 'spike', 'parity-measurement.json') as ParityRecord;

  it('is a complete, gated measurement against the committed golden frames in their environment, without a network', () => {
    expect(recordProblems(record, golden, { reference: true })).toEqual([]);
    expect(record.gate).toBe(true);
  });

  it('is current with the runtime artifact and the reference document of this build', () => {
    const runtime = JSON.parse(
      readText('packages', 'renderer-dom', 'dist', 'runtime-build', 'kadrion-runtime.json'),
    ) as { contentHash: string };
    expect(record.reference.runtimeHash).toBe(runtime.contentHash);
    expect(record.reference.compositionHash).toBe(sha256(canonicalJson(referenceComposition)));
  });

  it("is current with the Player's dist tree of this build, file for file (D33.10)", () => {
    // Missing dist fails here: `check` builds before it tests.
    const current = distManifest(
      servedDist((path) => new Uint8Array(readFileSync(repoPath(...path.split('/'))))),
    );
    expect(record.playerDistManifest).toEqual(current);
  });
});

describe('the spike report (D33.6)', () => {
  const report = readText('docs', 'spike', 'report.md');
  const record = readJson('docs', 'spike', 'parity-measurement.json') as ParityRecord;
  const environment = record.environment as Readonly<Record<string, unknown>>;

  it("quotes the record's rows cell for cell and its worst case word for word", () => {
    expect(tableIn(report)).toEqual(reportRows(record));
    expect(report).toContain(reportWorstCase(record));
  });

  it('names the runtime build, the document, the Player dist tree, the image, and the browser of the record', () => {
    for (const value of [
      record.reference.runtimeHash,
      record.reference.compositionHash,
      record.playerDistTreeSha256,
      environment.image,
      environment.reportedVersion,
    ]) {
      expect(typeof value === 'string' && report.includes(value), String(value)).toBe(true);
    }
  });

  it('points at the method and the thresholds that gate the record', () => {
    expect(record.thresholds).toEqual({ differingPixels: 0, maxChannelDifference: 0 });
    expect(report).toContain('../adr/D33-parity-measurement.md');
    expect(report).toContain('../adr/D34-parity-thresholds.md');
  });
});

const VIDEO_RECORD = repoPath('docs', 'spike', 'video-parity-measurement.json');
const VIDEO_MANIFEST = [
  'packages',
  'test-fixtures',
  'src',
  'golden-frames',
  'video.golden-frames.json',
];
const videoGolden = {
  manifest: readJson(...VIDEO_MANIFEST) as GoldenManifest,
  manifestSha256: sha256(readFileSync(repoPath(...VIDEO_MANIFEST))),
  timestamps: videoGoldenTimestamps.map(({ timeUs }) => timeUs),
  width: 640,
  height: 360,
  prefix: 'video' as const,
};

describe('the committed parity record of the video composition (D51.6)', () => {
  it('exists: the reference run measured the video rows', () => {
    expect(
      existsSync(VIDEO_RECORD),
      'Copy /out/video-parity-measurement-1.json of "pinned-run.sh reference" to docs/spike/.',
    ).toBe(true);
  });

  const record = readJson('docs', 'spike', 'video-parity-measurement.json') as ParityRecord;
  const main = readJson('docs', 'spike', 'parity-measurement.json') as ParityRecord;

  it('is a complete, gated measurement against the committed video golden frames, without a network', () => {
    expect(recordProblems(record, videoGolden, { reference: true })).toEqual([]);
    expect(record.gate).toBe(true);
  });

  it('is current with the video document and with the build the reference record measured', () => {
    expect(record.reference.compositionHash).toBe(sha256(canonicalJson(videoComposition)));
    expect(record.reference.runtimeHash).toBe(main.reference.runtimeHash);
    expect(record.playerDistManifest).toEqual(main.playerDistManifest);
    expect(record.environment).toEqual(main.environment);
  });

  it('is quoted by the spike report cell for cell, with its worst case word for word', () => {
    const report = readText('docs', 'spike', 'report.md');
    expect(tableIn(report, 'video-parity-table')).toEqual(reportRows(record));
    expect(report).toContain(reportWorstCase(record));
    expect(report).toContain(record.reference.compositionHash);
  });
});

const ALPHA_RECORD = repoPath('docs', 'spike', 'alpha-parity-measurement.json');
const ALPHA_MANIFEST = [
  'packages',
  'test-fixtures',
  'src',
  'golden-frames',
  'alpha.golden-frames.json',
];
const alphaGolden = {
  manifest: readJson(...ALPHA_MANIFEST) as GoldenManifest,
  manifestSha256: sha256(readFileSync(repoPath(...ALPHA_MANIFEST))),
  timestamps: alphaGoldenTimestamps.map(({ timeUs }) => timeUs),
  width: 640,
  height: 360,
  prefix: 'alpha' as const,
};

describe('the committed parity record of the composition of alpha (D51.6, D99.6)', () => {
  it('exists: the reference run measured the rows of alpha', () => {
    expect(
      existsSync(ALPHA_RECORD),
      'Copy /out/alpha-parity-measurement-1.json of "pinned-run.sh reference" to docs/spike/.',
    ).toBe(true);
  });

  const record = readJson('docs', 'spike', 'alpha-parity-measurement.json') as ParityRecord;
  const main = readJson('docs', 'spike', 'parity-measurement.json') as ParityRecord;

  it('is a complete, gated measurement against the committed golden frames of alpha, without a network', () => {
    expect(recordProblems(record, alphaGolden, { reference: true })).toEqual([]);
    expect(record.gate).toBe(true);
  });

  it('is current with the document of alpha and with the build the reference record measured', () => {
    expect(record.reference.compositionHash).toBe(sha256(canonicalJson(alphaComposition)));
    expect(record.reference.runtimeHash).toBe(main.reference.runtimeHash);
    expect(record.playerDistManifest).toEqual(main.playerDistManifest);
    expect(record.environment).toEqual(main.environment);
  });

  it('is quoted by the spike report cell for cell, with its worst case word for word', () => {
    const report = readText('docs', 'spike', 'report.md');
    expect(tableIn(report, 'alpha-parity-table')).toEqual(reportRows(record));
    expect(report).toContain(reportWorstCase(record));
    expect(report).toContain(record.reference.compositionHash);
  });
});

const COMPARISON_RECORD = repoPath('docs', 'spike', 'comparison-parity-measurement.json');
const COMPARISON_MANIFEST = [
  'packages',
  'test-fixtures',
  'src',
  'golden-frames',
  'comparison.golden-frames.json',
];
const comparisonGolden = {
  manifest: readJson(...COMPARISON_MANIFEST) as GoldenManifest,
  manifestSha256: sha256(readFileSync(repoPath(...COMPARISON_MANIFEST))),
  timestamps: comparisonGoldenTimestamps.map(({ timeUs }) => timeUs),
  width: 640,
  height: 360,
  prefix: 'comparison' as const,
};

describe('the committed parity record of the comparison composition (D51.6, D104.3)', () => {
  it('exists: the pinned run measured the rows of the placed videos', () => {
    expect(
      existsSync(COMPARISON_RECORD),
      'Copy /out/comparison-parity-measurement-1.json of "pinned-run.sh reference" to docs/spike/.',
    ).toBe(true);
  });

  const record = readJson('docs', 'spike', 'comparison-parity-measurement.json') as ParityRecord;
  const main = readJson('docs', 'spike', 'parity-measurement.json') as ParityRecord;

  it('is a complete, gated measurement against the committed comparison golden frames, without a network', () => {
    expect(recordProblems(record, comparisonGolden, { reference: true })).toEqual([]);
    expect(record.gate).toBe(true);
  });

  it('is current with the comparison document and with the build the reference record measured', () => {
    expect(record.reference.compositionHash).toBe(sha256(canonicalJson(comparisonComposition)));
    expect(record.reference.runtimeHash).toBe(main.reference.runtimeHash);
    expect(record.playerDistManifest).toEqual(main.playerDistManifest);
    expect(record.environment).toEqual(main.environment);
  });

  it('is quoted by the spike report cell for cell, with its worst case word for word', () => {
    const report = readText('docs', 'spike', 'report.md');
    expect(tableIn(report, 'comparison-parity-table')).toEqual(reportRows(record));
    expect(report).toContain(reportWorstCase(record));
    expect(report).toContain(record.reference.compositionHash);
  });
});
