# D46 — The tool catalogue derived from the command registry

- Status: Accepted — by the project owner on 2026-10-31, after PR-24 was merged
- Date: 2026-10-31
- Supersedes: —
- Extends: D31 (the tool contract of `set_node_position`), with an
  `Amended by: PR-24 (D46)` line
- Amended by: PR-28a (D50) on 2026-10-31: three tools, and the source durations of video assets in `describe_document` (D50.7)
- Amended by: PR-29a (D52) on 2026-10-31: six tools of audio (D52.6)
- Amended by: PR-29b (D53) on 2026-11-01: `describe_document` states the length of audio assets and of the sound of videos (D53.4)
- Amended by: PR-30 (D54) on 2026-11-01: seven tools of scenes, and the derived start of each scene in `describe_document` (D54.6)
- Amended by: PR-31 (D55) on 2026-11-01: five tools of the timeline (D55.7)
- Amended by: PR-32 (D56) on 2026-11-01: five tools of transitions, and the transitions in `describe_document` (D56.8)
- Amended by: PR-33 (D57) on 2026-11-02: three tools of captions, and `set_text_font` on captions (D57.8)
- Amended by: PR-34a (D58) on 2026-11-02: five tools of templates, and the template section in `describe_document` (D58.6)
- Amended by: PR-34b (D59) on 2026-11-02: four tools of conditions and repeats; the catalogue has 62 tools (D59.6)
- Amended by: PR-39b (D63) on 2026-11-03: the tool `set_node_focus`, 63 tools in all (D63.4)
- Amended by: PR-46 (D66) on 2026-11-07: `add_clip_transition_at_cut`, a tool that is no command, between the command tools and `run_transaction`; the catalogue has 66 entries (D66.6)
- Amended by: PR-48 (D68) on 2026-11-07: five tools of rotation, origin, crop, corner radius, and keyframe values (D68.7)
- Amended by: PR-49 (D69) on 2026-11-08: four tools of text styles and text animations; the catalogue has 77 entries (D69.7)
- Amended by: PR-50 (D70) on 2026-11-08: three tools of captions and the safe area, and the safe area in `describe_document` (D70.8)
- Amended by: PR-51a (D71) on 2026-11-09: four tools of effects; the catalogue has 84 entries (D71.6)
- Amended by: PR-56 (D78) on 2026-11-10: `check_custom_html` and `set_custom_html`; the catalogue has 100 entries (96 command tools and four others; written as 99 until PR-67), and `describe_document` shows the html (D78.5, D78.6)
- Amended by: PR-62 (D82) on 2026-11-11: `set_clip_speed` and `set_clip_reverse`, derived from their commands, and `freeze_frame`, a tool that is no command, after `add_clip_transition_at_cut`; a speed is a multiplier in every tool, converted by the command (D82.11); the catalogue grows from 100 to 103 entries (D82.9)
- Amended by: PR-67 (D83) on 2026-11-12: `set_node_size` sets the frame of a text and takes `null` for both sides to remove it, and the descriptions of `set_text_style`, `set_caption_style`, `set_caption_highlight`, and `add_node` carry the fields of `0.25` (PR-66); the catalogue keeps 103 entries and grows by 797 characters over the snapshot of `0.24`, within the 800 of W6 (D83.10)
- Amended by: PR-77 (D85) on 2026-11-16: the descriptions of `set_clip_fades`, `add_animation`, `set_keyframe_value`, `set_keyframe_easing`, `add_audio_clip`, `add_scene_audio_clip`, and `move_clip` carry a video's fades and volume curves, and those of `trim_clip_start`, `trim_clip_end`, and `set_clip_speed` name a clip's fades; no tool is added, the catalogue keeps 103 entries and grows by 518 characters over the snapshot of `0.25`, within the 700 of D85.8
- Amended by: PR-89 (D89) on 2026-11-22: `set_node_flip`, derived from `SetNodeFlip` after `set_node_origin`, and the description and example of `add_node` carry the flip; the catalogue grows from 103 to 104 entries and by 1 738 characters over the snapshot of `0.26`: the new tool (1 681), its name in `run_transaction` (16), and the flip of `add_node` (41) (D89.3)
- Amended by: PR-90 (D89) on 2026-11-22: 46.5: `set_composition_clear`, derived from `SetCompositionClear` after `set_safe_area`, and `describe_document` states the clear; the catalogue grows from 104 to 105 entries and by 1 357 characters over the snapshot of `0.27`: the new tool (1 296), its name in `run_transaction` (24), and the clear in `describe_document` (37) (D89.2)
- Amended by: PR-95 (D91) on 2026-11-26: `set_node_corners`, derived from `SetNodeCorners` after `set_node_flip`; `add_node`, `add_animation`, and `set_keyframe_value` carry the corners and the row `corners`; the catalogue grows from 105 to 106 entries and by 5 772 characters over the snapshot of `0.29`: the new tool (4 829), its name in `run_transaction` (19), and the corners of `add_node` (231), `add_animation` (234), and `set_keyframe_value` (459) (D91.1)
- Amended by: PR-96 (D91) on 2026-11-26: `set_text_number`, derived from `SetTextNumber` after `set_text_style`; `add_node`, `add_animation`, and `set_keyframe_value` carry a text's number and the row `number`; the catalogue grows from 106 to 107 entries and by 3 683 characters over the snapshot of `0.30`: the new tool (3 156), its name in `run_transaction` (18), and the number of `add_node` (115), `add_animation` (154), and `set_keyframe_value` (240) (D91.2)
- Amended by: PR-103 (D94) on 2026-11-28: `set_keyframe_tangents` and `set_position_orient`, derived from `SetKeyframeTangents` and `SetPositionOrient` after `set_position_keyframe`; `add_animation` and `add_keyframe` state the path fields of a position animation; the catalogue grows from 107 to 109 entries and by 4 992 characters over the snapshot of `0.31`: the new tools (3 239 and 1 264), their names in `run_transaction` (46), and the path of `add_animation` (313) and of `add_keyframe` (130) (D94.1)
- Amended by: PR-104 (D94) on 2026-11-28: `set_custom_html` takes `assetIds` and list parameters, `check_custom_html` states an image of a `data:` URL and `too-large`, and `add_asset` the types `data` and `script`; the catalogue keeps 109 entries and grows by 1 148 characters over the snapshot of `0.32`: `set_custom_html` (1 032), `check_custom_html` (100), and `add_asset` (16) (D94.3, D94.4)
- Amended by: PR-105 (D94) on 2026-11-28: `morph_shape`, a tool that is no command, after `freeze_frame`: the transaction `shapeMorph` builds, run by `executeTool` as one `dispatchTransaction`; the catalogue grows from 109 to 110 entries and by 3 398 characters, the tool alone (D94.2)
- Amended by: PR-107 (D96) on 2026-11-29: `set_shape_stroke` states dashes with their unit (PR-108) and the heads of a stroke (PR-109); `move_shape_point`, `insert_shape_point`, `delete_shape_point`, and `set_shape_segment_curve`, derived from their commands (PR-110); the growth of the catalogue is recorded in the implementation notes of D96 (D96.1, D96.3, D96.5)
- Amended by: PR-118 (D99) on 2026-12-04: `set_video_alpha`, derived from `SetVideoAlpha` after `set_video_asset`; `add_node` states the `alpha` of a video node, and `describe_document` states it as the document stores it, with no change of its own text; the catalogue grows from 114 to 115 entries (108 to 109 command tools) and by 2 075 characters over the snapshot of `0.36`: the new tool (1 943), its name in `run_transaction` (18), and the alpha of a video in `add_node` (114) (D99.8)
- Amended by: PR-137 (D104) on 2026-12-16: the descriptions and input schemas of `set_instance_input`, `add_node`, `add_definition`, `replace_definition`, `set_custom_html`, and `describe_document` state the input types `asset` and `time`, the bindings `asset-id`, `cue`, and `parameter`, the time of the holder, the bound of placements (`placements-exceeded`), and `definitionTimes`; the paragraph on definitions that seven tools share loses two clauses `main` no longer holds true (no video or Custom HTML, no asset inputs), so `remove_definition`, `convert_to_definition`, `expand_instance`, and `clear_instance_input` change by that alone, and `convert_to_definition` by `placements-exceeded` in place of a node no definition could hold; no tool is added, the catalogue keeps 116 entries and grows by 3 040 characters over the snapshot of `0.40` after PR-136: `describe_document` (107), `add_node` (289), `add_definition` (887), `set_instance_input` (684), `replace_definition` (968), `set_custom_html` (369), the three tools of the shared paragraph (−69 each), and `convert_to_definition` (−57) (D104.6)
- Related: D09, D12, D30, D31, D38, D39, D40, D41, D42,
  [roadmap of phase three](../roadmap/phase-3.md) PR-24

## Context

Item 10 of the host editor's needs asks for "AI tools derived from the command
registry, on the same bus". The registry of `@kadrion/editor-sdk` holds 24
commands (D38.1), each with a closed argument schema of its own (D31.2,
D38.11, D39.1, D40, D41.3, D42.10), but `@kadrion/ai-sdk` exposes one tool,
`set_node_position` (D31). The notes under D31 defer every other tool to
PR-24, and the phase-three plan adds the rule that from PR-24 on "a command
without AI metadata does not compile", so that the commands of PR-28 to PR-34
bring their tools with them.

A model cannot see the canvas: to name a node it must first learn the node's
ID, and to make one change out of several edits — a new text, placed and
coloured — it needs them in one history entry, as a user's gesture would be
(D38.4).

## Decision

### D46.1 Every command carries AI metadata in `editor-sdk`

`@kadrion/editor-sdk` keeps a table of AI metadata keyed by the members of
`Command['type']`, typed so that a command without an entry, or an entry
without a command, fails compilation. Each entry holds:

- `description` — written for a model: what the command changes, its units
  (composition pixels, integer microseconds, factors), and the error codes it
  is refused with;
- `example` — arguments typed as `CommandArguments<T>`, the command without
  its discriminator, so an example with a missing or extra field fails
  compilation;
- `argumentsSchema` — the very schema object the package already exports for
  the command (D31.2).

The table sits beside the registry (`tools.ts`), not inside its entries: the
mapped type gives the same compile-time guarantee, and the registry stays the
place of parsing and editing. It is exported as `COMMAND_TOOL_METADATA`,
deep-frozen, in the order of `COMMAND_TYPES`.

### D46.2 `ai-sdk` derives the catalogue and adds nothing to the arguments

`TOOL_CATALOGUE` is built once, by a call, and deep-frozen (D31.8). Its order
is fixed: `describe_document`, then one tool per command in the order of
`COMMAND_TYPES`, then `run_transaction`. A command tool's

- `name` is the command type in `snake_case` (`toolNameOf`), so
  `SetNodePosition` stays `set_node_position`;
- `description` is the metadata's description, one fixed sentence on the bus,
  and the line `Example arguments: <the example as JSON>`;
- `inputSchema` is `argumentsSchema` itself, not a copy.

`setNodePositionTool` of D31.1 is now the catalogue's own entry; its
description changes, its name and schema do not. `ToolDefinition.inputSchema`
widens from `ClosedObjectSchema<string>` to `ToolInputSchema`, the union of the
command schemas (some of which hold an open object, D39.1, D41.3) and the two
schemas below.

A committed snapshot of the catalogue (`packages/ai-sdk/test/catalogue.snap`)
makes every change of a name, a text, or a schema a reviewed change of the
contract a model reads.

### D46.3 `describe_document` reads and never writes

`editor-sdk` exports `describeDocument(document)`, a pure function of a
validated document: the canvas, `fps`, and `durationUs`; every scene with its
nodes from the bottom layer to the top, each with `id`, `type`, `parentId`,
`layer`, `startUs`, `durationUs`, its other stored `fields` (animations with
their keyframes included), and a group's `children`; and the assets and clips
as stored. The `html` of a Custom HTML element is left out: no command edits
it, and it can be long. The result is a fresh JSON value, deep-frozen.

It lives in `editor-sdk` because reading the document's shape needs the
document's types, which `ai-sdk` may not import (D31.7). The tool
`describe_document` takes exactly `{}` and calls `getDocument` once.

### D46.4 One executor, three capabilities of the bus

`executeTool(bus, name, args)` runs one call of the catalogue:

- a command tool builds `{ type, ...args }` exactly as D31.3 does (an own
  `type` is refused; a value that is not an object goes to the bus unchanged)
  and calls `dispatch` once;
- `run_transaction` takes `{ calls: [{ name, arguments }, …] }`, at least one
  call, each naming a command tool; it builds every command the same way and
  calls `dispatchTransaction` once, so the calls are all applied or none, form
  one history entry, and a failure names the index of its command (D38.4).
  `describe_document` and `run_transaction` cannot be nested;
- `describe_document` calls `getDocument` once.

The bus parameter is `ToolBus = Pick<CommandBus, 'getDocument' | 'dispatch' |
'dispatchTransaction'>`: no undo, no redo, no subscription, so the AI's edits
share the host's history but the AI cannot walk it. A name outside the
catalogue is `unknown-command`; arguments the tool's schema refuses are
`invalid-argument`; every other failure is the bus's own `EditorError`
(D31.6). The result is frozen: `{ kind: 'command', result }`,
`{ kind: 'transaction', result }`, or `{ kind: 'description', description }`.
`executeSetNodePosition` stays, with `dispatch` alone.

### D46.5 The rule for later commands

A pull request that adds a command adds its metadata entry — or does not
compile — and with it its tool, its row in the differential test, and the
changed snapshot.

## Alternatives considered

- **Metadata inside each registry entry** — the same guarantee, but 24
  descriptions inside `registry.ts`, whose entries are about parsing and
  editing.
- **A generic `execute_command` tool taking `type`** — one tool with every
  argument shape behind one open schema; a model would read no per-command
  description, and D31.3 rules out a `type` the model chooses.
- **`describe_document` returning the raw document** — the model would have
  to infer layers, parents, and group membership from array positions, and
  would receive the Custom HTML source.
- **Undo and redo tools** — the history is the host's (D31.4); the host
  decides whether a model may undo, through its own UI.

## Consequences

- `@kadrion/editor-sdk` gains `COMMAND_TOOL_METADATA`, `describeDocument`, and
  their types. Its dependencies are unchanged.
- `@kadrion/ai-sdk` gains `TOOL_CATALOGUE`, `toolNameOf`, `executeTool`, and
  their types; `ToolDefinition.inputSchema` widens. Its dependencies are
  unchanged (D12).
- No schema, runtime, renderer, Player, or Producer change: the runtime build,
  the parity record, the golden frames, and Q14 are untouched.
- The commands of PR-28 to PR-34 carry their tools by D46.5.

## Verification

- `packages/editor-sdk/test/tool-metadata.test.ts`: one entry per command in
  registry order, the exported schema object itself, an example both Ajv and
  `parseCommand` accept, refusals described, deep-frozen.
- `packages/editor-sdk/test/describe.test.ts`: layers, parents, children,
  lifetimes, fields without `html`, assets and clips, deep-frozen, no shared
  objects, the same text for the same document.
- `packages/ai-sdk/test/catalogue.test.ts`: the catalogue covers
  `COMMAND_TYPES` exactly and in order, names are unique `snake_case`, every
  schema compiles under Ajv's strict mode and accepts its example, the text is
  the same on every load and equals the committed snapshot, and the export
  surface.
- `packages/ai-sdk/test/tools.test.ts`: for all 24 commands, the tool and the
  command give the same document byte for byte, the same inverse, and the same
  created IDs, with one `dispatch`; refused calls leave the document and both
  stacks untouched; `run_transaction` equals `dispatchTransaction` and is one
  undo; `describe_document` uses `getDocument` alone; and every tool accepts
  exactly the arguments its `inputSchema` accepts.
