/**
 * The migration lives behind its own entry point (D42.8). The main entry of
 * `@kadrion/schema` — what the render page, the Player, and the Producer import
 * — reaches neither a historical schema nor a step, by a static or a dynamic
 * import, so a change of a migration changes neither the runtime artifact nor
 * the Player's dist tree. No source of a package or an application imports the
 * migration entry but the module of `kadrion migrate`: migrating is the host's
 * explicit act (D35.3, D42.9), and running that command is one (D43.7, amended
 * by PR-41).
 *
 * The saved text of D43 — `parseComposition`, `serializeComposition`, and the
 * list of supported versions — lives behind the same entry. The modules of the
 * main entry are named here one by one, so a module of any name that the main
 * entry starts to reach fails this test, not only one whose name looks
 * historical.
 */
import { existsSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';

import * as runtimeEntry from '@kadrion/runtime';
import * as textFrameEntry from '@kadrion/runtime/text-frame';
import * as volumeEntry from '@kadrion/runtime/volume';
import * as woffEntry from '@kadrion/runtime/woff';
import * as mainEntry from '@kadrion/schema';
import * as migrateEntry from '@kadrion/schema/migrate';
import * as templateEntry from '@kadrion/schema/template';
import * as timeMapEntry from '@kadrion/schema/time-map';
import { describe, expect, it } from 'vitest';

import { reached, sourcesBelow, specifiers } from './module-graph.js';
import { listDirs, repoPath } from './repo.js';

const SCHEMA_DIST = repoPath('packages', 'schema', 'dist');
const RUNTIME_DIST = repoPath('packages', 'runtime', 'dist');

function names(modules: ReadonlySet<string>, dist = SCHEMA_DIST): string[] {
  return [...modules].map((path) => relative(dist, path).replaceAll('\\', '/')).sort();
}

const HISTORICAL = /migrat|v0-1/;

/** Every module the main entry of `@kadrion/schema` may reach, and it reaches each. */
const MAIN_ENTRY_MODULES = [
  'angles.js',
  'audio-plan.js',
  'composition-schema.js',
  'corners.js',
  'definitions.js',
  'errors.js',
  'frame-grid.js',
  'index.js',
  'json-schema.js',
  'scenes.js',
  'source-frame.js',
  'svg.js',
  'template-fill.js',
  'template-structure.js',
  'template-values.js',
  'time-map.js',
  'validate-semantics.js',
  'validate-structure.js',
  'validate.js',
];

/** What only a host calls: behind the migration entry, never in the main one (D42.9, D43). */
const HOST_APIS = [
  'migrateComposition',
  'parseComposition',
  'serializeComposition',
  'SUPPORTED_SCHEMA_VERSIONS',
];

describe('the entry points of @kadrion/schema (D42.8)', () => {
  it('follows static, bare, and dynamic imports: the premise of the walk', () => {
    const source = [
      `import { a } from './a.js';`,
      `export * from "../b.js";`,
      `import './c.js';`,
      `const d = await import('./d.js');`,
      `const e = import( "./e.js" );`,
      `import { f } from '@kadrion/schema';`,
    ].join('\n');
    expect(specifiers(source)).toEqual(['./a.js', '../b.js', './c.js', './d.js', './e.js']);
  });

  it('keeps every historical schema and step out of the main entry', () => {
    const main = names(reached(join(SCHEMA_DIST, 'index.js')));
    // The premise: the walk follows imports, and the validator is among them.
    expect(main).toContain('validate.js');
    expect(main).toContain('composition-schema.js');
    expect(main.filter((name) => HISTORICAL.test(name))).toEqual([]);
  });

  it('reaches exactly its own modules from the main entry, whatever a new one is called', () => {
    expect(names(reached(join(SCHEMA_DIST, 'index.js')))).toEqual(MAIN_ENTRY_MODULES);
  });

  it('exports the explicit host APIs from the migration entry and none from the main one', () => {
    for (const name of HOST_APIS) {
      expect(Object.keys(migrateEntry), name).toContain(name);
      expect(Object.keys(mainEntry), name).not.toContain(name);
    }
    // The premise: the main entry is the validator's.
    expect(Object.keys(mainEntry)).toContain('validateComposition');
  });

  it('keeps the instantiation of a template behind its own entry (D58.4)', () => {
    expect(Object.keys(templateEntry)).toEqual(
      expect.arrayContaining(['instantiateTemplate', 'templateDefaults', 'isTemplate']),
    );
    expect(Object.keys(mainEntry)).not.toContain('instantiateTemplate');
    expect(names(reached(join(SCHEMA_DIST, 'index.js')))).not.toContain('template.js');
    expect(names(reached(join(SCHEMA_DIST, 'template.js')))).toContain('template.js');
  });

  it('exports the time map of a clip from the main entry from schema 0.24, and still from its own (D82)', () => {
    const exported = [
      'clipTimeMap',
      'sourceTimeOfScene',
      'sceneTimesOfSource',
      'parseSpeed',
      'formatSpeed',
    ];
    expect(Object.keys(timeMapEntry)).toEqual(expect.arrayContaining(exported));
    expect(Object.keys(mainEntry)).toEqual(expect.arrayContaining(exported));
    expect(names(reached(join(SCHEMA_DIST, 'index.js')))).toContain('time-map.js');
    // The entry of its own still reaches nothing but the map.
    expect(names(reached(join(SCHEMA_DIST, 'time-map.js')))).toEqual(['time-map.js']);
  });

  it('reaches the historical schema and the step through the migration entry', () => {
    const migrate = names(reached(join(SCHEMA_DIST, 'migrate.js')));
    expect(migrate).toEqual(
      expect.arrayContaining([
        'migrate.js',
        'migration/run.js',
        'migration/step-0-1-to-0-2.js',
        'migration/text.js',
        'v0-1/composition-schema.js',
      ]),
    );
  });
});

describe('the entries of @kadrion/runtime (D83, PR-65, PR-66)', () => {
  it('reaches the lines measured from the font from the main entry since schema 0.25, the same functions as their own entry', () => {
    const measured = ['fontMetrics', 'textLines', 'captionPagesByWidth', 'frameLayout'] as const;
    expect(Object.keys(textFrameEntry)).toEqual(expect.arrayContaining([...measured]));
    expect(Object.keys(runtimeEntry)).toEqual(expect.arrayContaining([...measured]));
    for (const name of measured) {
      expect(runtimeEntry[name as keyof typeof runtimeEntry], name).toBe(
        textFrameEntry[name as keyof typeof textFrameEntry],
      );
    }
    const main = names(reached(join(RUNTIME_DIST, 'index.js')), RUNTIME_DIST);
    expect(main).toContain('captions.js');
    expect(main).toContain('text-frame.js');
    expect(main).toContain('caption-lines.js');
    expect(main).not.toContain('stretch.js');
  });

  it('reaches the readers of WOFF and WOFF2 fonts from the main entry since PR-72, and still offers them in their own entry (D84)', () => {
    const main = names(reached(join(RUNTIME_DIST, 'index.js')), RUNTIME_DIST);
    const woff = [
      'brotli-dictionary.js',
      'brotli.js',
      'font-decode.js',
      'inflate.js',
      'woff.js',
      'woff2.js',
    ];
    for (const module of woff) expect(main).toContain(module);
    expect(names(reached(join(RUNTIME_DIST, 'woff.js')), RUNTIME_DIST)).toEqual(woff);
    // One error for every refusal of a font: the main entry, the lines' entry, and the
    // readers' entry export the same class (D84.6).
    expect(woffEntry.FontMetricsError).toBe(runtimeEntry.FontMetricsError);
    expect(textFrameEntry.FontMetricsError).toBe(runtimeEntry.FontMetricsError);
    expect(Object.keys(woffEntry)).not.toContain('FontDecodeError');
  });

  it('keeps the envelope behind its own entry, which the main entry does not reach (D85.4, PR-75, PR-76)', () => {
    // The placement is the audio layout's since schema 0.26; the entry re-exports it.
    expect(Object.keys(volumeEntry).sort()).toEqual(['placeVolumeKeys', 'volumeEnvelope']);
    expect(Object.keys(runtimeEntry)).not.toContain('volumeEnvelope');
    const main = names(reached(join(RUNTIME_DIST, 'index.js')), RUNTIME_DIST);
    expect(main).not.toContain('volume.js');
    expect(main).not.toContain('volume-arithmetic.js');
    expect(names(reached(join(RUNTIME_DIST, 'volume.js')), RUNTIME_DIST)).toEqual([
      'audio.js',
      'volume-arithmetic.js',
      'volume.js',
    ]);
  });
});

describe('who migrates (D35.3, D42.9)', () => {
  it('is the host: no package or application source but `kadrion migrate` imports the migration entry', () => {
    const roots = [
      ...listDirs('packages').map((name) => repoPath('packages', name, 'src')),
      ...listDirs('apps').map((name) => repoPath('apps', name, 'src')),
    ].filter((root) => existsSync(root));
    expect(roots.length).toBeGreaterThan(9);
    const importers = roots
      .flatMap(sourcesBelow)
      .filter((path) => /['"]@kadrion\/schema\/migrate['"]/.test(readFileSync(path, 'utf8')))
      .map((path) => relative(repoPath(), path).replaceAll('\\', '/'));
    expect(importers).toEqual(['packages/cli/src/migrate.ts']);
  });
});
