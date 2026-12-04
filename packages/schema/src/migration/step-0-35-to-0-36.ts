/**
 * The forward step from schema 0.35 to 0.36 (D35.2, D99.1): every video node
 * gains `alpha: { kind: 'none' }` right after its `assetId`, in every scene and
 * among the children of a group; `schemaVersion` becomes 0.36. A video without
 * alpha is the opaque picture it was, so every frame stays what it was. A
 * definition holds no video node (D76), so the step adds none there. Nothing
 * else changes: every other key and its place, every array and its order,
 * every ID, and every value.
 *
 * It is pure, total over valid documents of 0.35, and deterministic; it never
 * writes its input, and its result shares no object with it.
 */
import { detached } from './detached.js';
import type { CompositionV035 } from '../v0-35/composition-schema.js';

type Entries = [string, unknown][];

/** A node of a scene: a video gains its alpha, a group's children are nodes in turn. */
function node(value: unknown): unknown {
  const record = value as Readonly<Record<string, unknown>>;
  const video = record['type'] === 'video';
  return Object.fromEntries(
    Object.entries(record).flatMap(([key, child]): Entries => {
      if (key === 'children') return [[key, (child as readonly unknown[]).map(node)]];
      if (key === 'assetId' && video) {
        return [
          [key, detached(child)],
          ['alpha', { kind: 'none' }],
        ];
      }
      return [[key, detached(child)]];
    }),
  );
}

/** A scene: its nodes. */
function scene(value: unknown): unknown {
  return Object.fromEntries(
    Object.entries(value as Readonly<Record<string, unknown>>).map(([key, child]) => [
      key,
      key === 'nodes' ? (child as readonly unknown[]).map(node) : detached(child),
    ]),
  );
}

export function step035To036(document: CompositionV035): unknown {
  return Object.fromEntries(
    Object.entries(document).map(([key, child]): [string, unknown] => {
      if (key === 'schemaVersion') return [key, '0.36'];
      if (key === 'scenes') return [key, (child as readonly unknown[]).map(scene)];
      return [key, detached(child)];
    }),
  );
}
