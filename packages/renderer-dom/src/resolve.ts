/**
 * The host-provided resolver of D14, and the one place of this package that
 * verifies a hash (D27.3, amending D22.5). It runs in the host, before anything
 * reaches the render page, and the page entry never calls it: both hosts
 * resolve through it, so the Player and the Producer cannot differ in which
 * assets they ask for or which bytes they accept. The host lends the digest
 * (Web Crypto in a browser, `node:crypto` in Node.js).
 */
import { readSvg, type Asset, type ValidatedComposition } from '@kadrion/schema';

import { RenderError } from './errors.js';
import { readImageSize, imageSizeKnown } from './image-size.js';
import { DATA_MEDIA_TYPE, mediaTypeFits, SCRIPT_MEDIA_TYPE, SVG_MEDIA_TYPE } from './media-type.js';

type AssetType = Asset['type'];

/** An asset of the document, as the resolver is asked for it (D14, D25.4). */
export interface AssetRequest {
  readonly id: string;
  readonly type: AssetType;
  readonly contentHash: string;
}

/** The bytes of one asset and their media type, as a resolver returns them. */
export interface ResolvedAsset {
  readonly bytes: Uint8Array;
  readonly mediaType: string;
}

/** Bytes for an asset of the document, or `null` when the host has none. */
export type AssetResolver = (
  asset: AssetRequest,
) => ResolvedAsset | null | Promise<ResolvedAsset | null>;

/** `sha256:` and 64 lowercase hex digits of the bytes, in the format of D14. */
export type Sha256 = (bytes: Uint8Array) => Promise<string>;

/** A verified asset: its bytes are a private copy whose hash is its `contentHash`. */
export interface VerifiedAsset {
  readonly id: string;
  readonly type: AssetType;
  readonly mediaType: string;
  readonly contentHash: string;
  readonly bytes: Uint8Array;
}

/** The asset types whose media type is one exact value (D74.1, D94.3). */
const EXACT_MEDIA_TYPES = {
  svg: SVG_MEDIA_TYPE,
  data: DATA_MEDIA_TYPE,
  script: SCRIPT_MEDIA_TYPE,
} as const;

/**
 * The text of a data or script asset: UTF-8 without a byte-order mark that
 * decodes without a replacement, and for data one JSON value (D94.3); `null`
 * for bytes that are neither.
 */
export function assetText(type: 'data' | 'script', bytes: Uint8Array): string | null {
  if (bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) return null;
  let text: string;
  try {
    text = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes);
  } catch {
    return null;
  }
  if (type === 'data') {
    try {
      JSON.parse(text);
    } catch {
      return null;
    }
  }
  return text;
}

/** A `Uint8Array` of any realm: a resolver may run in another window than the host. */
function isBytes(value: unknown): value is Uint8Array {
  return Object.prototype.toString.call(value) === '[object Uint8Array]';
}

function messageOf(reason: unknown): string {
  return reason instanceof Error ? reason.message : String(reason);
}

/**
 * Resolves every asset of the document through the host's resolver and verifies
 * its hash: for each asset, in the document's order, the resolver is called once
 * with a frozen request. A missing asset, a failing resolver, something that is
 * not bytes with a media type, a hash mismatch, or a PNG, JPEG, or WebP image
 * whose header is not a whole file of its media type (`image-invalid`, D62.1),
 * or an SVG asset the sanitiser refuses (`svg-refused`, D74.3), is a
 * `RenderError` before any later asset is asked for. Only declared assets are asked for.
 */
export async function resolveAssets(
  composition: ValidatedComposition,
  resolveAsset: AssetResolver,
  sha256: Sha256,
): Promise<VerifiedAsset[]> {
  const verified: VerifiedAsset[] = [];
  for (const asset of composition.assets) {
    verified.push(await resolveOneAsset(asset, resolveAsset, sha256));
  }
  return verified;
}

/**
 * Asks the resolver for one asset of the document, once, with a frozen request,
 * and verifies the bytes it returns exactly as `resolveAssets` does. A host that
 * delivers some assets another way — the Producer reads a video from a path
 * (D50.5) — calls it for the others, in the document's order.
 */
export async function resolveOneAsset(
  asset: AssetRequest,
  resolveAsset: AssetResolver,
  sha256: Sha256,
): Promise<VerifiedAsset> {
  const { id, type, contentHash } = asset;
  let given: unknown;
  try {
    given = await resolveAsset(Object.freeze({ id, type, contentHash }));
  } catch (reason) {
    throw new RenderError('asset-missing', `The resolver failed for "${id}": ${messageOf(reason)}`);
  }
  if (given === null || given === undefined) {
    throw new RenderError('asset-missing', `The host has no bytes for "${id}".`);
  }
  const { bytes, mediaType } = given as Partial<ResolvedAsset>;
  if (!isBytes(bytes) || typeof mediaType !== 'string' || !mediaTypeFits(type, mediaType)) {
    throw new RenderError(
      'asset-invalid',
      type === 'svg' || type === 'data' || type === 'script'
        ? `The asset "${id}" needs bytes and the media type ${EXACT_MEDIA_TYPES[type]}.`
        : `The asset "${id}" needs bytes and a media type of the form ${type}/….`,
    );
  }
  // A copy, hashed and returned as it is: what the caller does later changes nothing.
  const copy = Uint8Array.prototype.slice.call(bytes);
  const actual = await sha256(copy);
  if (actual !== contentHash) {
    throw new RenderError(
      'asset-hash-mismatch',
      `The bytes of "${id}" have ${actual}, not ${contentHash}.`,
    );
  }
  // An image whose header Kadrion reads must be a whole file of its media type (D62.1).
  if (type === 'image' && imageSizeKnown(mediaType)) {
    try {
      readImageSize(copy, mediaType);
    } catch (reason) {
      if (!(reason instanceof RenderError)) throw reason;
      throw new RenderError(reason.code, `The image "${id}" cannot be read: ${reason.message}`);
    }
  }
  // An SVG asset is shown only if the sanitiser accepts its bytes as they are (D74.3).
  if (type === 'svg') {
    const reading = readSvg(copy);
    if (!reading.ok) {
      const { code, path, message } = reading.error;
      throw new RenderError(
        'svg-refused',
        `${code} ${path === '' ? '' : `at ${path} `}of the SVG "${id}": ${message}`,
      );
    }
  }
  // A data asset is one JSON value in UTF-8, a script UTF-8 text (D94.3).
  if ((type === 'data' || type === 'script') && assetText(type, copy) === null) {
    throw new RenderError(
      'asset-invalid',
      type === 'data'
        ? `The data asset "${id}" is not one JSON value in UTF-8.`
        : `The script asset "${id}" is not a text in UTF-8.`,
    );
  }
  return { id, type, mediaType, contentHash, bytes: copy };
}
