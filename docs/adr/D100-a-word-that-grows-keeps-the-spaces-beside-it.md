# D100 — A word that grows keeps the spaces beside it

- Status: Accepted (owner, 2026-12-08)
- Date: 2026-12-08
- Supersedes: — (changes one sentence of D70.4, as stated below; D70 takes
  a `Superseded in 70.4 by D100` note only when the owner accepts this ADR)
- Related: D57 (57.3, 57.6), D69 (69.3), D70 (70.3, 70.4, 70.5), D83 (83.5,
  83.8), D20, D22, D33

## Context

A host exported a film of 1080 x 1920 whose captions show the spoken word in
yellow and larger (the host's „Powiększenie”, `highlight.scale` about 1.1)
over an outline of 8 % of the font size. In every frame where a word is
spoken, the space on both sides of it disappears: „Tylkoże tam”, „CzyliZiemia”,
„ieksperyment”, „puszczająkubek, a”. When the highlight moves on, the same
line reads with its spaces again. Measured on the film at 1.5 s to 3.0 s, the
yellow word reaches 9 to 14 pixels further on each side than the same word in
white, which is the scale about the word's centre; with the outline drawn
outside every glyph, the visible gap between two words is the space minus
twice the outline, so a growth of that size closes it.

The same document reduced to three words in the reference font, rendered by
the Producer in Chromium (the test of this ADR), gives at rest two gaps of 19
and 14 pixels, and with the middle word spoken at a scale of 1.25 a single gap
of 3 pixels: the word covers both spaces. A highlight of colour alone, or of an
outline of its own (D83.8), leaves the gaps as they are. The cause is D70.4
as decided: „A word that grows or moves is transformed: it does not change the
width of its line … a scaled word may overlap its neighbours, and the author
keeps `maxLineLength` low enough for the words to fit.” `maxLineLength` cannot
help: the overlap is at the spaces beside the word, whatever the line's
length.

## Decision

On a line of captions drawn in pieces, a word whose scale on the x axis is
above 1 moves the other words of its line apart by a transform, so that every
space keeps the width it has at rest. A word of width `w` scaled by `s`
reaches `(s − 1) · w / 2` beyond each side; the words before it and after it
move by that amount, and the line grows about the point its `align` holds
still: the centre for `center`, the left edge for `left`, the right edge for
`right`. It holds for every source of the word's scale — the highlight's
`scale`, its tracks, and a page animation of unit `word` — since the scales
multiply into the word's state (D70.3). A scale below 1 moves nothing.

- The lines and pages stay those of `captionPages` (D57.3, D83.5): nothing is
  laid out again, and a line breaks where it broke.
- The state does not change: the runtime's fragments are as before, and the
  renderer adds the move to the word's own offset when it writes the word's
  `transform` (D70.5). `w` is the word's layout width (`offsetWidth`), which
  no transform changes, read only on a line that holds a word scaled above 1;
  it depends on the document and its fonts alone, and the Player and the
  Producer read it with the same runtime build in the same way, whatever the
  Player scales its stage by.
- A render after any other render still yields the tree of a fresh mount
  (D54.3): the moves are computed from the state and the mounted tree on every
  call.
- Captions at rest, and every captions node drawn in one piece, are drawn
  byte for byte as before.

The sentence of D70.4 „a scaled word may overlap its neighbours, and the
author keeps `maxLineLength` low enough for the words to fit” becomes „a word
that grows moves the other words of its line apart by a transform, so that no
space is covered (D100)”. The rest of D70.4 stands.

## Alternatives considered

- **Lay the word out larger** (CSS `zoom`, or a larger `font-size` on the
  spoken word). The line would be laid out again at every word: lines of
  captions broken by width (D83.5) would no longer be the measured ones, the
  line box could grow taller and move the other lines of the page, and the
  glyphs would be rastered at another size than the scale draws them.
- **Widths from the font's metrics** (`fontMetrics`, D83.7). Exact without
  the DOM, but only measured nodes have metrics; every captions node with a
  scale would become measured, which changes what hosts and the segment keys
  must supply (D83.7, D92) for a correction of a few pixels.
- **Leave the decision, and let the host keep the scale low.** The host's
  scale of about 1.1 is already low; with an outline, any growth larger than
  the space minus twice the outline closes the gap, so the rule would forbid
  every useful scale.

## Consequences

- `@kadrion/renderer-dom` (`render.ts`, `writeCaptions`) changes; the schema,
  the runtime, the commands, and the tools do not. The runtime build changes,
  so the golden frames (D26.5) and the parity records (D33.6, D34.3) are
  produced again in the pinned container before this lands on `main`; of the
  golden frames, only those of the animated captions fixture where
  `captions-pop` speaks a word change.
- The descriptions of `captionHighlightSchema`, `SetCaptionHighlight`, and
  `set_caption_highlight` say „A scaled or moving word never pushes its
  neighbours”; they stay true of the lines and pages, and their words are
  changed with the catalogue snapshot (D46.5) in the pull request that the
  owner approves with this ADR.
- A host needs no change: its documents keep their meaning, and a scaled
  highlight now reads with its spaces.

## Verification

- `packages/renderer-dom/test/captions-motion.test.ts`: the transforms of the
  words of a line with a word scaled by 1.25, for `center`, `left`, and
  `right`; no move while no word is enlarged; the same tree after any earlier
  render.
- `tests/pinned/captions-motion.pinned.test.ts`: in the Producer, the gaps
  between the words of a line in an outline, with the middle word spoken at
  1.25, are within 2 pixels of the gaps at rest (19 and 14 at rest, 18 and 15
  spoken; before this change, one gap of 3).
