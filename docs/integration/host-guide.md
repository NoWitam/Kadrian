# Host guide

This guide is for a host that builds a video editor and its render worker on
Kadrion. For each task of the host, it gives the call to make, the errors to
expect, the limits that apply, and the decision record (ADR) that is the
authority. The tasks come in the order of the host flow test
([`tests/release/host-flow.ts`](../../tests/release/host-flow.ts)), which runs
every one of them on the tarballs of a release before the release is
published.

The guide decides nothing. Where it and an ADR differ, the ADR is right and
the guide has a bug. The [README](../../README.md#using-kadrion) holds longer
examples of each call; this guide gives the shortest form and the contract.

Every rule in [Rules every host follows](../../README.md#rules-every-host-follows)
applies throughout: the document is the only source of rendering truth,
times are integer microseconds ([D04](../adr/D04-integer-microsecond-time.md)),
IDs are stable, assets are supplied by the host and checked by their SHA-256
([D14](../adr/D14-content-addressed-assets.md)), and every edit goes through
the command bus ([D30](../adr/D30-command-bus-and-undo.md)).

## Contents

1. [Install a release](#1-install-a-release)
2. [Load a saved document](#2-load-a-saved-document)
3. [Open the editor: Player and session](#3-open-the-editor-player-and-session)
4. [Read the facts of a media asset](#4-read-the-facts-of-a-media-asset)
5. [Edit from the UI](#5-edit-from-the-ui)
6. [Edit from a model](#6-edit-from-a-model)
7. [Undo, redo, and the history](#7-undo-redo-and-the-history)
8. [Follow playback](#8-follow-playback)
9. [Save the document](#9-save-the-document)
10. [Make a template and instantiate it](#10-make-a-template-and-instantiate-it)
11. [Put the host's media in an element](#11-put-the-hosts-media-in-an-element)
12. [Set up the worker](#12-set-up-the-worker)
13. [Estimate a render](#13-estimate-a-render)
14. [Render in jobs and join](#14-render-in-jobs-and-join)
15. [Export in one pass](#15-export-in-one-pass)
16. [Render a still](#16-render-a-still)
17. [Check the layout of a frame](#17-check-the-layout-of-a-frame)
18. [Run, limit, and cancel jobs](#18-run-limit-and-cancel-jobs)

## 1. Install a release

- **Call:** take the nine tarballs and `kadrion-release.json` of the GitHub
  release `v<version>`. Give every tarball as a dependency and as an override
  (npm) or under `overrides` (pnpm), also the packages you do not import, and
  check that the lockfile records each tarball's `integrity` from
  `kadrion-release.json` ([README, section 10](../../README.md#10-installing-a-release)).
- **What goes where:** the browser needs `schema`, `editor-sdk`, `ai-sdk`,
  `editor-session`, and `player`, with `renderer-dom` and `runtime`, whose
  runtime build the host serves. The worker needs `producer` and `cli`, the
  pinned image, and the pinned FFmpeg (section 12).
- **Limits:** all nine packages come from one release; upgrading replaces all
  nine at once. No `@kadrion` name may resolve from a registry. The packages
  are private and unlicensed; a release grants no licence.
- **Authority:** [D45](../adr/D45-delivering-packages-as-release-tarballs.md)
  (tarballs and manifest), [D37](../adr/D37-publicly-visible-proprietary-repository.md)
  (no licence, no registry), [D60](../adr/D60-api-reports-and-document-object.md)
  (the public surface: a breaking change of an API report needs a new minor
  version).

## 2. Load a saved document

- **Call:** `parseComposition(text)` of `@kadrion/schema/migrate` on the saved
  text, or the job `kadrion migrate <file> --out <file>` (and `--check` to
  find documents that are not current). Both carry a document of any version
  in `SUPPORTED_SCHEMA_VERSIONS` forward to the current one.
- **Result:** `{ ok: true, composition, versions }`; `versions.length > 1`
  means it was migrated, so store it as a new version of the host's project.
  Loading replaces the document: create a new command bus with a fresh
  history for it, and publish it only after the load succeeded.
- **Errors:** `stage: 'text'` with `not-a-string` or `invalid-json`; otherwise
  `version` and every validation error. An unknown version is refused, never
  read as the nearest one. The job writes an `invalid` line and the error
  `invalid-document` (exit 1), or exits 6 (`not-current`) under `--check`.
- **Limits:** only `validateComposition`'s current version is accepted by the
  Player, the Producer, the render jobs, and the bus; none of them migrates.
- **From `v0.12`:** the current schema is `0.31` since `v0.13.0`. A document
  of `0.29`, as `v0.12.0` and `v0.12.1` save it, migrates by two steps:
  `0.29` → `0.30` writes four zero corners after the `flip` of every node but
  a background, and `0.30` → `0.31` writes `number: { "kind": "none" }` after
  the `text` of every text node, never a caption; both in scenes, groups, and
  definitions. The migrated document renders byte for byte as before. Run
  `kadrion migrate --check` over the stored documents to find them, and store
  each migrated one as a new version.
- **From `v0.23.0`:** `v0.23.1` changes no schema, runtime build, or key: a
  saved document, a frame, and every segment stored under a key of `v0.23.0`
  stay as they are. Computing the keys of a film whose elements hold large
  vector maps takes a fraction of the time (D92.7), in `segment-keys`, in
  each render job on spans, and in the join by keys.
- **From `v0.22.0`:** `v0.23.0` keeps schema `0.40`, so a saved document
  loads as it is and every frame renders as before. What changes: the key of
  a segment reads only what its frames draw (D92.6), and its `keyVersion` is
  2, so no segment stored under a key of `v0.22.0` is reused; a change of a
  node now changes only the keys of the segments that draw it (section 14).
- **From `v0.21.0`:** `v0.22.0` moves the schema to `0.40` by three steps,
  `0.37` → `0.38` → `0.39` → `0.40`, each of which writes the new
  `schemaVersion` alone, since no saved document holds what they add; the
  migrated document renders byte for byte as before. Run
  `kadrion migrate --check` over the stored documents to find them, and
  store each migrated one as a new version. What is new: the host's media in
  elements (section 11, D104): the input types `asset` and `time` of an
  element, the field type `time`, the bindings `asset-id` and `cue`, video
  and Custom HTML nodes in a definition, the parameter type `asset`,
  `placedVideos` and `placedCustomHtml`, the bounds `MAX_PLACED_VIDEOS` and
  `MAX_PLACED_CUSTOM_HTML`, and the code `placements-exceeded` of validation
  and of the bus. A host that switches over the types of inputs, bindings,
  parameters, or the nodes of a definition, or over the bus's codes, meets
  new members. An element of a scene keeps its frame, its instance ID, and
  its bytes. The runtime build has a new `contentHash`, which the host reads
  from the `.json` it serves beside the build (section 3).
- **From `v0.20.0`:** `v0.21.0` keeps schema `0.37`, so a saved document
  loads as it is, with no step, and every frame renders as before. What is
  new: the layout facts of rendered frames, `inspectLayout` and the job
  `kadrion layout-facts` (section 17, D103), and a second pair of messages of
  the Custom HTML protocol, `kadrion:layout` and `kadrion:layout-reply`,
  which the element's shell answers itself; an element's own script needs
  no change. The runtime build has a new `contentHash`, which the host reads
  from the `.json` it serves beside the build (section 3).
- **From `v0.19.1`:** `v0.20.0` moves the schema to `0.37`. A saved
  document of `0.36` takes one step, which writes `"pageStart": false` after
  the `durationUs` of every word of every captions node, also in a
  template's definitions; the migrated document renders byte for byte as
  before. Run `kadrion migrate --check` over the stored documents to find
  them, and store each migrated one as a new version. What is new: a word
  whose `pageStart` is true starts a new page and a new line of its captions,
  whatever the filling of lines would do, and `maxLines` counts from it
  (D102, proposed). Set the page starts with the command
  `SetCaptionPageStarts {nodeId, indices}` or the tool
  `set_caption_page_starts`; `SetCaptionWords` and `SetCaptionWord` take
  `pageStart` as part of every word, and a words binding reads an optional
  `pageStart` field of each list item. The runtime build has a new
  `contentHash`, which the host reads from the `.json` it serves beside the
  build (section 3).
- **From `v0.19.0`:** `v0.19.1` keeps schema `0.36`, so a saved document
  loads as it is, with no step. One thing is drawn differently: a film frame
  shows the source frame of a video at its exact time, not at that time
  rounded down to a microsecond
  (D101, proposed), so a
  30 fps source in a 30 fps film shows frames 0, 1, 2, 3 … instead of 0, 0,
  1, 3, 3 …; sources whose frame times are whole microseconds (25 fps in most
  films) are drawn as before. The Producer also hands a video frame to the
  page faster with the same bytes. A host needs no change: no code, command,
  tool, or error is new. The runtime build has a new `contentHash`, which the
  host reads from the `.json` it serves beside the build (section 3).
- **From `v0.18`:** `v0.19.0` keeps schema `0.36`, so a saved document
  loads as it is, with no step. One thing is drawn differently: on a line of
  captions drawn in pieces, a word scaled above 1 (the highlight's `scale`,
  its tracks, or a page animation of unit `word`) moves the other words of
  its line apart, so the spaces beside it keep their width at rest instead
  of being covered
  ([D100](../adr/D100-a-word-that-grows-keeps-the-spaces-beside-it.md)).
  Lines and pages break where they broke, the state of
  `evaluateComposition` is the same, and captions at rest are drawn byte for
  byte as before. A host needs no change: no code, command, tool, or error
  is new; only the descriptions of the highlight in the schema, of
  `SetCaptionHighlight`, and of `set_caption_highlight` say so now, which a
  host that keeps a copy of the catalogue sees. The runtime build has a new
  `contentHash`, which the host reads from the `.json` it serves beside the
  build (section 3); a frame or an MP4 of a spoken word that grows differs
  from the one `v0.18` rendered.
- **From `v0.17`:** the current schema is `0.36` since `v0.18.0`. A document
  of `0.35`, as `v0.17.0` and `v0.17.1` save it, migrates by one step:
  `0.35` → `0.36` writes `alpha: { "kind": "none" }` after the `assetId` of
  every video node, in scenes and among the children of a group (a
  definition holds no video). The migrated document renders byte for byte
  as before, and a document without alpha writes the frames and the MP4 it
  wrote. Validation has no new code: an alpha that names a missing asset is
  `unresolved-asset-reference` and one that names another type
  `asset-type-mismatch`, at `…/alpha/assetId`. The Player, the Producer, and
  the bus each gain the error code `video-alpha-invalid`, the bus one
  command, `SetVideoAlpha`, and the catalogue one tool, `set_video_alpha`
  (sections 4, 5, and 6): a host that switches over codes or command types
  exhaustively gains cases. A host that reads `describe_document` or the
  fields of a video node finds `alpha` on every one.
- **From `v0.16`:** the current schema is `0.35` since `v0.17.0`. A document
  of `0.33`, as `v0.15.0` and `v0.16.0` save it, migrates by two steps:
  `0.33` → `0.34` replaces the `dash` array `a` of every shape's stroke with
  `{ "unit": "permille", "lengths": a }`, and `0.34` → `0.35` writes
  `heads` of `{ "kind": "none" }` at the start and the end of every stroke,
  after its `join`; both in scenes, groups, and definitions. The migrated
  document renders byte for byte as before: a shape is measured by the
  runtime only when it has dashes in pixels or a head (section 5).
  Validation has two new codes, `stroke-dash-zero` (dashes in pixels that are
  all 0) and `head-on-closed-outline`, and the bus four new commands (section
  5): a host that switches over codes or command types exhaustively gains
  cases. A host that reads the state of `evaluateComposition` finds `heads`
  and `headPaint` on a shape with heads and `dashUnit: 'px'` on the stroke of
  a measured shape, and nothing new on any other.
- **From `v0.15`:** `v0.16.0` keeps schema `0.33`; no document migrates.
  The release changes the sandbox of Custom HTML (D95, section 3) and adds
  the error code `custom-html-refused` to the Player, the Producer, and the
  renderer: a host that switches over these codes exhaustively gains a case.
- **From `v0.14`:** the current schema is `0.33` since `v0.15.0`. A document
  of `0.31`, as `v0.13.0` and `v0.14.0` save it, migrates by two steps:
  `0.31` → `0.32` writes `orientToPath: false` after the `property` of every
  position animation and `inTangent` and `outTangent` of `{ "x": 0, "y": 0 }`
  after the `easing` of each of its keyframes, and `0.32` → `0.33` writes
  `assetIds: []` after the `fontAssetIds` of every Custom HTML node; both in
  scenes, groups, and definitions. The migrated document renders byte for
  byte as before.
- **Authority:** [D43](../adr/D43-saved-compositions-and-compatibility.md)
  (saved form, migration, `kadrion migrate` by amendment), [D35](../adr/D35-schema-migration-policy.md)
  (forward migrations), [D48](../adr/D48-render-job-contract.md) (the job's
  lines and exit codes, by amendment),
  [D91](../adr/D91-four-corners-and-a-number-in-text.md) (the steps to
  `0.30` and `0.31`, D91.3),
  [D94](../adr/D94-a-motion-path-a-morph-and-html-assets.md) (the steps to
  `0.32` and `0.33`, D94.5),
  [D96](../adr/D96-dashes-in-pixels-heads-of-a-stroke-and-points.md) (the
  steps to `0.34` and `0.35`, D96.8),
  [D99](../adr/D99-a-video-node-with-alpha-from-a-second-video-asset.md)
  (the step to `0.36`, D99.1).

## 3. Open the editor: Player and session

- **Call:** serve `@kadrion/renderer-dom/runtime-build/kadrion-runtime.js` and
  its `.json`; `createPlayer(container, { runtime: { bytes, contentHash }, onListenerError })`
  on a container that already has its size; then
  `createEditorSession({ document, player, resolveAsset, onListenerError })`.
  The session loads the Player, and `session.destroy()` destroys both.
- **The resolver:** `({ id, type, contentHash }) => ({ bytes, mediaType }) | null`.
  It is asked only for hashes the Player does not hold yet.
- **Errors:** a `PlayerError`, checked by its `code`, never by `instanceof`:
  `runtime-hash-mismatch` (the build is not the one of the manifest),
  `invalid-document`, `asset-missing`, `asset-hash-mismatch`, `asset-invalid`,
  `image-unsupported`, `image-invalid`, `font-load-failed`,
  `video-unsupported`, `video-alpha-invalid` (a pair of picture and alpha
  that does not fit, section 4), `audio-unsupported`, `page-timeout`, `superseded` (a
  newer load replaced this one; expected after quick edits). An error about an
  asset names it in `asset: { id, contentHash }`. A template is shown as its
  instantiation with the defaults; the Player itself refuses a template. A
  font that a framed text, captions broken by width, or a text with a number
  use and that cannot be measured (section 5) fails the load as `page-error`, whose message names the
  font, says it cannot be measured, and gives why: the render page raises
  `font-unmeasurable` or `font-invalid` (a `RenderErrorCode`, D84.6), and the
  Player and the Producer do not have these codes yet, so both report them as
  `page-error` with the page's message (the open question of PR-68). The
  browser refuses most damaged files first, as `font-load-failed`.
- **Limits:** `ackTimeoutMs` (default 2000) and `requestTimeoutMs` (default 10000) of `createPlayer`. Without `customHtml: { mode: 'trusted' }`, no
  Custom HTML runs; trusted is not a security boundary. Sound plays only with
  `audio: { context }`, an `AudioContext` at 48 kHz made on a user gesture;
  it plays a video's fades and the volume curves as the Producer mixes them,
  within the parity of D53.5 (section 5).
  The headers of the page that embeds the Player (CSP, Permissions-Policy) are
  the host's. Since `v0.15.0` a frame of Custom HTML inherits that page's
  policy, so the page admits `img-src data:` and `data:` in `script-src`
  for an element's image, SVG, and script assets (D94.3); a page without
  them shows such an element without its assets.
- **WebRTC in a trusted element (since `v0.16.0`):** the shell of every
  element removes `RTCPeerConnection` and every other WebRTC global,
  `WebTransport`, `WebSocket`, `EventSource`, `Worker`, `SharedWorker`,
  `navigator.mediaDevices`, and `navigator.sendBeacon` before the element's
  html runs, for good, and removes every frame, object, or embed the element
  adds before its document loads; `document.write`, `document.open`,
  `setHTMLUnsafe`, and `Document.parseHTMLUnsafe` are gone too. An element
  that adds a nested document, or html that declares a shadow root
  (`shadowrootmode`), is refused: the load or seek fails with the
  `PlayerError` code `custom-html-refused` (the Producer's code of the same
  name; `RenderError` of `@kadrion/renderer-dom` too). The host page's policy
  needs nothing new; CSP `webrtc` is not used, since the pinned Chromium does
  not know it. This closes the paths D95 measured in Chromium; `trusted`
  stays the host's decision to run the document's code (D36), and nothing
  was measured in Firefox, WebKit, or a WebView, where an element whose
  globals cannot be removed is refused rather than run.
- **Workers for playing video:** while a film plays, the Player decodes each
  video node forward and converts its frames in up to four dedicated module
  workers (`min(4, max(1, cores − 2))`), each started with
  `new Worker(new URL('./worker/kadrion-convert-worker.js', import.meta.url), { type: 'module' })`
  from the Player's `pool.js`. So:
  - serve `dist/worker/kadrion-convert-worker.js` of `@kadrion/player` at that
    path next to the Player's modules; it is one module with no import, since
    a worker does not see the page's import map;
  - the URL is written in its literal form, so a bundler that rewrites
    `new URL('…', import.meta.url)` copies the file by itself (Vite's
    production build does); a development server that pre-bundles
    dependencies moves `pool.js` away from it, so leave `@kadrion/player` out
    of that step (in Vite, `optimizeDeps.exclude`);
  - the page's content security policy allows workers of its own origin
    (`worker-src 'self'`, or a `script-src` that covers them).
- **Without workers:** where the window makes no worker, a worker does not
  start, or one fails, the Player plays by the path of D51 (the same pixels,
  far fewer frames per second) and calls the option `onWarning` once with
  `{ code: 'video-workers-unavailable', message }`; nothing fails. A handler
  that throws is ignored.
- **Authority:** [D44](../adr/D44-host-facade-and-live-preview.md) (the
  session), [D25](../adr/D25-player-host-and-render-page.md) (the Player and
  its render page), [D21](../adr/D21-runtime-build-artifact.md) (the runtime
  build), [D27](../adr/D27-fonts-and-the-load-step.md) (fonts only from font
  assets), [D84](../adr/D84-fonts-in-woff-and-woff2-measured-by-kadrion.md)
  (measured fonts in WOFF and WOFF2, `font-invalid`),
  [D36](../adr/D36-webrtc-in-the-player.md) (Custom HTML policy),
  [D95](../adr/D95-a-permanent-webrtc-block-in-custom-html.md) (the WebRTC
  block and `custom-html-refused`),
  [D51](../adr/D51-video-in-the-player.md) and [D53](../adr/D53-audio-in-the-player.md)
  (video and sound in the Player), [D87](../adr/D87-video-played-at-the-films-frame-rate.md)
  (workers and protocol version 3), [D85](../adr/D85-fades-of-a-video-and-volume-keyframes.md)
  (a curve in the Player, D85.6), [D58](../adr/D58-templates-inputs-bindings-and-instantiation.md)
  (preview of a template).

- **A large canvas, and a transparent document:** the Player draws a frame at
  the composition's own size (D25.2); for a canvas larger than the space you
  give it, scale the element around the Player's container with a CSS
  transform (for example `transform: scale(0.125)` with
  `transform-origin: 0 0` on a wrapper whose own box has the scaled size), and
  give the container the composition's size. At 4224 pixels a side the first
  seek took about 0.4 to 0.7 s and a later one about 50 ms in Kadrion's pinned
  container. The frame states `color-scheme: normal`, so with
  `"clear": "transparent"` whatever the host draws behind the container shows
  through where no node covers the canvas: draw your own checkerboard there
  to show transparency. A white document stays white over it.
- **Authority (large canvas, clear):** [D89](../adr/D89-stills-a-larger-canvas-transparency-and-flip.md)
  (D89.1, D89.2).

## 4. Read the facts of a media asset

- **Call:** `session.readMediaFacts({ id, type, contentHash })` before the
  host places an asset: `{ type: 'image', width, height }`,
  `{ type: 'video', durationUs, audioDurationUs }`, or
  `{ type: 'audio', durationUs }`. The session hands these facts to the bus.
- **Errors:** the asset errors of section 3; an image's size is read from its
  PNG, JPEG, or WebP header, with the EXIF orientation applied as the pinned
  Chromium applies it. The bus refuses a clip or a heard video that reads past
  its source (`source-range-exceeded`) or whose facts it does not have
  (`media-facts-missing`).
- **Before an upload is used:** `inspectVideo(blob)` of `@kadrion/player`, or
  `kadrion inspect --json <file>` on the worker, says whether the Player shows
  a video as it is (`playable`) and if not, why (`reasons[].code`), with its
  facts. H.264 in MP4, fragmented MP4, QuickTime, or Matroska plays; transcode
  anything else before placing it. A file turned by its container a quarter
  turn, mirrored or not, as phones record, plays too: both hosts turn the
  picture the same way, and the facts (`width`, `height`) are the size as
  shown, with `rotation` and `flipped` beside them; `rotation` as a reason
  means a display matrix that is no quarter turn. A host that loads the
  Player's `dist` through an import map maps `mediabunny` to the package's
  `dist/bundles/mediabunny.mjs`. (Proposed in D79 and D81; this guide links
  them once the owner accepts them.)
- **A clip at another speed, frozen, or reversed:** the time map of D82, the
  same functions both hosts and the bus use, so a host computes nothing of its
  own. Each takes a clip's timing explicitly: `startUs`, `durationUs`,
  `sourceStartUs`, `sourceStartRemainder`, `speed` (`{ num, den }`), and
  `reverse`, the fields of a video node or an audio clip since schema `0.24`.
  From `@kadrion/schema` (also the entry `@kadrion/schema/time-map`):
  `sourceTimeOfScene(clip, timeUs)` is the
  source time shown at a scene time; `sceneTimesOfSource(clip, sourceTimeUs)`
  the scene times that show a source time (`{ startUs, durationUs }` or
  `null`), to retime words; `clipSourceRange(clip, sceneDurationUs)` the source
  range the picture samples, to check against the facts; `clipTimeMap(clip)`
  the exact map, which a trim or a split does not change;
  `advanceClipSource(clip, deltaUs)` the source start moved by a trim; and
  `parseSpeed(value)` and `formatSpeed(speed)` the multiplier a person or a
  model reads and writes (`"x0.5"`, `2`, `"x1/3"`; a value with no exact speed
  is refused with `speed-invalid` and the nearest speed named, never rounded).
  From `@kadrion/runtime/stretch`: `stretchSourceRange(map, startSample, sampleCount)`
  the source samples, and their microseconds `[startUs, endUs)`, that the
  sound of a clip reads for the composition samples heard, which is wider than
  the range heard; and `stretchSound` the samples, the pitch kept, the same in
  both hosts.
- **Speeds in the host's controls:** a speed is shown and typed as a
  multiplier. `formatSpeed({ num: 1, den: 2 })` is `"x0.5"`, `{ num: 1, den: 3 }`
  is `"x1/3"`, and a freeze frame is `"x0"`; `parseSpeed` reads `"x0.5"`,
  `"0.5"`, `0.5`, `"×2"`, `"x1/3"`, or `{ num, den }` and gives the exact
  `{ num, den }` in lowest terms, or `speed-invalid` with a message that names
  the nearest speed (`x0.3333` has no exact speed with a denominator up to
  1000; the nearest is `x1/3`). A control offers speeds from `x0.25` to `x4`;
  every multiplier with at most three decimals is exact. The command takes the
  multiplier as it is (section 5), so the host need not convert it.
- **Retiming words:** the words of captions are in scene time, and a speed or
  a reverse moves none of them. To keep speech in step with a clip whose map
  changed, a host takes each word's source times under the old map
  (`sourceTimeOfScene`), finds the scene times that show them under the new
  one with `sceneTimesOfSource(clip, sourceTimeUs)` (an interval, or `null`
  where the clip no longer shows that source), and sets the words with
  `SetCaptionWords` in the same transaction as the speed. Reversed speech has
  no words to show; what to do then is the host's choice.
- **The costs of reverse:** the frames shown do not change, only the work to
  decode them. The Player keeps the decoded frames of each run from an IDR
  picture, up to 256 MiB per Player, so a reversed clip decodes each group of
  pictures once; a group larger than that budget is decoded again in parts.
  The Producer seeks back to the IDR picture before a frame and keeps a window
  of 64 frames: a reversed clip costs one decode of each group of pictures of
  at most 64 frames, and about `G² / 128` decoded frames for a group of `G`
  frames beyond that, so a source meant to be reversed is best encoded with
  groups of at most 64 frames. A mapped sound costs the Player time when a
  play starts and the Producer memory for the source range it reads (a
  reversed clip samples at most 10 minutes of source, about 230 MB of stereo
  samples). Real-time reverse playback in the preview is not promised: the
  Player waits (`waiting`) for frames that are not ready, and the estimate of
  section 13 does not see these costs.
- **A video with alpha, a cut-out (since `v0.18.0`):** a video node's
  `alpha` is `{ "kind": "none" }` or `{ "kind": "video", "assetId" }`, a
  second asset of type `video` whose luma is the alpha of the picture, frame
  for frame: the decoded luma byte as it is, 0 transparent and 255 opaque,
  with no conversion and no rounding. The node is then an ordinary element
  with a transparent background: it lies over an image, another video, or a
  colour, and `fit`, `focus`, `crop`, `cornerRadius`, position, scale,
  rotation, flip, opacity, effects (a drop shadow and a glow follow the
  outline), `mask`, `matte`, a blend mode, transitions, speed, reverse, and
  a freeze frame work as on any video node. Its sound comes from the
  picture's asset alone; the alpha asset needs none and is never heard. The
  same asset may be picture and alpha. Making the matte, finding the object
  in a clip, is the host's.
- **How to encode an alpha asset:** it is a video like any other the Player
  shows (H.264, 8-bit 4:2:0, progressive, in MP4, fragmented MP4, QuickTime,
  or Matroska), made from a grey matte with **full-range luma and the
  full-range flag**: with the pinned FFmpeg, a grey source (`format=gray`),
  `-c:v libx264 -pix_fmt yuv420p -color_range pc`. Without `-color_range pc`
  FFmpeg squeezes grey into 16 to 235, the luma never reaches 0 or 255, and
  the pair is refused with `range`. The recipe of the reference fixture is
  `alphaFixtureArguments` in
  [`packages/test-fixtures/src/assets/video.ts`](../../packages/test-fixtures/src/assets/video.ts)
  (`-crf 20`, a key picture every second). Encode it from the same frames
  as the picture: the same number of frames, at the same frame rate, at the
  size the picture is shown, **into the same container as the picture, or
  one that counts time in the same time base**.
- **The rules of a pair, and why one is refused:** before the first frame
  both hosts check the pair by one shared function, and refuse it with
  `video-alpha-invalid`, whose `details` are every reason found, in this
  order, and whose `asset` is the alpha asset (`{ id, contentHash }`):

  | Reason          | What must hold                                                |
  | --------------- | ------------------------------------------------------------- |
  | `frames`        | the same number of frames                                     |
  | `time-base`     | the same time base                                            |
  | `timestamps`    | every presentation timestamp equal, in order                  |
  | `last-duration` | the same duration of the last frame                           |
  | `size`          | the same shown size, each after the turn of its own container |
  | `range`         | the alpha asset states full range                             |

  The reasons do not imply each other. `time-base` is a refusal of its own,
  kept by the owner's decision: two files whose frames are all presented at
  the same times but whose containers count time differently are refused
  with `time-base` alone. A picture in MP4 (a time base of 1/12800 at 25
  fps) with its alpha in Matroska (1/1000) is such a pair. So put the alpha
  in the container of the picture, or give it the picture's time base when
  it is muxed (for MP4, FFmpeg's `-video_track_timescale`). The files may
  differ in everything else: bit rate, the places of key pictures, B-frames,
  and the display matrix, each being turned by its own. A smaller alpha is
  not scaled up (`size`): scale the matte once when it is encoded.

- **Check a pair before a document names it:** `inspectVideoAlpha(colour, alpha)`
  of `@kadrion/player`, each a `Blob` or a `Uint8Array`, resolves to
  `{ fits, colour, alpha, reasons }`: the two verdicts of `inspectVideo`
  and the reasons of the table. When either file is one the Player does not
  show, the pair does not fit and `reasons` is empty: the file's own verdict
  says why. On a worker there
  is no such command: `kadrion inspect` reads one file, and a backend
  without a browser learns of a wrong pair from the Producer's refusal,
  which comes before a page opens (D99.12).
- **How exact the alpha is:** H.264 is lossy and the engine applies no dead
  zone, so the quality of the encode is the host's. For the reference
  fixture as decoded, against its matte before the encode: a frame that is
  0 or 255 everywhere comes back exact; flat areas beside other content are
  at most 1 level off; within 4 pixels of a moving soft edge a 0 reads up to
  13 and a 255 down to 241 at `-crf 20` (8 and 248 at `-crf 12`, 6 and 249
  at `-crf 4`). A host that needs a clean 0 around a moving edge encodes at
  a lower `-crf` or widens the black of its matte.
- **The old background at a soft edge:** the merge is straight alpha: the
  picture's colour is not changed where the alpha is low. Where the picture
  is the original clip, a soft edge keeps some of the colour of the
  background the object was cut from. Over the same clip it cannot be seen;
  over another background it can. Kadrion removes no such colour; a host
  that minds supplies a picture asset whose edge colours it has cleaned.
- **A playing frame of a scaled cut-out:** while a film plays, a node with
  alpha at its own size, at half, and at twice its size shows the bytes of
  the sought frame. A clip scaled by a ratio that is not an integer differs
  while it plays by the browser's filter, as an opaque clip does (D87.6):
  for the fixture with `cover` in a box of 160 by 160, scaled by 8/9, 4 840
  to 6 106 pixels differ by up to 57 levels. The sought frame and the
  export are the reference, and a paused preview shows them.
- **The costs of alpha:** one more decode of each node with alpha in both
  hosts: in the Player a second `VideoDecoder` and its queue of frames while
  the node plays, one more luma plane in each job of a worker, and the
  planes of the alpha asset in the cache of 256 MiB; in the Producer a
  second process of the pinned FFmpeg, with its own window when the node is
  shown backwards. A reversed node with alpha plays by the path of a sought
  frame, as every reversed clip does.
- **The output stays opaque:** an exported MP4 has no alpha (D07): it is the
  page drawn over white. The frames of `renderFrames` and a PNG or WebP
  still of a document whose `clear` is `"transparent"` keep the alpha of a
  video where nothing lies under it (section 16).
- **Authority:** [D49](../adr/D49-the-timeline-model.md) (facts outside the
  document), [D51](../adr/D51-video-in-the-player.md),
  [D53](../adr/D53-audio-in-the-player.md), [D62](../adr/D62-image-facts.md),
  [D82](../adr/D82-clip-speed-freeze-frames-and-reverse-playback.md) (the time
  map, the stretch of sound, the multiplier, and the decode backwards; D82.4,
  D82.5, D82.7, D82.11),
  [D99](../adr/D99-a-video-node-with-alpha-from-a-second-video-asset.md)
  (the alpha of a video node, the pair and its reasons, the merge, and the
  measurements; D99.2 to D99.7 and its implementation notes).

## 5. Edit from the UI

- **Call:** `session.bus.dispatch(command)` or
  `session.bus.dispatchTransaction([command, …])` (all or none, one undo
  step). `COMMAND_TYPES` lists every command; the README lists them by group.
  Each edit reaches the preview at the time it shows; `await session.settled()`
  waits until the Player shows the latest document.
- **Result:** `{ document, inverse, createdIds }`; one `document` event per
  committed operation. `clipTransitionAtCut(document, args)` returns the
  commands that put a clip transition on a cut, for one
  `dispatchTransaction`.
- **Errors:** an `EditorError` by `code`, and nothing changes: for example
  `invalid-argument`, `unknown-node`, `id-in-use`, `unknown-asset`,
  `asset-type-mismatch`, `asset-in-use`, `keyframe-exists`,
  `too-few-keyframes`, `transition-in-use`, `split-not-exact`,
  `input-in-use`, `binding-in-use`, `not-a-cut`, `no-room-at-cut`, and
  `busy` when a listener dispatches during a change. A listener's own error
  goes to `onListenerError`.
- **Speed, freeze, and reverse:** `SetClipSpeed` (`clipId`, `speed` as a
  multiplier, a number, or `{ num, den }`, optional `durationUs`; by default
  the duration that covers the same source span), `SetClipReverse`, and
  `freezeFrame(document, { clipId, atUs, holdUs, mode, newClipIds })`, which
  returns the commands of one `dispatchTransaction` that hold a frame over the
  clip (`overwrite`) or between its halves (`insert`); a ripple of the rest of
  the timeline stays the host's. Trims, splits, joins, and the cut helper keep
  every frame of a mapped clip. Refusals: `speed-invalid`, `unknown-clip`, `id-in-use`,
  `unsupported-node`, `time-outside-clip`, `source-range-exceeded`,
  `media-facts-missing`.
- **A motion path:** a `position` keyframe has `inTangent` and
  `outTangent`, integer pixels relative to its value; a segment whose two
  tangents are zero stays straight, any other is a cubic Bézier travelled at
  even speed along its length, and `orientToPath: true` on the animation adds
  the direction of the path to the node's rotation. `SetKeyframeTangents`
  (`animationId`, `timeUs`, `inTangent`, `outTangent`, each rounded like a
  position) and `SetPositionOrient` (`animationId`, `orientToPath`) edit
  them. Draw the handles of a path with `motionPathSegments(animation)` of
  `@kadrion/runtime`: each segment's `startUs`, `endUs`, its four points
  `p0` to `p3` in the node's position space, and `straight`. Refusals:
  `unknown-animation`, `animation-property-mismatch` for a row other than
  `position`, `unknown-keyframe`, `invalid-result` for a tangent outside
  ±1 000 000.
- **A morph:** `matchShapeGeometries(geometries, box)` of
  `@kadrion/editor-sdk` brings two or more geometries of any kinds (rect,
  ellipse, polygon, path) to paths of one structure that draw what each drew
  in the box; `shapeMorph(document, { nodeId, animationId, keyframes })`,
  with at least two `{ timeUs, geometry, easing }`, returns the commands of
  one `dispatchTransaction`: `SetShapeGeometry` with the shape's own geometry
  matched, then `AddAnimation` of the row `geometry`. A rect or an ellipse is
  matched at the shape's `width` and `height` and keeps that size while a
  size animation changes the box. Refusals: `invalid-argument` (fewer than
  two keyframes, a geometry it cannot read, more than 1000 commands matched),
  `unknown-node`, `unsupported-node`, `duplicate-animation-target` for a
  shape that already has a geometry animation, `id-in-use`.
- **Dashes in pixels:** a stroke's `dash` is `{ "unit": "permille", lengths }`,
  integers in per mille of the whole outline that grow with it as before, or
  `{ "unit": "px", lengths }`, an even list of 2 to 16 lengths in composition
  pixels (0 to 10 000, not all 0) that keep their length while a trim or a
  morph changes the outline; a dash of 0 under a round cap draws a dot.
  `SetShapeStroke` writes either. Refusals: `invalid-result` with
  `stroke-dash-zero` for lengths in pixels that are all 0.
- **Heads:** `stroke.heads` has a `start` and an `end`, each
  `{ "kind": "none" }` or `{ kind, size }`: an `arrow` (two lines stroked as
  the stroke), a `triangle` (filled, the stroke ending `size` before its
  tip), a `circle` (filled, `size` its diameter), or a `bar` (filled, across
  the outline, as thick as the stroke); `size` is `{ "unit": "px", value }`
  from 1 to 1000 or `{ "unit": "stroke", percent }` from 100 to 2000 of the
  width at the instant, so it follows a `stroke/width` animation. A head
  sits at the visible end of the trim and points along the outline; only an
  open outline carries one (a path without `close`), any other is
  `invalid-result` with `head-on-closed-outline`. A stroke of width 0, or a
  trim that leaves nothing, draws no head, and a matte draws its shape
  without heads. A head's tip lies within 0.28 pixels of where Chromium ends
  the stroke at 1080p; in a path of several subpaths a stroke shortened for
  its heads restarts its dashes at each subpath in Chromium (D96.9).
- **The points of a shape:** `MoveShapePoint` (`nodeId`, `index`, `part`
  `point`, `control1`, or `control2`, `x`, `y`), `InsertShapePoint`
  (`nodeId`, `segment`, `at` per mille of its parameter from 1 to 999),
  `DeleteShapePoint` (`nodeId`, `index`), and `SetShapeSegmentCurve`
  (`nodeId`, `segment`, `curve` `{ x1, y1, x2, y2 }` or `null` for a line)
  edit one point or segment of a polygon or a path, so a host's handles need
  no geometry of their own. A point of a polygon is an index of its points;
  a point of a path is the index of the command that ends at it, and a
  segment the index of the command that draws it. Moving an end point takes
  the control points of the cubics on either side along; an insertion keeps
  what is drawn (an arc becomes its cubics); a polygon given a curve becomes
  its path. Each is undone by `SetShapeGeometry` with the geometry it had.
  Refusals: `unsupported-node` for a rect, an ellipse, or a node that is not
  a shape, `index-out-of-range` for a point or segment that is not there, a
  close as a point, a move as a segment, or the leading move,
  `invalid-argument` for a control point the point has not, and
  `invalid-result` for a polygon of fewer than 3 points or an animated
  geometry whose structure would change.
- **The costs of dashes and heads:** a shape without dashes in pixels or
  heads costs nothing new and keeps its markup; one with them is measured in
  64 chords per curve at each frame. The runtime build is 580 774 bytes,
  21 057 more than in `v0.16.0`, and the Player's dist tree has 90 files.
- **Assets and a list in Custom HTML:** a Custom HTML element lists image,
  SVG, `data`, and `script` assets in `assetIds`, each once, beside its
  fonts; `SetCustomHtml` takes `assetIds` (required) and list parameters.
  The resolver gives a data asset as `application/json` (one JSON value in
  UTF-8, no byte order mark) and a script asset as `text/javascript` (a
  classic script in UTF-8), each verified by its SHA-256 as every asset. In
  the frame an image or SVG asset is `kadrion.assets.<id>`, a `data:` URL; a
  data asset is `kadrion.data.<id>`, parsed and frozen; the scripts run in
  the order of `assetIds` after the managed clock and before the html; a
  list parameter `{ key, type: "list", value }` (at most 10 000 items of
  text, number, boolean, and colour fields, each item with the fields of the
  first) is a frozen array of frozen objects by key, and a template's `list`
  input fills it through a binding `parameter`. Limits: one asset at most
  512 KiB and all the assets of an element at most 1 MiB, fonts counting
  toward neither (`MAX_CUSTOM_HTML_ASSET_BYTES`,
  `MAX_CUSTOM_HTML_ELEMENT_BYTES` of `@kadrion/renderer-dom`); more is
  `custom-html-too-large` before the frame is built, which the Producer
  reports with that code and the Player as `page-error` with the page's
  message (it has no such code yet). A data or script asset serves Custom
  HTML only (`asset-type-mismatch` elsewhere).
- **Text frames and alignment:** `SetNodeSize` on a text sets its frame, a
  box of fixed width and height its lines wrap to, and `null` for both sides
  removes it; a corner of the frame is `SetNodeSize` with `SetNodePosition` in
  one transaction, and `SetTextFontSize` changes the letters alone, which wrap
  again. `SetTextStyle` sets `align` and `verticalAlign` with the rest of the
  style, `SetCaptionStyle` sets `lineBreak` (`characters`, or `width`, which
  also fits each line to the box), and `SetCaptionHighlight` the spoken word's
  `stroke` and `shadow`. A spoken word that grows (a `scale` above 1) never
  changes its lines or pages; since `v0.19.0` it moves the other words of its
  line apart by a transform, about the point its `align` holds still, so no
  space is covered (D100).
- **An overlay of the frame:** the lines are measured from the font's own
  bytes, never by the browser. With `fontMetrics(bytes)` of `@kadrion/runtime`,
  read once per font, `frameLayout(node, metrics)` returns each line (its text,
  or for captions its words and page; its width; its `x` and `y` in the frame;
  whether it fits), the height of the block, `fits`, and `missing`, the code
  points the font has no glyph for. A host draws its overlay and its mark
  "does not fit" from it, and calls `evaluateComposition(composition, timeUs,
fonts)` with the metrics of `measuredFontIds(composition)` when it evaluates
  a document with a measured node itself (`font-metrics-missing` without
  them). Overflow is a look, not an error: nothing is clipped, the frame never
  grows, and the bus refuses nothing for it.
- **Fonts of measured nodes:** an sfnt file, TrueType or CFF (`font/ttf` or
  `font/otf`), or the same in WOFF or WOFF2 (`font/woff`, `font/woff2`), which
  the host stores as they are; `fontMetrics` reads the three containers into
  the same metrics, with Kadrion's own inflate and Brotli and no platform API.
  Font collections (an sfnt or WOFF2 `ttcf`) are refused as
  `font-unmeasurable`, as is a font whose five measured tables (`head`,
  `hhea`, `maxp`, `hmtx`, `cmap`) would decompress past 64 MiB, refused on the
  declared lengths before anything is allocated. A WOFF or WOFF2 file whose
  container or compressed stream is damaged throws `FontMetricsError` with
  the code `font-invalid`, and its message names the table and the offence; a
  host that calls `fontMetrics` itself meets it first. A font only unmeasured
  texts use is never read. Measured lines are drawn without kerning or ligatures, so a
  text looks a little different in a frame than outside one, and a script that
  needs shaping (Arabic, the Indic scripts) or runs right to left may be drawn
  wider or narrower than measured. A character the font lacks is measured as
  its `.notdef` and drawn by the browser in another font.
- **The costs of a frame:** loading a document reads the tables of each font a
  measured node uses (not its outlines), and every mount lays the lines out
  once; an unmeasured text costs nothing new. A WOFF or WOFF2 font is decoded
  synchronously on every call of `fontMetrics`, in each load and in each call
  of the host, since the runtime caches nothing: a WOFF font inflates only
  its five small tables, while a WOFF2 font decodes its one Brotli stream up
  to the last of them, usually past its outlines, so roughly its whole
  decoded size (milliseconds for a Latin font, up to a few hundred for a CJK
  font in a browser). The runtime build carries the decoders and the Brotli
  dictionary: it is 500 073 bytes, 132 652 more than in `v0.7.0`, about 78 KB
  of it the base64 of the dictionary, and the Player's dist tree has 77 files.
- **Sound: a video's fades:** since schema `0.26` a video node has `fadeInUs`
  and `fadeOutUs` after its `volume`, as an audio clip has: the gain rises
  linearly from 0 to 1 over the first `fadeInUs` of the node's lifetime and
  falls to 0 over the last `fadeOutUs`, also where its scene or group cuts
  it; only the sound fades, and a host animates `opacity` for the picture.
  `SetClipFades` takes the `clipId` of an audio clip or of a video node (any
  other node is `unsupported-node`); the two fades together fit in the
  duration (`invalid-result` with `clip-fades-exceed-duration`). A video cut
  at its start by its group is heard from the group's start with no fade-in.
  Trims and speeds keep the fades at their edges and are refused when the
  clip would be shorter than both; a split gives the first half
  `fadeOutUs: 0` and the second `fadeInUs: 0`, and inside a fade of a heard
  video it is `split-not-exact`.
- **Sound: volume curves:** `volume` is an animated property of a video node
  and of an audio clip (its `animations`, whose only row is `volume`). A
  keyframe's value is a factor from 0 to 1 that multiplies the stored
  `volume` and the fades, so a curve never amplifies and `SetClipVolume` and
  `SetVideoVolume` still set the level of the whole clip. Between two
  keyframes above 0, `linear` is linear in decibels,
  `g = g0 · (g1 / g0)^p`; where either is 0 it is linear in amplitude, as a
  fade is; `hold` keeps `g0` until the next keyframe; no other easing is
  accepted (`invalid-result`). Times are in the time of the holder, like every
  animation: scene time for a video and a scene's clip, composition time for
  a clip of the composition, definition time for a clip of a definition. A
  host that keeps a curve relative to its clip converts it when it writes the
  document. `MoveClip` carries the keyframes; a trim, a speed, and a reverse
  move none; a split copies the curve to the second half as
  `<newClipId>-a-volume`. The curve is written with `AddAnimation` (the
  clip's ID under `nodeId`), `AddKeyframe`, `SetKeyframeValue`,
  `MoveKeyframe`, `RemoveKeyframe`, and `SetKeyframeEasing`, and a model
  reaches the same commands through `add_animation`, `set_keyframe_value`,
  `move_keyframe`, `remove_keyframe`, and `set_keyframe_easing` (no tool is
  added). Both hosts place each keyframe on the 48 kHz grid and hear the same
  gain at every sample: the Producer multiplies the sound by the envelope of
  `volumeEnvelope` (`@kadrion/runtime/volume`), and the Player follows the
  same keyframes with Web Audio's exponential and linear ramps.
- **Sound: ducking is the host's:** Kadrion has no ducking and no compressor.
  A host that lowers music under speech computes the intervals and its
  envelope itself and writes them as `volume` keyframes of the clips and
  videos concerned. Where the user already drew a curve, the host writes one
  curve: both are linear in decibels per segment, so their product is linear
  in decibels between the union of their keyframe times, and the host writes,
  at each time of the union, the product of the two values, eased `linear`.
  Attack and release are the segments between the keyframe at full level and
  the one at the ducked level. Three cases are not exact: a segment that
  reaches 0 is linear in amplitude in both curves and their product is not,
  so a host keeps the ducked level above 0 and only the user's own zeros meet
  that case; a segment where one curve holds while the other moves has no
  product at one time of the union, since its end is a jump, so a host adds
  a keyframe one sample (about 21 µs) before the jump with the product there;
  and a time off the grid is placed on the nearest sample, so a host writes
  the union on multiples of 125 µs (6 samples) where it can. In this
  example, a user's curve lowers a music clip of the composition from 1 at
  0 s to 0.25 at 12 s; the host ducks it to 0.2 under speech from 4 s to
  8 s, with an attack of 0.5 s and a release of 1 s; the product is printed
  to six decimals (the host writes the values it computes, not rounded), and
  `tests/repo/ducking-example.test.ts` checks it sample by sample:

<!-- ducking-example:start -->

```json
{
  "user": [
    { "timeUs": 0, "value": 1, "easing": { "kind": "linear" } },
    { "timeUs": 12000000, "value": 0.25, "easing": { "kind": "linear" } }
  ],
  "ducking": [
    { "timeUs": 3500000, "value": 1, "easing": { "kind": "linear" } },
    { "timeUs": 4000000, "value": 0.2, "easing": { "kind": "linear" } },
    { "timeUs": 8000000, "value": 0.2, "easing": { "kind": "linear" } },
    { "timeUs": 9000000, "value": 1, "easing": { "kind": "linear" } }
  ],
  "product": [
    { "timeUs": 0, "value": 1, "easing": { "kind": "linear" } },
    { "timeUs": 3500000, "value": 0.66742, "easing": { "kind": "linear" } },
    { "timeUs": 4000000, "value": 0.125992, "easing": { "kind": "linear" } },
    { "timeUs": 8000000, "value": 0.07937, "easing": { "kind": "linear" } },
    { "timeUs": 9000000, "value": 0.353553, "easing": { "kind": "linear" } },
    { "timeUs": 12000000, "value": 0.25, "easing": { "kind": "linear" } }
  ]
}
```

<!-- ducking-example:end -->

- **The costs of sound:** a sound without a curve costs nothing new and is
  mixed byte for byte as before. A curved sound costs the Producer one
  envelope gain per sample, streamed to FFmpeg on an extra pipe (384 KB per
  second, never held whole in memory or on disk), and the Player one
  automation event per keyframe, plus one starting value after a seek. The
  render manifest names each curved sound's placed keyframes (`volumeKeys`)
  and the SHA-256 of its envelope (`envelopeSha256`), fields added without a
  new manifest version. The runtime build is 502 709 bytes, 2 636 more than
  in `v0.8.0`, and the Player's dist tree has 79 files.
- **Flip and clear (D89):** `SetNodeFlip { nodeId, flip: { x, y } }`
  (tool `set_node_flip`) mirrors a node about the centre of its own box,
  before its scale and rotation; it is not animated, and a background is
  `unsupported-node`. To mirror across the parent's axis through the node's
  centre instead, dispatch in one transaction `SetNodeFlip`,
  `SetNodeRotation` to `−r`, and `SetNodePosition` to
  `p + (R(r) − R(−r)) · S · (c − o)`, where `p` is the position, `r` the
  rotation, `R` the rotation matrix, `S` the scale, `c` the centre of the box
  and `o` the origin, in pixels, rounded as a position; the shift is 0 when
  `r` is a multiple of 180° or the origin is `500, 500`. The bus adds no such
  edit. `SetCompositionClear { clear }` (tool `set_composition_clear`) sets
  `'white'` or `'transparent'`, what the page shows where no node covers the
  canvas (section 16). The same value is no edit for either command.
- **Four corners (D91.1):** `SetNodeCorners { nodeId, corners }` (tool
  `set_node_corners`) pins the box of a node onto a quadrilateral, as for a
  picture placed on a screen in a film or a card tilted in perspective.
  `corners` is `{ topLeft, topRight, bottomRight, bottomLeft }`, each an
  offset `{ x, y }` in composition pixels, fractions allowed and never
  rounded; each corner of the box is first moved by the node's own transform
  (position, scale, rotation about the origin, flip) into its parent's space,
  and then by its offset. Four zero offsets, or `null`, are no quadrilateral,
  and such a node writes the transform it wrote before. The box is an image's,
  a video's, or a shape's size at the instant, the `width` and `height` of
  captions, an instance, and Custom HTML, the canvas of its composition or
  definition for a group, and for a text its fixed frame or, with a number,
  the box of its widest value: give a text without either a frame first
  (`SetNodeSize`, above). Everything the node draws follows: its content,
  crop, corner radius, effects, and mask; the offset or zoom of a clip
  transition still applies in the parent's space. The moved corners must form
  a convex quadrilateral with a non-zero area in the order top-left,
  top-right, bottom-right, bottom-left. Refusals: `unsupported-node` for a
  background; `invalid-result` with `invalid-corners` for a quadrilateral
  that is concave, crossed, or degenerate (three corners on one line, two at
  one point), for a text with neither a frame nor a number, and for a node
  that is the matte of a sibling, since the pinned Chromium draws a matte
  without its perspective. The same corners are no edit; the inverse sets the
  old ones. To draw handles at the corners, or to check a drag before it is
  dispatched, `movedCorners(box, transform, corners)` and
  `isConvexQuadrilateral(points)` of `@kadrion/schema` are the ones the
  validation uses.
- **Animated corners:** `corners` is an animated property of every node that
  has corners. A keyframe's value is four offsets, added corner by corner to
  the stored ones (mode `offset`; four zero offsets are neutral), with the
  curves of D67, written by `AddAnimation`, `AddKeyframe`, and
  `SetKeyframeValue`. The validation checks the stored corners only. An
  instant whose quadrilateral is not convex or has no area draws nothing of
  the node in that frame, in both hosts. `kadrion inspect <file>` of a
  composition lists one `corners-not-convex` warning per such node with the
  first instant on the frame grid (composition time; definition time for a
  node of a definition), and `--json` prints `{ kind: 'composition', warnings }`;
  in the library `cornersWarnings(composition)` of `@kadrion/runtime` (or
  `@kadrion/producer`) gives the same list. Show it before a render: a node
  that disappears for some frames is rarely meant. The corners of a text with
  a number and without a frame are not checked in the document, nor listed
  by `inspect`, since its box needs the font's metrics.
- **Corners from tracking:** Kadrion tracks nothing. A host that tracks a
  surface in a film writes what it found as a `corners` animation, one
  keyframe per frame at that frame's time in the holder's time (scene time
  for a node of a scene). Each value is the tracked point minus the corner
  moved by the node's transform at that instant and minus the stored offset:
  `offset(t) = p(t) − movedCorners(box, transform(t), zero) − stored`, where
  `zero` is four zero offsets. A node without its own animated transform
  needs `movedCorners` once. Ease the keyframes `linear` to move between the
  tracked points, or `hold` to keep each frame's quadrilateral until the
  next. Dispatch the whole animation with `AddAnimation`, one undo step, and
  check it with `cornersWarnings`, since a tracked surface seen edge on turns
  concave.
- **A number in a text (D91.2):** `SetTextNumber { nodeId, number, text }`
  (tool `set_text_number`) makes a text show
  `prefix + format(value) + suffix` in place of its text, as for a counter, a
  price, or a statistic. `number` is `{ value, decimals, decimalSeparator,
groupSeparator, prefix, suffix }`: `value` a finite number from
  −(2⁵³ − 1) to 2⁵³ − 1; `decimals` an integer from 0 to 6;
  `decimalSeparator` `.` or `,`; `groupSeparator` `''` for none, a space,
  U+00A0, U+202F, `.`, `,`, or `'`, never the decimal separator. The format
  rounds the value half away from zero to `decimals` on the digits of its
  shortest decimal form (so `1.005` with two decimals is `1.01`), writes the
  integer part in groups of three joined by the group separator and exactly
  `decimals` digits after the decimal separator, and starts a negative value
  with `-` (U+002D) unless it rounds to zero. It reads no locale (`Intl`,
  `toLocaleString`): a host that follows a user's locale chooses the
  separators itself, for example `,` and a space or U+00A0 for Polish, `.`
  and `,` for English. With a number the node's `text` is `''`; `null`
  removes the number, and `text`, `''` when the call omits it, is the text the
  node keeps then. Refusals: `unsupported-node` for any node but a text;
  `invalid-argument` for a `decimals` or a separator out of its list; and
  `invalid-result` with `invalid-number` for equal separators, a `text` that
  is not `''` beside a number, a `number` animation on a text without one, or
  a template binding that would write the text of a text with a number. The
  same number and text are no edit; the inverse restores the old number and
  the old text.
- **A counting number:** `number` is an animated property of a text with a
  number (mode `replace`): each keyframe's value is a value, interpolated by
  the curves of D67 and then rounded to `decimals`, written by `AddAnimation`,
  `AddKeyframe`, and `SetKeyframeValue`. The text is laid out once for the
  widest value it takes over its lifetime (the stored value, every keyframe
  value, and the control values of a cubic Bézier that overshoots), and every
  digit 0–9 stands in a cell as wide as the widest digit of its font, so the
  text does not jump as it counts; the other characters keep their advance.
  Without a frame, the box is that of the widest text; with one, the widest
  text wraps to its width and every value takes the same breaks, the number
  never broken. `align` and `verticalAlign` place the lines in that box. The
  animations of letters, words, and lines apply to the formatted text: a
  digit is a letter, and a run without white space a word.
- **The font of a number:** a text with a number is a measured node, so its
  font is read from its bytes as for a framed text (above):
  `measuredFontIds(composition)` lists it, and a host that evaluates the
  document itself passes its `fontMetrics`. Choose a font that has every
  character the format can write: the digits, `-`, the separators, the
  prefix, and the suffix. A character the font lacks is measured as its
  `.notdef` and drawn by the browser in another font, which no longer fits
  its cell. A number counts in a text only, never in captions.
- **The costs of corners and numbers:** a node without corners and a text
  without a number cost nothing new. The runtime build is 536 253 bytes,
  29 243 more than in `v0.12.1`, and the Player's dist tree has 86 files.
- **The alpha of a video (D99.8):** `SetVideoAlpha { nodeId, alpha }` (tool
  `set_video_alpha`) replaces the alpha of a video node, as the document
  stores it; its inverse restores the value before, and the same value
  changes nothing. It is refused with `unsupported-node` for a node that is
  no video, `unknown-asset`, `asset-type-mismatch` for an asset that is no
  video, and `invalid-result` for an alpha the schema does not hold. The bus
  judges every pair of picture and alpha that a result brings and the
  document did not hold before, whatever command brought it (`SetVideoAlpha`,
  `AddNode`, `AddScene`, an undo): it needs the media facts of both assets
  (`media-facts-missing`) and equal durations (`video-alpha-invalid`, the
  `details` each node with both durations). Equal durations are necessary,
  not sufficient: the facts hold no timestamps, so the full check of
  section 4 stays with the Player and the Producer; check an upload with
  `inspectVideoAlpha` first. The session reads the facts of every video a
  loaded document's nodes name, as a picture or as an alpha, so an undo
  that brings back a cleared alpha is not refused; for an asset the
  document did not name on its load, call `session.readMediaFacts` before
  the command that names it, as for any new asset. `SetVideoAsset` on a node with alpha is refused with
  `video-alpha-invalid`, since the alpha was made for the frames of the
  asset it leaves: clear the alpha, set the asset, and set the new alpha in
  one transaction, which one undo reverts. `SplitClip`, a freeze frame,
  `TrimClipStart`, `TrimClipEnd`, `SetClipSpeed`, `SetClipReverse`,
  `SetVideoSource`, and `DuplicateNode` keep the alpha; `JoinClips` refuses
  clips with different alphas (`clips-not-joinable`), and `RemoveAsset` an
  alpha asset in use (`asset-in-use`, naming the video node).
- **Limits:** IDs are chosen by the host and never reused across the history;
  times are never rounded; positions and sizes are.
- **Authority:** [D30](../adr/D30-command-bus-and-undo.md),
  [D38](../adr/D38-authoring-foundation.md), [D39](../adr/D39-structural-commands-and-node-identifiers.md),
  [D40](../adr/D40-property-and-asset-commands.md), [D41](../adr/D41-authoring-animations-and-keyframes.md),
  [D42](../adr/D42-schema-0-2-element-lifetime-and-first-migration.md),
  [D50](../adr/D50-video-nodes-and-fit.md), [D52](../adr/D52-audio-clips-volume-fades-and-the-mix.md),
  [D54](../adr/D54-scenes-in-sequence.md), [D55](../adr/D55-timeline-commands.md),
  [D56](../adr/D56-transitions.md), [D57](../adr/D57-captions.md),
  [D63](../adr/D63-the-focus-point-of-cover.md), [D66](../adr/D66-clip-transitions-in-the-canvas-frame.md),
  [D67](../adr/D67-easing-curves.md), [D68](../adr/D68-rotation-origin-and-more-animated-properties.md),
  and for the motion graphics of phase five [D69](../adr/D69-text-styles-and-text-animated-in-fragments.md)
  (text styles and text in fragments), [D70](../adr/D70-animated-captions-and-the-safe-area.md)
  (animated captions and the safe area), [D71](../adr/D71-effects-of-css-filters.md)
  and [D72](../adr/D72-effects-of-svg-filters.md) (effects),
  [D73](../adr/D73-vector-shapes-and-paths.md) and [D74](../adr/D74-svg-assets.md)
  (vector shapes and SVG assets), [D75](../adr/D75-blend-modes-masks-and-mattes.md)
  (blend modes, masks, and mattes), [D76](../adr/D76-nested-compositions.md) and
  [D77](../adr/D77-elements.md) (definitions, instances, and Elements), and
  [D78](../adr/D78-custom-html-for-ai-authors.md) (Custom HTML for AI authors),
  and for phase six [D82](../adr/D82-clip-speed-freeze-frames-and-reverse-playback.md)
  (speed, freeze frames, and reverse), [D83](../adr/D83-a-text-frame-and-lines-measured-from-the-font.md)
  (text frames, alignment, and lines measured from the font),
  [D84](../adr/D84-fonts-in-woff-and-woff2-measured-by-kadrion.md) (fonts in
  WOFF and WOFF2, `font-invalid`, the limit, and the costs), and
  [D85](../adr/D85-fades-of-a-video-and-volume-keyframes.md) (a video's fades,
  volume curves, and ducking as keyframes, D85.9), and
  [D89](../adr/D89-stills-a-larger-canvas-transparency-and-flip.md) (the
  flip of a node and the clear of a composition), and
  [D91](../adr/D91-four-corners-and-a-number-in-text.md) (four corners of a
  node and a number in a text), and
  [D94](../adr/D94-a-motion-path-a-morph-and-html-assets.md) (a motion path,
  a morph, and assets and a list in Custom HTML), and
  [D96](../adr/D96-dashes-in-pixels-heads-of-a-stroke-and-points.md) (dashes
  in pixels, heads, and the points of a shape), and
  [D99](../adr/D99-a-video-node-with-alpha-from-a-second-video-asset.md)
  (the alpha of a video node, D99.8), and
  [D100](../adr/D100-a-word-that-grows-keeps-the-spaces-beside-it.md) (a
  word that grows keeps the spaces beside it). The playground shows each of them up to D83,
  D91, D96, and D99, in a showcase of its own ([D32](../adr/D32-playground-showcases.md));
  D84, D85, D89, D94, and D100 have none.

## 6. Edit from a model

- **Call:** offer `TOOL_CATALOGUE` (name, description, JSON Schema input) to
  the model, and run each call with `executeTool(session.bus, name, args)`, on
  the same bus as the UI. `describe_document` returns the IDs, types,
  lifetimes, layers, fields, and image sizes and changes nothing;
  `add_clip_transition_at_cut` puts a clip transition on a cut,
  `morph_shape` morphs a shape through geometries of any kinds in one step
  (the transaction of `shapeMorph`), and
  `run_transaction` applies several calls, each as one undoable step;
  `check_custom_html` checks a Custom HTML element and, when the host lends
  `checkCustomHtml` of `@kadrion/producer`, renders it twice; since
  `v0.16.0` it reports the finding `nested-document` (a frame, an object, an
  embed, `shadowrootmode`, `document.write`, and the like, which the sandbox
  refuses) and the render problem `refused` (D95). A worker gives
  the same report without a model or Node code of its own by
  `kadrion check-custom-html` (section 12).
- **What a model is expected to call:** the fixture of ten common requests
  ([`tests/app/fixtures/model-requests.json`](../../tests/app/fixtures/model-requests.json)),
  such as "animate this title letter by letter" or "put a push between these
  clips", names the calls for each and the document they must give; it is
  checked by `executeTool` on every run, and a host can use it to test its own
  prompts. The tests of `@kadrion/ai-sdk` do the same for speed ("slow this
  clip to half speed", "freeze the frame at 3 s for 2 s", "play the last clip
  backwards": `set_clip_speed`, `freeze_frame`, `set_clip_reverse`) and for
  frames ("make the title box 800 by 300", "centre the text in its box",
  "break the captions by width": `set_node_size`, `set_text_style`,
  `set_caption_style`). A model writes a speed as a multiplier and reads it so
  in `describe_document`; it sees no lines, because the bus does not measure.
  For "put this picture on the screen" a model calls `set_node_corners` with
  the offsets, and for "count up to 1 234 567,89" `set_text_number` and
  `add_animation` with a `number` row; `describe_document` states a node's
  corners and a text's number. A model does not see the box of the widest
  value, which the font gives, nor whether an animated quadrilateral turns
  concave: the host runs `cornersWarnings` after its calls. For "move the
  arrow along a curve and turn it with the path" a model calls
  `set_keyframe_tangents` and `set_position_orient`; for "turn this square
  into a star" `morph_shape`; for "draw a chart of this data" `add_asset`
  with a `data` and a `script` asset, then `set_custom_html` with `assetIds`,
  then `check_custom_html`, which reports `too-large` over the limits. For
  "make this line an arrow" a model calls `set_shape_stroke` with `heads`;
  for "bend this edge" `set_shape_segment_curve`, and for "add a corner
  here" or "drag this point" `insert_shape_point` and `move_shape_point`,
  reading the points and commands of the geometry in `describe_document`.
  For "cut this person out of the clip" a model calls `add_asset` with the
  matte the host made and `set_video_alpha`; it reads a video's `alpha` in
  `describe_document` and gives one to `add_node`. A model makes no matte
  and checks no pair: the host does both (section 4). For "put this clip in
  the left card" a model calls `set_instance_input` with an `asset` value,
  and for "show the title when she says now" with a `time` value, the
  word's `startUs` as `describe_document` states it, which also gives the
  `definitionTimes` the cue lands on (section 11). The catalogue has 116
  tools since `v0.20.0`, 110 of them commands.
- **Errors:** the bus's `EditorError` codes; a refused call changes nothing.
- **Limits:** a tool never undoes or redoes; that stays with the host. Kadrion
  does not choose, prompt, or evaluate a model.
- **Authority:** [D09](../adr/D09-ai-edits-through-typed-domain-tools.md),
  [D31](../adr/D31-ai-tool-contract.md), [D46](../adr/D46-tool-catalogue-from-the-command-registry.md),
  [D66](../adr/D66-clip-transitions-in-the-canvas-frame.md), [D67](../adr/D67-easing-curves.md),
  [D68](../adr/D68-rotation-origin-and-more-animated-properties.md),
  [D78](../adr/D78-custom-html-for-ai-authors.md),
  [D82](../adr/D82-clip-speed-freeze-frames-and-reverse-playback.md),
  [D83](../adr/D83-a-text-frame-and-lines-measured-from-the-font.md),
  [D91](../adr/D91-four-corners-and-a-number-in-text.md),
  [D93](../adr/D93-the-command-check-custom-html.md) (the check from the
  command line),
  [D94](../adr/D94-a-motion-path-a-morph-and-html-assets.md) (`morph_shape`,
  the tangents, and the assets of Custom HTML),
  [D96](../adr/D96-dashes-in-pixels-heads-of-a-stroke-and-points.md) (the
  heads of `set_shape_stroke` and the four tools of points),
  [D99](../adr/D99-a-video-node-with-alpha-from-a-second-video-asset.md)
  (`set_video_alpha`, D99.8),
  [D104](../adr/D104-the-hosts-media-in-elements.md) (the values of
  `set_instance_input` and the `definitionTimes` of `describe_document`).

## 7. Undo, redo, and the history

- **Call:** `session.bus.undo()`, `session.bus.redo()`, and
  `session.getHistory()` (`canUndo`, `canRedo`, `undoDepth`, `redoDepth`);
  the session reports a `history` event on every change.
- **Errors:** `nothing-to-undo`, `nothing-to-redo`, `busy`.
- **Limits:** `historyLimit` (default 100; 0 keeps no history). A transaction
  is one step. An edit after an undo clears the redo stack.
- **Authority:** [D30](../adr/D30-command-bus-and-undo.md),
  [D38](../adr/D38-authoring-foundation.md), [D44](../adr/D44-host-facade-and-live-preview.md).

## 8. Follow playback

- **Call:** `session.seek(timeUs)`, `session.play()`, `session.pause()`,
  `session.setPlayRange({ startUs, endUs, loop })` or `null`, and the
  `playback` events of `session.subscribe`, whose state carries `status`,
  `timeUs`, `runtimeHash`, `error`, and `playRange`.
- **Statuses:** `ended` once per play that reached the end of the document or
  of the range; `waiting` while the frame or the sound due is not ready.
- **Errors:** `time-out-of-range`, `invalid-play-range` (not on the frame
  grid), `not-loaded`, `destroyed`.
- **Limits:** playback rate 1 only, whatever the speed of a clip (a clip's
  speed is a field of the document, D82.10); a seek is the only frame
  stepping. A video plays at the film's rate up to about 1080p with two or
  more workers (measured in D87: 1080p at 23 frames per second with two
  workers); a reversed clip and a source of 2160p stay slow, so show large
  sources from a smaller copy. While a film plays, a clip scaled by a ratio
  that is not an integer may differ from the exact frame by its filter; a
  pause, a seek, and the end show the exact frame, as the export does.
- **Authority:** [D61](../adr/D61-player-playback-events.md),
  [D87](../adr/D87-video-played-at-the-films-frame-rate.md) (frames of a
  playing video),
  [D44](../adr/D44-host-facade-and-live-preview.md), [D13](../adr/D13-frame-grid-and-integer-frame-rate.md).

## 9. Save the document

- **Call:** `serializeComposition(session.bus.getDocument())` of
  `@kadrion/schema/migrate`; store `text` as the host's project version.
- **Errors:** `{ ok: false, errors }` for a document the validator refuses; an
  older document is refused, never migrated on save.
- **Limits:** the saved form is the composition as JSON, without an envelope;
  its identity is the composition hash, not the bytes of the text.
- **Authority:** [D43](../adr/D43-saved-compositions-and-compatibility.md),
  [D02](../adr/D02-kadrion-owns-composition-schema.md) (the host stores
  versions, Kadrion owns the schema).

## 10. Make a template and instantiate it

- **Call (editor):** the template commands on the bus, such as
  `AddTemplateInput`, `AddTemplateBinding`, `AddTemplateCondition`, and
  `AddTemplateRepeat`. A bound property holds its input's default.
- **Call (render):** `instantiateTemplate(template, values)` of
  `@kadrion/schema/template` on the parsed template, then render
  `result.composition`; `templateDefaults(template)` gives what an input left
  out takes.
- **Errors:** on the bus, `unknown-input`, `unknown-binding`, `input-in-use`,
  `binding-in-use`, and validation codes such as `binding-value-mismatch`; on
  instantiation, `invalid-values`, `unknown-input`, `invalid-input-value`,
  `repeat-limit`, and `invalid-composition`, each with its `inputId` and
  `path`. The Player and the Producer refuse a template itself with
  `invalid-document`.
- **Limits:** at most 100 000 IDs in the copies of all repeats.
- **Authority:** [D58](../adr/D58-templates-inputs-bindings-and-instantiation.md),
  [D59](../adr/D59-templates-conditions-and-repetition.md).

## 11. Put the host's media in an element

- **Call (the element):** an element's template takes two more input types
  since `v0.22.0`: `{ id, type: 'asset', assetType, default }`, `assetType`
  one of `image`, `svg`, `video`, `audio`, and `data`, `default` the ID of an
  asset of the document of that type; and `{ id, type: 'time', default }`,
  `default` a definition time. A list field may have the type `time`. Write
  the template with `AddDefinition`, and change it only with
  `ReplaceDefinition` (tools `add_definition` and `replace_definition`).
  Three bindings carry the values: `{ id, kind: 'asset-id', targetId, slot,
inputId }` writes an asset into `slot: 'asset'` of an image node (`image`
  or `svg`), a video node, or an audio clip of the definition, or into
  `slot: 'alpha'` of a video whose `alpha` is a video (section 4);
  `{ id, kind: 'cue', nodeId, inputId }` starts a node on a time; and
  `parameter` writes an `image`, `svg`, or `data` asset into a Custom HTML
  parameter `{ key, type: 'asset', value }`, a `time` input into a `number`
  parameter, and a list with `time` fields into a list parameter. A bound
  slot, parameter, or cued node's `startUs` holds the default (a `number`
  parameter the default less the element's `startUs`), so the definition
  renders as it stands.
- **Call (a placement):** `SetInstanceInput { instanceId, input: { inputId,
type: 'asset', value } }` with the ID of an asset of the document, or
  `{ inputId, type: 'time', value }`, and `ClearInstanceInput { instanceId,
inputId }` to go back to the default (tools `set_instance_input` and
  `clear_instance_input`). A value is an asset ID, never a content hash or a
  URL: to place new media, dispatch `AddAsset` and `SetInstanceInput` in one
  transaction. A video or a sound given to a slot needs its media facts
  (section 4); the session reads the facts of every video the document
  places when it loads.
- **A time is a time of the holder:** the `value` of a `time` input is a
  time of what holds the instance, scene time for an instance in a scene and
  the definition time of the outer definition for one inside another.
  Kadrion converts it exactly into the definition's time,
  `sourceStartUs + (value − startUs)` of the instance, and the binding `cue`
  moves its node, the node's descendants, and every keyframe of their
  animations, masks included, by the difference to the default; source times
  and durations do not move, so a cued video starts from the same source
  frame. A value in a `number` parameter of Custom HTML is a number in the
  element's own time, `kadrion.timeUs`, which may be negative.
  `describe_document` gives each instance that has a `time` value its
  `definitionTimes` (`{ inputId, definitionUs }`, and `{ inputId, item, key,
definitionUs }` for a `time` field of a list), so a model sees where a cue
  lands without computing it.
- **A cue on a spoken word:** read the word's `startUs` from the captions
  (section 5) or from the host's own transcription, a scene time, and give it
  as the value. Because the value is a time of the holder, the cue stays on
  the word when a command moves, trims, or splits the instance, and when an
  undo moves it back; a host never rewrites it after a timeline edit.
- **A move that a cue does not survive:** a command that moves an instance
  so that a cue would put a node or a keyframe of the definition before its
  0 is refused with `instance-inputs-mismatch`, whose details name the
  instance; nothing is clamped. Set the new cue, or clear it, in the same
  transaction as the move, which one undo reverts:
  `bus.dispatchTransaction([{ type: 'SetInstanceInput', instanceId, input:
{ inputId: 'cue', type: 'time', value } }, { type: 'SetNodeLifetime',
nodeId: instanceId, startUs, durationUs }])`. Each command of a
  transaction is judged on the document the one before it left, so give a
  value that holds before the move, or clear the cue first and set it after
  the move. A cue past the end of the definition is not refused; the node
  is not shown after the end.
- **Video and Custom HTML in a definition:** `AddNode` takes a video or a
  Custom HTML node under a definition or its group, and the commands of
  videos, clips, and Custom HTML (`SetVideoSource`, `SetClipSpeed`,
  `SetClipReverse`, `SetVideoAlpha`, `SetCustomHtml`, and the rest) work
  there by the node's document ID; `ConvertToDefinition` and
  `ExpandInstance` take them along. Each placement is a video and a frame of
  its own, named by its path, the IDs of the instances around it and the
  node's (`card-left/card-video`, `row/card/clip` two instances deep):
  `placedVideos(composition)` and `placedCustomHtml(composition)` of
  `@kadrion/schema` list each with its path, its instantiated node, the
  instances around it, `offsetUs` (from scene time to its holder's time), and
  `shown`; the Player, the Producer, the session, and the bus read the same
  walk. A placed video shows the source frame of the same node placed
  directly at its holder's time, and its sound is heard once per placement.
  A placed element's `kadrion.instanceId`, and the `instanceId` of its
  messages, is its path; its random source is seeded by the node's document
  ID, so placements with the same values draw the same numbers. An asset
  parameter joins the element's assets: the asset is
  `kadrion.assets[kadrion.parameters.<key>]` or
  `kadrion.data[kadrion.parameters.<key>]`. No video, sound, or stream
  enters a frame, and no script or font is chosen per placement.
- **A level of loudness:** Kadrion does not analyse sound. The host computes
  the envelope of the sound it placed, at the rate and smoothing it chooses,
  and gives it as a list input with the fields `timeUs` (`time`, times of the
  holder) and `level` (`number`), at most 10 000 items, bound into a list
  parameter of a Custom HTML element, which reads each `timeUs` in its own
  time; or, for a longer or denser envelope, as a `data` asset of at most
  512 KiB through an asset parameter, with a `time` input of value 0 bound to
  a `number` parameter, the element's time at the holder's 0. The showcase
  `placed-media` of the playground does both a cue on a word and a list
  ([D32](../adr/D32-playground-showcases.md)).
- **Errors:** validation refuses a default or a value that names no asset of
  the document (`unresolved-asset-reference`) or one of another type
  (`asset-type-mismatch`), an input of the types `image`, `video`, or
  `audio` and the bindings `asset` and `item-asset` in an element
  (`element-asset-input`, as before), an `asset` or `time` input in a
  document's template (`template-input-invalid`), and a value that makes a
  node of the definition invalid, such as a cue before 0
  (`instance-input-invalid`). The bus refuses a value's asset with
  `unknown-asset` or `asset-type-mismatch`, a value the validator refuses
  with `invalid-result`, a video without its facts with
  `media-facts-missing`, a placement that reads past its source with
  `source-range-exceeded` and a pair of another duration with
  `video-alpha-invalid`, both named by the path, an asset a value or a
  default names with `asset-in-use`, and a command that changes a bound
  slot, a bound parameter, or a cued node's `startUs` inside the definition
  with `binding-in-use`: `SetVideoAsset` on a bound video names its binding,
  so give the asset by `SetInstanceInput` or the default by
  `ReplaceDefinition`. The Player refuses `source-range-exceeded` and
  `video-alpha-invalid` by path on a load and on every update, and the
  Producer before a page opens; its manifests name the sound of a placed
  video by its path. `kadrion check-custom-html --node-id` (section 12) takes
  a node's document ID, which checks every placement, or a path, and
  prefixes a problem with `The placement "<path>": `.
- **Limits:** at most `MAX_PLACED_VIDEOS` (16) videos and
  `MAX_PLACED_CUSTOM_HTML` (32) Custom HTML elements that definitions place
  in a document, counted over every instance after instantiation; a video or
  an element of a scene itself counts nothing. More is `placements-exceeded`
  in validation and on the bus, with each count and its maximum. Each placed
  element keeps the limits of an element (one asset at most 512 KiB, all at
  most 1 MiB, the asset of an asset parameter included), and the assets of
  all Custom HTML frames of a page are at most 32 MiB; more is
  `custom-html-too-large`, named by the path (the Player reports it as
  `page-error` with the page's message, section 5). Measured in the Producer at
  1080 × 1920: a placed clip of 1280 × 720 costs about 20 ms a frame and
  70 MiB of decoder, a placed element about 2 ms and 2.4 MiB. An instance
  still plays at speed 1 and never loops, a video is no mask or matte, and
  no value is bound into keyframes.
- **Authority:** [D104](../adr/D104-the-hosts-media-in-elements.md) (asset
  and time inputs, the cue, video and Custom HTML in a definition, the bounds,
  and the checks), [D76](../adr/D76-nested-compositions.md) and
  [D77](../adr/D77-elements.md) (definitions, instances, and their values),
  [D78](../adr/D78-custom-html-for-ai-authors.md) and
  [D94](../adr/D94-a-motion-path-a-morph-and-html-assets.md) (the parameters
  and assets of Custom HTML), [D57](../adr/D57-captions.md) (the times of
  words), [D99](../adr/D99-a-video-node-with-alpha-from-a-second-video-asset.md)
  (the alpha slot).

## 12. Set up the worker

- **Call:** `kadrion fetch-ffmpeg --dir <dir>` installs the pinned FFmpeg
  (it prints the paths of `ffmpeg` and `ffprobe` with their SHA-256), then
  `kadrion doctor` with `--ffmpeg` and `--ffprobe` or `KADRION_FFMPEG` and
  `KADRION_FFPROBE`.
- **Errors:** `download-failed`, `archive-hash-mismatch`, and the other
  `FFMPEG_INSTALL_ERROR_CODES` (exit 1); `doctor` exits 3 when the process is
  not the reference environment.
- **Limits:** only a render in the pinned image (Linux x64, the pinned
  Playwright and Chromium, the pinned FFmpeg, no network but loopback) is
  reference output; anywhere else the output is informative. `PATH` is never
  searched for FFmpeg.
- **Check Custom HTML:** `kadrion check-custom-html --composition <file> --assets <file> --node-id <id> [--samples <n>]`
  runs the check of D78.6 on one Custom HTML node of a scene, a group, or a
  definition: the findings of its html and two renders of the element alone
  in the pinned Chromium, which the command launches itself and closes when
  the check ends. It prints one line
  `{ "event": "check", "nodeId", "findings", "render", "ok" }`, the report
  of the tool `check_custom_html` with `render` never `null`, then
  `{ "event": "done", "manifest": null }`, and writes no file. `--samples`
  is the number of times sampled, 5 by default, a whole number from 1; more
  than the element has frames samples every frame. It needs no FFmpeg and no
  golden file, only the element's fonts and the assets of its `assetIds` in
  `--assets`, all read and verified before the browser opens. Run it before a
  segment with Custom HTML is reused (section 14). The worker's Chromium runs
  with `--webrtc-ip-handling-policy=disable_non_proxied_udp` since `v0.16.0`,
  beside the missing network of the reference run (D95.4); an element the
  sandbox refuses is the problem `refused`.
- **Its exit codes:** 0 when the check ran, whether `ok` is true or false:
  the verdict is data, so read `ok`, the `findings`, and `render.problems`;
  1 for `invalid-document` (an invalid document, no such node, or a node
  that is not Custom HTML), for a font the asset file lacks or gives with
  other bytes (`asset-missing`, `asset-invalid`, `asset-hash-mismatch`), for
  a browser other than the pinned one (`chromium-mismatch`,
  `chromium-missing`), and for every other error of the Producer; 2 for a
  usage error; 4 for a limit or the wall time; 5 when cancelled. A job
  cancelled or out of time while the check runs prints no `check` line.
- **Its limits:** checked before the browser opens, as every job's
  (section 18): `--max-document-bytes`, `--max-duration-us`, `--max-assets`,
  and `--max-canvas-pixels` on the document as given (each definition's
  canvas too), `--max-frames` on the frames the check renders (each sampled
  time twice, so 10 by default), and `--max-asset-bytes` and
  `--max-total-asset-bytes` on the element's fonts; `--max-wall-ms` closes
  the browser when the time is up. A request of the element is blocked
  wherever the check runs; only the pinned image without a network is the
  reference run, and elsewhere the verdict holds for the Chromium that
  `kadrion doctor` names.
- **Authority:** [D26](../adr/D26-pinned-render-environment.md),
  [D29](../adr/D29-mp4-export.md) (the pinned FFmpeg, D29.1),
  [D45](../adr/D45-delivering-packages-as-release-tarballs.md) (`fetch-ffmpeg`
  and `doctor`), [D06](../adr/D06-reference-producer.md),
  [D78](../adr/D78-custom-html-for-ai-authors.md) (the check, D78.6), and
  [D93](../adr/D93-the-command-check-custom-html.md) (`check-custom-html`).

## 13. Estimate a render

- **Call:** `kadrion estimate --composition <file> --assets <file> --preset <720p|1080p> [--samples <n>] [--budget-ms <ms>]`,
  or `estimatePlan` and a render of its range in the library. It renders and
  encodes a few frames, keeps none, and reports `msPerFrame`, `segments`, and
  `segmentsInBudget`. With the grid flags of section 14, `segments` counts the
  segments of that grid, and with `--spans-us` the segments of every span.
- **Errors and limits:** those of every job (section 18).
- **Authority:** [D48](../adr/D48-render-job-contract.md) (D48.5),
  [D80](../adr/D80-a-segment-grid-anchored-on-a-span.md) (the grid of a
  span, D80.5), [D92](../adr/D92-segment-keys-and-a-join-of-earlier-segments.md)
  (spans, D92.2).

## 14. Render in jobs and join

- **Call:** `kadrion render-range … --preset <p> --from-us <t> --to-us <t>`
  for ranges of whole segments, in any order and in separate processes;
  `kadrion render-audio …` for the audio of the range; then
  `kadrion join --in <dir> … --out <dir>`, with exactly one audio directory.
  In the library: `renderSegments`, `renderAudio`, `joinSegments`.
- **Result:** the MP4 that one export of the same document and preset writes,
  byte for byte. Its manifest equals the one-pass manifest apart from
  `video.seekArgs`: a job whose clip starts at source frame 256 or later
  starts its decoder by a seek and records the seek's arguments, while one
  pass that read on from an earlier frame records none (D88.3).
- **A node with alpha (since `v0.18.0`):** the Producer checks every pair of
  picture and alpha before a page opens and refuses one that does not fit
  with the `ProducerError` code `video-alpha-invalid`, whose `details` are
  the reasons of section 4 and whose `asset` is the alpha asset; a job
  fails with that code. A manifest lists an alpha asset in
  `video.sources` like any video a node uses, and a document with a node
  with alpha adds `video.alphaDecodeArgs` and, once an alpha decoder started
  by a seek, `video.alphaSeekArgs`, which a join keeps as it keeps
  `video.seekArgs`; no manifest version changes, and a
  document without alpha writes the manifest it wrote. Another alpha asset
  changes the keys (D92) of the segments whose frames evaluate the scene of
  its node, and no others.
- **Manifest version:** the manifests of segments, audio, an export, and a
  still are version 7 since `v0.12.0`; segments and an export also name
  `capture: "fast"`, the capture of their frames (D88.2), and segments, an
  export, and a still name `clear`, what their page cleared to: always
  `"white"` for video, which renders a copy of the document with a white
  clear (D89.2). A join refuses parts of another version, another capture,
  or another clear with `join-invalid`: render parts stored by an earlier
  release again rather than joining them with new ones. The version stays 7
  in `v0.13.0`, but its runtime build is a new one, which the join compares
  too: parts of `v0.12.1` and `v0.13.0` are `join-invalid`. The version
  stays 7 in `v0.14.0` too, with the runtime build of `v0.13.0`; the spans
  and keys below are fields added only on a grid of spans, so a part
  `v0.13.0` wrote carries no key and is never reused by keys. The `frames` hashes of an export are those of its own capture: they
  hold the pixels of `render-frames`, not its bytes.
- **A fragment:** for a range whose ends are not boundaries of the
  composition's grid, give `render-range` the fragment's own grid:
  `--grid-from-us <t> --grid-to-us <t>` (the fragment) and
  `--min-segment-frames <n>` (0.5 s is 15 at 30 fps). Its segments start at
  the fragment's first frame, and a last one shorter than the minimum is
  merged into the one before it. Every job of the fragment gives the same
  grid flags and `--segment-frames`, and a range of whole segments of that
  grid, or no range for all of it; `render-audio` takes the fragment's range; the join checks the
  grid. The frames, range, and audio are those of the same fragment in
  segments of one frame. Without these flags nothing changes.
- **The key of a segment:** `kadrion segment-keys --composition <file> --assets <file> --preset <p> [--segment-frames <n>]`,
  with the grid flags and `--spans-us`, renders nothing, needs no browser
  and no FFmpeg, and prints one line
  `{ "event": "segment-keys", "keyVersion", "segments" }` before its `done`;
  in the library, `segmentKeys(document, grid, settings)`. Each segment is
  `{ index, span, firstFrame, frameCount, key, customHtmlNodeIds }`, its
  `key` a SHA-256 (`sha256:` and 64 hex digits) of what decides the bytes of
  its file: `keyVersion` (2), the runtime build, the pins of the browser and
  of FFmpeg, the preset and the segment length, the canvas, and for each of
  its frames the state without the composition time, the document's objects
  of the nodes it draws (active, or the matte of a drawn node, D92.6), and
  the content hashes of the assets they read. A change of a node changes the
  keys of the segments that draw it and no other, so a film of one scene
  keeps every segment an edit does not reach. Two
  segments with one key are the same bytes in the reference environment. The
  key does not read the composition time, the frame index, or the
  document's ID: a scene moved in time by a longer scene before it keeps its
  keys, and two documents share a key where they draw the same frames. The
  command reads the fonts of measured nodes from `--assets` and nothing
  else; without one it fails with `font-metrics-missing`, or `font-invalid`
  and `font-unmeasurable` for a font that cannot be measured. A film of ten
  minutes at 30 fps took about 3.5 s in Kadrion's pinned container.
- **Store segments under their keys:** with the segments manifest that
  names each. An upgrade that changes the runtime build, a pin of the worker,
  or `keyVersion` changes every key, so nothing stored is found and the
  segments render again, never a wrong join. Finding, storing, and removing
  segments is the host's; the audio pass has no key and always renders the
  whole range.
- **A grid of spans:** `--spans-us <t,…>` on `render-range`, `estimate`,
  `segment-keys`, and `join --composition` divides the grid into spans:
  start times that are frame times inside the grid's span, strictly
  increasing, the first at that span's start (`0` without the grid flags).
  Give the starts of the scenes, or any other frame times; inside each span
  the grid of a fragment above holds (segments of `--segment-frames` from its
  first frame, a short last one merged), and `index` counts the segments of
  the whole grid while `span` names each one's span. Every job of one render
  gives the same spans. The manifests then carry `grid.spans`
  (`[{ fromUs, firstFrame }]`) and each segment's `span` and `key`, which
  are those `segment-keys` prints; a grid with spans is always named, even
  with one span over the whole film. Anything else is `range-invalid`
  before a page opens. Without `--spans-us` every job writes the bytes of
  `v0.13.0` and its manifests hold no key, so give spans, one span for a
  whole film, to every render whose segments may be reused.
- **Join by keys:** after an edit, run `segment-keys` on the new document
  with the grid and spans of the stored render, render with `render-range`
  only the ranges whose keys are not stored (whole segments of the grid),
  run `render-audio` on the new document, and call
  `kadrion join --in <dir> … --out <dir> --composition <file> --assets <file> --spans-us <t,…>`,
  with the grid flags of the render. The new document's own parts fill their
  slots, each with the new document's key there; a segment of an earlier
  render fills every slot no part of the new document fills and whose key is
  its own, so one stored file may fill several slots of a still scene, and a
  segment that fills none is left out of the join and of its manifest:
  stored manifests may be passed whole. The result is the export a fresh
  render of the new document on the same grid writes: the MP4 byte for
  byte, every frame hash, and the manifest apart from `video.seekArgs`, with
  the new document's `compositionHash`, assets, grid, and keys. Measured on
  the scenes fixture with a longer first scene and a changed last one: 3 of 8
  segments, 27 of 102 frames, were rendered again. The segment length and
  the preset come from the parts; the document limits apply only with
  `--composition`.
- **Parts of the current worker only:** every part given, also one that
  fills no slot, is compared with the others in the pins of the run
  (version, capture, clear, runtime build, Chromium, environment, preset,
  segment length, FFmpeg) as in every join, so pass only the manifests a
  worker of the current environment and release wrote: one part of another
  environment makes the whole join `join-invalid`. A join by keys also
  refuses a grid without spans (`kadrion join --composition` without
  `--spans-us` is a usage error, exit 2), a slot the audio pass covers left
  without a segment, two parts of the new document in one slot, a part of
  the new document without its key there, and a segment without a key,
  each with `join-invalid`. The audio manifest is the new document's.
- **Custom HTML in a reused segment:** the key reads an element's html,
  fonts, parameters, start, instance ID, and scene time, but not what it
  keeps between frames or reads from a timer. `customHtmlNodeIds` lists the
  Custom HTML nodes active in each segment: reuse such a segment only while
  `kadrion check-custom-html` (section 12) of each of them is `ok`, and
  render it again otherwise.
- **Canvas:** every video job (export, range, join, estimate) refuses a
  composition or a definition with a side above 1920 with
  `preset-unsupported`, before a page opens (D89.1).
- **Errors:** `range-invalid` (an end not on the segment grid, or spans that
  are not frame times in order), `segment-length-invalid`, `join-invalid`
  (parts that are not one render, a gap, or the refusals of a join by keys
  above), `font-metrics-missing`, `font-invalid`, and `font-unmeasurable` (the
  fonts of measured nodes for the keys), `preset-unsupported` (a preset that would upscale or gives odd
  sizes), `source-range-exceeded`, `asset-changed` (a file read by path
  changed during the job), and the asset and FFmpeg errors.
- **Limits:** segments of `--segment-frames` frames, 60 by default; the
  `--assets` map gives each asset `{ path, mediaType }`, and video and audio
  are read by path, never held in memory. The audio of a range is cut from
  the mix of the whole, so it hears a video's fades and a curve as the whole
  render does.
- **Authority:** [D47](../adr/D47-segmented-rendering-join-and-stills.md),
  [D29](../adr/D29-mp4-export.md), [D88](../adr/D88-a-faster-export-with-the-same-pixels.md)
  (the capture and the first start), [D07](../adr/D07-h264-mp4-720p-1080p-output.md),
  [D52](../adr/D52-audio-clips-volume-fades-and-the-mix.md) and
  [D85](../adr/D85-fades-of-a-video-and-volume-keyframes.md) (the mix),
  [D64](../adr/D64-video-and-audio-read-by-path.md) (media by path),
  [D80](../adr/D80-a-segment-grid-anchored-on-a-span.md) (the grid of a
  fragment), [D92](../adr/D92-segment-keys-and-a-join-of-earlier-segments.md)
  (keys, spans, and the join by keys), and
  [D93](../adr/D93-the-command-check-custom-html.md) (the check before a
  segment with Custom HTML is reused), and
  [D99](../adr/D99-a-video-node-with-alpha-from-a-second-video-asset.md)
  (a node with alpha in the Producer, D99.5).

## 15. Export in one pass

- **Call:** `kadrion export --composition <file> --assets <file> --out <dir> --preset <720p|1080p>`,
  or `exportMp4` in the library. It writes `video-<preset>.mp4` and its render
  manifest and keeps no intermediate frames.
- **Speed:** an export captures its frames with Chromium's faster PNG
  compression, and a clip that starts late in its source is entered at the
  IDR picture before its first frame instead of being decoded from the first
  frame; neither changes a byte of the MP4 (D88).
- **Errors:** as in section 14, plus `encode-failed`, `ffmpeg-missing`, and
  `ffmpeg-mismatch`. A failed export removes its partial output.
- **Authority:** [D29](../adr/D29-mp4-export.md),
  [D47](../adr/D47-segmented-rendering-join-and-stills.md),
  [D88](../adr/D88-a-faster-export-with-the-same-pixels.md).

## 16. Render a still

- **Call:** `kadrion render-still … --time-us <t> --format <png|jpeg|webp>`,
  or `renderStill`; `render-frames` and `renderFrames` render PNG frames at
  given times.
- **Canvas:** a still and `render-frames` take a canvas of up to 4224 pixels
  a side (schema `0.29`, D89.1). In Kadrion's pinned container a PNG still of
  4224² took about 8 s, with about 1.9 GB of Chromium and up to 0.9 GB of
  Node at peak; JPEG and WebP take longer. Bound concurrent jobs by
  `--max-canvas-pixels` (`limits.maxCanvasPixels`, width × height of the
  composition and of every definition), which has no default. A document much
  heavier than a full canvas of noise with a filter, a mask and a blend mode
  may still fail at the bound (D89, implementation notes of PR-91).
- **Transparency:** with `"clear": "transparent"`, a PNG or WebP still and
  `render-frames` keep alpha where no node covers the canvas (PNG colour type
  6; WebP with an alpha plane). A JPEG still is the JPEG of the same document
  with a white clear, byte for byte, and so is every video. That is not the
  PNG composited on white: a blend mode over the clear and the rounding at
  semi-transparent edges differ between them, so composite a transparent PNG
  yourself if you need both to match.
- **Errors:** `frame-out-of-range` (a time not on the frame grid or past the
  end), `still-format-unsupported`, `limit-exceeded` (a canvas above
  `--max-canvas-pixels`). PNG needs no FFmpeg unless the document has video
  nodes.
- **Authority:** [D47](../adr/D47-segmented-rendering-join-and-stills.md),
  [D28](../adr/D28-producer-frame-capture.md),
  [D89](../adr/D89-stills-a-larger-canvas-transparency-and-flip.md).

## 17. Check the layout of a frame

- **Call:** `kadrion layout-facts --composition <file> --assets <file> --out
  <dir> --times <t,…> [--regions <file>] [--regions-composition <file>]`, or
  `inspectLayout({ document, resolveAsset, timesUs, regions?,
  regionsDocument? })`. It renders each time as `render-frames` does and
  writes `layout-facts.json`: `{ factsVersion, manifest, instants }`, each
  instant `{ timeUs, frame, frameSha256, nodes, regions }`, in canonical
  JSON. `frameSha256` is the hash `render-frames` writes for that time, so
  keep it with the facts and show the picture they describe.
- **What a node tells:** its `paintOrder`, `drawn`, `quad` and `box` in frame
  pixels, `effectiveOpacity`, `masked`, and `coverage` from a hit test of 8 × 8
  points of its box (`outsideFrame`, `cut`, `covered` with `coveredBy`,
  `visibleShare`); a text and captions their `fontPx`, `color`, and `lines`,
  captions their `page`, `spokenWord`, `words`, and `highlight`; Custom HTML
  its `textRuns`, which its own shell reports (`ok`, `no-reply`, or
  `invalid-reply`). The runs are the element's word: never rely on them for
  safety. A node inside an instance has its document `id` and the `path` of
  the instances around it.
- **Regions:** a JSON list of `{ timeUs, x, y, width, height }` in whole frame
  pixels at times of `--times`; each answers `lumaP10`, `lumaP50`, `lumaP90`
  (luma `0.2126 R + 0.7152 G + 0.0722 B`, by nearest rank) and `meanRgb`, to
  0.01, on the picture `export` encodes: a transparent clear is measured over
  white. To read the background behind text, derive a document without the
  text and pass it as `--regions-composition`; its frames are rendered and
  measured, never returned.
- **What it does not do:** it judges nothing. Whether a text is cut, too
  small, over a face, or of low contrast is the host's rule on these facts.
  Compare facts only under one runtime hash, which the manifest names.
- **Errors:** those of `render-frames`, `layout-request-invalid` (a region not
  in whole pixels inside the canvas, of no area, or at a time not measured;
  a regions composition of another canvas, frame rate, or duration), and
  `limit-exceeded` naming `layoutInstants` (64), `layoutRegions` (256), or
  `layoutNodes` (512). `maxFrames` counts the frames of the regions' own pass.
- **Authority:** [D103](../adr/D103-layout-facts-of-a-rendered-frame.md).

## 18. Run, limit, and cancel jobs

- **Standard output:** JSON lines only: `start`, `frame`, `segment`, `file`,
  the `segment-keys` line of `segment-keys` and the `check` line of
  `check-custom-html`, and last one `done` or `error`. Diagnostics go to
  standard error. Every file
  is written under a temporary name and renamed when complete.
- **Exit codes:** 0 success, 1 an error of the Producer or the FFmpeg
  installation, 2 usage, 4 an exceeded limit (`limit-exceeded`), 5 cancelled,
  6 `migrate --check` found a document that is not current.
- **Limits:** `--max-document-bytes`, `--max-duration-us`, `--max-frames`,
  `--max-assets`, `--max-canvas-pixels`, `--max-asset-bytes`, and
  `--max-total-asset-bytes` are checked before rendering; `--max-wall-ms`
  cancels the job when its time is up. In the library, every job takes `signal`, `onProgress`, and `limits`.
- **Cancellation:** `SIGTERM` or `SIGINT` stops Chromium and FFmpeg, removes
  what the job wrote, and exits 5.
- **Authority:** [D48](../adr/D48-render-job-contract.md).

## What this guide does not cover

A REST service, a queue, storage, permissions, or anything of a specific host:
these belong to the host ([D01](../adr/D01-engine-sdk-not-application.md),
[`AGENTS.md`](../../AGENTS.md)). Waveforms and thumbnails for a timeline, a
playback rate other than 1, and Custom HTML isolation in browsers other than
Chromium are not part of the engine yet ([phase four](../roadmap/phase-4.md#debts-carried-into-this-phase)).
