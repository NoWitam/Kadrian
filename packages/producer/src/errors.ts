export type ProducerErrorCode =
  /** The document is not a valid composition (D19). */
  | 'invalid-document'
  /** A requested time is not a frame time of the composition (D13.2, D28.4). */
  | 'frame-out-of-range'
  /** The resolver has no bytes for an asset, its file cannot be read, or it failed (D14, D27.3, D64.1). */
  | 'asset-missing'
  /** The bytes of an asset do not have its content hash (D14, D27.3). */
  | 'asset-hash-mismatch'
  /** The resolver returned something that is not bytes, or a path of a video or audio asset, with a media type (D27.3, D64.1). */
  | 'asset-invalid'
  /** A file read by path changed after it was verified, or while it was (D64.3). */
  | 'asset-changed'
  /** The runtime build does not have the hash of its manifest (D28.2). */
  | 'runtime-hash-mismatch'
  /** The runtime build is not UTF-8, or would not stay one script element (D25.2). */
  | 'runtime-unsafe'
  /** The pinned Chromium is not installed or does not start (D26.3). */
  | 'chromium-missing'
  /** Playwright or the browser is not the pinned build (D26.3). */
  | 'chromium-mismatch'
  /** The page found no URL for an image or font asset (D22.5). */
  | 'asset-url-missing'
  /** Bytes were passed for an ID that is not an asset of the document (D22.5). */
  | 'asset-url-unknown'
  /** Asset bytes or their media type are not usable (D22.5, D27.1). */
  | 'asset-url-invalid'
  /** The bytes of a font asset are not a font the browser can load (D27.1). */
  | 'font-load-failed'
  /** An image could not be decoded (D25.3). */
  | 'asset-decode-failed'
  /** The page cannot wait for images or fonts (D25.3). */
  | 'readiness-unsupported'
  /** The bytes of a PNG, JPEG, or WebP image are not a whole file of its media type (D62.1). */
  | 'image-invalid'
  /** The bytes of an SVG asset are refused by the sanitiser; the message names the offence (D74.3). */
  | 'svg-refused'
  /** The pinned Chromium decodes an image to another size than its header states (D62.3). */
  | 'image-size-mismatch'
  /** A Custom HTML element did not acknowledge the time (D23.4). */
  | 'custom-html-timeout'
  /** A Custom HTML element loaded another document than its shell; the render ends (D23.9). */
  | 'custom-html-navigated'
  /**
   * A Custom HTML element was refused (D95): its html declares a shadow root,
   * its shell could not remove a capability, or it added a nested document.
   */
  | 'custom-html-refused'
  /** The assets of a Custom HTML element are over the limits of D94.3. */
  | 'custom-html-too-large'
  /** The render page did not answer within the Producer's timeout (D28.6). */
  | 'page-timeout'
  /** A frame of the page did not present within the Producer's timeout (D28.5). */
  | 'presentation-timeout'
  /** The page tried to load something; a render loads nothing (D28.1). */
  | 'network-request'
  /** The FFmpeg or FFprobe executable is not given as an absolute path, or does not exist (D29.1). */
  | 'ffmpeg-missing'
  /** An executable is not the pinned build: checksum, version, configuration, encoders, or platform (D29.1). */
  | 'ffmpeg-mismatch'
  /** FFmpeg failed, stalled, received other bytes than were rendered, or wrote another stream (D29.3). */
  | 'encode-failed'
  /** The audio of the document cannot be muxed as D29.6 requires. */
  | 'audio-invalid'
  /** The preset does not fit the composition: no upscaling, and even integer dimensions only (D29.5). */
  | 'preset-unsupported'
  /** The segment length of the settings is not a whole number of frames in range (D47.1). */
  | 'segment-length-invalid'
  /** A range is empty, outside the composition, or not on the frame or segment grid (D47.2). */
  | 'range-invalid'
  /** The parts given to a join do not make one render: a gap, an overlap, a foreign hash, a changed file (D47.5). */
  | 'join-invalid'
  /** A still frame was asked for in a format other than png, jpeg, or webp (D47.7). */
  | 'still-format-unsupported'
  /**
   * A region of `inspectLayout` is not whole pixels inside the canvas, has no
   * area, or names a time it does not measure; or its `regionsDocument` has
   * another canvas, frame rate, or duration than the document (D103.3).
   */
  | 'layout-request-invalid'
  /** A limit the host gave the job is exceeded: document, duration, frames, assets, or wall time (D48.4). */
  | 'limit-exceeded'
  /**
   * A video asset has no video stream the pinned FFmpeg can decode in
   * presentation order (D50.5), or its display matrix is not a quarter turn,
   * with or without a mirror (D81).
   */
  | 'video-undecodable'
  /** A video node samples source time at or after the end of its video (D49.6, D50.5). */
  | 'source-range-exceeded'
  /** The page refused the frames of the video nodes it was given (D50.4). */
  | 'video-frames-invalid'
  /**
   * The alpha asset of a video node does not fit the picture's asset (D99.3):
   * `details` lists every reason found, and `asset` names the alpha asset.
   */
  | 'video-alpha-invalid'
  /** The job was cancelled by its signal; nothing stays under a final name (D48.2). */
  | 'cancelled'
  /** A measured node's font has no metrics among the fonts given to `segmentKeys` (D83.7, D92.1). */
  | 'font-metrics-missing'
  /** A font of a measured node is a damaged WOFF or WOFF2 file (D84.6, D92.1). */
  | 'font-invalid'
  /** A font of a measured node is a file the runtime cannot measure (D83.1, D92.1). */
  | 'font-unmeasurable'
  /** Anything else the page reported. */
  | 'page-error';

/** The asset of the document a failure is about (D99.3). */
export interface ProducerErrorAsset {
  readonly id: string;
  readonly contentHash: string;
}

/**
 * A typed failure of the Producer (D28.6), raised before the first frame of a
 * render is delivered. Check `code` instead of `instanceof`. `details` and
 * `asset` are those of `video-alpha-invalid`, the reasons of D99.3 and the
 * alpha asset; every other failure has no details and no asset.
 */
export class ProducerError extends Error {
  readonly code: ProducerErrorCode;
  readonly details: readonly string[];
  readonly asset: ProducerErrorAsset | null;

  constructor(
    code: ProducerErrorCode,
    message: string,
    details: readonly string[] = [],
    asset: ProducerErrorAsset | null = null,
  ) {
    super(message);
    this.name = 'ProducerError';
    this.code = code;
    this.details = Object.freeze([...details]);
    this.asset =
      asset === null ? null : Object.freeze({ id: asset.id, contentHash: asset.contentHash });
  }
}

const PAGE_CODES: readonly ProducerErrorCode[] = [
  'invalid-document',
  'asset-missing',
  'asset-hash-mismatch',
  'asset-invalid',
  'asset-url-missing',
  'asset-url-unknown',
  'asset-url-invalid',
  'font-load-failed',
  'asset-decode-failed',
  'readiness-unsupported',
  'image-invalid',
  'svg-refused',
  'custom-html-timeout',
  'custom-html-navigated',
  'custom-html-refused',
  'custom-html-too-large',
  'video-frames-invalid',
];

/** A `RenderError` code or a code the page reported, as the Producer's; anything else is `page-error`. */
export function producerCode(code: unknown): ProducerErrorCode {
  return PAGE_CODES.find((known) => known === code) ?? 'page-error';
}

/** Any failure as a `ProducerError`, keeping the code of one that already is. */
export function asProducerError(reason: unknown): ProducerError {
  if (reason instanceof ProducerError) return reason;
  const code = (reason as { code?: unknown } | null)?.code;
  const message = reason instanceof Error ? reason.message : String(reason);
  return new ProducerError(producerCode(code), message);
}
