/**
 * @kadrion/producer — Chromium/FFmpeg render orchestration.
 *
 * `renderFrames` renders frame times of a document to PNG in the pinned
 * Chromium and returns them with the render manifest (D26, D28). The launch,
 * the presentation barrier, and the capture are exported as well, because the
 * Player's browser test measures through exactly the same functions (D28.5).
 * `exportMp4` streams every frame of the grid into the pinned FFmpeg and writes an
 * H.264 MP4 with the audio clip muxed (D29), as segments of the canonical grid
 * joined into one file (D47). `renderSegments`, `renderAudio`, and
 * `joinSegments` are the same export split into jobs a host runs on its own
 * queue; `renderStill` renders one frame as PNG, JPEG, or WebP (D47.7).
 * Every job reports progress, can be cancelled by an `AbortSignal`, and
 * checks the limits a host gives it before rendering (D48). `segmentKeys`
 * computes, without a browser, the key of every segment of a grid: what decides
 * the bytes of its file, so that a host can reuse a segment it stored (D92.1).
 * A render on a grid of spans records the keys in its manifests, and a join
 * given its target document places segments of earlier renders by them
 * (D92.2, D92.3).
 */
export { PRODUCER_AGENT_SCRIPT } from './agent.js';
export { awaitPresented, captureFrame, presentationSessions } from './capture.js';
export type { FrameCapture, PresentationSessions } from './capture.js';
export {
  CHROMIUM_ARGS,
  CHROMIUM_CHANNEL,
  CHROMIUM_REVISION,
  CHROMIUM_VERSION,
  DEVICE_SCALE_FACTOR,
  LOCALE,
  PINNED_IMAGE,
  PINNED_IMAGE_VARIABLE,
  PINNED_PLATFORM,
  PLAYWRIGHT_CORE_VERSION,
  TIMEZONE,
  contextOptions,
  environmentManifest,
  goldenRefusal,
  installedPlaywright,
  isPinned,
  launchChromium,
  networkFacts,
} from './environment.js';
export type {
  EnvironmentFacts,
  EnvironmentManifest,
  LaunchedChromium,
  NetworkFacts,
  LaunchOptions,
} from './environment.js';
export {
  checkCustomHtml,
  CUSTOM_HTML_CHECK_SAMPLES,
  customHtmlAssetIds,
  customHtmlPlacements,
} from './custom-html-check.js';
export type {
  CustomHtmlCheck,
  CustomHtmlCheckProblem,
  CustomHtmlCheckRequest,
  CustomHtmlPlacement,
} from './custom-html-check.js';
export { ProducerError } from './errors.js';
/**
 * The warnings of a document whose animated corners turn concave (D91.1),
 * from `@kadrion/runtime`, which the CLI reaches through this package only.
 */
export { cornersWarnings, type CornersWarning } from '@kadrion/runtime';
export { DEFAULT_ESTIMATE_SAMPLES, estimatePlan } from './estimate.js';
export type { EstimatePlan } from './estimate.js';
export { JOB_LIMITS } from './job.js';
export type { JobLimits, JobOptions, ProgressEvent, ProgressListener } from './job.js';
export {
  AUDIO_FILE_NAME,
  exportMp4,
  joinPlan,
  joinSegments,
  renderAudio,
  renderSegments,
} from './export.js';
export type {
  AudioRequest,
  AudioResult,
  ExportRequest,
  ExportResult,
  ExportStats,
  JoinDocument,
  JoinPart,
  JoinPlan,
  JoinRequest,
  JoinResult,
  JoinSegment,
  JoinTarget,
  RangeRequest,
  SegmentsRequest,
  SegmentsResult,
} from './export.js';
export {
  checkedMinSegmentFrames,
  checkedSegmentFrames,
  DEFAULT_SEGMENT_FRAMES,
  frameRange,
  gridRange,
  gridSegments,
  MAX_SEGMENT_FRAMES,
  PARTIAL_SUFFIX,
  rangeSegmentsOf,
  segmentFileName,
  segmentGrid,
  segmentsOf,
  STILL_FORMATS,
} from './segments.js';
export type {
  FrameRange,
  GridRequest,
  GridSpan,
  Segment,
  SegmentGrid,
  StillFormat,
} from './segments.js';
export type { ProducerAssetResolver, ResolvedPath } from './media-path.js';
export { renderStill } from './still.js';
export type { StillRequest, StillResult } from './still.js';
export {
  FFMPEG_ARCHIVE_SHA256,
  FFMPEG_ASSET,
  FFMPEG_DOWNLOAD_URL,
  FFMPEG_RELEASE,
  FFMPEG_SHA256,
  FFMPEG_URL,
  FFPROBE_SHA256,
  verifyFfmpeg,
} from './ffmpeg.js';
export type { FfmpegIdentity, FfmpegPaths, VideoProbe } from './ffmpeg.js';
export type { ProducerErrorAsset, ProducerErrorCode } from './errors.js';
export { canonicalJson, EXPORT_MANIFEST_VERSION, MANIFEST_VERSION, sha256 } from './manifest.js';
export type {
  AudioManifest,
  ExportManifest,
  FfmpegIdentityBlock,
  ManifestAsset,
  ManifestAudio,
  ManifestAudioPass,
  ManifestCapture,
  ManifestClear,
  ManifestFfmpeg,
  ManifestFfmpegBuild,
  ManifestFrame,
  ManifestGrid,
  ManifestMp4Preset,
  ManifestRange,
  ManifestSegment,
  ManifestSpan,
  ManifestVideo,
  ManifestVideoSource,
  RenderIdentity,
  RenderManifest,
  SegmentsManifest,
  StillManifest,
} from './manifest.js';
export { frameIndexOf, hostDocument, openRenderSession, renderFrames } from './render.js';
export type {
  RenderedFrame,
  RenderRequest,
  RenderResult,
  RenderSession,
  RenderSessionOptions,
  RenderTimeouts,
} from './render.js';
export { loadRuntimeBuild, verifiedScript } from './runtime.js';
export {
  inspectLayout,
  LAYOUT_FACTS_VERSION,
  MAX_LAYOUT_INSTANTS,
  MAX_LAYOUT_NODES,
  MAX_LAYOUT_REGIONS,
} from './layout.js';
export type {
  LayoutInstant,
  LayoutManifest,
  LayoutRegion,
  LayoutRequest,
  LayoutResult,
  RegionStatistics,
} from './layout.js';
/** The facts of a node (D103.1), from `@kadrion/renderer-dom`: a host imports them from the Producer alone. */
export { MAX_ELEMENT_TEXT_RUNS } from '@kadrion/renderer-dom';
export type { ElementTextRuns, LayoutRect, NodeCoverage, NodeLayout } from '@kadrion/renderer-dom';
export { measuredFontMetrics, SEGMENT_KEY_VERSION, segmentKeys } from './segment-keys.js';
export type {
  SegmentKey,
  SegmentKeys,
  SegmentKeysGrid,
  SegmentKeysSettings,
} from './segment-keys.js';
/** The metrics of a font that `segmentKeys` takes (D83.7), from `@kadrion/runtime`. */
export type { FontMetrics } from '@kadrion/runtime';
export type { RuntimeBuild } from './runtime.js';
