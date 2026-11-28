/**
 * The forward step from schema 0.32 to 0.33 (D35.2, D94.3): every Custom HTML
 * node gets `assetIds: []` directly after its `fontAssetIds`, in every scene
 * and every definition, and among the children of a group; `schemaVersion`
 * becomes 0.33. An element without assets has the policy and the shell it
 * had, so every frame stays what it was. The asset types `data` and `script`
 * and the list parameter are new and need nothing of a document of 0.32.
 * Nothing else changes: every other key and its place, every array and its
 * order, every ID, and every value.
 *
 * It is pure, total over valid documents of 0.32, and deterministic; it never
 * writes its input, and its result shares no object with it.
 */
import { detached } from './detached.js';
import type { CompositionV032 } from '../v0-32/composition-schema.js';

type Entries = [string, unknown][];

/** A node of 0.32: a Custom HTML element gets its assets, a group's children are nodes in turn. */
function node(value: unknown): unknown {
  const record = value as Readonly<Record<string, unknown>>;
  const element = record['type'] === 'custom-html';
  return Object.fromEntries(
    Object.entries(record).flatMap(([key, child]): Entries => {
      if (key === 'children') return [[key, (child as readonly unknown[]).map(node)]];
      if (key === 'fontAssetIds' && element) {
        return [
          [key, detached(child)],
          ['assetIds', []],
        ];
      }
      return [[key, detached(child)]];
    }),
  );
}

/** A scene or a definition: its nodes. */
function holder(value: unknown): unknown {
  return Object.fromEntries(
    Object.entries(value as Readonly<Record<string, unknown>>).map(([key, child]) => [
      key,
      key === 'nodes' ? (child as readonly unknown[]).map(node) : detached(child),
    ]),
  );
}

export function step032To033(document: CompositionV032): unknown {
  return Object.fromEntries(
    Object.entries(document).map(([key, child]): [string, unknown] => {
      if (key === 'schemaVersion') return [key, '0.33'];
      if (key === 'scenes' || key === 'definitions') {
        return [key, (child as readonly unknown[]).map(holder)];
      }
      return [key, detached(child)];
    }),
  );
}
