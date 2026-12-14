# D103 — Layout facts of a rendered frame

- Status: Accepted (the owner, 2026-12-14, with the five recommendations of the questions below)
- Date: 2026-12-13
- Supersedes: —
- Extends, on acceptance, each with an `Amended by` line written in the pull
  request that brings it into force: D48 (48.1: the job `layout-facts`, from
  KL2), D28 (28.3: the Producer's agent gains a fourth call, `layoutFacts`,
  from KL2), D21 (the entry of the runtime build gains
  `KadrionRuntime.layoutFacts`, from KL1), D23 (23.3: a second pair of
  messages, `kadrion:layout` and `kadrion:layout-reply`, from KL3), and D78
  (78.1: the shell answers `kadrion:layout` itself, from KL3)
- Amended by: PR-126 on 2026-12-14 (KL1), from its measurements in the pinned
  Chromium, for the owner's review: D103.1: `layoutFacts` takes a
  `LayoutHost`, the host of `frame` with `computedStyle(element)` besides,
  since the guardrail of D24 keeps `getComputedStyle` out of the renderer;
  `id` is the node's document ID and `path` the instances around it, because
  `data-kadrion-node` holds the whole path inside an instance (D76), not one
  ID twice as the Context says; a shape's path cuts nothing, since its box is
  hit-tested like every other (D103.8); D103.8: the pinned Chromium does not
  apply a CSS mask in its hit test, so the paragraph stands; and by PR-127
  on 2026-12-14 (KL2): D103.3: `layout-request-invalid` joins with the
  regions in KL4, since nothing else makes a request invalid; until then an
  instant's `regions` is empty; `RenderSession.layout(timeUs)` reads the
  instant `frame` captured last and passes its index as the request ID, and
  any other time is `page-error`; and by PR-128 on 2026-12-14 (KL3):
  D103.4: a run's `color` is `null` when the computed colour is in another
  form than `rgb()` or `rgba()` (as `oklch()`), so that its text still counts;
  `textRuns` is `null` for an element that is not drawn and in a tree mounted
  with Custom HTML disabled (D36), and no message is posted then; a refused
  element (D95.3) does not answer, so its runs are `no-reply`; a reply that
  names another type, element, request, or time is ignored, as a stray
  acknowledgement is, and one that names them but breaks the rest is
  `invalid-reply`; the run limit is exported from the sandbox module, which
  the layout module imports; and by PR-129 on 2026-12-14 (KL4): D103.5:
  the regions' own pass (a `regionsDocument`, or a transparent clear, which
  is measured over white as `export` encodes it) renders only the instants
  that have regions, in a second render session of the same browser rather
  than the same page, since a session loads one document; its frames count
  in `maxFrames` and its blocked requests join the manifest's; the alpha of
  a capture is not read; D103.3: `--regions` is a JSON list of regions, and
  a file that is not one is a usage error
- Related: D05, D12, D19, D25, D26, D27, D29, D36, D45, D48, D60, D65, D75,
  D76, D82, D83, D86, D91, D95, D101, D102

## Context

A host checks the composition of a frame before it shows a film to a person
or hands it to a model: a text cut off by the frame or by an instance's box,
captions over another element, two elements that collide, a layer that hides
an animation, text of low contrast on its background, and text inside Custom
HTML. Today it has two ways, and neither is the frame Kadrion renders:

- **Its own geometry** from the document: the node's box, its transform, and
  for a framed text `frameLayout` (D83.6). That misses what only the browser
  decides: where a text without a frame wraps, the lines a fragment animation
  moves (D69), the cut of an instance's box (D76) or of a clip transition
  (D66), the order of paint, and anything inside Custom HTML.
- **A vision model** on a picture of the frame. It misses small defects (two
  letters cut off at the edge, a word of captions under a sticker), costs a
  call per frame, and gives another answer on the same picture.

The browser that renders the frame knows all of it, but a host cannot ask.
Read from `wip-k-layoutfacts` at `8387265` (PR-124) on 2026-12-13; nothing
was measured.

- **The render page is closed to its host.** Both hosts embed it in a frame
  whose only sandbox token is `allow-scripts` (`RENDER_PAGE_SANDBOX`,
  `packages/renderer-dom/src/render-page.ts`, line 30, D25.2), so its
  document has an opaque origin and the host's page cannot read its DOM. The
  Producer reaches it only through the calls of its agent (D28.3:
  `load`, `frame`, `imageSize`, `mark`, `packages/producer/src/agent.ts`).
- **The tree holds the IDs.** Every node's element carries
  `data-kadrion-node` (`NODE_ATTRIBUTE`, `packages/renderer-dom/src/mount.ts`);
  the definition's canvas inside an instance carries
  `data-kadrion-instance-content`, so a node of a definition placed twice has
  two elements with one ID; the lines of a measured text and of captions
  carry `data-kadrion-text-line`, the words of captions
  `data-kadrion-caption-word`, and the box of the spoken word
  `data-kadrion-caption-word-box`.
- **What cuts and what hides.** The stage is the canvas with
  `overflow: hidden`, and so is an instance's box (`mount.ts`); a clip
  transition cuts with `clip-path` on its frame (`render.ts`,
  `writeClipFrame`). An inactive node, a matte, and a node whose corners are
  not a convex quadrilateral (D91.1) get `visibility: hidden` (`render.ts`,
  `renderState`). Masks and mattes are SVG masks named by CSS `mask` (D75,
  `masks.ts`).
- **Paint order is tree order.** The renderer sets no `z-index` between
  nodes; the only one is `z-index: -1` of the box and underline of a spoken
  word, inside the stacking context of its captions (`mount.ts`).
- **No node ignores the hit test.** The only `pointer-events: none` of the
  render page is on the mark of D86 (`agent.ts`, line 176), which lies below
  the composition. `document.elementsFromPoint` therefore sees every visible
  element of every node, in paint order.
- **A node's transform may be projective.** Since D91 a node's CSS
  `transform` can be a `matrix3d` of its four corners, so its box is a
  general convex quadrilateral, not a rotated rectangle.
- **The element's document is another origin.** A Custom HTML element runs in
  a frame of its own, sandboxed `allow-scripts` (D23.1); the render page
  cannot read it either, only message it (D23.3). Its shell runs before any
  byte of the author's and captures the intrinsics it calls (D78.1, D95.1).
- **The name `inspect` is taken.** `kadrion inspect` reads the facts of a
  media file and the corners of a composition (`packages/cli/src/cli.ts`,
  D79.6, D91.1).

## Decision

> D103: The Producer measures layout facts of a frame in the render page, with the runtime build that rendered it, after the frame is captured (D86.2): for every node its paint order, its four corners and its box in frame pixels, how much of it lies outside the frame, is cut, or is covered and by which nodes, its effective opacity, and for text its size in pixels and its lines; Custom HTML adds the runs of text its shell reports, marked as the element's word. `inspectLayout` of `@kadrion/producer` returns them for a list of instants, with pixel statistics of regions the host names, and `kadrion layout-facts` is its job. Facts describe; they judge nothing.

### D103.1 The facts of a node

`layoutFacts(root, document, timeUs, host)` is a new function of the page
entry (`packages/renderer-dom/src/page.ts`), so `KadrionRuntime.layoutFacts`
is part of the runtime build (D21). It validates the document and evaluates
the state at `timeUs` with the fonts the stage holds (D19, D83.7), as
`synchronize` does, and reads the tree that `frame` wrote for that instant.
The work lies in a new module, `packages/renderer-dom/src/layout-facts.ts`.
It changes nothing: it writes no style, adds no element, and creates only
`Range` objects that it does not insert.

For each node the state evaluates, in paint order, except a matte (it is
never drawn by itself, D75), it answers one `NodeLayout`:

- `id`, `type` (the schema's node type), and `path`: the IDs of the
  instances around the node, outermost first, empty in a scene (D76).
- `paintOrder`: its index in the order of paint, from 0 at the bottom, which
  is the order of the node elements in the tree.
- `drawn`: whether its element is painted (`visibility` is `visible`). A node
  that is not drawn (corners not convex, D91.1) has every geometric fact
  below `null`.
- `quad`: the four corners of its element's border box (top left, top right,
  bottom right, bottom left), each the box's corner mapped through the
  product of the computed `transform` of the element and of every ancestor up
  to the stage, each about its `transform-origin` and at its offset, with the
  perspective divide. `box`: the axis-aligned rectangle around `quad`
  (`{x, y, width, height}`). Both in frame pixels, the composition's top-left
  corner at `(0, 0)`. A group has no box of its own: `null`.
- `effectiveOpacity`: the product of the computed `opacity` of its element
  and of every ancestor up to the stage, the scene's fade included (D56).
  Filters, masks, and blend modes are not in it.
- `masked`: `mask`, `matte`, or `null`, from the state (D75).
- `coverage`, measured on a grid of 8 × 8 points of the node's own box (the
  centre of each cell, mapped like the corners): `outsideFrame`, the share of
  points outside the canvas; `cut`, the share inside the canvas where
  `elementsFromPoint` does not reach the node's element (an ancestor's
  `overflow: hidden`, a `clip-path`, or the node's own painted geometry, as
  for a path of a shape); `covered`, the share where it does, but an element
  of another drawing node lies above it; `visibleShare`, the rest. A drawing
  node is any node but a group and an instance's box; it covers a point only
  when its `effectiveOpacity` is above 0, and a text or captions node covers
  only inside its line rectangles or a painted box behind it (D69, D70).
  `coveredBy` lists the covering nodes, at most 8, by their share (largest
  first, then by paint order), each `{id, path, share}`. A sample point is a
  hit test of the box, not of its pixels: a transparent pixel of an image
  covers, and a CSS mask does not cut (see D103.8).
- For a text: `fontPx`, the computed `font-size` times the square root of the
  absolute determinant of the accumulated transform at the centre of the box
  (the size a viewer sees, whatever the scale); `color`, the computed colour
  as `[r, g, b, a]`; and `lines`, one axis-aligned rectangle per line box,
  from `Range.getClientRects` over the text, rectangles of one line merged.
  The rectangles are the line boxes of the font, not the ink of the glyphs.
- For captions, besides `fontPx`, `color`, and `lines` of the page shown:
  `page` and `spokenWord` from the state (D57.4), `words` (`{index, rect}` of
  every word of the page shown), and `highlight`, the rectangle of the box of
  the spoken word when it is painted, else `null`.
- For Custom HTML: `textRuns` (D103.4); `null` for an element not drawn or disabled.

Every length is rounded to 0.01 px and every share and opacity to 0.0001,
half away from zero, with `-0` written as `0`. A frame with more than
`MAX_LAYOUT_NODES` (512) nodes to report is refused before any page opens
(D103.3).

### D103.2 Where and when it is read

- **After the capture.** The Producer's agent gains
  `layoutFacts(timeUs, requestId, ackTimeoutMs)` (D28.3), which calls
  `KadrionRuntime.layoutFacts` with the same host it lends `frame`. A render
  session (`packages/producer/src/render.ts`, `RenderSession`) gains
  `layout(timeUs)`, which runs after `frame` has captured the instant (step 5
  of D86.2), and checks the documents of the Custom HTML frames again after
  it (D29.7). So the facts describe the tree whose picture was captured, after
  its fonts loaded (D27) and its media were ready.
- **One picture, one hash.** Each instant also answers `frameSha256`, the
  SHA-256 of its PNG, which is the hash `render-frames` writes for that time.
  A host keeps the hash with the facts and can show the picture they
  describe.
- **Determinism.** The facts are a function of the document, its assets, the
  instant, the runtime build (D21), and the pinned Chromium (D26), as the
  picture is: the state comes from `(composition, timeUs)` (D19), and the
  measurement reads no clock and keeps nothing between calls.

### D103.3 `inspectLayout` and the job

- **The call.** `inspectLayout(request)` in a new
  `packages/producer/src/layout.ts`. `LayoutRequest` extends `RenderTimeouts`
  and `JobOptions` (D48): `document`, `resolveAsset`, `timesUs` (grid times,
  checked as `renderFrames` checks them, D28.4), and optionally `regions`,
  `regionsDocument` (D103.5), `chromium`, `runtime`, and `ffmpeg`.
- **The answer.** `LayoutResult` is `{ factsVersion, manifest, instants }`:
  `factsVersion` is `LAYOUT_FACTS_VERSION` (1); `manifest` is the render
  manifest's base (`manifestBase`: the composition hash, the schema, the
  runtime hash, Chromium, the environment, the assets) with the frames
  measured; each instant is `{ timeUs, frame, frameSha256, nodes, regions }`
  in the order of `timesUs`.
- **Limits, checked before a page opens.** At most `MAX_LAYOUT_INSTANTS` (64)
  times, `MAX_LAYOUT_REGIONS` (256) regions, and `MAX_LAYOUT_NODES` (512)
  nodes in the state of any instant, which the Producer evaluates without a
  browser, with the fonts of its measured nodes, as `segment-keys` does
  (D92.1). Beyond one: `limit-exceeded`, naming `layoutInstants`,
  `layoutRegions`, or `layoutNodes`, the value, and the maximum (D48.4). The
  limits of `JobLimits` hold too; `maxFrames` counts every instant rendered,
  those of the regions pass included.
- **Errors.** Those of `renderFrames`, and one new `ProducerError` code,
  `layout-request-invalid`: a region that is not whole pixels inside the
  canvas, of no area, or at a time not in `timesUs`, and a `regionsDocument`
  whose canvas, frame rate, or duration differ from the document's.
- **The job (amends D48.1).** `kadrion layout-facts` takes `--composition`,
  `--assets`, `--out`, and `--times <t,…>` as `render-frames` does, and
  optionally `--regions <file>` and `--regions-composition <file>`, with the
  limits, the wall time, and the cancellation of every job. It prints `start`
  (`frames` the instants, `segments` 0), a `frame` line per instant measured,
  then writes
  `layout-facts.json` (the `LayoutResult`, canonical JSON) under a temporary
  name and renames it (D47.6), prints its `file` line and `done` with
  `manifest: "layout-facts.json"`. Exit codes are those of D48.3. `--regions`
  names a JSON file of the regions of D103.5.

### D103.4 Text inside Custom HTML (amends D23.3 and D78.1)

- **The messages.** After the facts of the page, `layoutFacts` posts
  `{ type: 'kadrion:layout', version: 1, instanceId, requestId, timeUs }` to
  each active element, as `kadrion:time` is posted (D23.3), and waits for
  `kadrion:layout-reply` with the same five values and `runs` and
  `truncated`, with the timer the host lends. It accepts the reply only from
  that element's window, with exactly these keys, the request's
  values, at most `MAX_ELEMENT_TEXT_RUNS` (200) runs, and each run exactly
  `{x, y, width, height, fontPx, color}`, finite numbers within ±100 000,
  `width` and `height` at least 0, and `color` four numbers from 0 to 255
  (alpha 0 to 1). `kadrion:time` and its acknowledgement do not change.
- **The shell answers.** The managed clock of D78.1 gains a listener,
  registered before the author's, that takes a valid `kadrion:layout`, stops
  it before any listener of the author (as a refused element stops every
  message, D95.3), and answers at once: every text node of the element's
  document and of every shadow root the lock observes (D95.1), in tree
  order, with `Range.getClientRects` clipped to the element's viewport, a
  rectangle per line, the computed `font-size` times the scale of its ancestors'
  transforms, and the computed `color`; empty rectangles and white space are
  left out; the first 200 runs, and `truncated` when there were more. Every
  intrinsic it calls is captured when the shell starts (D95.1).
- **The mapping.** The parent maps each run's corners through the element
  frame's accumulated transform (D103.1) to an axis-aligned rectangle in frame
  pixels and multiplies `fontPx` by that transform's scale.
- **The answer is the author's.** `textRuns` has `source`, `status`, `runs`,
  and `truncated`, with `source: 'element'` and `status` `ok`, `no-reply`
  (the timer expired), or `invalid-reply`; the last two have no runs and
  fail nothing. An author controls the element's document, so the runs can
  be incomplete or false: text drawn in a canvas or an image has none, and a
  host never relies on them for safety or isolation (D05). The reply carries
  no text.

### D103.5 Regions

- **What.** A region is `{ timeUs, x, y, width, height }` in whole frame
  pixels. For each, the instant answers `rect`, `lumaP10`, `lumaP50`,
  `lumaP90`, and `meanRgb`: the luma of every pixel of the rectangle,
  `0.2126 R + 0.7152 G + 0.0722 B` on the 8-bit values as captured, its
  10th, 50th, and 90th percentile by nearest rank, and the mean of each
  channel, rounded to 0.01.
- **On which picture.** The picture `export` encodes: a document with a
  transparent clear is measured with `withWhiteClear` (D89.2). By default the
  regions are measured on the captures of the facts; with `regionsDocument`,
  a document the host derives (for example without its text nodes, to read
  the background behind them), the Producer loads that document in the same
  session after the facts and renders the regions' instants from it. Its
  frames are rendered and measured, never returned.
- **Where.** A new `packages/producer/src/png.ts` decodes the captured PNG
  (8-bit RGB or RGBA, not interlaced, the only form the capture writes;
  `firstPixel` of `capture.ts` moves onto it). The statistics are computed in
  Node, outside the page.

### D103.6 What it does not do

- **No judgement.** There is no threshold, no finding, and no word like
  "overlap" or "unreadable" in the answer: what counts as cut off, too small,
  or too low a contrast is the host's, and so are the rectangles it asks
  about.
- No pixel-level coverage of a node (D103.8), no ink bounds of glyphs, no
  reach of a filter or shadow beyond the box (D71, D72), no audio, and no
  facts of a frame the Player shows: the Player's agent does not call
  `layoutFacts`.
- No AI tool: a host gives its model what it chooses of the facts.
- Nothing of a host's domain: no names of a host, its tracks, or its objects.

### D103.7 The public surface and the pull requests

- **Exports** (D60 reports, D45 tarballs). `@kadrion/renderer-dom`: the types
  `NodeLayout`, `NodeCoverage`, `LayoutRect`, `ElementTextRuns`, and
  `MAX_ELEMENT_TEXT_RUNS`. `@kadrion/producer`: `inspectLayout`,
  `LayoutRequest`, `LayoutResult`, `LayoutInstant`, `LayoutRegion`,
  `RegionStats`, `LAYOUT_FACTS_VERSION`, `MAX_LAYOUT_INSTANTS`,
  `MAX_LAYOUT_NODES`, `MAX_LAYOUT_REGIONS`, and the types of the renderer
  again, so a host imports from the Producer alone. `@kadrion/cli`:
  `layout-facts` in `JOB_COMMANDS` and its usage line. No package edge
  changes (D12).
- **The version of the facts.** `LAYOUT_FACTS_VERSION` rises when a fact
  changes its shape or its rule. A fact can also change with the runtime
  build or Chromium, which the manifest names, so a host compares facts only
  under one runtime hash, as it compares pictures.
- **Pull requests.** The names K1 to K3 belong to D79, so these are KL:
  - **KL1** renderer-dom: `layout-facts.ts`, `layoutFacts` in `page.ts`, the
    types; `textRuns` is `null`. The runtime build changes.
  - **KL2** Producer and CLI: the agent's call, `RenderSession.layout`,
    `inspectLayout` without regions, the limits, `layout-request-invalid`,
    and the job.
  - **KL3** Custom HTML: the messages, the shell's listener, the mapping.
    The runtime build changes again.
  - **KL4** regions: `png.ts`, the statistics, `regionsDocument`, and
    `--regions` and `--regions-composition`.
  - **KL5** the host guide (a task "Check the layout of a frame"), the README,
    and every package at `0.21.0`.
- **Scope.** This is not part of the plan of phase six (D82): it adds no edit
  of a clip and changes no schema. The owner approves each pull request on
  its own, as in the phase, and the roadmap records the KL rows only if the
  owner places them there (question 5).

### D103.8 Why a hit test, and what it misses

`elementsFromPoint` returns every element at a point in paint order, and the
renderer exempts no node from it (Context), so the grid reads covering, the
cut of ancestors, and the order of paint from the browser that painted them,
without a second geometry in Kadrion. What it cannot see is recorded with the
facts instead of being guessed: a transparent region of an image or a video
covers what lies under its box; a CSS mask (D75) does not cut, which
`masked` reports; an element with `opacity` above 0 but nearly transparent
covers, which `effectiveOpacity` lets a host weigh. KL1's pinned test records
whether the pinned Chromium applies a CSS mask in its hit test; if it does,
`cut` includes the mask and this paragraph is corrected in KL1.

## Alternatives considered

- **The host reads the DOM of the render page.** Impossible by design: the
  page is sandboxed `allow-scripts` with an opaque origin
  (`render-page.ts`, line 30, D25.2), and the Producer's page reaches it only
  through its agent (D28.3). Opening it would weaken the isolation of Custom
  HTML (D05, D36).
- **A review by a vision model.** It misses small defects (a few pixels of a
  letter cut off, a word under a sticker), answers differently on the same
  picture, and costs a call per frame; a host may still add one on top.
- **Geometry from the document alone** (`frameLayout`, transforms, the boxes
  of the schema). It misses the wrapping of text without a frame, fragments
  that move lines, the cut of instances and clip transitions, the order of
  paint, and Custom HTML: the defects a host looks for.
- **Coverage from the quads and the paint order** instead of the hit test.
  It would reimplement clipping, `clip-path`, and the geometry of shapes in
  Kadrion, and could disagree with the browser that paints; it would only be
  needed if a node ignored the hit test, and none does.
- **Coverage from pixels** (each node rendered alone and compared). Exact, but
  one render per node and instant; regions give a host the pixels where it
  needs them.
- **Facts without a capture.** Cheaper, but a host could not tell which
  picture the facts describe; the capture also sets the order of D86.2 that
  every render follows.
- **The facts in the Player.** Not the reference output (D06), and a host's
  browser is not pinned; a later decision may add them for an editor's
  overlay.
- **The name `inspect`.** Taken by `kadrion inspect` (D79.6, D91.1).

## Consequences

- `@kadrion/renderer-dom` (`layout-facts.ts`, `page.ts`, `sandbox.ts`, a
  module for the messages next to `synchronize.ts`), `@kadrion/producer`
  (`agent.ts`, `render.ts`, `layout.ts`, `png.ts`, `capture.ts`, `errors.ts`,
  `index.ts`), and `@kadrion/cli` (`cli.ts`) change. The schema, the runtime,
  the editor SDK, the AI SDK, the Player, and the editor session do not.
- The runtime build changes in KL1 and KL3, so its hash, the parity records
  (D33.6, D34.3), and Q14 are produced again in the pinned container before
  each lands on `main`. No golden PNG changes: `layoutFacts` writes nothing,
  and only the Producer's agent calls it. The new pinned test file joins
  `REQUIRED_PINNED_FILES` (`tests/ci/pinned-summary.ts`).
- An instant costs a full frame (render, barrier, mark, capture), the hit
  tests (64 per drawn node), and, with Custom HTML, one message round trip.
- A host can check layout from its worker with the same build and browser
  that render the film, and keeps the facts with `frameSha256` and the
  runtime hash.

## Verification

- `packages/renderer-dom/test/layout-facts.test.ts` (jsdom, with a stubbed
  `elementsFromPoint`, `getClientRects`, and computed styles): the order of
  the nodes, `path` inside two instances of one definition, a group without a
  box, a matte left out, a node not drawn, the shares of the grid, a node
  above with opacity 0 that covers nothing, `coveredBy` and its order, the
  rounding, and a `MutationObserver` on the root that records nothing.
- `packages/renderer-dom/test/managed-clock.test.ts` and a new
  `element-layout.test.ts`: the shell's listener stops `kadrion:layout`
  before the author's; the parent refuses a reply from another window, with a
  key more or less, other values, more than 200 runs, or a number out of
  range; `no-reply` on the timer.
- `packages/producer/test/layout.test.ts` (fake session): the limits before a
  page opens, `layout-request-invalid`, the order of the instants, the
  manifest, the regions' statistics on known PNGs (the percentiles by
  nearest rank, the white clear), and `regionsDocument`.
- `packages/cli/test/cli.test.ts`: the flags, the lines, the file under its
  temporary name, the exit codes, cancellation.
- `tests/pinned/layout-facts.pinned.test.ts`, in the pinned container, like
  the probes of D65: the job run twice on the reference composition and on
  fixtures with captions, a framed text cut by an instance, a rotated and a
  cornered node (D91), a clip transition, a mask, and a Custom HTML element
  with text gives byte-equal `layout-facts.json`; each `frameSha256` equals
  the hash `render-frames` writes; the axis box of every `quad` equals
  `getBoundingClientRect` within 0.02 px; a CSS mask in the hit test is
  recorded (D103.8).

## Questions for the owner, with recommendations (all five accepted 2026-12-14)

1. **Coverage by hit test or by pixels.** Recommendation: the hit test on a
   grid of 8 × 8, with the limits of D103.8 stated, and regions for pixels.
   Pixel coverage costs a render per node.
2. **A capture for every instant.** Recommendation: yes, with `frameSha256`,
   so the facts always name the picture they describe; the cost is that of
   `render-frames`.
3. **Luma or relative luminance in regions.** Recommendation: luma on the
   8-bit values, as proposed, with `meanRgb`; a host that applies the WCAG
   formula converts `meanRgb`. The other way is the WCAG relative luminance
   per pixel, which would name the field differently.
4. **The facts in the Player.** Recommendation: not now; the Producer is the
   reference, and the Player's agent can call the same function later.
5. **Place in the roadmap and version.** Recommendation: KL1 to KL5 after
   PR-124 in the table of `phase-6.md`, marked outside the plan of D82, and
   `v0.21.0` at KL5, since the surface grows and nothing breaks.
