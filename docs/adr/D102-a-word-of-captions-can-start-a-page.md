# D102 — A word of captions can start a page

- Status: Proposed
- Date: 2026-12-10
- Related: D57 (57.1, 57.3, 57.5), D83 (83.5), D35, D42, D46.5, D77

## Context

A host makes captions from a transcription and shows them in pages: the
runtime fills a line greedily up to `maxLineLength` (or the width of the box,
D83.5) and every `maxLines` lines make a page (D57.3). The page therefore ends
where a line fills, not where a thought ends. In the host's films a page often
ends one word into the next sentence („…na orbicie. Ale”) or splits a phrase
before its conjunction, and the viewer reads half a sentence while the speaker
says the other half. The host knows where the thoughts end: the end of a
sentence, a comma before a conjunction, a pause in the speech. It has no way
to tell the engine, since the pages are a function of the words and the
style alone, and a word has only its text and its time.

Splitting the node into one captions node per thought would keep the meaning
but break one transcription into many nodes, each with its own style, its own
lifetime, and its own track, and every edit of the style would touch all of
them.

## Decision

1. **The field.** A word of captions has `pageStart`, a boolean, after its
   `durationUs`. `true`: the word ends the line and the page before it and is
   the first word of a new line and a new page. `false`: the word joins the
   page as `maxLineLength`, the width, and `maxLines` place it. On the first
   word of the node it changes nothing. Schema `0.37` is `0.36` plus this
   field, required on every word.
2. **The pages.** In both ways of breaking lines (by characters, D57.3, and by
   width, D83.5) a word that starts a page closes the open line, and the line
   it starts opens a new page. `maxLines` counts from the start of a page, so
   a page still holds at most `maxLines` lines, and a long thought still runs
   over several pages. A page is shown from its first word until the next
   page starts, as before; the highlight is unchanged. Without any `pageStart`
   true, the pages are exactly those of D57.3 and D83.5.
3. **The migration.** The step from `0.36` writes `"pageStart": false` after
   the `durationUs` of every word of every captions node; a template's words
   binding (D77) does the same in the definitions it holds. Every document
   keeps its pages.
4. **The command.** `SetCaptionPageStarts {nodeId, indices}` sets `pageStart`
   to true at the listed word indices (strictly ascending, each within the
   words) and to false at every other word; no text and no time changes. Its
   inverse names the indices that started a page before. It is no edit when
   they are the same. `SetCaptionWords` and `SetCaptionWord` take the field as
   part of a complete word.
5. **The tool.** `set_caption_page_starts` follows the command (D46), placed
   after `set_caption_word` and named in `run_transaction`. Its description
   tells a model to mark the starts of sentences, a comma before a
   conjunction, or a pause, so that a page never ends in the middle of a
   thought.
6. **Templates.** A words binding (D77) reads an optional `pageStart` field of
   each list item: `true` starts a page, anything else, or no such field,
   starts none.

## Alternatives considered

- **A list of page breaks on the node** (`pageBreaks: [3, 9]`). One more
  array that must follow every edit of the words: inserting, removing, or
  replacing a word would shift the indices, and every command on words would
  have to rewrite them. A flag on the word moves with the word.
- **The runtime finds the ends of thoughts** from punctuation or pauses.
  Language-dependent rules inside the engine, decided for every host; the
  host already knows its language and its transcription, and the engine stays
  a function of the document (D57.3).
- **One captions node per thought.** Works today, but splits one
  transcription into many nodes with copied styles; see Context.

## Consequences

- `@kadrion/schema` (schema `0.37`, the step `0.36` → `0.37`, the schema of
  `0.36` kept as data in `v0-36`, D35.4), `@kadrion/runtime`
  (`caption-lines.ts`, `text-frame.ts`), `@kadrion/editor-sdk` (the command,
  the words of `SetTemplateInput`), `@kadrion/ai-sdk` (the catalogue snapshot,
  D46.5), the fixtures, and the showcases change. The renderer does not.
- The runtime build changes, so its hash, the parity records (D33.6, D34.3),
  and Q14 are produced again in the pinned container before this lands on
  `main`. No golden PNG changes: every fixture keeps `pageStart: false`, so
  its pages are those of `0.36`; only the manifests of the golden frames are
  written again, for the new composition hashes, schema, and runtime hash.
- A host migrates its saved documents once (the step writes `false`
  everywhere), then marks the words where its thoughts start.

## Verification

- `packages/runtime/test/captions.test.ts`: a word that starts a page starts
  a new page and line; the first word changes nothing; `maxLines` counts from
  the page start; no page starts gives the pages of D57.3.
- `packages/runtime/test/text-frame.test.ts`: the same for lines broken by
  width (D83.5).
- `packages/editor-sdk/test/captions.test.ts`: `SetCaptionPageStarts` marks
  and clears, is undone exactly, is no edit when nothing changes, and refuses
  an index outside the words and a node that is not captions.
- `packages/schema/test/migrate.test.ts` and the fixtures of
  `migration-0-36-to-0-37`: the step writes `pageStart: false` after every
  `durationUs` and nothing else.
- `packages/ai-sdk/test/catalogue.test.ts`: the tool, its place, and the
  growth of the catalogue over the snapshot.
