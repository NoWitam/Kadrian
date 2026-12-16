/**
 * The forward step from schema 0.37 to 0.38 (D35.2, D104.1, D104.2):
 * `schemaVersion` becomes 0.38, and nothing else changes. Every addition of
 * 0.38 is a new member of a union, an asset or a time input, a time field, the
 * values of those types, and the bindings asset-id and cue, which no document
 * of 0.37 holds, so every document of 0.37 is a document of 0.38 as it stands
 * and renders byte for byte: every key and its place, every array and its
 * order, every ID, and every value stay.
 *
 * It is pure, total over valid documents of 0.37, and deterministic; it never
 * writes its input, and its result shares no object with it.
 */
import { detached } from './detached.js';
import type { CompositionV037 } from '../v0-37/composition-schema.js';

export function step037To038(document: CompositionV037): unknown {
  return Object.fromEntries(
    Object.entries(document).map(([key, child]): [string, unknown] =>
      key === 'schemaVersion' ? [key, '0.38'] : [key, detached(child)],
    ),
  );
}
