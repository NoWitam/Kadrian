/**
 * @kadrion/player — browser host, iframe protocol, playback and seek.
 *
 * `createPlayer` puts the render page of `@kadrion/renderer-dom` into a
 * sandboxed frame, runs the verified runtime build in it, and offers `load`,
 * `seek`, `play`, and `pause` (D25). The Player decides no pixel and loads
 * nothing but the runtime build and the asset bytes the application passes.
 * Video nodes are decoded in the host window by the browser's WebCodecs
 * decoder and reach the page as images (D51); Mediabunny reads their
 * containers, and `inspectVideo` tells a host before any load whether the
 * Player shows a file as it is, and why not (D79). A video node with alpha is
 * the picture with the luma of its alpha asset as its alpha, and
 * `inspectVideoAlpha` tells whether a pair fits (D99). With an audio context from the
 * host, the audio plan is played with Web Audio on the Producer's sample grid,
 * and its clock drives the picture (D53).
 */
export { PlayerError } from './errors.js';
export type { PlayerErrorAsset, PlayerErrorCode } from './errors.js';
export { createPlayer } from './player.js';
export type {
  Player,
  PlayerAsset,
  PlayerAssetRequest,
  PlayerAssetResolver,
  PlayerAudio,
  PlayerAudioFacts,
  PlayerCustomHtmlPolicy,
  PlayerImageFacts,
  PlayerListener,
  PlayerListenerErrorHandler,
  PlayerOptions,
  PlayerPlayRange,
  PlayerRuntime,
  PlayerScheduler,
  PlayerState,
  PlayerStatus,
  PlayerTimers,
  PlayerVideoAsset,
  PlayerVideoFacts,
  PlayerWarning,
  PlayerWarningCode,
  PlayerWarningHandler,
} from './player.js';
export { decodeSound, scheduleSounds } from './audio.js';
export { inspectVideo, inspectVideoAlpha } from './container.js';
export type {
  InspectedAudioTrack,
  InspectedVideoTrack,
  VideoAlphaInspection,
  VideoContainer,
  VideoInspection,
  VideoInspectionCode,
  VideoInspectionReason,
} from './container.js';
export type { VideoAlphaReason } from '@kadrion/renderer-dom';
export type { ScheduledSounds, SoundContext } from './audio.js';
