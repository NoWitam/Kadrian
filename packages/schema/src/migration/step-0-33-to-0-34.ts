/**
 * The forward step from schema 0.33 to 0.34 (D35.2, D96.1): the `dash` array
 * `a` of every shape's stroke becomes `{ unit: 'permille', lengths: a }` in its
 * place, in every scene and every definition, and among the children of a
 * group; `schemaVersion` becomes 0.34. A dash in per mille is drawn over
 * `pathLength` 1000 as before, so every frame stays what it was, and the step
 * loses nothing. Nothing else changes: every other key and its place, every
 * array and its order, every ID, and every value.
 *
 * It is pure, total over valid documents of 0.33, and deterministic; it never
 * writes its input, and its result shares no object with it.
 */
import { detached } from './detached.js';
import type { CompositionV033 } from '../v0-33/composition-schema.js';

type Entries = [string, unknown][];

/** The stroke of a shape of 0.33: its dashes get their unit. */
function stroke(value: unknown): unknown {
  return Object.fromEntries(
    Object.entries(value as Readonly<Record<string, unknown>>).map(([key, child]) =>
      key === 'dash'
        ? [key, { unit: 'permille', lengths: detached(child) }]
        : [key, detached(child)],
    ),
  );
}

/** A node of 0.33: a shape's stroke changes, a group's children are nodes in turn. */
function node(value: unknown): unknown {
  const record = value as Readonly<Record<string, unknown>>;
  const shape = record['type'] === 'shape';
  return Object.fromEntries(
    Object.entries(record).map(([key, child]): Entries[number] => {
      if (key === 'children') return [key, (child as readonly unknown[]).map(node)];
      if (key === 'stroke' && shape) return [key, stroke(child)];
      return [key, detached(child)];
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

export function step033To034(document: CompositionV033): unknown {
  return Object.fromEntries(
    Object.entries(document).map(([key, child]): [string, unknown] => {
      if (key === 'schemaVersion') return [key, '0.34'];
      if (key === 'scenes' || key === 'definitions') {
        return [key, (child as readonly unknown[]).map(holder)];
      }
      return [key, detached(child)];
    }),
  );
}
