export type PlayerErrorCode =
  /** The runtime build's bytes do not have the expected content hash (D25.5). */
  | 'runtime-hash-mismatch'
  /** The runtime build is not UTF-8, or would not stay one script element (D25.2, D25.5). */
  | 'runtime-unsafe'
  /** The render page did not answer within the Player's request timeout (D25.4). */
  | 'page-timeout'
  /** The document is not a valid composition (D19). */
  | 'invalid-document'
  /** The resolver has no bytes for an asset of the document (D14). */
  | 'asset-missing'
  /** An asset's bytes do not have its content hash (D14). */
  | 'asset-hash-mismatch'
  /** The resolver returned something that is not bytes with a media type (D25.4). */
  | 'asset-invalid'
  /** The page found no URL for an image or font asset (D22.5); the resolver prevents it. */
  | 'asset-url-missing'
  /** Bytes were passed for an ID that is not an asset of the document (D22.5, D25.4). */
  | 'asset-url-unknown'
  /** Asset bytes or their media type are not usable (D22.5, D25.4). */
  | 'asset-url-invalid'
  /** An image could not be decoded (D25.3). */
  | 'asset-decode-failed'
  /** The page cannot wait for images or fonts (D25.3). */
  | 'readiness-unsupported'
  /** An image of a media type whose size Kadrion does not read: not PNG, JPEG, or WebP (D62.1). */
  | 'image-unsupported'
  /** The bytes of an image are not a whole file of its media type (D62.1). */
  | 'image-invalid'
  /** The bytes of an SVG asset are refused by the sanitiser; the message names the offence (D74.3). */
  | 'svg-refused'
  /** The bytes of a font asset are not a font the browser can load (D27.1). */
  | 'font-load-failed'
  /** The Custom HTML policy is not exactly one of its forms (D36). */
  | 'invalid-options'
  /** A Custom HTML element did not acknowledge the time (D23.4). */
  | 'custom-html-timeout'
  /** A Custom HTML element loaded another document than its shell; the render ends (D23.9). */
  | 'custom-html-navigated'
  /**
   * A Custom HTML element was refused (D95): its html declares a shadow root,
   * its shell could not remove a capability, or it added a nested document.
   */
  | 'custom-html-refused'
  /**
   * A video the Player cannot read or decode in this window: not a file of D79.2 (H.264,
   * 8-bit 4:2:0, progressive, BT.601 or BT.709, in MP4, QuickTime, or Matroska), whose
   * reasons of D79.4 are the details, or no WebCodecs decoder for it (D51.3, D51.4). Until
   * PR-135, also a document with a video in a definition, which this Player does not show
   * yet: the details name each placement by its path (D104.3).
   */
  | 'video-unsupported'
  /**
   * The alpha asset of a video node does not fit the asset of its picture (D99.3): the
   * details are the reasons, in the order of D99.3, and the asset is the alpha asset.
   */
  | 'video-alpha-invalid'
  /** The browser's decoder failed on a frame of a video it accepted (D51.4). */
  | 'video-undecodable'
  /** A video node samples source time at or after the end of its video (D49.6, D51.3). */
  | 'source-range-exceeded'
  /** The page refused the frames of the video nodes it was given (D50.4). */
  | 'video-frames-invalid'
  /** A sound the browser cannot decode at 48 kHz, as the Producer's `audio-invalid` (D53). */
  | 'audio-invalid'
  /** No Web Audio context to decode with, or a sound of more than two channels (D53). */
  | 'audio-unsupported'
  /** The time is not an integer in `[0, durationUs)` (D13, D25.6). */
  | 'time-out-of-range'
  /** A play range that is not inside the document or not on its frame grid (D61.2). */
  | 'invalid-play-range'
  /** A seek was requested before a document was loaded. */
  | 'not-loaded'
  /** A newer seek replaced this one before it was sent (D25.6). */
  | 'superseded'
  /** The Player was destroyed while the request was pending. */
  | 'destroyed'
  /** Anything else the page reported. */
  | 'page-error';

/** The asset of the document a failure is about (D61.4). */
export interface PlayerErrorAsset {
  readonly id: string;
  readonly contentHash: string;
}

/**
 * A typed failure of the Player (D25.7). Check `code` instead of `instanceof`,
 * which fails across realms. `details` lists validation errors as `path: message`.
 * `asset` names the asset of the document that failed, when one did (D61.4).
 */
export class PlayerError extends Error {
  readonly code: PlayerErrorCode;
  readonly details: readonly string[];
  readonly asset: PlayerErrorAsset | null;

  constructor(
    code: PlayerErrorCode,
    message: string,
    details: readonly string[] = [],
    asset: PlayerErrorAsset | null = null,
  ) {
    super(message);
    this.name = 'PlayerError';
    this.code = code;
    this.details = details;
    this.asset =
      asset === null ? null : Object.freeze({ id: asset.id, contentHash: asset.contentHash });
  }
}

/**
 * `error` naming `asset`, unless it names one already: the innermost asset is
 * the one that failed (D61.4).
 */
export function withAsset(error: PlayerError, asset: PlayerErrorAsset): PlayerError {
  if (error.asset !== null) return error;
  return new PlayerError(error.code, error.message, error.details, asset);
}

const PAGE_CODES: readonly PlayerErrorCode[] = [
  'asset-missing',
  'asset-hash-mismatch',
  'asset-invalid',
  'invalid-document',
  'asset-url-missing',
  'asset-url-unknown',
  'asset-url-invalid',
  'asset-decode-failed',
  'readiness-unsupported',
  'image-unsupported',
  'image-invalid',
  'svg-refused',
  'font-load-failed',
  'invalid-options',
  'custom-html-timeout',
  'custom-html-navigated',
  'custom-html-refused',
  'time-out-of-range',
  'not-loaded',
  'video-frames-invalid',
];

/** A code the page reported, as one of the Player's; anything unknown is `page-error`. */
export function playerCode(code: string): PlayerErrorCode {
  return PAGE_CODES.find((known) => known === code) ?? 'page-error';
}
