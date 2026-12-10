/**
 * The forward step from schema 0.36 to 0.37 (D35.2, D102): every word of every
 * captions node gains `pageStart: false` right after its `durationUs`, in every
 * scene and every definition; `schemaVersion` becomes 0.37. A word that starts
 * no page joins its page as the filling of D57.3 and D83.5 places it, so the
 * lines, the pages, and every frame stay what they were. A captions node is
 * never a child of a group (D57.1). Nothing else changes: every other key and
 * its place, every array and its order, every ID, and every value.
 *
 * It is pure, total over valid documents of 0.36, and deterministic; it never
 * writes its input, and its result shares no object with it.
 */
import { detached } from './detached.js';
import type { CompositionV036 } from '../v0-36/composition-schema.js';

type Entries = [string, unknown][];

/** A word of 0.36: no page start after its duration. */
function word(value: unknown): unknown {
  return Object.fromEntries(
    Object.entries(value as Readonly<Record<string, unknown>>).flatMap(([key, child]): Entries =>
      key === 'durationUs'
        ? [
            [key, child],
            ['pageStart', false],
          ]
        : [[key, detached(child)]],
    ),
  );
}

/** A node of 0.36: the words of captions change, every other node is copied. */
function node(value: unknown): unknown {
  const record = value as Readonly<Record<string, unknown>>;
  const captions = record['type'] === 'captions';
  return Object.fromEntries(
    Object.entries(record).map(([key, child]): Entries[number] => {
      if (key === 'words' && captions) return [key, (child as readonly unknown[]).map(word)];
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

export function step036To037(document: CompositionV036): unknown {
  return Object.fromEntries(
    Object.entries(document).map(([key, child]): [string, unknown] => {
      if (key === 'schemaVersion') return [key, '0.37'];
      if (key === 'scenes' || key === 'definitions') {
        return [key, (child as readonly unknown[]).map(holder)];
      }
      return [key, detached(child)];
    }),
  );
}
