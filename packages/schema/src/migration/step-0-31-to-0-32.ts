/**
 * The forward step from schema 0.31 to 0.32 (D35.2, D94.1): every `position`
 * animation gets `orientToPath: false` directly after its `property`, and every
 * one of its keyframes zero tangents, `inTangent` and `outTangent`, directly
 * after its `easing`, in every scene and every definition, and among the
 * children of a group; `schemaVersion` becomes 0.32. A segment whose tangents
 * are zero is the straight line it was, sampled as it was, and a node that does
 * not turn with its path keeps its rotation, so every frame stays what it was.
 * Nothing else changes: every other key and its place, every array and its
 * order, every ID, and every value.
 *
 * It is pure, total over valid documents of 0.31, and deterministic; it never
 * writes its input, and its result shares no object with it.
 */
import { detached } from './detached.js';
import type { CompositionV031 } from '../v0-31/composition-schema.js';

type Entries = [string, unknown][];

/** A keyframe of a position animation: zero tangents after its easing. */
function positionKeyframe(value: unknown): unknown {
  return Object.fromEntries(
    Object.entries(value as Readonly<Record<string, unknown>>).flatMap(([key, child]): Entries =>
      key === 'easing'
        ? [
            [key, detached(child)],
            ['inTangent', { x: 0, y: 0 }],
            ['outTangent', { x: 0, y: 0 }],
          ]
        : [[key, detached(child)]],
    ),
  );
}

/** An animation of a node: a position animation gets its path; any other is copied. */
function animation(value: unknown): unknown {
  const record = value as Readonly<Record<string, unknown>>;
  if (record['property'] !== 'position') return detached(value);
  return Object.fromEntries(
    Object.entries(record).flatMap(([key, child]): Entries => {
      if (key === 'property')
        return [
          [key, child],
          ['orientToPath', false],
        ];
      if (key === 'keyframes') return [[key, (child as readonly unknown[]).map(positionKeyframe)]];
      return [[key, detached(child)]];
    }),
  );
}

/** A node of 0.31: its animations, and the children of a group as nodes in turn. */
function node(value: unknown): unknown {
  return Object.fromEntries(
    Object.entries(value as Readonly<Record<string, unknown>>).map(([key, child]) => {
      if (key === 'animations') return [key, (child as readonly unknown[]).map(animation)];
      if (key === 'children') return [key, (child as readonly unknown[]).map(node)];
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

export function step031To032(document: CompositionV031): unknown {
  return Object.fromEntries(
    Object.entries(document).map(([key, child]): [string, unknown] => {
      if (key === 'schemaVersion') return [key, '0.32'];
      if (key === 'scenes' || key === 'definitions') {
        return [key, (child as readonly unknown[]).map(holder)];
      }
      return [key, detached(child)];
    }),
  );
}
