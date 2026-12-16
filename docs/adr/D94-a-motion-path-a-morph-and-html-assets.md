# D94 — A motion path, shapes matched for a morph, and assets and a list in Custom HTML

- Status: Accepted — by the project owner on 2026-11-28, together with PR-102
  to PR-105 without a separate approval of each; the host's proposal it
  answers was accepted on 2026-11-27. The pull requests follow the
  recommendations of its questions.
- Date: 2026-11-28
- Supersedes: —
- Extends, each with an `Amended by` line written in the pull request that
  brings it into force:
  - D65 (65.1): the row `position` follows a curve and may turn the node
    (PR-103).
  - D67 (67.3): the progress of a curved segment is a progress along its
    length (PR-103).
  - D73 (73.4, 73.8): two geometries of any structure are matched by a pure
    function before a morph (PR-105).
  - D23 (23.2) and D78 (78.1 to 78.4, 78.6): the shell admits the element's
    assets and list parameters, its policy grows only by what they need, and
    the check reports their size (PR-104).
  - D14: the asset types `data` and `script` (PR-104).
  - D35: the steps from `0.31` to `0.33`. D46: four tools (PR-103 to PR-105).
- Amended by: PR-136 (D104) on 2026-12-16: 94.3: the asset of an asset parameter is one of the element's assets, once, whichever lists it, and the limits hold for each placed element after instantiation, a refusal named by its path; the assets of all Custom HTML frames of a page are at most 32 MiB together (D104.4, D104.5)
- Related: D04, D05, D15, D16, D18, D19, D24, D25, D30, D31, D36, D41, D58,
  D76, D77, D91, D92, D93

## Context

A host builds visual explanations in a video editor: a route drawn across a
map, an arrow that flies along a curve, a badge that turns into a star, a
chart written by a model as Custom HTML with its data and a library. Its
proposal asks for four things the engine lacks. Read from `main` at
`49d9b2d` (v0.14.0) on 2026-11-28; nothing was measured.

- **A position moves in straight lines.** A `position` animation is two
  channels, `x` and `y`, each eased on its own by the curve of its segment
  (`sampleVec2`, `packages/runtime/src/keyframes.ts`; D18, D67). A path
  between two keyframes is a straight line; a curve needs many keyframes,
  and the speed then jumps at each of them. Nothing turns a node with its
  direction.
- **A morph needs one structure.** A `geometry` animation morphs number by
  number between keyframes whose structure is the shape's own (kind, count of
  points, commands and arc flags, fill rule); any other pair is
  `geometry-mismatch` (D73.4). D73.8 leaves "normalising two paths for a
  morph" undecided: a host or a model writes two paths of one structure by
  hand.
- **Custom HTML has fonts and scalars only.** An element gets its fonts as
  `data:` URLs and its `parameters` of the types `text`, `number`,
  `boolean`, and `color` (D78.2, D78.3). Its policy and the render page's
  admit `font-src data:` and nothing else beyond inline script and style
  (`CONTENT_SECURITY_POLICY`, `packages/renderer-dom/src/sandbox.ts`;
  `RENDER_PAGE_POLICY`, `render-page.ts`). An image, a data file, or a
  library cannot reach it: the network is shut and the document's assets are
  `image`, `audio`, `font`, `video`, and `svg` (D14, D74). A chart's rows
  must be pasted into its html.
- **A list is an input, not a parameter.** An element's template input (D77)
  and a template's input (D58) may be a `list`; a parameter of Custom HTML
  may not, so a list input cannot be bound to one.

## Decision

> D94: A position keyframe has an in and an out tangent in composition pixels, so the path between two keyframes is a cubic Bézier whose length the runtime measures in a fixed number of steps; the segment's curve of D67 gives the progress along that length, and a position animation may turn its node with the direction of the path. A pure function of `@kadrion/editor-sdk` brings any two or more geometries to one structure, so that D73.4 morphs between any shapes. A Custom HTML element lists image, SVG, data, and script assets, which enter its frame as `data:` URLs of verified bytes, data as frozen objects and scripts before the author's code, under a policy that grows only by what they need and within limits Kadrion measures; a parameter may be a list of items. Two schema steps (`0.32`, `0.33`), each document of `0.31` renders byte for byte, and every edit has a command or a planner and a tool.

### D94.1 A motion path (schema `0.32`, PR-103)

- **Schema.** Every keyframe of a `position` animation gains `inTangent`
  and `outTangent` after its `easing`, each `{ x, y }` of integers in
  composition pixels from −1 000 000 to 1 000 000, as a position is (D15), offsets from the
  keyframe's value; every `position` animation gains `orientToPath`, a
  boolean, after its `property`. All are required (D16.1). `step031To032`
  writes zero tangents after the `easing` of every position keyframe and
  `orientToPath: false` after the `property` of every position animation,
  in scenes, groups, and definitions. No other animation changes.
- **The path of a segment.** Between keyframes `k` and `k + 1` with values
  `a` and `b`, the segment is **straight** when `k.outTangent` and
  `(k + 1).inTangent` are both zero vectors: it is sampled exactly as before,
  `x` and `y` by D18 and D67, so a document of `0.31` writes the same state
  bits. Otherwise it is **curved**: the cubic Bézier `P0 = a`,
  `P1 = a + k.outTangent`, `P2 = b + (k + 1).inTangent`, `P3 = b`.
- **Progress along the length.** On a curved segment the curve of D67 gives
  a progress `e` from the elapsed time (linear `elapsed / span`, `hold` 0,
  `steps` jumps by count, a Bézier its eased progress), and the point is the
  one at the length `e · L` from `P0`. `L` is the sum of the chords of
  `PATH_STEPS = 64` equal steps of the curve's parameter; the parameter of a
  length is found in that table by a linear scan and interpolated linearly
  inside its chord, and the curve is evaluated there by its power form, in a
  fixed order. A progress below 0 or above 1 (an overshooting curve)
  continues along the direction of the path at the end it leaves; every
  channel is then held within the bounds of the row, as D67.6 holds it.
- **Turning with the path.** With `orientToPath`, the node's rotation gains
  the angle in degrees of the direction of the path at the instant: the
  derivative of the curve at the parameter found, or `b − a` on a straight
  segment. Where the direction is a zero vector, the chord `P3 − P0` is used;
  a segment that does not move takes the direction at the end of the nearest
  earlier segment that moves, else at the start of the nearest later one,
  else 0°. Before the first keyframe the path's start counts, after the last
  its end, and on a keyframe the segment that starts there.
- **Arithmetic.** `+ − × /`, comparisons, and `Math.sqrt`, which IEEE 754
  rounds correctly and ECMAScript does not leave approximated; the angle is
  `atan2Degrees` of `@kadrion/schema`, a series in Horner form after two
  halvings of the argument, as the cosine of D91.1 is. No other `Math`
  function, no platform API (D24).
- **Commands and tools.** `SetKeyframeTangents { animationId, timeUs,
inTangent, outTangent }` (tool `set_keyframe_tangents`) and
  `SetPositionOrient { animationId, orientToPath }` (tool
  `set_position_orient`); any animation but `position` is
  `animation-property-mismatch`, a time without a keyframe
  `unknown-keyframe`, the same value no edit (D38.9), the inverse sets the
  old one. `AddAnimation`, `AddKeyframe`, and `SetPositionKeyframe` write
  zero tangents into a keyframe they create and `orientToPath: false` into
  an animation they create; `describeDocument` states both.
- **For a host's handles.** `motionPathSegments(animation)` of
  `@kadrion/runtime` lists each segment's four points and whether it is
  straight, and `positionAt(animation, timeUs)` the offset and the angle,
  the functions the runtime itself evaluates with.
- **Probes.** A shape, an image, and a text on curved paths with linear,
  eased, `steps`, and overshooting segments, a straight segment between two
  curved ones, a segment that holds, and turning with the path; exact in both
  hosts, twice, golden frames of a new fixture.

### D94.2 Shapes matched for a morph (no schema change, PR-105)

- **The function.** `matchShapeGeometries(geometries, box)` of
  `@kadrion/editor-sdk` takes two or more geometries and the box of the
  shape and returns one `path` geometry for each, all of one structure (the
  same commands in the same order, D73.4), drawing what each drew:
  1. Every geometry becomes contours of cubic segments: a rectangle and an
     ellipse as D73.1 draws them in the box (an arc of a rounded corner or an
     ellipse as cubics of at most a quarter turn), a polygon as lines, and a
     path command by command; a line is a cubic with its control points at a
     third and two thirds, a quadratic its exact cubic, and an arc cubics of
     at most a quarter turn. Arcs use `cosSinOfDegrees` and `atan2Degrees`
     of the schema and `Math.sqrt` only.
  2. A geometry with fewer contours gains contours of zero size at the first
     point of the contour it pairs with.
  3. Paired contours by index: a closed contour paired with an open one is
     opened, its closing line kept as a cubic, so the stroke loses only its
     join at the start; then the segment with the longest chord (the first
     on a tie) is halved at its middle parameter until every contour of the
     pair has as many segments as the longest.
  4. The start of a closed contour of every geometry after the first turns
     to the segment that minimises the sum of squared distances between its
     points and those of the first geometry; the smallest turn wins a tie.
  5. The fill rule is that of the first geometry (`nonzero` for a rectangle,
     an ellipse, or a polygon). A result over 1000 commands is refused with
     `invalid-argument`.
     The same input gives the same bytes; a geometry already matched with
     another of its structure keeps its numbers.
- **The planner and the tool.** `shapeMorph(document, args)` with
  `{ nodeId, animationId, keyframes: [{ timeUs, geometry, easing }, …] }`
  (at least two keyframes) matches the shape's own geometry first and the
  keyframes' after it, and returns the commands of one transaction:
  `SetShapeGeometry` with the matched own geometry, then `AddAnimation` of
  the row `geometry` with the matched keyframes. A shape that already has a
  `geometry` animation is refused with `animation-exists`. The tool
  `morph_shape` dispatches that transaction, as `freeze_frame` dispatches
  its own (D82.9), so a host's button and a model take one path through the
  bus (D30, D31).

### D94.3 Assets in Custom HTML (schema `0.33`, PR-104)

- **Two asset types.** `data`, a JSON text in UTF-8 (media type
  `application/json`), and `script`, a classic JavaScript text in UTF-8
  (media type `text/javascript`). The resolver verifies their hash as every
  asset's (D14) and refuses bytes that are not UTF-8, or not one JSON value
  for `data`, with `asset-invalid`. Only a Custom HTML node may use them.
- **The list of an element.** A Custom HTML node gains `assetIds` after
  `fontAssetIds`: image, SVG, data, and script assets of the document
  (`asset-type-mismatch`, `unresolved-asset-reference`), each at most once
  (`duplicate-asset-reference`), in an order that is the order of its
  scripts. `step032To033` writes `assetIds: []` after the `fontAssetIds` of
  every Custom HTML node.
- **Into the frame.** The shell keeps the order of D78.1 and adds, inside the
  managed clock and before any byte of the author's: `kadrion.assets`, a
  frozen object of the `data:` URL of each image and SVG asset by its ID;
  `kadrion.data`, a frozen object of each data asset by its ID, parsed in the
  frame from its `data:` URL and frozen to its leaves; and then one
  `<script src="data:text/javascript;base64,…">` per script asset, in the
  order of `assetIds`, which run before the author's html and after the clock,
  so a library sees the managed clock. Every URL is a `data:` URL of base64
  bytes the host verified (`asset-url-invalid` otherwise, D78.2); nothing is
  fetched.
- **The policy grows only by what is used.** The element's policy gains
  `img-src data:` when it lists an image or an SVG asset and `data:` in
  `script-src` when it lists a script asset; an element without assets keeps
  the policy of D78. Since a frame inherits the policy of its page, the render
  page admits `data:` in `script-src` (it already admits `img-src data:`),
  and a host page of the Player admits both too (D25.2, D78.2).
- **Limits, measured.** One asset of an element at most
  `MAX_CUSTOM_HTML_ASSET_BYTES`, all its fonts and assets together at most
  `MAX_CUSTOM_HTML_ELEMENT_BYTES`, the values PR-104 measures in the pinned
  container (question 3); the mount refuses more with
  `custom-html-too-large`, before the frame is built. The render check of
  D78.6 reports it as a problem `too-large`, and `kadrion check-custom-html`
  (D93) reads and verifies every asset of the element, not only its fonts,
  before the browser opens.
- **The check.** The static check stops reading `<img` as a request: an
  `<img>` or `<image>` whose `src` or `href` is no `data:` URL is still
  `network`, and so is every other rule of D78.6.

### D94.4 A list parameter (schema `0.33`, PR-104)

- **Schema.** A parameter of Custom HTML may be `{ key, type: "list", value }`
  with `value` an array of at most 10 000 items, each an array of
  `{ key, type, value }` of the types `text`, `number`, `boolean`, and
  `color`, exactly the item of a list value of D77.2. Every item has the
  fields of the first, keys and types in the same order, each key once
  (`parameter-list-invalid`).
- **In the frame.** `kadrion.parameters.<key>` is a frozen array of frozen
  objects, one per item, of its fields by key. A list is no CSS property.
- **Binding.** A binding `parameter` (D78.3) writes a `list` input into a list
  parameter when the input's fields are of those four types and the
  parameter holds the input's default (D58.3); a field of an asset type is
  `binding-type-mismatch`.
- **Command.** `SetCustomHtml` takes `assetIds` beside `fontAssetIds` and
  list parameters among its parameters; `set_custom_html` and
  `describe_document` follow.

### D94.5 The release

A document of `0.31` migrates by two steps (`0.31` → `0.32` → `0.33`) and
renders byte for byte. Each step has its frozen schema, its pair of
migration fixtures, and its compatibility corpus. Golden frames of the
motion path in the Producer, the parity of the Player measured again, the
host guide, and one release, `v0.15.0`, after PR-105.

### D94.6 Not included

A path that a host draws freely and a node follows as a spline of its own
(the keyframes and their tangents are the path), speed graphs separate from
the curve of a segment, morphing between two contours of different
direction, Boolean operations, a network or a host API in Custom HTML,
modules (`type="module"`) and workers in the frame, assets of an element
inside a definition (D76.1), and a list as a CSS property.

## Questions for the owner, with recommendations (the pull requests follow them)

1. **Where the tangents live.** Recommendation: on each position keyframe,
   in pixels relative to its value, as editors show them; a separate list of
   segments beside the keyframes would go out of step with every command
   that adds or moves a keyframe.
2. **The arithmetic of the length.** Recommendation: a fixed table of 64
   chords; the browser is never asked to measure (unlike a shape's trim,
   D73.3), since the state must be computed in Node too. A host that needs
   an exact constant speed adds keyframes.
3. **The limits of Custom HTML assets.** Recommendation: PR-104 mounts an
   element with growing script and data assets in the pinned container and
   records the time to its first acknowledged frame; the limits are the
   largest round sizes whose first frame stays under a tenth of the
   acknowledgement timeout of D28, with one asset at most half of the
   element's total.
4. **Scripts as `data:` URLs or inline.** Recommendation: `data:` URLs. An
   inline script cannot hold every text (a library may contain
   `</script`), and the render page already holds only Kadrion's scripts,
   so `script-src data:` there admits nothing a document can inject.
5. **The planner instead of a command.** Recommendation: a planner of two
   existing commands (`shapeMorph`) and its tool, as `freeze_frame`; a new
   command would need an inverse that restores both the geometry and the
   animation, which the transaction's inverse already gives.

## Alternatives considered

- **Tangents as a separate row of the table.** Two animations of one
  property would have to agree on their keyframe times.
- **A path node that others follow.** A second source of a node's position,
  and a node that depends on another's geometry: a new kind of reference the
  runtime does not need for the host's case.
- **Arc length by the browser (`getPointAtLength`).** The runtime computes
  state in Node as well as in the page (D19, D92); a DOM measure would differ
  between them.
- **Normalising paths inside the validation or the runtime.** D73.4 keeps the
  engine from choosing where points go; a pure function in the editor makes
  the choice visible in the document a host saves.
- **Assets fetched by the frame from a host URL.** The network stays shut
  (D05, D23); only verified bytes enter.
- **Scripts concatenated into the html by the host.** The host would have to
  escape them, and the check could not tell a library from the author's
  code.

## Consequences

- `@kadrion/schema`: two steps, two frozen schemas, tangents and
  `orientToPath`, `atan2Degrees`, the asset types `data` and `script`,
  `assetIds`, the list parameter, three error codes
  (`duplicate-asset-reference`, `parameter-list-invalid`, and the reuse of
  `asset-type-mismatch`), the binding of a list parameter.
- `@kadrion/runtime`: the curved segment, its length, the turn with the path,
  `motionPathSegments` and `positionAt`. Q14 reopens in PR-103.
- `@kadrion/renderer-dom`: the shell's assets, data, scripts, and lists, the
  two policies, the limits, the verification of data and script bytes.
- `@kadrion/editor-sdk` and `@kadrion/ai-sdk`: `SetKeyframeTangents`,
  `SetPositionOrient`, `SetCustomHtml` with `assetIds`,
  `matchShapeGeometries`, `shapeMorph`, and the tools
  `set_keyframe_tangents`, `set_position_orient`, and `morph_shape`.
- `@kadrion/producer` and `@kadrion/cli`: the render check's `too-large`, and
  `check-custom-html` reading every asset of the element. The Player's host
  page admits `script-src data:` and `img-src data:`.
- A host gives an element its assets as verified bytes, keeps its page's
  policy wide enough for them, and morphs through `shapeMorph`.

## Verification

- Unit tests of the motion path (a straight segment gives the bits of
  `0.31`; the length table; the point at a progress; overshoot; the angle of
  every quadrant and of a cusp; a segment that does not move), of
  `atan2Degrees` against known angles, of the steps, the corpora, and every
  refused case of the schema.
- Unit tests of `matchShapeGeometries` (every kind against every kind, the
  structure of the results, the drawing kept, the start turned, more than
  1000 commands refused) and of the planner and its tool.
- Unit tests of the shell (assets, data frozen, the order of scripts after
  the clock, the policy only as wide as needed, `custom-html-too-large`) and
  of the static check; the commands and tools in the catalogue (D46).
- Pinned: `tests/pinned/motion-path.pinned.test.ts` with golden frames, so
  `REQUIRED_PINNED_FILES` and the Q14 artifact list grow; an element with an
  image, data, a script, and a list rendered forward and backward in
  `tests/pinned/custom-html-ai.pinned.test.ts`; every existing golden PNG
  keeps its bytes.

## Implementation notes

- **PR-103 (D94.1).** As decided, with these details. The tangents are
  integers within a coordinate, as a position is (D15); `SetKeyframeTangents`
  rounds each coordinate as `SetPositionKeyframe` rounds an offset. A
  segment is curved as soon as one of its two tangents is not zero. The
  bus gives a position animation or keyframe that a caller writes without
  its path fields zero tangents after the easing and `orientToPath: false`
  after the property, keeping the order of the keys it was given; the
  fields it was given stay as they were. The fixture `motion-path.json`
  moves an arrow turned along an S, an image on curves with a straight
  segment and a hold, and a text turned along an overshooting curve and then
  in four steps. The catalogue grows from 107 to 109 entries (D46). Every
  earlier golden PNG file keeps its bytes.
- **PR-104 (D94.3, D94.4).** As decided, with these details. The limits
  (question 3), measured in the pinned container with one script and one
  data asset of a size each, the time to the first frame over that of the
  same element without assets (about 0.5 s). A first pass, the median of
  three renders, had two assets of 256 KiB add 70 ms, of 512 KiB 136 ms, of
  1 MiB 362 ms, of 2 MiB 618 ms, and of 4 MiB 1335 ms; a tenth of the
  acknowledgement timeout is 200 ms. So `MAX_CUSTOM_HTML_ASSET_BYTES` is
  512 KiB and `MAX_CUSTOM_HTML_ELEMENT_BYTES` 1 MiB. The median of three
  proved noisy (a second pass gave 255 ms at the limit), so the pinned check
  takes the least of seven renders and keeps the limit under 200 ms (128 ms
  when it was recorded, in `custom-html-ai/asset-limits.json`). Unlike the text of D94.3, fonts count toward neither
  limit: they had none under D78, and a font of a script over 1 MiB would
  otherwise stop rendering in `0.33` what rendered in `0.32`. An image asset
  is `kadrion.assets.<id>` only if its media type is `image/*` other than
  SVG; an SVG asset only `image/svg+xml`. A data or script asset with a
  UTF-8 BOM is refused with `asset-url-invalid`. `AddNode` gives a Custom
  HTML element written without `assetIds` an empty list after
  `fontAssetIds`, as PR-103 does for the fields of a path, and
  `SetCustomHtml` requires it. A frame whose policy grew by its assets is
  still recognised as the shell of its element (`startsWithShell`), so the
  Player keeps it in place while it plays. The catalogue keeps its 109
  entries and grows by 1148 characters (`set_custom_html`,
  `check_custom_html`, `add_asset`). Every golden PNG file keeps its bytes.
- **PR-105 (D94.2).** As decided, with these details. A shape that already
  has a geometry animation is refused with `duplicate-animation-target`, the
  code the bus already gives for a second animation of one row, not a new
  `animation-exists`. A contour that draws nothing becomes one cubic of zero
  length; a drawing command after a close starts a new contour at the start
  of the closed one, as SVG does; an arc whose endpoints coincide draws
  nothing, and one of a zero radius is a line. A missing contour takes the
  start of the first geometry that has one at its index, and a contour is
  opened in every geometry when it is open in any. The start of a closed
  contour turns by the least sum over every point, its control points
  included. A rect or an ellipse is matched at the shape's own `width` and
  `height`. The arguments of `shapeMorph` take each keyframe's `easing` as
  given and leave it, the times, and the bounds of every number to the bus.
  `MAX_MATCHED_COMMANDS` (1000) is exported. The catalogue grows from 109 to
  110 entries (D46). Every package is `0.15.0`; no runtime build, Player dist
  tree, golden file, parity record, or pinned file changes.
