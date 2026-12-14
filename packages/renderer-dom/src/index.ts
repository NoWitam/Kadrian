/**
 * @kadrion/renderer-dom — DOM/SVG rendering of evaluated state and the Custom HTML mount.
 *
 * `mountComposition` builds the tree of a validated document once, under the
 * host's Custom HTML policy: with every Custom HTML element in a sandboxed
 * frame when the host trusts it, and as an empty placeholder of the same
 * geometry when it does not (D36); `renderState` writes the state that
 * `@kadrion/runtime` evaluated for one instant into it (D20, D22);
 * `synchronizeCustomHtml` pushes that instant to the Custom HTML elements and
 * waits for their acknowledgements with a timer lent by the host (D23);
 * `awaitMediaReady` waits until the frame's images are decoded and its fonts
 * have settled; `resolveAssets` asks the host for the bytes of every asset and
 * verifies their hashes before anything reaches the page (D27.3);
 * `readImageSize` reads the size of a PNG, JPEG, or WebP image from its header
 * (D62); `videoOrientation`, `orientRgb`, and `orientLuma` turn a decoded video
 * picture and the luma plane of its alpha as their containers ask, the same
 * way in both hosts (D81, D99.4); `videoAlphaReasons` judges whether an alpha
 * asset fits its picture's asset, and `mergeVideoAlpha` writes the two decoded
 * frames as straight RGBA (D99.3, D99.4). `NodeLayout` and the types beside
 * it are the layout facts of a rendered frame that the page entry's
 * `layoutFacts` reads after its capture (D103.1). None of them
 * reads a clock or keeps anything between calls: the host supplies the state,
 * the timer, the digest, and the font constructor, and the DOM is the only
 * memory. The
 * page entry of the runtime build artifact is `page.ts` (D21), and
 * `renderPageDocument` is the render page that both hosts load around it (D25).
 */
export type { AssetUrls } from './assets.js';
export { fontFamily } from './css.js';
export { RenderError } from './errors.js';
export type { RenderErrorCode } from './errors.js';
export { MAX_ELEMENT_TEXT_RUNS } from './layout-facts.js';
export type { ElementTextRuns, LayoutRect, NodeCoverage, NodeLayout } from './layout-facts.js';
export { mountComposition } from './mount.js';
export type { CustomHtmlPolicy, MountOptions } from './policy.js';
export { base64 } from './load.js';
export type { FontHost, LoadableFont, PageAsset } from './load.js';
export { awaitMediaReady } from './ready.js';
export { renderState } from './render.js';
export {
  RENDER_PAGE_FRAME_STYLE,
  RENDER_PAGE_POLICY,
  RENDER_PAGE_SANDBOX,
  RENDER_ROOT_ID,
  renderPageDocument,
} from './render-page.js';
export { IMAGE_SIZE_MEDIA_TYPES, imageSizeKnown, readImageSize } from './image-size.js';
export type { ImageSize } from './image-size.js';
export { MEDIA_TYPE, mediaTypeFits } from './media-type.js';
export { MAX_CUSTOM_HTML_ASSET_BYTES, MAX_CUSTOM_HTML_ELEMENT_BYTES } from './sandbox.js';
export { resolveAssets, resolveOneAsset } from './resolve.js';
export type {
  AssetRequest,
  AssetResolver,
  ResolvedAsset,
  Sha256,
  VerifiedAsset,
} from './resolve.js';
export { synchronizeCustomHtml } from './synchronize.js';
export { applyVideoFrames } from './video.js';
export { holdsIdr } from './video-idr.js';
export { mergeVideoAlpha, VIDEO_ALPHA_REASONS, videoAlphaReasons } from './video-alpha.js';
export type { VideoAlphaFacts, VideoAlphaReason, VideoPairFacts } from './video-alpha.js';
export {
  orientedSize,
  orientLuma,
  orientRgb,
  UPRIGHT,
  videoOrientation,
} from './video-orientation.js';
export type { VideoOrientation, VideoRotation } from './video-orientation.js';
export type { VideoFrame, VideoFrameBitmap } from './video.js';
export type { CustomHtmlHost, MessageListener, MessageTarget } from './synchronize.js';
