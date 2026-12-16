/**
 * The forward step from schema 0.39 to 0.40 (D35.2, D104.4, D104.5):
 * `schemaVersion` becomes 0.40, and nothing else changes. The additions of 0.40
 * are the Custom HTML node among the nodes of a definition and the asset
 * parameter of a Custom HTML element, new members of two unions, which no
 * document of 0.39 holds, so every document of 0.39 is a document of 0.40 as it
 * stands and renders byte for byte: every key and its place, every array and
 * its order, every ID, and every value stay.
 *
 * It is pure, total over valid documents of 0.39, and deterministic; it never
 * writes its input, and its result shares no object with it.
 */
import { detached } from './detached.js';
import type { CompositionV039 } from '../v0-39/composition-schema.js';

export function step039To040(document: CompositionV039): unknown {
  return Object.fromEntries(
    Object.entries(document).map(([key, child]): [string, unknown] =>
      key === 'schemaVersion' ? [key, '0.40'] : [key, detached(child)],
    ),
  );
}
