# D99 — A video node with alpha from a second video asset

- Status: Accepted — by the project owner on 2026-12-04, together with PR-113
  to PR-119 without a separate approval of each, on one condition: PR-114
  measures before any package changes, and if its measurement does not bear
  this decision out, the series stops and the decision returns to the owner
  (D99.11). On the same day the owner decided that the transparency is real
  alpha in the engine, not a key by colour, and that the result is a general
  clip with a transparent background, usable over any background. PR-114
  measured on 2026-12-04: none of the three stop conditions of D99.11 is met
  (Implementation notes of PR-114).
- Date: 2026-12-04
- Supersedes: —
- Extends, each with an `Amended by` line written in the pull request that
  brings it into force, so that no accepted ADR states an alpha before the
  measurement of PR-114 has borne it out:
  - D35: the step from `0.35` to `0.36` and the frozen `0.35` schema
    (PR-115).
  - D50 (50.4: the image of a video node may carry alpha; 50.5: a second
    decode of a node with alpha, and a PNG with alpha) and D81 (the turn of
    a luma plane) (PR-115); D50 (50.7: `SetVideoAsset` refuses a node with
    alpha) (PR-118).
  - D51 (51.4: the alpha of a sought frame; 51.6: a parity record of the
    alpha composition) (PR-116).
  - D87 (87.1: a second stream of a node with alpha; 87.2: the alpha of a
    bitmap is no longer always 255; 87.6: its gates) (PR-117).
  - D46: one tool, and `alpha` in `add_node` and `describe_document`
    (PR-118).
- Related: D03, D07, D14, D33, D34, D42, D49, D55, D56, D58, D64, D66, D71,
  D72, D75, D76, D79, D82, D88, D89 (89.2), D92, D97. D79, D81, and D97 are
  `Proposed` in the index although their code is on `main`; this ADR builds
  on what `main` does.

## Context

A host's video editor cuts an object out of a clip and needs the result as an
ordinary element of the film: over any background (an image, another video, a
colour), moved and scaled like any node, and above another element that lies
over the original clip.

What the repository fixes, read from `main` at `1a0d4c6` (every package at
`0.17.1`, schema `0.35`) on 2026-12-04:

- **A video node is an image of the host's pixels** (D50.4): an `<img>` that
  takes a PNG for each frame, or a canvas that takes a bitmap while the
  Player plays (D87.4). The Producer decodes each node with one process of
  the pinned FFmpeg to packed RGB and writes a PNG of colour type 2
  (`encodePng` in `packages/producer/src/video.ts`, the arguments in
  `packages/producer/src/ffmpeg.ts`). The Player decodes with WebCodecs and
  converts by FFmpeg's own arithmetic; a sought frame is a PNG of packed RGB
  (`packages/player/src/video.ts`), and a playing frame is a bitmap whose
  alpha is 255 in every pixel (`shownRgba` in
  `packages/player/src/convert.ts`). No frame a host supplies to a video node
  has an alpha today.
- **The Player shows H.264 only** (D79.2), and H.264 carries no alpha.
- **The engine keys by colour** (D72): the effect `chroma-key` turns a pixel
  transparent by the difference of its green or blue channel over the other
  two. A cut-out painted over a screen and keyed cannot hold an object of
  the key colour, and its soft edge comes back as the key estimates it, not
  as it was cut; the key is green or blue only (D72.3).
- **A mask is a shape or a still image, and a matte is a sibling shape**
  (D75), because the pinned Chromium paints no `<foreignObject>` in an SVG
  mask. Neither can follow a moving outline.
- **The frame of a node is chosen from its asset's own frame timestamps**
  (`sourceFrameIndex`, D49.5) at the source time of the node's time map
  (D82.1), an integer computation both hosts share. There are no linked
  clips, so two nodes cannot be kept on the same frame by a rule.
- **A page already keeps alpha where no node covers it** (D89.2): a frame of
  `renderFrames` and a PNG or WebP still of a transparent document are RGBA,
  and every video job draws the document over white.

So the alpha must reach the page inside the frame the host already supplies,
it must come from H.264, and it must be chosen by the same index as the
picture.

## Decision

> D99: Schema `0.36` gives every video node `alpha`: none, or a second video asset whose luma is the alpha of the picture, frame for frame. Both hosts refuse a pair whose frames or shown sizes differ, merge the two decoded frames into straight RGBA by one shared function before the frame reaches the page, and supply it as today: a PNG, or a bitmap while the Player plays. The tree, the time map, the containers, and the exported MP4 do not change.

### D99.1 Schema `0.36` and the step from `0.35` (PR-115)

- A video node gains `alpha` right after `assetId`, a closed union as `matte`
  is: `{ kind: 'none' }`, or `{ kind: 'video', assetId }`, where `assetId`
  names an asset of type `video`.
- Validation: a missing asset is `unresolved-asset-reference` and an asset of
  another type is `asset-type-mismatch`, both at `…/alpha/assetId`, as for
  `assetId`. No new code in `@kadrion/schema`. The same asset as picture and
  as alpha is not a special case.
- `alpha` excludes nothing: it stands with `fit`, `focus`, `crop`,
  `cornerRadius`, `effects`, `mask`, `matte`, a blend mode, speed, reverse,
  and a freeze frame. Sound comes from the picture's asset alone; the alpha
  asset's sound is never heard and it needs none.
- `step035To036` gives every video node `alpha: { kind: 'none' }` after its
  `assetId`, in every scene and among the children of a group, and sets
  `schemaVersion`. A definition holds no video (D76). Every frame stays what
  it was. The schema of `0.35` is kept as `v0-35`.
- A key the schema does not name stays `unknown-field`. There is no key for
  an inverted alpha, a threshold, premultiplied colour, or another channel.

### D99.2 What an alpha asset is

- An asset of type `video` like any other (D14): content-addressed, resolved
  and verified by the host's resolver, read by path in the Producer (D64),
  and subject to every rule of D79.2 and D79.3 (H.264, 8-bit 4:2:0,
  progressive, a colour description the Player accepts, the containers of
  D79.2). No new asset type.
- **Alpha is the decoded luma byte, used as it is**: 0 is transparent, 255 is
  opaque. No conversion of range and no arithmetic, so no rounding rule.
  Chroma is not read.
- **The bitstream must state full range**, the flag D79.3 reads. A
  limited-range file could never reach 0 or 255, so it is refused (D99.3)
  instead of shown almost right. A host encodes its grey matte with
  full-range luma and the full-range flag; the recipe of the reference
  fixture is the recipe of the host guide.
- H.264 is lossy, so a flat 0 or 255 of the matte may come back a few levels
  off. The engine applies no dead zone; the quality of the encode is the
  host's. PR-114 records what the reference recipe gives.

### D99.3 The pair and its refusal (PR-115, PR-116)

A node with alpha names a pair. Before the first frame both hosts check, by
one function of `@kadrion/renderer-dom` beside `orientedSize`, that the alpha
asset fits the picture's asset:

| Reason          | What must hold                                                  |
| --------------- | --------------------------------------------------------------- |
| `frames`        | the same number of frames                                       |
| `time-base`     | the same time base                                              |
| `timestamps`    | every presentation timestamp equal, in order                    |
| `last-duration` | the same duration of the last frame                             |
| `size`          | the same shown size, each after the turn of its container (D81) |
| `range`         | the alpha asset is full range                                   |

- A pair that fails is refused with **`video-alpha-invalid`**, a new code of
  `PlayerErrorCode` and `ProducerErrorCode`, with every reason found and the
  alpha asset's ID and content hash. The Producer refuses in `prepareVideos`,
  before a page opens; the Player refuses on a load and on every update of
  the document, where it checks source ranges (`checkSourceRanges`).
- **A smaller alpha is not scaled up.** Scaling would need a filter pinned in
  both hosts and has no use case yet: a host can scale its matte once when it
  encodes it.
- The two files may differ in everything else: container, bit rate, the
  places of IDR pictures, B-frames, the display matrix (each is turned by its
  own).
- Equal timestamps make the source duration equal, so the source range of a
  node (D49.6) is checked against the picture's asset alone.
- `@kadrion/player` exports `inspectVideoAlpha(colour, alpha)`, which returns
  the two verdicts of `inspectVideo` (D79.4) and the reasons above, so a host
  checks a pair before it writes a document.

### D99.4 One index, one merge (PR-115)

- The index of a frame is `sourceFrameIndex` over the **picture's**
  timestamps at the source time of the node's time map, computed once; the
  same index is read from the alpha asset. By D99.3 it is the frame of the
  same presentation time. Speed, reverse, a freeze frame, a trim, a split, a
  range job, and a seek change only the source time, so they need nothing.
- Both hosts turn the picture's RGB by its matrix and the alpha's luma by its
  own (D81), then write `R, G, B, A` per pixel by one function of
  `@kadrion/renderer-dom`. The result is straight alpha: colour bytes are not
  multiplied and not cleared where alpha is 0.
- A node without alpha takes the path of `v0.17.1` and gets the same bytes.

### D99.5 The Producer (PR-115, amends D50.5)

- `prepareVideos` probes every asset a node names as picture or as alpha, and
  reads the colour range of an alpha asset, which the probe does not hold
  today.
- A node with alpha has a second decoder: a second process of the pinned
  FFmpeg over the alpha asset that returns the luma plane as it was decoded,
  `width × height` bytes a frame, with no conversion of range. PR-114 fixes
  its arguments by measurement. It starts, seeks back, starts late, and skips
  ahead by the rules of D82.5, D88.3, and D97 with its own IDR pictures, and
  keeps its own window of luma frames.
- `encodePng` writes colour type 6 for a node with alpha and colour type 2
  otherwise.
- Manifests: `video.sources` lists an alpha asset as it lists any video asset
  a node uses. Two additive fields beside `video.decodeArgs` and
  `video.seekArgs`, `video.alphaDecodeArgs` and, once an alpha decoder
  started by a seek, `video.alphaSeekArgs`, are written only for a document
  with a node with alpha. `MANIFEST_VERSION` stays 3 and
  `EXPORT_MANIFEST_VERSION` stays 7.
- A segment key (D92.1) hashes the document's object of every node a frame's
  state lists and the `{ id, contentHash }` of every asset that object names,
  found by value. So another alpha asset changes the keys of the segments
  whose frames evaluate the scene of its node, and no others, with no new
  code; a test holds it.
- **The export stays opaque** (D07): an MP4 is the page drawn over white, as
  D89.2 says. `renderFrames` and a PNG or WebP still of a transparent
  document keep the alpha of a video where nothing lies under it.

### D99.6 The Player (PR-116 and PR-117, amends D51.4, D87.1, D87.2)

- **Until PR-116.** From PR-115 the Player refuses a document with a node
  with alpha, by the precedent of D50.6, so it never shows a cut-out as an
  opaque clip. PR-116 replaces the refusal.
- **Load.** The alpha asset is resolved, verified, read, and checked for
  decoding like any video, then the pair is checked (D99.3).
- **A sought frame (PR-116).** The planes of both assets come from the cache
  of D82.4, keyed by content hash as today, so a picture shared with an
  opaque node is decoded once. The PNG frames kept for a repeated seek are
  keyed by content hash alone today; they are keyed by the pair, since one
  picture may be shown with and without alpha. The PNG is colour type 6.
- **A playing frame (PR-117).** A node with alpha that is not reversed has a
  second stream (D87.1) over the alpha asset, asked for the same indices.
  One job goes to a worker with both frames; the worker writes the luma
  where it wrote 255. A worker makes its bitmap today with
  `premultiplyAlpha: 'none'` and `colorSpaceConversion: 'none'`; the options
  of a bitmap with alpha are those PR-114 measures as equal to the image. A
  reversed clip keeps the path of a sought frame, as D87.1 says. Between
  PR-116 and PR-117 a playing node with alpha takes that path too: a message
  already carries bytes for one node and a bitmap for another.
- The messages to the page keep their shape, so protocol version 3 stays
  (D87.3). `applyVideoFrames` does not change.
- Cost: one more `VideoDecoder` and its queue of frames for each playing node
  with alpha, one more luma plane in each job, and the planes of the alpha
  asset in the cache of 256 MiB.

### D99.7 What a transparent video node meets

| Feature                                       | Verdict                                                                |
| --------------------------------------------- | ---------------------------------------------------------------------- |
| `fit`, `focus`, `crop`, `cornerRadius`        | unchanged; one test each in the reference composition                  |
| position, scale, rotation, flip, animations   | unchanged                                                              |
| opacity                                       | unchanged; multiplies the alpha; tested                                |
| blend mode (D75)                              | unchanged; tested at a soft edge                                       |
| `mask` (shape or image), `matte` (shape)      | unchanged; multiplies the alpha; tested                                |
| effects of CSS filters (D71)                  | unchanged; a shadow now follows the outline of the alpha; tested       |
| effects of SVG filters (D72)                  | a glow follows the alpha; each kind is tested before it is promised    |
| clip and scene transitions (D56, D66)         | unchanged; a fade and one clipping transition tested                   |
| transparent clear (D89.2)                     | the frame keeps the video's alpha; tested                              |
| sound, volume, fades                          | from the picture's asset alone                                         |
| a template input of one asset of a pair (D58) | not a special case; the pair is checked on load                        |
| a playing frame of a scaled clip (D87.6)      | measured; a gate at zero, or a known difference as D87 records its own |

### D99.8 Commands and tools (PR-118, amends D50.7 and D46)

- **`SetVideoAlpha { nodeId, alpha }`**, tool `set_video_alpha`: `alpha` as
  the document stores it, as `SetNodeMatte` takes `matte`. Its inverse is the
  same command with the value before; the same value changes nothing. The
  asset must exist and be a video. The bus needs the media facts of both
  assets and refuses with `media-facts-missing`, or with
  `video-alpha-invalid`, a new code of `EditorErrorCode` too, when their
  durations differ. That check is necessary, not sufficient: the facts of
  the bus hold a duration and no timestamps (D49.6), and the full check is
  the hosts' (D99.3).
- **`SetVideoAsset` on a node with alpha is refused** with
  `video-alpha-invalid`: an alpha belongs to one picture. A caller clears the
  alpha, sets the asset, and sets the new alpha in one transaction, undone
  as one step.
- Carried by construction, each with a test: `SplitClip` and a freeze frame
  (both halves keep the alpha), `JoinClips` (clips with different alphas are
  `clips-not-joinable`, since the second is not what a split would make,
  D55), `TrimClipStart`, `TrimClipEnd`, `SetClipSpeed`, `SetClipReverse`,
  `SetVideoSource`, `DuplicateNode`, and `RemoveAsset` (an alpha asset in use
  is `asset-in-use`, since the validator finds every use).
- A video node given to `add_node` carries `alpha` as every key of the
  document, and the description of `add_node` states it; `describe_document`
  states the alpha of a video node.
- The catalogue grows by one tool (108 to 109 command tools, 114 to 115
  tools): its definition, its name in `run_transaction`, and `alpha` in the
  video node of `add_node`. A test pins the growth to those three, as the
  test of the flip of D89.3 does, and PR-118 records the characters in the
  amendment of D46.

### D99.9 What is measured and gated (PR-114 first)

- **The luma.** The luma plane the Producer reads equals the Y plane
  WebCodecs returns, for every frame of the reference pair, in MP4 and
  Matroska and for a turned alpha. Gated at zero differing bytes.
- **The merged frame.** The RGBA of the Player's sought path, of a worker of
  a stream, and of the Producer are equal for every frame. Gated at zero.
- **The page.** The parity of D33 on a new reference composition, at its
  golden times, with the thresholds of D34.1 and D51.6: zero differing pixels
  and zero channel difference.
- **A playing frame at the clip's own size** equals the sought frame of the
  same time, over each background. Gated at zero. PR-114 measures it first,
  as a bitmap with alpha on a canvas against an image of the same RGBA PNG;
  if it is not zero, the work stops (D99.11).
- **A playing frame of a scaled clip.** Measured as D87.6 measured it. D87
  recorded that a playing frame of a clip scaled by a ratio that is not an
  integer differs from the sought frame by its filter; the same rule holds
  here: a gate at zero if every row is zero, otherwise a recorded difference,
  with the sought frame and the export as the reference.
- **No bleed.** A fixture whose transparent pixels are one saturated colour
  and whose opaque pixels another, scaled down and up: no channel of the
  hidden colour in the capture beyond the threshold PR-114 records.
- **Nothing else moves.** Every golden PNG keeps its bytes; golden manifests
  change in the three fields of D42 alone; a document without alpha writes
  the frames and the MP4 bytes of `v0.17.1`.

### D99.10 Not included

Alpha in the exported MP4 or any other video output; VP9, HEVC with alpha,
or any codec but H.264; one packed file of picture and alpha; a video as the
mask or the matte of another node (D75 stands); an alpha asset smaller than
its picture; a key by colour or by brightness beyond the effect of D72; the
removal of the old background's colour from a soft edge; a dead zone of the
alpha; linked clips; making the alpha: finding the object in a clip is the
host's.

### D99.11 The series, its condition, and the release

- **The pull requests.** PR-113: this ADR and its roadmap rows. PR-114: the
  measurement. PR-115: schema `0.36`, the shared check and merge, and the
  Producer. PR-116: the Player's sought frames. PR-117: the Player's playing
  frames. PR-118: the command and its tool. PR-119: the host guide, a
  showcase, and the release. Their rows and acceptance criteria are in the
  [roadmap of phase six](../roadmap/phase-6.md).
- **The condition of the acceptance.** PR-114 changes no schema, runtime
  build, renderer, or Player dist tree. It measures, in the pinned
  container, what this decision rests on: a bitmap with alpha on a canvas
  against an image of the same RGBA PNG, the luma bytes of the pinned FFmpeg
  against those of WebCodecs, the bleed of a hidden colour, and what the
  reference recipe does to a flat 0 and 255. It writes the numbers into this
  ADR. If the luma is not byte for byte, if a clip at its own size is not
  pixel for pixel, or if the hidden colour bleeds, the series stops before
  PR-115 and the decision returns to the owner; no pull request works around
  a failed measurement.
- **The schema number.** Another proposal, not yet accepted, asks for the
  next schema step too. The step that lands first is `0.36`. If it is the
  other one, this step is `0.37` (`step036To037`, the frozen `v0-36`), and
  the number of the release follows by the same rule; the pull request that
  lands second says so and amends this section.
- **The release.** PR-119 sets every package to `0.18.0` for the release
  `v0.18.0`, whose tag the owner pushes from `main`.

### D99.12 Not decided here

- A check of a pair from the command line, for a host whose backend makes
  the alpha asset and has no browser for `inspectVideoAlpha`: the command
  `kadrion inspect` (D79.6) with a second file. It enters PR-119 only if the
  owner asks for it; until then a host without a browser learns of a wrong
  pair from the Producer's refusal.

## Alternatives considered

- **One packed file, the alpha beside or under the picture.** One decoder
  and no pair to check. But the coded picture of a 1080 × 1920 clip doubles
  to 4.1 megapixels, above the frame size of level 4.x, so every such file
  needs level 5 or more. The size of the picture is then no longer the size
  of the file in `fit`, `crop`, `focus`, media facts, and `inspectVideo`, and
  a key must say so. The picture is encoded again, so the cut-out is no
  longer the bytes of the original clip under it, and the Player's cache
  cannot share them. The decoded pixels are the same in both designs: twice
  the picture.
- **A key by colour**, the cut-out painted over a green or blue screen and
  keyed by the effect of D72. Declined by the owner; soft edges and objects
  of the key colour fail.
- **A video as a mask or a matte.** The pinned Chromium paints no HTML in an
  SVG mask (D75), and two nodes have no rule that keeps them on one frame.
- **Limited-range luma, expanded.** Needs a rounding rule in both hosts and
  gains nothing a host cannot do when it encodes.
- **Luma used whatever the flag says.** One check fewer, but a limited-range
  file would show an object 92% opaque with no error.
- **A smaller alpha scaled by the engine.** A new filter to pin and to gate,
  with no use case.
- **`alphaAssetId` with `null`.** The schema writes absence as a union with
  `kind: 'none'`.

## Consequences

- `@kadrion/schema`: the key, the step, `v0-35`. `@kadrion/renderer-dom`: the
  check of a pair, the merge, and the turn of a plane of one byte a pixel,
  as host helpers; the tree it builds does not change. `@kadrion/producer`,
  `@kadrion/player`: as above, and one error code each. `@kadrion/editor-sdk`,
  `@kadrion/ai-sdk`: one command, one error code, and one tool.
  `@kadrion/runtime` evaluates nothing new; its build changes because it
  holds the schema, so Q14 reopens and parity is measured again.
  `@kadrion/test-fixtures`: recipes for an alpha pair, made by the pinned
  FFmpeg and never committed, and one reference composition.
- A node with alpha costs a second decode in each host. In the Producer a
  node shown backwards keeps a second window, of one byte a pixel.
- Where the picture is the original clip, a soft edge keeps some of the old
  background's colour. Over the same clip it cannot be seen; over another
  background it can. A host that minds supplies its own picture asset.
- Released as `v0.18.0` (D99.11).

## Verification

- `packages/schema`: the step on a full, a minimal, and a nested document;
  the two reference errors at `alpha/assetId`; an unknown key in `alpha`.
- `packages/renderer-dom`: the check of a pair, one case for each reason and
  all at once; the merge and the turn of a luma plane.
- `packages/producer/test/video.test.ts`, with decoders that log their
  reads: the same index asked of both decoders forwards, backwards, at a
  freeze frame, after a late start, and after a skip ahead; a PNG of colour
  type 6 only for a node with alpha; the manifest's additive fields.
  `packages/producer/test/segment-keys.test.ts`: the segment keys of D99.5.
- `packages/player`: the pair refused on load and on update; the kept frames
  of one picture with and without alpha; a worker's job with and without
  alpha.
- `packages/editor-sdk`, `packages/ai-sdk`: `SetVideoAlpha` with undo and
  redo, every command of D99.8, the catalogue's counts and growth.
- `tests/pinned/alpha.pinned.test.ts`, a new required pinned file, in the
  pinned container: every gate of D99.9, golden frames of the reference
  composition, both hosts refusing each wrong pair with the same reasons, an
  MP4 drawn over white, and a frame of a transparent document that keeps the
  alpha.
- `tests/pinned/goldens.pinned.test.ts` passes with every golden PNG as
  committed.

## Implementation notes (PR-114)

PR-114 is the measurement of D99.11. It changes no schema, runtime build,
renderer, or Player dist tree. It adds two fixture recipes to
`@kadrion/test-fixtures`, a required pinned file,
`tests/pinned/alpha-probe.pinned.test.ts`, and its helper
`tests/pinned/alpha-probe.ts`. The readings below are those of the pinned
container (the image of D26.2, Chromium 153.0.8010.12, the pinned FFmpeg
`n8.1.3-20260921`, four processors) with the file run alone. Every count of
bytes, pixels, and levels below was the same in each of the last four runs;
the times are those of the last three, on a machine that did nothing else.
The file writes its records to `.kadrion-out/alpha-probe/`: `luma.json`,
`range.json`, `recipe.json`, `canvas.json`, `bleed.json`,
`cost-producer.json`, and `cost-player.json`.

- **The stop conditions of D99.11.**

  | Stop condition                                | Measured                                                                                               | Verdict     |
  | --------------------------------------------- | ------------------------------------------------------------------------------------------------------ | ----------- |
  | The luma is not byte for byte                 | 0 differing bytes in the 600 frames of eight files, by the path of a sought frame and by a stream      | **not met** |
  | A clip at its own size is not pixel for pixel | 0 differing pixels and 0 levels in all 36 rows, with each of the three options of `createImageBitmap`  | **not met** |
  | The hidden colour bleeds                      | 0 levels of the hidden colour in all 10 rows of exact pixels, at five sizes, in the image and a canvas | **not met** |

  No stop condition is met, so the series goes on to PR-115. Each of the
  three is a gate at zero in the pinned file from now on. No fact this
  decision states was contradicted. Three were made more exact below: where
  the Producer reads the colour range (**For PR-115**), the options of a
  bitmap with alpha (**For PR-117**), and how far a flat 0 moves beside a
  soft edge (D99.2).

- **The fixtures**, made by the pinned FFmpeg with every assembly off, checked
  by their hashes (`makeAlphaFixture`, `makeHiddenColourFixture`) and never
  committed. Both have the frames, time base, timestamps, last duration, and
  size of `VIDEO_FIXTURE`, so each pairs with it and with the other (D99.3).
  - `ALPHA_FIXTURE`,
    `sha256:3539a8abbf9f2125a903c7f2dbd5c797f088e61617f07db6d992f1b591c93363`,
    10 039 bytes: a grey matte of 320×180, 75 frames. Rows 0 to 143 hold a
    disc of radius 50 with a soft edge of 8 pixels that moves right by 2.4
    pixels a frame, 255 inside and 0 outside; rows 144 to 159 a ramp of every
    level; below them a flat 0 on the left and a flat 255 on the right. Its
    recipe, `alphaFixtureArguments`, is the recipe of D99.2 for a host:
    `libx264`, `-pix_fmt yuv420p`, and **`-color_range pc`**. Without that
    argument the pinned FFmpeg squeezes a grey source into 16 to 235 and
    writes no flag; with it the luma keeps its levels and ffprobe reads
    `color_range=pc` (`pix_fmt=yuvj420p`).
  - `HIDDEN_COLOUR_FIXTURE`,
    `sha256:231a0aa7e73f1984d0fddd2be05879ff558fe146a6e76bef4f5acc75d7a6a841`,
    28 049 bytes: a picture that is `#00ff00` wherever the matte is above 0
    and for at least 8 pixels around, and `#ff00ff` elsewhere, so every
    magenta pixel lies under an alpha of 0.
- **The probe of the page.** No package knows alpha yet, so the frames reach
  the render page as the Player sends them. The host page of a conformance
  host posts the message of a seek (protocol version 3) with video frames of
  the probe's own, PNG bytes for the path of D51 and a bitmap for the path of
  D87, and the page's own agent and `applyVideoFrames` show them. A bitmap is
  made in a worker that runs the text of the Player's built worker bundle
  with another `onmessage`, which writes a luma plane where the conversion
  wrote 255 and calls `createImageBitmap` with the option asked for. Planes
  are read by the built Player's own `readVideo`, run cache, and
  `VideoStream`.
- **The luma (D99.5, D99.9).** The arguments of the alpha decoder,
  `alphaDecodeArgs` of the helper, are the Producer's own of a decode with
  the plane taken in place of the conversion to RGB:

  ```text
  -nostdin -v error -threads 1 -noautorotate -i <input> -map 0:v:0
  -fps_mode passthrough -vf extractplanes=y -f rawvideo pipe:1
  ```

  and, started by a seek (`alphaSeekArgs`), with `-seek_timestamp 1` and
  `-ss <start>` before `-i`, as `video.seekArgs` has them. A frame is
  `width × height` bytes. The differing bytes of all 75 frames against the Y
  plane WebCodecs gives, the same by the path of a sought frame (the run
  cache of D82.4) and by one stream across both IDR samples (D87.1):

  | Arguments of the plane              | Six files flagged full range | The matte encoded in limited range |    The picture fixture |
  | ----------------------------------- | ---------------------------: | ---------------------------------: | ---------------------: |
  | **`-vf extractplanes=y`**           |                            0 |                                  0 |                      0 |
  | `-pix_fmt yuv420p`, its first plane |                            0 |                                  0 |                      0 |
  | `-pix_fmt gray`                     |                            0 |             4 303 289 of 4 320 000 | 4 297 514 of 4 320 000 |

  The six files are the alpha fixture as MP4, fragmented MP4, MOV, and
  Matroska, and turned by 90° and by 180° with a mirror (D81); a turned file
  is compared as decoded, before either host turns it. `-pix_fmt gray`
  stretches the luma of a file that is not flagged full range, so it must
  not be used; `extractplanes=y` converts nothing whatever the flag says and
  writes one byte a pixel. After a seek to `1.000000` the 50 frames from the
  IDR sample at 1 s are equal too.

- **The colour range (D99.2, D99.3).** What ffprobe states for the stream,
  what it states for the first decoded frame, and the flag of the bitstream
  that the Player reads (D79.3):

  | File                                                                   | ffprobe, stream | ffprobe, frame | The Player                  |
  | ---------------------------------------------------------------------- | --------------- | -------------- | --------------------------- |
  | The alpha fixture                                                      | `pc`            | `pc`           | full range                  |
  | The alpha fixture, its flag cleared in the bitstream (`h264_metadata`) | `tv`            | `tv`           | not full range              |
  | The picture fixture                                                    | `unknown`       | `unknown`      | not full range              |
  | The picture fixture, the flag set in the bitstream                     | `pc`            | `pc`           | full range                  |
  | The same in Matroska                                                   | `pc`            | `pc`           | full range                  |
  | The alpha fixture in Matroska, its flag cleared in the bitstream alone | `pc`            | `tv`           | refuses `video-unsupported` |

  The flag agrees wherever the Player shows the file. **For PR-115:** in
  Matroska the stream's entry is the container's statement, so the last file
  is `pc` for the stream although its bitstream says limited. The Player
  refuses that file by D79.3; the Producer has no such refusal. The
  Producer's probe is therefore to read the range of a decoded frame
  (`-read_intervals %+#1 -show_entries frame=color_range`), which is the
  bitstream's flag in all six files, so that the reason `range` means the
  same in both hosts; the pinned file gates it. Both hosts then refuse the
  last file: the Player as `video-unsupported`, before a pair is checked,
  and the Producer with the reason `range`.

- **The canvas against the image (D99.9).** One clip over a white page, a
  colour (`#203040`), an image, and another video (an image when sought, a
  canvas when playing), captured once with the frame as a PNG of colour type
  6 in the image and once for each option of `premultiplyAlpha` (`none`,
  `premultiply`, `default`) as a bitmap on the canvas; `colorSpaceConversion`
  is `none`. The frames are frames 12 and 40 of the picture fixture merged
  with the luma of the alpha fixture, and a table of 256×256 with every
  level of a colour at every alpha.

  | Clip                                                       | Rows | Differing pixels | Largest difference |
  | ---------------------------------------------------------- | ---: | ---------------: | -----------------: |
  | At its own size                                            |    8 |                0 |                  0 |
  | At its own size, every level of a colour at every alpha    |    4 |                0 |                  0 |
  | At its own size, opacity 0.5                               |    8 |                0 |                  0 |
  | At its own size, blend mode `multiply`                     |    8 |                0 |                  0 |
  | At its own size, a drop shadow                             |    8 |                0 |                  0 |
  | At half its size                                           |    8 |                0 |                  0 |
  | At twice its size                                          |    8 |                0 |                  0 |
  | `cover` in a box of 160 by 160 (scaled by 8/9 and cropped) |    8 |   5 589 to 6 730 |           57 to 65 |

  Every row reads the same for the three options. The 36 rows at the clip's
  own size are gates at zero for each option; the rows of a scaled clip are
  recorded, as D87.6 recorded its own. So by D99.9 the rule of D87 holds
  here unchanged: a playing frame of a clip scaled by a ratio that is not an
  integer differs from the sought frame by its filter (of the 25 600 pixels
  of the box, where D87 measured 8 554 to 9 222 and 57 levels on an opaque
  clip), and the sought frame and the export stay the reference. The image
  itself equals source-over in exact arithmetic over white and is within one
  level of it over the colour. The measure can fail: the same frame on the
  canvas with every alpha at 255 differs from the image in 46 912 pixels, by
  up to 223 levels. **For PR-117:** the options of a bitmap with alpha are
  the ones a worker has today, `premultiplyAlpha: 'none'` and
  `colorSpaceConversion: 'none'` (D99.6); `premultiply` gives the same pixels
  and costs more (below).

- **The bleed (D99.9).** A frame with `#ff00ff` under every alpha of 0 and
  `#00ff00` elsewhere, over black and over `#00ff00`, at its own size, half,
  three quarters, twice, and `cover` at 8/9: the most red or blue of any
  pixel of the capture. With exact pixels (the matte before its encode) it
  is **0** in all 10 rows, in the image and in the canvas of each option.
  With the pixels both hosts decode (frame 20 of the two fixtures, merged)
  it is 1, in up to 58 277 pixels, where the decode itself left up to 3
  levels of red or blue in a shown pixel before any page. **The threshold**
  D99.9 asks for is therefore 0 for exact pixels, and for decoded pixels no
  more than the decode left in a shown pixel (3 for this fixture). The
  measure can fail: with the hidden colour under an alpha of 8 it reads 8 in
  the image and in every canvas.
- **The recipe and a flat 0 and 255 (D99.2).** The alpha fixture as decoded
  against its matte before the encode (`-crf 20`, 4 320 000 bytes):
  - A frame that is 0 everywhere, and one that is 255 everywhere, come back
    exact (25 frames each, encoded by the same recipe).
  - The flat halves beside other content: every 0 is exact; 100 of 240 000
    pixels of 255 are 254. The ramp: no level moves by more than 1, and it
    still reaches 0 and 255.
  - The band of the moving disc: 32 993 of 2 664 798 pixels of 0 are above
    0, the highest 13; 27 129 of 589 215 pixels of 255 are below it, the
    lowest 241; the largest difference of any level is 18, in the soft edge.
    In frames 0, 20, 40, and 74 a pixel of 0 reads at most 11, 8, 4, and 5
    at 1, 2, 3, and 4 pixels from the nearest pixel the matte had above 0,
    and at most 1 from 5 pixels on.
  - By quality, for the whole fixture: `-crf 20`, 10 039 bytes, a 0 reads at
    most 13 and a 255 at least 241; `-crf 12`, 15 304 bytes, 8 and 248;
    `-crf 4`, 25 637 bytes, 6 and 249.

  So "a few levels off" (D99.2) is exact for flat areas, where it is at
  most 1, and understates the pixels within 4 pixels of a moving soft edge,
  where the reference recipe leaves up to 13 levels of alpha on what the
  matte had as 0. The engine applies no dead zone (D99.10); the host guide
  of PR-119 states these numbers beside the recipe.

- **The cost at 1080 × 1920** (a pair of 75 frames at 25 fps with a key
  picture every second, encoded for the cost alone; the ranges are those of
  three runs). In the Producer:

  | What                                                        |                        Reading |
  | ----------------------------------------------------------- | -----------------------------: |
  | The picture decoded to RGB, alone                           |        13.4 to 15.5 ms a frame |
  | The luma plane decoded, alone                               |          3.7 to 4.1 ms a frame |
  | Both processes at once, wall time                           |        15.4 to 23.6 ms a frame |
  | Peak resident memory, the picture's process and the alpha's |     148 to 172, 112 to 124 MiB |
  | A frame held: RGB, luma, merged RGBA                        |          5.9, 2.0, and 7.9 MiB |
  | The merge of a frame, a plain loop                          |                11.8 to 13.3 ms |
  | A PNG of colour type 2 of the frame (`testsrc2`)            | 37.9 to 38.4 ms, 453 548 bytes |
  | A PNG of colour type 6 of the same frame with the alpha     | 48.7 to 53.3 ms, 668 306 bytes |
  | A frame of `renderFrames` today, the clip opaque            |                  342 to 358 ms |

  The second decoder runs beside the first and adds 0.3 to 8.1 ms of wall
  time to a frame. By the sum of the parts (the decode, the merge, the
  larger PNG, and the 5 to 13 ms more the page takes for it, below), a node
  with alpha adds 27 to 44 ms to a frame of about 350 ms; the whole is
  measured from PR-115.

  In the Player, on four processors and so two workers, every frame played
  once as fast as it comes (a stream that converts six frames ahead; with
  alpha a second stream asked for the same indices, both planes in one job;
  the bitmap copied and shown on a canvas), three passes after one to warm:

  | What                                                 | Frames per second | A frame in a worker: conversion, alpha written, bitmap made (ms) |
  | ---------------------------------------------------- | ----------------: | ---------------------------------------------------------------- |
  | Decoded only, the picture                            |        177 to 248 | —                                                                |
  | Decoded only, the picture and the alpha              |        139 to 170 | —                                                                |
  | Played opaque, the Player's own pool                 |      17.7 to 21.1 | —                                                                |
  | Played opaque, the probe's workers                   |      15.9 to 21.6 | 85 to 90, 0.6 to 0.8, 5.1 to 5.9                                 |
  | Played with alpha, `premultiplyAlpha: 'none'`        |      18.4 to 20.2 | 87 to 89, 3.6 to 4.0, 5.0 to 5.6                                 |
  | Played with alpha, `premultiplyAlpha: 'premultiply'` |      17.4 to 19.5 | 88 to 92, 3.6 to 3.7, 7.6 to 8.1                                 |

  The rate is bound by the conversion in the workers, not by the decoders:
  two decoders still give 139 frames per second or more. Alpha adds about 4
  ms to the 85 to 92 ms of a job, and with `none` nothing to the bitmap; the
  rate with alpha lies inside the spread of the opaque rows. Neither reaches
  24 frames per second in this container: every frame is converted here,
  where the Player's clock of D87 (23.4 at 1080p) passes over a frame it has
  no time for. A held frame of a stream is 3.0 MiB of planes, and 2.0 MiB
  more for the luma of the alpha. The proportional set size of Chromium, 590
  to 600 MiB idle, peaked at 747 to 765 MiB with one decoder and 868 to 943
  MiB with two when nothing was converted, and at 736 to 894 MiB in the
  played rows, with no difference between opaque and alpha beyond their
  spread. The page takes a frame, from the message to its answer, in 23 to
  24 ms as a PNG of colour type 2 and 29 to 35 ms as one of colour type 6,
  and in 66 to 77 ms as a bitmap, opaque or with alpha, the worker of the
  probe that makes it included.

  The times vary with what else the machine does: in three earlier runs
  beside another job the played rows read 8 to 16 frames per second and the
  conversion up to 200 ms. They are a record, not a gate.

- **Not measured here.** The merge of D99.4 and the turn of a luma plane are
  functions of PR-115, so the gate "the merged frame" of D99.9 is measured
  in its parts (the luma, and the RGB that D87.6 gates) and as a whole from
  PR-115. Masks, mattes, transitions, and the effects of SVG filters on a
  node with alpha (D99.7) wait for the reference composition. The rate under
  the Player's own clock waits for PR-117; a host's machine is not this
  container.

## Implementation notes (PR-115)

PR-115 brings D99.1 to D99.5 into force: schema `0.36`, the check of a pair
and the merge in `@kadrion/renderer-dom`, and alpha in the Producer. The
readings below are those of the pinned container (the image of D26.2,
Chromium 153.0.8010.12, the pinned FFmpeg `n8.1.3-20260921`). The runtime
build is `sha256:b08af6e7b69bbff80178b49570ffbfca44f96370b2a9b22224bcbc985cd16593`.
`tests/pinned/alpha.pinned.test.ts` writes its records to
`.kadrion-out/alpha/`: `merged.json`, `golden-comparison.json`,
`pairs.json`, and `export.json`.

- **The schema.** `alpha` stands after `assetId` in a video node and is
  required. `step035To036` writes `{ "kind": "none" }` there for every video
  node of scenes and groups; a definition holds no video node, so the step
  leaves definitions as they are. A document of `0.35` that carries an
  `alpha` is refused as `0.35` refuses any unknown field. The pair
  `migration-0-35-to-0-36` is the video composition before and after, and
  the corpus `compatibility/v0-36` is the corpus of `0.35` with that one
  field and the reference composition of this decision.
- **The reasons of a pair do not imply each other.** `frames` compares the
  two counts alone. `timestamps` compares the presentation time of every
  frame both assets have as an exact time, not as a number of ticks, and
  `last-duration` compares the two durations the same way, so two files that
  differ in their time base alone are refused with `time-base` alone, and an
  alpha asset that only ends early with `frames` alone. A pair in two
  containers is therefore refused with `time-base` whenever the containers
  count time differently: the picture fixture in MP4 (1/12800) with the
  alpha fixture in Matroska (1/1000) is, although every frame of both is
  presented at the same time. D99.3 lets the two files differ in their
  container; that holds among containers that keep the time base, and the
  rule of the table decides.
- **The range** is that of the first decoded frame, as PR-114 found: ffprobe
  reads `frame=color_range,pix_fmt` of one frame, and only `pc` is full
  range. The same call refuses, with `video-undecodable`, a frame whose luma
  is not one byte a pixel, so a second decoder never reads a plane of
  another size; D99.2 already asks for 8 bits.
- **The refusal.** `ProducerError` carries `details`, the reasons in the
  order of the table, and `asset`, the ID and content hash of the alpha
  asset; both are empty for every other code. Each distinct pair of a
  document is judged once, in document order, after the source ranges.
- **The decoders.** A node with alpha has two streams, each with its own
  process, IDR pictures, and window; one index, computed from the picture's
  timestamps, is read from both side by side. The unit tests of
  `packages/producer/test/video-alpha.test.ts` give the two assets IDR
  pictures at different frames and read the log of both decoders forwards,
  backwards, at a freeze frame, after a late start, and after a skip ahead.
  `video.alphaDecodeArgs` is written for every document with a node with
  alpha, and `video.alphaSeekArgs` once an alpha decoder started by a seek; a
  join keeps both as it keeps `seekArgs`, and parts with and without
  `alphaDecodeArgs` are not parts of one render.
- **The merged frame, as a whole** (D99.9). A cut-out alone in a transparent
  document of its own size, all 75 frames, 57 600 pixels each, a matte with
  all 256 levels: the alpha of the Producer's frame differs from the luma
  byte the pinned FFmpeg decodes in 0 pixels; the colour differs from the
  decoded picture in 0 pixels where the alpha is 255; no pixel of alpha 0
  has a colour; and where the alpha lies between, the colour is the
  picture's within what a capture that holds colour multiplied by alpha in
  a byte can return (at most 127 levels, at an alpha of 1). The frame the
  page is given is exact; the last statement is about the capture, as for
  every transparent frame of D89.2.
- **Each wrong pair** is refused before a page opens, with these reasons: an
  alpha asset of one frame less, `frames`; another timescale, `time-base`;
  every frame one frame later, `timestamps`; a matte at 30 frames a second,
  `frames`, `time-base`, `timestamps`, and `last-duration`; a matte of half
  the size, `size`; a matte encoded in limited range, the alpha fixture with
  its flag cleared in the bitstream, a pair in Matroska with the flag
  cleared in the bitstream alone, and the picture fixture as its own alpha,
  `range`. No file was found that differs in the duration of its last frame
  alone, so `last-duration` alone is held by the unit tests.
- **The export** of a cut-out is the same MP4, byte for byte, with a
  transparent and with a white clear, and its first frame is white where
  the alpha is 0.
- **Nothing else moves.** `goldens:update` wrote all 122 golden PNG files of
  the tree byte for byte as committed, twice, in two containers; each of the
  25 golden manifests changed in `render.schemaVersion`,
  `render.compositionHash`, and `render.runtime.contentHash` alone. The six
  golden frames of the alpha composition and their manifest are new, and
  equal in both passes.
- **Parity measured again** (D33, D51.6) against the golden frames of the
  tree, with the new runtime build and the Player's dist tree
  `sha256:7607559b8da78adde46d74cf6887758b8c4b5e3bcf8a305c934a5f968f6b4312`
  of 91 files (`video-alpha.js` of `@kadrion/renderer-dom` is the new one):
  0 differing pixels and a channel difference of 0 in all five rows of the
  reference composition and in all five of the video composition. The
  record of the alpha composition is PR-116's, when the Player shows it.
- **The pinned run.** All 43 pinned files pass in the container, 410 tests,
  run in four batches on a machine that other work loaded. In its batch,
  the report of peak memory of `tests/pinned/export.pinned.test.ts` ran
  past its 600 seconds under a load average near 8; the file run alone
  passed with all 43 tests.
- **The Player** refuses a document with a node with alpha on a load and on
  an update, before it resolves an asset, with the code it has for video it
  cannot show, `video-unsupported`, and one detail a node, `<id>: alpha`.
  `video-alpha-invalid` enters `PlayerErrorCode` with the check of a pair in
  PR-116.
- **Not in this pull request.** No command or tool: until PR-118 a host
  writes `alpha` with `add_node`, which takes a complete node, or in the
  document it loads, `SetVideoAsset` does not yet refuse a node with alpha,
  and the descriptions of the tools do not name the field. The host guide
  waits for PR-119.

## Implementation notes (PR-116)

PR-116 brings the sought frame of D99.6 into force in `@kadrion/player`
alone: no schema, no runtime build, no file of `@kadrion/renderer-dom`, and
nothing of the Producer changes. The runtime build is still
`sha256:b08af6e7b69bbff80178b49570ffbfca44f96370b2a9b22224bcbc985cd16593`.
The readings are those of the pinned container of the notes above.
`tests/pinned/alpha.pinned.test.ts` adds `player-merged.json`,
`player-pairs.json`, and `player-playing.json` to `.kadrion-out/alpha/`, and
writes `.kadrion-out/alpha-parity/alpha-parity-measurement.json`.

- **Load and update.** The Player reads every video a node names as its
  picture or as its alpha; an alpha asset is resolved, verified, and read
  like any video, and an asset that is only an alpha is asked for once. After
  the source ranges and the check of the decoder, each distinct pair is
  judged once, in document order, by `videoAlphaReasons`, the function of
  the Producer, from the facts of the Player's own reader; the range is the
  flag of the bitstream (D79.3). A pair that does not fit is
  `video-alpha-invalid`: the message is the Producer's, word for word, the
  details are the reasons, and the asset is the alpha asset. An update that
  brings such a pair fails as any update whose assets fail: nothing is sent
  to the page and nothing stays loaded (D44).
- **A sought frame.** The planes of the picture and of the alpha come from
  the cache of runs by their own content hash, each decoded from its own IDR
  pictures at the index computed from the picture's timestamps. The luma
  plane is read without the padding of its rows and turned by the matrix of
  its own container (`shownLuma`), merged by `mergeVideoAlpha`, and written
  as a PNG of colour type 6. The PNG frames are kept by the picture's hash
  for an opaque node and by both hashes for a node with alpha. What fails of
  the alpha asset names the alpha asset.
- **A playing frame** of a node with alpha takes this path until PR-117, as
  a reversed clip does: the message carries bytes for that node and a bitmap
  for the others.
- **`inspectVideoAlpha(colour, alpha)`** gives the two verdicts of
  `inspectVideo`, `reasons` in the order of D99.3, and `fits`. When either
  file is one the Player does not show, `reasons` is empty and the file's own
  verdict says why. `VideoAlphaReason` is exported by `@kadrion/player` too.
- **The merged frame, byte for byte** (the acceptance of the roadmap). For
  all 75 frames of the reference pair, sought partly backwards, the PNG the
  Player gives its page is colour type 6 and decodes to the merge of the
  picture and the luma that the pinned FFmpeg decodes with the arguments the
  Producer's manifest records (`video.decodeArgs`, `video.alphaDecodeArgs`):
  0 differing bytes of 17 280 000, with all 256 levels of alpha present. The
  comparison is of the decoded RGBA and not of the PNG files, since the two
  hosts deflate with different encoders. The same 75 frames of the cut-out
  over white, captured from the Player's page and from the Producer's:
  0 differing pixels, channel difference 0.
- **Each wrong pair in both hosts.** Eight of the nine pairs of PR-115 are
  refused by the Player on a load and on an update with the same code,
  message, details, and asset as by the Producer, and `inspectVideoAlpha`
  gives the same reasons in the pinned Chromium. The ninth, the pair in
  Matroska whose alpha has its flag cleared in the bitstream alone, is the
  file the Player does not read at all (D79.3, the table of PR-114): the
  Player refuses it as `video-unsupported` naming the alpha asset, before a
  pair is checked, and `inspectVideoAlpha` says `fits: false` with no reason
  of the pair and the alpha's own verdict; the Producer says `range`. Both
  hosts refuse it, as the notes of PR-114 foresaw.
- **While a film plays**, at six frames on both sides of the IDR samples,
  the node with alpha is an image whose source is the source of the frame
  sought after the pause, the page differs in 0 pixels, and the Player gives
  no warning.
- **Parity (D33, D51.6).** The composition of alpha has a record of its own,
  `docs/spike/alpha-parity-measurement.json`: 0 differing pixels and a
  channel difference of 0 in all six rows, and the PNG of the Player hashes
  as the golden PNG in each. The records of the reference composition and of
  the video composition were measured again in the same pass, 0 and 0 in
  every row. The Player's dist tree is
  `sha256:511bd04a54d54112ca46d12ccb1e9cf16c9451e6a9b70d3ce08641d635e2b81a`
  of 91 files, the files of PR-115 with other bytes in the Player.
- **Nothing else moves.** Two passes of `goldens:update` in the pinned
  container wrote all 128 golden PNG files and all 26 golden manifests byte
  for byte as committed.
- **The pinned run.** All 43 pinned files pass in the container, 413 tests,
  run in four batches after the two passes of `goldens:update`; no test was
  run again.
- **Not in this pull request.** The second stream and the worker's merge of
  a playing frame (PR-117); commands and tools (PR-118); the host guide
  (PR-119).

## Implementation notes (PR-117)

PR-117 brings the playing frame of D99.6 into force in `@kadrion/player`
alone. The runtime build is still
`sha256:b08af6e7b69bbff80178b49570ffbfca44f96370b2a9b22224bcbc985cd16593`;
`applyVideoFrames`, the messages, and protocol version 3 are as they were.
The readings are those of the pinned container of the notes above.
`tests/pinned/alpha.pinned.test.ts` adds `player-worker.json` and
`player-rate.json` to `.kadrion-out/alpha/` and writes the rows of
`player-playing.json` anew.

- **Two streams.** A playing node with alpha that is not reversed has a
  stream over its picture and one over its alpha asset, each with its own
  decoder and its own IDR pictures, both asked for the index computed from
  the picture's timestamps and given the same frames to come. Their frames
  stay planes; the alpha's is cut down to the rows of its luma plane, in a
  buffer of its own. A stream can be asked what it holds without moving
  (`peek`), so the job of a frame the clock will ask for is sent as soon as
  both streams gave it, as far ahead as the bitmap of an opaque node. Either
  stream starts again by itself; a bitmap already merged stays, and one whose
  planes a stream let go of before the job was sent is merged when the clock
  asks. A reversed clip with alpha keeps the path of a sought frame.
- **One job.** `ConvertJob` may carry `alpha`, the luma plane with its
  stride, its coded size, and the turn of its own container; the pool
  transfers both buffers. The worker converts and turns the picture as
  before and writes the luma, turned by its own matrix, where it wrote 255.
  The loop is the worker's own, not `mergeVideoAlpha`: the bundle of the
  worker holds one module of `@kadrion/renderer-dom`, the turn, and stays
  so; a unit test holds the two equal. The bitmap is made with
  `premultiplyAlpha: 'none'` and `colorSpaceConversion: 'none'`, as PR-114
  measured. What fails of the alpha asset names the alpha asset; a pool that
  refuses the job ends the frame, not the film, as for an opaque node.
- **The bytes of a worker** (D99.9, "the merged frame"). For every frame of
  the reference pair in MP4, of both files copied into Matroska, and of both
  turned by a quarter, the two streams and the Player's own pool give a
  bitmap whose bytes, read back through a texture that keeps straight alpha,
  differ from what the worker's function gives in 0 bytes and from the RGBA
  of the PNG of the sought path in 0 of 75 frames, with all 256 levels of
  alpha present and one decoder for each asset for the whole read. With the
  gate of PR-116 (the sought path against the Producer's merge) the three
  are equal.
- **A playing frame against the sought frame** (D99.9), six frames on both
  sides of the IDR samples, the page captured while playing (a canvas) and
  after the pause (an image):

  | Clip                                                       | Rows | Differing pixels | Largest difference |
  | ---------------------------------------------------------- | ---: | ---------------: | -----------------: |
  | At its own size, over white                                |    6 |                0 |                  0 |
  | At its own size, over a colour                             |    6 |                0 |                  0 |
  | At its own size, over an image                             |    6 |                0 |                  0 |
  | At its own size, over another video (a canvas too)         |    6 |                0 |                  0 |
  | At half its size                                           |    6 |                0 |                  0 |
  | At twice its size                                          |    6 |                0 |                  0 |
  | `cover` in a box of 160 by 160 (scaled by 8/9 and cropped) |    6 |   4 840 to 6 106 |                 57 |

  The four rows at the clip's own size are gates at zero. The rows of a
  scaled clip are recorded: the rule of D87.6 holds for a node with alpha as
  PR-114 found, and the sought frame and the export stay the reference.

- **The rate** (the roadmap asks for it before and after). A film of 1080 by
  1920 for 8 s whose clip fills the frame, `testsrc2` at 25 fps with a key
  picture every second and the matte of the alpha fixture scaled up, played
  by the Player's own clock in the pinned container (four processors, so two
  workers), three passes after one to warm, each build measured alone. The
  number is the distinct film frames shown, by the time to the last one.

  | Film                                    | Before (PR-116) | After (PR-117) |
  | --------------------------------------- | --------------: | -------------: |
  | 10 fps, the opaque clip                 |      8.9 to 9.3 |     9.0 to 9.3 |
  | 10 fps, its cut-out                     |      2.5 to 2.7 |     8.8 to 9.0 |
  | 10 fps, the opaque clip and its cut-out |      1.3 to 1.4 |     2.0 to 3.0 |
  | 25 fps, the opaque clip                 |      3.4 to 3.5 |     3.2 to 3.3 |
  | 25 fps, its cut-out                     |      2.7 to 2.8 |     2.6 to 2.7 |
  | 25 fps, the opaque clip and its cut-out |             1.3 |     1.4 to 1.5 |

  Where the workers keep up, a cut-out now plays at the rate of an opaque
  clip. At the rate of the source they do not keep up in this container,
  with alpha or without: a worker converts a frame of this size in 85 to 92
  ms (PR-114), two of them give at most 22 frames per second where the clock
  asks for 25, the clock passes over frames, and a stream whose frame lies
  beyond what it decodes starts again, as D87 recorded for 2160p. The opaque
  rows are the code of D87 unchanged, and read 3.3 here where D87 recorded
  23.4 for a film of 30 fps on the day it was measured; that difference is
  not of this decision and is left to the owner. Two nodes of this size
  halve what the workers give each. The numbers are a record, not a gate; a
  host's machine is not this container.

- **Parity (D33, D51.6).** Measured again with the new dist tree of the
  Player,
  `sha256:87281f8443787286e86d65aff9ab704c058523f216498faf51df2af64e5aba5f`
  of 91 files: 0 differing pixels and a channel difference of 0 in
  every row of the three records.
- **Nothing else moves.** Two passes of `goldens:update` in the pinned
  container wrote all 128 golden PNG files and all 26 golden manifests byte
  for byte as committed.
- **The pinned run.** All 43 pinned files pass in the container, 415 tests,
  run in four batches after the two passes of `goldens:update`. In its
  batch, the time to the first frame of growing Custom HTML assets
  (`tests/pinned/custom-html-ai.pinned.test.ts`) read 354 ms against its
  bound of 200 ms while the same machine built and tested outside the
  container, a measure of timing that this change does not touch; the file
  run alone passed with all 11 tests.
- **Not in this pull request.** Commands and tools (PR-118); the host guide
  (PR-119).

## Implementation notes (PR-118)

PR-118 brings D99.8 into force in `@kadrion/editor-sdk`, and with it in the
catalogue of `@kadrion/ai-sdk`. No schema, runtime build, Player dist tree,
golden file, parity record, or pinned file changes.

- **The command.** `SetVideoAlpha { nodeId, alpha }` stands after
  `SetVideoAsset` in the registry, and `set_video_alpha` after
  `set_video_asset` in the catalogue. It refuses a node that is no video with
  `unsupported-node`, an alpha asset the document does not declare with
  `unknown-asset`, and one that is no video with `asset-type-mismatch`; an
  alpha that is not one of the schema is `invalid-result`, as a matte is
  (D75). Its inverse is the same command with the value before, and the same
  value changes nothing.
- **Where the bus judges a pair.** The check is of the result, not of the
  command, beside the check of sampled source ranges (D49.6): every video
  node with alpha of the result whose pair — the content hashes of its
  picture's asset and of its alpha's asset — no node of the document before
  has. So `AddNode`, `AddScene`, and an undo that bring a new pair are judged
  as `SetVideoAlpha` is, which D99.8 states for the command alone; and a
  split, a freeze frame, a duplicate, a trim, or any edit of a node whose
  pair the document holds needs no facts for it. A pair needs the video
  facts of both assets (`media-facts-missing`, the details the nodes) and
  equal `durationUs` (`video-alpha-invalid`, the details each node with both
  durations). A node whose alpha is its picture's own asset needs the facts
  of that asset. The check reads the scenes, as the check of source ranges
  does; a definition holds no video (D76).
- **`SetVideoAsset`.** On a node with alpha it is refused with
  `video-alpha-invalid`, the details the node, after `unknown-asset` and
  `asset-type-mismatch`; the asset the node has still changes nothing. Its
  tool text is unchanged: `set_video_alpha` states the three steps of one
  transaction, so that the catalogue grows in the three places of D99.8
  alone.
- **Carried by construction, with one exception.** `SplitClip`, a freeze
  frame in both modes, `JoinClips` (`clips-not-joinable` for different
  alphas), `TrimClipStart`, `TrimClipEnd`, `SetClipSpeed`, `SetClipReverse`,
  `SetVideoSource`, and `DuplicateNode` needed no change and each has a test.
  `RemoveAsset` did not hold as D99.8 expected: the users of an asset are
  read from the object that holds the reference field (D40.4), and the
  alpha's `assetId` lies one object below its node, which has no ID, so an
  alpha asset in use was `invalid-result`. `assetUsers` now names the video
  node for a path that ends in `/alpha/assetId`, and the refusal is
  `asset-in-use` with that node, once when the asset is its picture too. An
  image asset used by a mask (D75) lies the same way and is still
  `invalid-result`; it is not of this decision and is left to the owner.
- **`add_node` and `describe_document`.** A video node given to `add_node`
  carried `alpha` since `0.36`, as every stored field; its description now
  states it. `describe_document` states the alpha of a video node as the
  document stores it, after `assetId`, with no change of code or of its tool
  text; a test holds it.
- **The catalogue.** 109 command tools and 115 tools. It grows by 2 075
  characters over the snapshot of `0.36` (266 568): `set_video_alpha`
  (1 943), `"set_video_alpha",` in `run_transaction` (18), and in `add_node`
  ` alpha {"kind":"none"} after its assetId, or {"kind":"video", assetId}
(set_video_alpha describes it), and`, escaped as JSON (114). A test pins
  the growth to these three.
- **The pinned run.** Not run: no file a pinned test reads changes. The
  runtime build keeps
  `sha256:b08af6e7b69bbff80178b49570ffbfca44f96370b2a9b22224bcbc985cd16593`
  and the Player's dist tree
  `sha256:87281f8443787286e86d65aff9ab704c058523f216498faf51df2af64e5aba5f`.
- **Not in this pull request.** The host guide and the release (PR-119).

## Implementation notes (PR-119)

PR-119 closes the series: the host guide, a showcase, and every package at
`0.18.0` for the release `v0.18.0`, whose tag the owner pushes from `main`.
No schema, package source, runtime build, Player dist tree, golden file,
parity record, or pinned file changes.

- **The refusal `time-base` stays.** The notes of PR-115 left open whether a
  pair that differs in its time base alone should be refused. The owner
  decided on 2026-12-04 to keep the refusal of D99.3 and to describe it: the
  host guide tells a host to put the alpha in the container of the picture,
  or to give it the picture's time base when it is muxed.
- **The host guide.** Section 2: the step from `0.35` and what a host that
  switches over codes gains. Section 3: `video-alpha-invalid` among the
  Player's errors. Section 4: what a node with alpha is, how to encode an
  alpha asset, the six reasons of a pair with `time-base`,
  `inspectVideoAlpha`, the numbers of PR-114 for a flat area and a moving
  soft edge, the old background's colour at a soft edge, the known
  difference of a scaled playing frame (PR-117), the costs, and the opaque
  output. Section 5: `SetVideoAlpha`, where the bus judges a pair, and the
  transaction around `SetVideoAsset`. Section 6: `set_video_alpha`. Section
  13: the Producer's refusal and the two fields of a manifest.
- **A session reads no facts of an alpha asset.** `createEditorSession`
  reads the facts of the videos its nodes show as pictures (D44). The bus
  needs those of the alpha too (D99.8), so a host calls
  `session.readMediaFacts` for an alpha asset before the command that names
  it and, after a load, for every alpha asset of the document: without the
  second, the undo of a cleared alpha is refused with `media-facts-missing`.
  The guide said so and the playground did so. Whether the session should
  read them itself on a load was left to the owner, who asked for it:
  PR-119b, below.
- **The showcase** `cutout` (D32.15): the clip, its matte, and the cut-out
  over an image and over the clip, with `set_video_alpha` as its tool call.
  `node --run playground:media` now makes the alpha fixture beside the
  video.
- **No check of a pair in `kadrion inspect`** (D99.12): the owner did not ask
  for it.
- **The pinned run.** `tests/pinned/showcases.pinned.test.ts` alone, in the
  pinned container: 25 tests pass, the new showcase opened, played to its
  end, edited by its tool call, and undone. No other pinned file reads what
  this pull request changes. The runtime build keeps
  `sha256:b08af6e7b69bbff80178b49570ffbfca44f96370b2a9b22224bcbc985cd16593`.

## Implementation notes (PR-119b)

At the owner's request, `createEditorSession` of `@kadrion/editor-session`
reads on its load the media facts of every video asset a node names as its
alpha, as it reads those of every picture (D44, D51.5). A document loaded
with a node with alpha can so have the alpha cleared and the clearing undone
without a call of the host; before, the undo was refused with
`media-facts-missing`. The facts of an alpha asset are read without its
sound, which is never heard (D99.1).

- **A new asset stays the host's call.** The bus is synchronous, and a
  session reads facts only on its load: for an asset that a later command
  names for the first time, as a picture or as an alpha, the host calls
  `session.readMediaFacts` before the command, as before.
- **A load fails as for a picture.** An alpha asset that cannot be verified
  or read rejects the session with the Player's error, before the load.
- The host guide states the new behaviour, and the playground no longer
  reads facts of its own (D32.15). No public signature changes; no schema,
  runtime build, Player dist tree, golden file, or parity record changes.
