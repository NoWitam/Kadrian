/**
 * The forward step from schema 0.38 to 0.39 (D35.2, D104.3): `schemaVersion`
 * becomes 0.39, and nothing else changes. The one addition of 0.39 is the video
 * node among the nodes of a definition, a new member of a union, which no
 * document of 0.38 holds, so every document of 0.38 is a document of 0.39 as
 * it stands and renders byte for byte: every key and its place, every array
 * and its order, every ID, and every value stay.
 *
 * It is pure, total over valid documents of 0.38, and deterministic; it never
 * writes its input, and its result shares no object with it.
 */
import { detached } from './detached.js';
import type { CompositionV038 } from '../v0-38/composition-schema.js';

export function step038To039(document: CompositionV038): unknown {
  return Object.fromEntries(
    Object.entries(document).map(([key, child]): [string, unknown] =>
      key === 'schemaVersion' ? [key, '0.39'] : [key, detached(child)],
    ),
  );
}
