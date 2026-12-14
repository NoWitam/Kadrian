/**
 * @kadrion/cli — local rendering and diagnostics.
 *
 * `runCli` implements `kadrion render-frames` (D28.8) and `kadrion export` (D29.10)
 * on top of the Producer's `renderFrames` and `exportMp4`, the jobs of a
 * segmented render `render-range`, `render-audio`, and `join`, and
 * `render-still` (D47), `estimate`, `segment-keys`, the keys of the segments of a
 * grid (D92.1), `check-custom-html`, the check of one Custom HTML element
 * (D93), `migrate` over the saved text (D43), `kadrion
 * fetch-ffmpeg` and `kadrion doctor` for a host's worker (D45), and `kadrion
 * inspect`, the Player's verdict on a video file (D79); `bin.ts` is the
 * executable. Every render command is a job of D48: JSON lines on standard
 * output, cancellation by signal, limits, and a stable table of exit codes.
 */
export {
  AUDIO_MANIFEST_NAME,
  CANCEL_GRACE_MS,
  EXIT_CANCELLED,
  EXIT_LIMIT_EXCEEDED,
  EXIT_NOT_CURRENT,
  EXIT_NOT_REFERENCE,
  EXIT_OK,
  EXIT_PRODUCER_ERROR,
  EXIT_USAGE,
  exportFileNames,
  FFMPEG_VARIABLE,
  FFPROBE_VARIABLE,
  frameFileName,
  JOB_COMMANDS,
  LAYOUT_FACTS_NAME,
  parseAssetMap,
  parseTimes,
  runCli,
  RENDER_MANIFEST_NAME,
  segmentsManifestName,
  stillFileNames,
  USAGE,
} from './cli.js';
export type {
  CheckCustomHtml,
  CliHosts,
  CliIo,
  Doctor,
  Export,
  FetchFfmpeg,
  Inspect,
  InspectLayout,
  JobLine,
  Join,
  LaunchBrowser,
  MeasureFonts,
  Render,
  RenderAudio,
  RenderRange,
  RenderStill,
  SegmentKeysHost,
  StartTimer,
} from './cli.js';
export { INVALID_DOCUMENT, migrateText, NOT_CURRENT } from './migrate.js';
export type { InvalidLine, MigrateLine, MigrateOutcome } from './migrate.js';
export { DOCTOR_CHECKS, DOCTOR_REPORT_VERSION, runDoctor, systemDoctorHost } from './doctor.js';
export type { DoctorCheck, DoctorCheckId, DoctorHost, DoctorReport } from './doctor.js';
export { fetchFfmpeg } from './fetch-ffmpeg.js';
export type { FetchFfmpegOptions } from './fetch-ffmpeg.js';
export {
  archiveMembers,
  chooseDecompressor,
  extractArchive,
  FFMPEG_INSTALL_ERROR_CODES,
  FfmpegInstallError,
  installFfmpeg,
  PYTHON_LZMA,
  PYTHON_LZMA_SCRIPT,
  tarArguments,
  XZ,
} from './ffmpeg-install.js';
export type {
  Decompressor,
  FfmpegInstallErrorCode,
  InstallOptions,
  Installed,
  Probe,
  Spawn,
  SpawnedProcess,
} from './ffmpeg-install.js';
