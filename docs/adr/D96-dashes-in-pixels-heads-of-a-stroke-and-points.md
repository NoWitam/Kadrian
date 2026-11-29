# D96 — Dashes in pixels, the heads of a stroke, and the points of a shape

- Status: Accepted — by the project owner on 2026-11-29, together with PR-107
  to PR-111 without a separate approval of each. The decisions follow the
  recommendations of the analysis of `kadrion-architect` of the same day.
- Date: 2026-11-29
- Supersedes: —
- Amends, each with an `Amended by` line:
  - D73 (73.2: a dash list carries its unit, per mille or pixels; 73.3: a
    shape with dashes in pixels or with heads is measured by the runtime and
    drawn without `pathLength`, every other shape as before; 73.6: the new
    errors and commands) (PR-107);
  - D74 (74.5: `svgToShapes` converts a dash array in user units into dashes
    in pixels instead of refusing it) (PR-108);
  - D35: the steps from `0.33` to `0.35` and the frozen `0.33` and `0.34`
    schemas (PR-108, PR-109);
  - D46: the descriptions of `set_shape_stroke` (PR-108, PR-109) and four
    tools of points (PR-110).
  - D32: the showcase `strokes`, D32.14 (PR-111).
- Related: D04, D12, D15, D16, D18, D22, D26, D30, D31, D33, D34, D54, D65,
  D67, D75, D94

## Context

A host's editor draws diagrams and explanations: a dashed connector between
two boxes whose dashes keep their length as the connector grows, an arrow at
the end of a line that draws itself, a curve whose points a user drags. Read
from `main` at `94d03fc` (schema `0.33`, `v0.16.0`) on 2026-11-29:

- **Dashes are in per mille of the outline.** `stroke.dash` lists dashes and
  gaps in per mille of the length of the whole outline (D73.2), drawn as one
  dash array over `pathLength="1000"` so that nothing is measured (D73.3).
  A dash of a line that grows grows with it; a pattern of "8 pixels on, 4
  off" cannot be stated, and `svgToShapes` refuses every `stroke-dasharray`
  (D74.5, `svg-not-convertible`).
- **A stroke has no ends.** An arrow is drawn today as a second shape whose
  position and turn a host computes from the path, and it does not follow a
  trim, a morph, or an animated width.
- **Points are replaced whole.** `SetShapeGeometry` replaces the whole
  geometry (D73.6); moving one point, inserting one on a segment, deleting
  one, or turning a straight segment into a curve is the host's arithmetic.
- **The runtime never measures an outline.** D73 rejected measuring because
  the runtime would compute a length differently from the browser. D94.1
  measures the length of a cubic motion path in 64 chords, and D94.2 converts
  arcs to cubics in `@kadrion/editor-sdk`.

## Decision

> D96: A dash list states its unit: per mille of the outline, as before, or pixels. A shape whose dashes are in pixels or whose stroke has heads is measured by the runtime (64 chords per command, arcs as cubics) and drawn without `pathLength`; every other shape keeps the bytes of D73. A stroke of an open outline may end in a head at either end (an arrow, a triangle, a circle, or a bar), computed by the runtime as geometry at the visible end of the trim. Schema `0.34` adds the unit and `0.35` the heads, each by a lossless step; four commands edit single points of a polygon or a path.

### 96.1 Dashes with a unit (schema `0.34`, PR-108)

`stroke.dash` becomes one of:

| Form                                    | Lengths                                                                |
| --------------------------------------- | ---------------------------------------------------------------------- |
| `{ "unit": "permille", "lengths": [] }` | integers 1 to 1000, per mille of the whole outline, at most 16 (D73.2) |
| `{ "unit": "px", "lengths": [] }`       | numbers 0 to 10 000, composition pixels, 2 to 16, not all 0            |

- In both, the lengths are dashes and gaps in turn, an even number of them
  (`stroke-dash-odd`), repeated from the start of the outline. A solid
  stroke is `{ "unit": "permille", "lengths": [] }`.
- A length of 0 in pixels is allowed: a dash of 0 with a round or square cap
  draws a dot. Lengths that are all 0 draw nothing and are refused with
  `stroke-dash-zero`.
- `step033To034` replaces every `dash` array `a` with
  `{ "unit": "permille", "lengths": a }`, in place, in every shape of every
  scene, group, and definition. Nothing else changes, and the step loses
  nothing (D35).

### 96.2 The outline measured (PR-108)

- **Which shapes.** The runtime measures the outline of a shape at an
  instant only when its stroke has dashes in pixels (96.1) or a head that is
  not `none` (96.3). Such a shape is drawn without `pathLength`: every
  length of its dash array is in pixels, as SVG reads them. Every other
  shape is drawn as D73.3 says, its dash array in per mille over
  `pathLength="1000"`; its state and its markup keep their bytes.
- **The measure** (`packages/runtime/src/outline.ts`). A line and a close
  are their exact length. A quadratic and a cubic are measured by 64 equal
  steps of their parameter, the sum of the chords (16 until PR-109, whose
  drift probe of 96.6 found 16 too few; see the implementation notes). An arc is first converted
  to cubics of at most a quarter turn each, by the conversion of SVG 1.1,
  appendix F.6.5, that D94.2 uses, duplicated into the runtime because the
  runtime may not depend on `@kadrion/editor-sdk` (D12); each cubic is then
  measured in 64 steps. A move adds no length. Only `+ - * /`,
  `Math.sqrt`, `cosSinOfDegrees`, and `atan2Degrees` are used (D24).
- **A trim in pixels.** The trim stays in per mille of the outline (D73.1).
  In a measured shape, a trim of `t` per mille is the length `t × L / 1000`
  along the measured length `L`.
- **The dash array in pixels.** The runtime cuts the pattern, repeated from
  the start of the outline, to the trim, as D73.3 does, but in pixels: each
  visible part and the gap to the next, the last gap `L + 1000` so that the
  pattern never repeats; `stroke-dashoffset` moves the first part to where
  it starts. An untrimmed stroke with dashes in pixels writes the pattern
  itself and lets the browser repeat it, which needs no measure. Dashes in
  per mille in a shape that is measured for its heads are converted to
  pixels by `L`.
- **The state.** `ShapeStrokeState` gains `dashUnit: 'px'` only in a
  measured shape. Its absence means per mille over `pathLength` 1000, so the
  state of every shape of `0.33` is deep-equal to what it was.
- **Drift.** The browser measures the outline itself; a length of the
  runtime differs from it by the error of 64 chords. Only a trim end or the
  head at it can move by that error; the pattern's dashes are absolute
  pixels from the start. The error is measured in the pinned Chromium
  (96.6).

### 96.3 Heads (schema `0.35`, PR-109)

- **Schema.** `stroke` gains `heads: { "start": Head, "end": Head }` after
  `join`, required (D16.1). A `Head` is `{ "kind": "none" }` or
  `{ "kind": "arrow" | "triangle" | "circle" | "bar", "size": Size }`, where
  `Size` is `{ "unit": "px", "value": 1 to 1000 }` (composition pixels) or
  `{ "unit": "stroke", "percent": 100 to 2000 }` (of the stroke's width at
  the instant, so it follows a `stroke/width` animation).
- **Open outlines only.** A head that is not `none` on a rectangle, an
  ellipse, a polygon, or a path that holds a `close` is refused with
  `head-on-closed-outline`: a closed outline has no end.
- `step034To035` writes `heads` of two `{ "kind": "none" }` after the `join`
  of every stroke. Nothing else changes.

### 96.4 The geometry of a head (PR-109)

- **Computed geometry, not markers.** The runtime states each head as a
  path in the pixels of the box (`ShapeNodeState.heads`, present only when a
  head is drawn), and the renderer draws it as one more `<path>` of the
  shape's `<svg>`. SVG markers were rejected (Alternatives).
- **Where.** The tip of the end head lies at the visible end of the trim,
  the tip of the start head at its visible start, on the outline as the
  runtime measures it. At a trim end of exactly 1000 (or a start of exactly 0) the tip is the exact end (start) point of the path and its direction
  the exact tangent there, so a head of an untrimmed stroke has no drift.
  Elsewhere the point and the tangent are those of the exact curve at the
  parameter the measure gives. In a path of several subpaths only the first
  and the last visible point carry heads.
- **Direction.** A head points along the outline, outward: the end head in
  the direction of travel, the start head against it. A degenerate tangent
  (a control point on its end) takes the next control point, then the chord.
- **Shapes**, of size `S` in pixels:
  - `arrow`: two lines from points `S` behind the tip and `S / 2` to either
    side to the tip, stroked with the stroke's width, cap, and join;
  - `triangle`: the tip and two points `S` behind it and `S / 2` to either
    side, filled;
  - `circle`: a circle of diameter `S` centred on the tip, filled;
  - `bar`: a rectangle `S` long across the outline and as thick as the
    stroke, centred on the tip, filled.
- **The stroke is shortened** by the head's inset, so that it does not show
  past a filled head: `S` for a triangle, `S / 2` for a circle, 0 for an
  arrow and a bar. The shortening applies to the trim's visible range
  before the dashes are cut.
- **No stroke, no heads.** A stroke of width 0, or a trim that leaves
  nothing, draws no head. A head is painted in the stroke's colour at the
  instant.
- A matte (D75) draws its shape's path as before, not its heads.

### 96.5 The points of a shape (PR-110)

Four commands, each with its tool, edit one point of a `polygon` or a
`path` and refuse any other node with `unsupported-node`; the result is
validated in full, so an edit that leaves the structure of a `geometry`
animation is `invalid-result`.

- `MoveShapePoint {nodeId, index, part, x, y}`: `part` is `point`,
  `control1`, or `control2`; moving a point moves the control points attached
  to it by the same offset.
- `InsertShapePoint {nodeId, segment, at}`: splits a segment at `at` per
  mille of its parameter (1 to 999) by de Casteljau, an arc first converted to
  cubics.
- `DeleteShapePoint {nodeId, index}`: a polygon keeps at least 3 points, a
  path its leading move.
- `SetShapeSegmentCurve {nodeId, segment, curve}`: `curve` `{x1, y1, x2, y2}`
  makes the segment a cubic, `null` a line; a polygon becomes a path.

### 96.6 Verification of the measure (PR-109)

The drift of 96.2 is measured in the pinned Chromium: the tip of a head at a
trim end, against the end of the stroke the browser draws, for lines,
quadratics, cubics, and arcs at 1080p. The gate is less than 0.5 pixel; the
result is recorded in the implementation notes.

### 96.7 `svgToShapes` (PR-108)

A `stroke-dasharray` in user units becomes dashes in pixels: each length
times the uniform scale of the element's transform, rounded to thousandths;
an odd list is repeated once, as SVG does. A list that is all 0 draws a solid
stroke and is converted to none. A list of more than 16 lengths after that,
a length above 10 000 pixels, and a `stroke-dashoffset` other than 0 are
`svg-not-convertible`.

### 96.8 Schemas, steps, and the release

- `0.34` (PR-108) and `0.35` (PR-109), each with its frozen reader of the
  version before it, its migration pair, and its compatibility corpus; the
  earlier corpora keep their bytes (D35, D43.6).
- PR-111 writes the host guide and a showcase and sets every package to
  `0.17.0`; the owner pushes the tag `v0.17.0` from `main`.

### 96.9 Not decided here

- Heads on closed outlines, at dash ends, or at the ends of inner subpaths.
- An offset of a dash pattern, and dashes that restart at each subpath.
- Heads in a matte, and markers of SVG assets.
- Measuring every shape: a shape without dashes in pixels or heads keeps the
  browser's own measure.

## Alternatives considered

- **Dashes in pixels without a unit tag** (a second field, or the sign of a
  length). A field beside `dash` lets two fields disagree; a tagged union
  states one meaning per document and its step is lossless.
- **SVG markers for heads.** A marker is placed at the vertex of the path,
  not at the end of a trim drawn by a dash array, and it does not shorten the
  stroke; its orientation at a trimmed end would need the runtime's measure
  anyway.
- **Measuring every shape.** It would change the markup and the state of
  every shape of `0.33` and expose all of them to the drift of 96.2.
- **Importing the conversion of arcs from `@kadrion/editor-sdk`.** The
  runtime may depend on the schema alone (D12).
- **One step for dashes and heads.** Two steps keep each corpus about one
  change and let PR-108 land on its own.

## Consequences

- `@kadrion/schema`: schema `0.34` and `0.35`, the union of dashes, the
  heads, the errors `stroke-dash-zero` and `head-on-closed-outline`, two
  steps and two frozen readers.
- `@kadrion/runtime`: `outline.ts`; the dash array in pixels and
  `dashUnit`; the heads. The runtime build changes, so Q14 reopens and
  parity is measured again in PR-108 and PR-109.
- `@kadrion/renderer-dom`: no `pathLength` for a measured shape; the paths of
  the heads.
- `@kadrion/editor-sdk` and `@kadrion/ai-sdk`: the description of
  `SetShapeStroke`, `svgToShapes`, four commands and their tools.
- Every golden PNG file keeps its bytes; every shape of `0.33` keeps its
  state and markup.

## Verification

- Unit tests: the steps and their migration pairs, the frozen readers, the
  negative fixtures of the new errors, the corpora `v0-34` and `v0-35`;
  lengths of `outline.ts` against closed forms (a line, a circle as arcs, a
  quadratic, a cubic); the dash array in pixels and no `pathLength` in the
  renderer; heads under a trim, a morph, and an animated width; every shape
  of `0.33` deep-equal in state.
- In the pinned Chromium: a dash pattern in pixels keeps its lengths on a
  line and an arc of different lengths (PR-108); the golden frames of heads
  and the drift probe (PR-109). Every earlier golden PNG file keeps its bytes.

## Implementation notes

- **PR-108** (2026-11-29): schema `0.34`, the frozen `0.33`, `step033To034`,
  the pair `migration-0-33-to-0-34`, and the corpus `compatibility/v0-34`
  (every file of `v0-33` an input of its own, and one document of its own,
  `dash-px.json`). The measure is `packages/runtime/src/outline.ts`; a
  cubic of about 200 pixels measured by 16 chords differs from its length by
  about 0.3 pixels, which the tests of the outline bound by 0.5 (a quadratic
  by 0.2). A state of `0.33` carries no `dashUnit`, so every shape of `0.33`
  keeps a deep-equal state. The runtime build is
  `sha256:5e623ae55f1b7a5d2b0eeaa1d3441921814b1ad025de787f6b81d3d15b7075d0`
  (568 746 bytes). In the pinned container (`--network none`), two isolated
  `goldens:update` passes wrote all 142 golden files byte for byte the same;
  every PNG file came out as committed, and the twenty-four manifests changed
  in `schemaVersion`, `compositionHash`, and `render.runtime.contentHash`
  alone. `tests/pinned/shapes.pinned.test.ts` passed (6 of 6), with the two
  tests of D96.2: a pattern of 20 and 20 pixels keeps its lengths on lines of
  200 and 400 pixels, and a trim of a measured line and circle ends where the
  browser's own measure puts it. The `test:pinned` pass that followed (388
  of 390) wrote the parity records, every row 0/0; the Player's dist tree is
  `sha256:2121967ffed03061b6c9d1cd705a324ca3440087dd98ff170fcb81a9bc3b4327`
  (89 files). Its failures were the canvas probe of D89.1, whose document
  still wrote a dash list of `0.33` and is corrected (it then passed in the
  pinned container), and the time to the first frame of growing Custom HTML
  assets (298 ms against 200 ms on a shared machine; timing that D96 does not
  touch, also seen during PR-104).

- **PR-109** (2026-11-29): schema `0.35`, the frozen `0.34`, `step034To035`,
  the pair `migration-0-34-to-0-35`, and the corpus `compatibility/v0-35`
  (every file of `v0-34` an input of its own, and one document of its own,
  `heads.json`); `head-on-closed-outline`; `packages/runtime/src/heads.ts`
  and the paths of the heads in the renderer, each a
  `<path data-kadrion-head>` after the shape's own path. The fixture
  `heads.json` (640x360, 1.6 s) holds an animated trim on a line, a cubic
  with dashes in pixels and an animated width, arcs with animated trims, a
  morph with dashes in per mille, and a path of two subpaths in a group.
  - **The drift probe of 96.6** (`tests/pinned/shapes.pinned.test.ts`,
    report `shapes/drift.json`) puts the tip of an arrow at trim ends of 100,
    250, 500, 750, 900, and 1000 per mille on seven outlines at 1080p and
    compares it with `getPointAtLength` of the browser at the same fraction
    of its own length. With 16 chords per curve, as PR-108 measured, the
    worst drift was 4.35 pixels (a cubic, and a cubic with a cusp), so the
    gate failed; a simulation of the chords against the exact length gave
    4.35 for 16, 1.17 for 32, 0.48 for 48, and 0.28 for 64. The measure now
    uses 64 chords per quadratic, cubic, and quarter arc (96.2, amended
    here). The worst drift is then 0.279 pixels, under the gate of 0.5:
    a line 0, a quadratic 0.041, a cubic 0.279, a cubic with a cusp 0.230,
    an arc 0.031, an arc of more than a half turn 0.038, and a path of
    every kind 0.106. No golden PNG file of PR-108 changed with it.
  - **Golden frames.** The runtime build is
    `sha256:61314043b84991c88a43b6dfe84aadb90a6f89933256835ca6dd5e044436fdf2`
    (580 774 bytes). In the pinned container (`--network none`), two
    isolated `goldens:update` passes wrote all 147 golden files byte for
    byte the same; every earlier PNG file came out as committed, the
    twenty-four earlier manifests changed in `schemaVersion`,
    `compositionHash`, and `render.runtime.contentHash` alone, and the four
    frames of `heads.json` joined them. The Player of the conformance host
    shows those four frames with zero differing pixels
    (`shapes/heads-player-comparison.json`). `tests/pinned/shapes.pinned.test.ts`
    passed (9 of 9), and the `test:pinned` pass that followed (393 of 393
    in 41 files) wrote the parity records, every row 0/0; the Player's dist
    tree is
    `sha256:39b627525ab9fa6eec854cf9eedad0bb4415770809299be759321a7e32f77a19`
    (90 files, with `heads.js`).
  - **Dashes restart at each subpath.** A stroke shortened for its heads is
    drawn by a dash array cut from the whole outline, but Chromium starts the
    dash array again at each subpath, so in the fixture the visible stroke of
    the second subpath of `heads-polyline` begins about 6 pixels later than
    the runtime's measure puts it. The heads are where the runtime puts them;
    a dash array over several subpaths has done the same since D73.3, and
    the question stays in 96.9.
  - A matte (D75) draws its shape's path as the state gives it, shortened by
    the insets of its heads, and draws no heads.
- **PR-110** (2026-11-29): `MoveShapePoint`, `InsertShapePoint`,
  `DeleteShapePoint`, and `SetShapeSegmentCurve` in
  `packages/editor-sdk/src/shape-points.ts`, each with its tool
  (`move_shape_point`, `insert_shape_point`, `delete_shape_point`,
  `set_shape_segment_curve`). What 96.5 leaves open is decided as follows.
  - **Indices.** A point of a polygon is an index of its points, its segment
    `i` the edge from point `i` to the next, the last back to the first. A
    point of a path is the index of the command that ends at it (a move,
    line, quadratic, cubic, or arc; a close has none), and its segment `i`
    is what command `i` draws (a line, quadratic, cubic, arc, or close; a
    move draws none). A point or segment that is not there, a close as a
    point, a move as a segment, and the leading move of a path for
    `DeleteShapePoint` are `index-out-of-range`; a part a point has not (a
    control point of a polygon, of a line, or of an arc, the second of a
    quadratic) is `invalid-argument`.
  - **Attached control points.** Moving the end point of a path command
    moves the second control point of a cubic that ends there and the first
    of a cubic that starts there; the control point of a quadratic belongs
    to both its ends and stays.
  - **A close.** Inserting into a close inserts a line to the new point
    before it; a close made a cubic gets a cubic back to the start of its
    subpath before it, and one made a line stays as it is.
  - **An arc** is split as its cubics of at most a quarter turn (the
    conversion of D94.2, `arcSegments`, now exported inside the package),
    the cubic that holds the parameter split by de Casteljau; at a joint of
    two cubics nothing is split. An arc whose ends coincide splits as a
    line.
  - **A polygon given a curve** becomes the path that draws it, `nonzero` as
    the renderer fills a polygon, its stroke starting at the same first
    point.
  - **Undo.** Each inverse is `SetShapeGeometry` with the geometry the shape
    had, so an undo restores it byte for byte; an edit that changes nothing
    writes no history. The geometry stored on the node is edited, not the
    keyframes of a geometry animation: a move keeps the structure and is
    accepted, an insertion, a deletion, and a change of kind are
    `invalid-result`.
  - The catalogue grows by the four tools and their names in
    `run_transaction` alone (9 581 characters); no runtime build, Player dist
    tree, golden frame, or pinned file changes.
- **PR-111** (2026-11-29): the host guide carries the steps from `0.33`
  (section 2), dashes in pixels, heads, the points of a shape, and their
  costs (section 5), and the heads and the four tools for a model (section
  6); the showcase `strokes` (D32.14) shows dashes in pixels drawn on, a head
  of every kind, heads that follow an animated width, and calls
  `set_shape_segment_curve`. Every package is `0.17.0` for the release
  `v0.17.0`, whose tag the owner pushes from `main`. The runtime build and
  the Player's dist tree keep the bytes of PR-109
  (`sha256:61314043b84991c88a43b6dfe84aadb90a6f89933256835ca6dd5e044436fdf2`);
  no golden file, parity record, or pinned file changes.
