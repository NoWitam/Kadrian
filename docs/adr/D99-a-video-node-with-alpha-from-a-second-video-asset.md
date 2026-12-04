# D99 — A video node with alpha from a second video asset

- Status: Accepted — by the project owner on 2026-12-04, together with PR-113
  to PR-119 without a separate approval of each, on one condition: PR-114
  measures before any package changes, and if its measurement does not bear
  this decision out, the series stops and the decision returns to the owner
  (D99.11). On the same day the owner decided that the transparency is real
  alpha in the engine, not a key by colour, and that the result is a general
  clip with a transparent background, usable over any background.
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
