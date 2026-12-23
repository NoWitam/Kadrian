# Phase six: speed, freeze frames, and reverse playback of clips

- Status: Accepted as a direction by the project owner on 2026-11-11 (PR-58),
  together with its design ADR
  [D82](../adr/D82-clip-speed-freeze-frames-and-reverse-playback.md), with
  every recommendation of the questions of D82 and of the questions at the end;
  speeds are written as multipliers (D82.11). Accepting this roadmap approves
  no pull request: each one below is approved on its own, before it starts and
  again before its commit and push, as in phase five.
- Starting point: `main` at `685fbfc`. Phase five is complete (PR-45 to
  PR-57, D65 to D81), schema `0.23`, released as `v0.6.0`.
- Authority: `AGENTS.md` and the ADRs in [`docs/adr`](../adr/README.md). This
  document plans; it decides nothing that needs an ADR. The decisions it relies
  on are those of D82, accepted by the owner on 2026-11-11.
- Predecessor: [phase five](phase-5.md).

## Goal

Give a host's video editor three edits of a clip on its timeline, each the same
in the Player's preview and in the Producer's export, each edited through the
command bus and offered as an AI tool:

1. **Speed**: a clip played from 0.25× to 4×, with its sound, the pitch kept.
2. **A freeze frame**: one source frame held for a chosen duration.
3. **Reverse**: a clip played backwards, picture and sound.

Kadrion stays an engine (D01) and owns the schema (D02). Where this document
says "the host", it means any application that embeds Kadrion; nothing here
names one, depends on one, or knows its tracks or its domain objects. Ripple
edits of the rest of a timeline, speed ramps, and the controls of a timeline
stay the host's or a later phase's (D82.10).

## What the current repository fixes (read on 2026-11-11)

Each fact is a constraint on a pull request below; D82's context states them
with their files.

- **Source time is `sourceStartUs + (u − startUs)`** for a video node and an
  audio clip (D49.5, `packages/schema/src/source-frame.ts`), and the frame is
  the last one at or before it (`sourceFrameIndex`). Instances use the same
  rule for definition time (D65.4, D76) and hold no video.
- **The audio plan** (`packages/schema/src/audio-plan.ts`) says "speed is 1"
  for every entry; the Producer mixes it with FFmpeg by sample counts
  (`audioPassGraph`, D52.5) and the Player with Web Audio (D53.2), within 1e-4
  of each other (D53.5).
- **The Player decodes each frame from its IDR picture** (D79.5) and keeps four
  PNG files per video; **the Producer decodes forward from frame 0** and starts
  again from frame 0 to go back (`packages/producer/src/video.ts`).
- **Timeline commands** (D55) and the cut helper (D66.5) keep frames exactly
  because the map has slope 1.

## Rules for every pull request of this phase

The rules of [phase five](phase-5.md#rules-for-every-pull-request-of-this-phase)
hold unchanged: the owner approves each pull request before it starts and
again before its commit and push; no test is skipped, no failed run repeated,
and no timeout raised without the owner's prior consent; a change of the
schema, the runtime, or the DOM renderer reopens Q14 by the procedure of
[the first CI run](../ci/first-run.md); a change of the Player's dist tree
needs a parity record measured again; every new command carries its tool; one
schema version per schema change; nothing for the host's domain.

Added for this phase:

- **Speed 1 forwards stays byte for byte.** A render of a document without a
  mapped clip writes the same frames, sound, and manifests as on `main`; every
  pull request that touches the Producer's decode or its audio pass shows it
  in the pinned container, as D80 did. (Amended by: PR-85 (D88), in force
  from PR-86 and PR-87, D88.5: after D88 an export writes the same picture,
  sound, and MP4 bytes, and its manifest differs in `version`, `capture`, the
  hashes of `frames`, and, for a range job that starts late in a source,
  `video.seekArgs`; `renderFrames` and a still keep the rule in full.)
- **One function per rule, shared by both hosts.** The time map lives in
  `@kadrion/schema`, the stretch of sound in `@kadrion/runtime`; neither host
  computes either on its own (D82.1, D82.6).

## The pull requests, in order

The order puts the two pieces that can be measured without a schema change
first, so that the schema step only wires what is already proven.

| Order | PR     | Subject                                                      | Schema | Runtime build | Player dist | Q14 | Size |
| ----: | ------ | ------------------------------------------------------------ | ------ | ------------- | ----------- | --- | ---- |
|     1 | PR-58  | D82 and this roadmap (documents only)                        | —      | —             | —           | —   | S    |
|     2 | PR-59  | The time map and the stretch of sound (library only)         | —      | no (checked)  | —           | —   | M    |
|     3 | PR-60  | Decoding backwards in the Player and the Producer            | —      | —             | yes         | yes | M    |
|     4 | PR-61  | Schema `0.24`: speed, freeze, and reverse in both hosts      | `0.24` | yes           | yes         | yes | L    |
|     5 | PR-62  | Commands and tools: speed, reverse, and a freeze frame       | —      | —             | —           | —   | M    |
|     6 | PR-64  | D83 (documents only)                                         | —      | —             | —           | —   | S    |
|     7 | PR-65  | Font metrics and measured lines (library only)               | —      | no (checked)  | —           | —   | M    |
|     8 | PR-66  | Schema `0.25`: the frame, alignment, the width mode, W5      | `0.25` | yes           | yes         | yes | L    |
|     9 | PR-67  | `SetNodeSize` on a text, descriptions, the budget of W6      | —      | —             | —           | —   | S    |
|    10 | PR-63  | Showcases, the host guide, and the release                   | —      | —             | —           | —   | S    |
|    11 | PR-68  | The host guide and a showcase of D83 (with PR-63)            | —      | —             | —           | —   | S    |
|    12 | PR-69  | D84 (documents only)                                         | —      | —             | —           | —   | S    |
|    13 | PR-70  | Inflate and the WOFF container (library only)                | —      | no (checked)  | —           | —   | M    |
|    14 | PR-71  | Brotli, the dictionary, and the WOFF2 container              | —      | no (checked)  | —           | —   | L    |
|    15 | PR-72  | `fontMetrics` reads WOFF and WOFF2 in both hosts             | —      | yes           | yes         | yes | M    |
|    16 | PR-73  | The host guide, the README, and the release                  | —      | —             | —           | —   | S    |
|    17 | PR-74  | D85 (documents only)                                         | —      | —             | —           | —   | S    |
|    18 | PR-75  | The volume curve on the grid and the envelope (library)      | —      | no (checked)  | —           | —   | M    |
|    19 | PR-76  | Schema `0.26`: a video's fades and volume curves, mixed      | `0.26` | yes           | yes         | yes | L    |
|    20 | PR-77  | Commands and tools: fades of a video, a clip's animations    | —      | —             | —           | —   | S    |
|    21 | PR-78  | The host guide, ducking as keyframes, and the release        | —      | —             | —           | —   | S    |
|    22 | PR-80  | D86 and D87 (documents only)                                 | —      | —             | —           | —   | S    |
|    23 | PR-79  | The reader of the decoder's output, one frame at a time      | —      | —             | —           | —   | S    |
|    24 | PR-81  | D86: the mark of a frame, the test under load, `v0.9.1`      | —      | —             | —           | —\* | M    |
|    25 | PR-82  | D87: the forward stream and the pool of workers              | —      | —             | yes         | —   | M    |
|    26 | PR-83  | D87: protocol version 3 and the canvas of a video node       | —      | yes           | yes         | yes | M    |
|    27 | PR-84  | D87: the host guide and the release                          | —      | —             | —           | —   | S    |
|    28 | PR-85  | D88 and its roadmap rows (documents only)                    | —      | —             | —           | —   | S    |
|    29 | PR-86  | D88: the fast capture of an export, manifest version 6       | —      | —             | —           | —   | M    |
|    30 | PR-87  | D88: a first start that seeks in an export, host guide       | —      | —             | —           | —†  | M    |
|    31 | PR-88  | D89 and its roadmap rows (documents only)                    | —      | —             | —           | —   | S    |
|    32 | PR-89  | D89: schema `0.27`, the flip of a node and its command       | `0.27` | yes           | yes         | yes | M    |
|    33 | PR-90  | D89: schema `0.28`, the clear and transparent stills         | `0.28` | yes           | yes         | yes | M    |
|    34 | PR-91  | D89: schema `0.29`, a still canvas up to 8192                | `0.29` | yes           | yes         | yes | M    |
|    35 | PR-92  | D89: the host guide and the release                          | —      | —             | —           | —   | S    |
|    36 | PR-93  | D90: every changed tile rastered whole, `v0.12.1`            | —      | —             | —           | yes | S    |
|    37 | PR-94  | D91 and its roadmap rows (documents only)                    | —      | —             | —           | —   | S    |
|    38 | PR-95  | D91: schema `0.30`, four corners of a node and a command     | `0.30` | yes           | yes         | yes | M    |
|    39 | PR-96  | D91: schema `0.31`, a number in a text and a command         | `0.31` | yes           | yes         | yes | L    |
|    40 | PR-97  | D91: the host guide, a showcase, and `v0.13.0`               | —      | —             | —           | —   | S    |
|    41 | PR-98  | D92 and D93 and their roadmap rows (documents only)          | —      | —             | —           | —   | S    |
|    42 | PR-99  | D92: the keys of segments and `segment-keys`                 | —      | —             | —           | —   | M    |
|    43 | PR-100 | D92: a grid of spans and the join by keys                    | —      | —             | —           | —   | L    |
|    44 | PR-101 | D93: `check-custom-html`, the host guide, `v0.14.0`          | —      | —             | —           | —   | S    |
|    45 | PR-102 | D94 and its roadmap rows (documents only)                    | —      | —             | —           | —   | S    |
|    46 | PR-103 | D94.1: schema `0.32`, a motion path and two commands         | `0.32` | yes           | yes         | yes | L    |
|    47 | PR-104 | D94.3, D94.4: schema `0.33`, assets and lists in Custom HTML | `0.33` | yes           | yes         | yes | L    |
|    48 | PR-105 | D94.2: shapes matched for a morph, host guide, `v0.15.0`     | —      | —             | —           | —   | M    |
|    49 | PR-106 | D95: a permanent WebRTC block, `v0.16.0`                     | —      | yes           | yes         | yes | M    |
|    50 | PR-107 | D96 and its roadmap rows (documents only)                    | —      | —             | —           | —   | S    |
|    51 | PR-108 | D96.1, D96.2: schema `0.34`, dashes in pixels, the measure   | `0.34` | yes           | yes         | yes | L    |
|    52 | PR-109 | D96.3, D96.4: schema `0.35`, the heads of a stroke           | `0.35` | yes           | yes         | yes | L    |
|    53 | PR-110 | D96.5: four commands of points and their tools               | —      | —             | —           | —   | M    |
|    54 | PR-111 | D96: the host guide, a showcase, and `v0.17.0`               | —      | —             | —           | —   | S    |
|    55 | PR-112 | D97: every frame loop skips ahead by a seek, `v0.17.1`       | —      | —             | —           | yes | S    |
|    56 | PR-113 | D99 and its roadmap rows (documents only)                    | —      | —             | —           | —   | S    |
|    57 | PR-114 | D99.9: alpha on a canvas and luma bytes, measured            | —      | —             | —           | —‡  | M    |
|    58 | PR-115 | D99.1 to D99.5: schema `0.36`, alpha in the Producer         | `0.36` | yes           | yes         | yes | L    |
|    59 | PR-116 | D99.6: alpha in the Player's sought frames, its parity       | —      | no (checked)  | yes         | —   | M    |
|    60 | PR-117 | D99.6: alpha in the Player's playing frames                  | —      | no (checked)  | yes         | —   | M    |
|    61 | PR-118 | D99.8: `SetVideoAlpha` and its tool                          | —      | —             | —           | —   | M    |
|    62 | PR-119 | D99: the host guide, a showcase, and `v0.18.0`               | —      | —             | —           | —   | S    |
|    63 | PR-120 | D100: the host guide and `v0.19.0`                           | —      | —             | —           | —   | S    |
|    64 | PR-121 | A faster hand-off of a video frame to the page, same bytes   | —      | yes           | yes         | —   | S    |
|    65 | PR-122 | D101 in the host guide and `v0.19.1`                         | —      | —             | —           | —   | S    |
|    66 | PR-123 | D102: a word of captions starts a page, schema `0.37`        | `0.37` | yes           | yes         | yes | M    |
|    67 | PR-124 | D102 in the host guide and `v0.20.0`                         | —      | —             | —           | —   | S    |
|    68 | PR-125 | D103 and its roadmap rows (documents only)§                  | —      | —             | —           | —   | S    |
|    69 | PR-126 | D103 KL1: layout facts in the render page§                   | —      | yes           | yes         | yes | M    |
|    70 | PR-127 | D103 KL2: `inspectLayout` and `layout-facts`§                | —      | —             | —           | —   | M    |
|    71 | PR-128 | D103 KL3: runs of text of Custom HTML§                       | —      | yes           | yes         | yes | M    |
|    72 | PR-129 | D103 KL4: pixel statistics of regions§                       | —      | —             | —           | —   | M    |
|    73 | PR-130 | D103 KL5: the host guide and `v0.21.0`§                      | —      | —             | —           | —   | S    |
|    74 | PR-131 | D104 and its roadmap rows (documents only)¶                  | —      | —             | —           | —   | S    |
|    75 | PR-132 | D104 E1: placements of video and HTML, measured¶             | —      | —             | —           | —‖  | M    |
|    76 | PR-133 | D104 E2: schema `0.38`, asset and time inputs¶               | `0.38` | yes           | yes         | yes | L    |
|    77 | PR-134 | D104 E3: schema `0.39`, video in a definition¶               | `0.39` | yes           | yes         | yes | L    |
|    78 | PR-135 | D104 E4: placed videos in the Player, parity¶                | —      | no (checked)  | yes         | —   | M    |
|    79 | PR-136 | D104 E5: schema `0.40`, Custom HTML in a definition¶         | `0.40` | yes           | yes         | yes | L    |
|    80 | PR-137 | D104 E6: commands, checks, and tool descriptions¶            | —      | —             | —           | —   | M    |
|    81 | PR-138 | D104 E7: the host guide, a showcase, and `v0.22.0`¶          | —      | —             | —           | —   | S    |

Sizes are rough, tests included: S under 500 changed lines, M 800 to 1 500, L
2 000 to 3 000 (most of it the step, the corpus, and fixtures).

\* PR-81 changes no schema, runtime, or renderer, so Q14 does not reopen by its
rule; it adds a pinned test file and changes one pinned assertion, and its
pinned run is the evidence (D86).

† PR-87 reopens Q14 only if it changes fixtures (D88).

‡ PR-114 changes no schema, runtime, or renderer, so Q14 does not reopen by its
rule; it measures in the pinned container, and its pinned run is the evidence
(D99.11). If its measurement stays as a pinned file, `REQUIRED_PINNED_FILES`
grows in its diff.

§ Outside the plan of D82: PR-125 to PR-130 are the pull requests of
[D103](../adr/D103-layout-facts-of-a-rendered-frame.md) (layout facts of a
rendered frame), KL1 to KL5 of D103.7, which add no edit of a clip and change
no schema. The owner placed them after PR-124 (question 5 of D103) and
approves each on its own.

¶ Outside the plan of D82: PR-131 to PR-138 are the pull requests of
[D104](../adr/D104-the-hosts-media-in-elements.md) (the host's media in
elements), E1 to E7 of D104.10, which add no edit of a clip. The owner
approved the start of D104 on 2026-12-16 and approves each pull request on
its own.

‖ PR-132 changes no schema, runtime build, renderer, or Player dist tree, so
Q14 does not reopen by its rule; it measures in the pinned container, and its
pinned run is the evidence (D104.10). If its measurement stays as a pinned
file, `REQUIRED_PINNED_FILES` grows in its diff.

PR-64 to PR-68 are the pull requests of
[D83](../adr/D83-a-text-frame-and-lines-measured-from-the-font.md) (a text
frame, alignment, and lines measured from the font), which the owner accepted
on 2026-11-11 and ordered after PR-62 and before PR-63, so that the release
`v0.7.0` carries schema `0.24` and `0.25` and the host pins once (question 13
of D83). Their plan is the implementation plan of D83; their statuses are
below, after PR-62, and in D83.

### PR-58 — D82 and this roadmap (documents only)

- Status: the owner answered the questions on 2026-11-11 and accepted D82 and
  this roadmap; the `Amended by: PR-58 (D82)` lines of D49, D50, D51, D52,
  D53, D55, and D79 are written, each naming the pull request from which it is
  in force, and `AGENTS.md` names phase six as current (question 1). Open
  until it is merged.

- **Goal:** one model for speed, freeze, and reverse before any code.
- **Scope:** D82 (Proposed), this document, and the row of D82 in the index of
  ADRs.
- **Acceptance:** the owner answers the questions of D82 and of this document;
  `node --run format:check` and `tests/repo/adr.test.ts` pass.
- **Impact:** none on Q14, the runtime build, parity, or golden frames.
- **Not included:** any code.

### PR-59 — The time map and the stretch of sound (library only)

- Status: in review. The functions, the constants of `stretchSound`, and the
  quality check are recorded in the implementation notes of D82. Deviations
  from this plan, confirmed by the owner on 2026-11-11: the shifts of `stretchSound` are
  chained within blocks of 32 grains and restart at each block's quietest
  grain, since a shift that follows only the nominal grain before it keeps no
  phase on a pitched sound (D82, question 11); the map's floor rule is
  exported as `sourceTimeOfScene` and the sampled range as `clipSourceRange`
  beside the unchanged `sourceTimeUs` and `sampledSourceRange`, and both
  pieces are entries of their own (`@kadrion/schema/time-map`,
  `@kadrion/runtime/stretch`) so that the runtime build and the Player's dist
  tree keep their bytes; at the host's
  request, `stretchSourceRange` of the runtime gives the source range a sound
  reads, and the host guide lists the helpers. Open: the owner listens to the
  recordings; the pinned comparison of Node and Chromium runs in the pinned
  container (a pinned test file added while Q14 is open).

- **Goal:** the two shared functions, proven on their own, before any document
  can use them.
- **Scope (D82.1, D82.2, D82.6):**
  - `@kadrion/schema`: the exact map (`clipTimeMap`), advancing it by `d`, the
    floor rule, the sampled range forwards and reversed, and
    `sceneTimesOfSource`, as functions over explicit arguments; `sourceTimeUs`
    and `sampledSourceRange` are not changed yet; `parseSpeed` and
    `formatSpeed`, the multiplier notation (D82.11);
  - `@kadrion/runtime`: `stretchSound`, anchored WSOLA in `+ − · /` only, with
    its constants (grain length, window, search radius) fixed by a quality
    check: speech and music fixtures at 1/4, 1/2, 3/4, 3/2, 2, and 4, compared
    with a sequential WSOLA of the same constants, recordings handed to the
    owner (question 11 of D82); speed 1 reversed is the samples reversed.
- **Packages and documents:** schema, runtime, tests; D82 records the constants.
- **Acceptance:** the map equals an independent rational reference for 2 000
  seeded clips; advancing by `d` equals the map at `e + d`; `stretchSound`
  gives the same SHA-256 in Node and in the pinned Chromium for every fixture
  and speed; the halves of a split equal the whole sample for sample; a sine's
  pitch is kept within 1 %; the owner has heard the recordings.
- **Impact:** the runtime build is expected to stay byte for byte (the page
  imports neither function); if it changes, Q14 reopens by its procedure.
- **Not included:** any field, command, or host change.

### PR-60 — Decoding backwards in the Player and the Producer

- **Goal:** both hosts can show the frames of a source in any order at a
  bounded cost, with the pixels they show today.
- **Scope (D82.4, D82.5):**
  - Player: the cache of decode runs (planes of every sampled frame of a run,
    256 MiB per Player, least recently used first);
  - Producer: going back seeks to the IDR picture before the frame (the rule of
    D79.5; `holdsIdr` moves to `@kadrion/renderer-dom`), a window of 64 frames,
    and `seekArgs` in the render manifest only when a job seeks;
  - both exercised by requests in descending order (still frames of D47.7 in
    any order already ask for them).
- **Packages and documents:** player, producer, renderer-dom, tests; D50.5,
  D51.4, and D79.5, amended on acceptance of D82 (2026-11-11), are in force
  from this pull request.
- **Acceptance:** in the pinned container, every frame decoded after a seek
  equals the forward decode's frame byte for byte, for the fixture video in
  MP4, fragmented MP4, MOV, and MKV, and for the turned fixtures of D81.4; the
  frames of the video composition requested backwards equal its golden frames;
  every render without a backward request writes the same bytes as `main`;
  parity (D34) at zero after the Player's dist tree changes; the cache and the
  window stay within their bounds in unit tests.
- **Impact:** the Player's dist tree changes, so parity is measured again; Q14
  reopens if a pinned test file changes. No schema or runtime change.
- **Not included:** seeking at the first frame of a forward job (D82.10).

### PR-61 — Schema `0.24`: speed, freeze, and reverse in both hosts

- Status: in review. The step, the hosts, and the commands through the map are
  recorded in the implementation notes of D82. Open: the golden frames of the
  speed composition and the parity records are written in the pinned
  container, and Q14 closes by the evidence of that run.

- **Goal:** a document states a speed, a freeze frame, or a reverse on a video
  node or an audio clip, and both hosts render it, picture and sound.
- **Scope (D82.1 to D82.3, D82.6 to D82.8):**
  - schema `0.24`: `sourceStartRemainder`, `speed`, and `reverse` on video
    nodes and audio clips, the semantic rules (`speed-invalid`), the step from
    `0.23`, the frozen `0.23` schema, the pair before and after, and the
    corpus; `sourceTimeUs` and `sampledSourceRange` read the map; the plan's
    mapped entries;
  - Producer and Player: the frame from the map; mapped sounds through
    `stretchSound` (a 32-bit float WAV input in the Producer, a buffer in the
    Player); the frozen video silent; the additive `stretch` of the audio
    manifest;
  - editor-sdk: the existing commands through the map, so that no command
    breaks a mapped clip (`TrimClipStart`, `TrimClipEnd`, `SplitClip`,
    `JoinClips`, `SetVideoSource`, `SetClipSource`, the cut helper, and the
    checks of source ranges); `describe_document` states speed as a multiplier
    (D82.11) and reverse;
  - fixtures: a composition with clips at 1/4×, 1/2×, 3/2×, 4×, reversed, and
    frozen, video and sound, with its golden frames and its pinned test.
- **Packages and documents:** schema, runtime, player, producer, editor-sdk,
  ai-sdk (the description of the document), test-fixtures; D49, D52, D53, and
  D55, amended on acceptance of D82 (2026-11-11), are in force from this pull
  request; D35 gets its line for the step from `0.23` to `0.24`.
- **Acceptance:** every earlier golden PNG file byte for byte and the golden
  manifests changed in the three fields of D42 only; golden frames of the new
  composition; parity at zero for it; the Player's audio graph within 1e-4 of
  the Producer's intermediate for it (D53.5); a trim or a split of a mapped
  clip shows the same frames at every scene time it still covers, and a split
  followed by its join is byte for byte, for 2 000 seeded clips.
- **Impact:** a schema step: the runtime build changes, goldens and parity are
  measured again, Q14 reopens and closes by the evidence of its commit.
- **Not included:** the new commands (PR-62), speed on instances.

### PR-62 — Commands and tools: speed, reverse, and a freeze frame

- Status: in review. The commands, the helper, and the tools are recorded in
  the implementation notes of D82; the catalogue grows from 100 to 103
  entries, and D46 has its line. No runtime build, Player dist tree, or pinned
  file changes.

- **Goal:** a host and a model change a clip's speed, reverse it, and freeze a
  frame, each in one undoable step. The owner's rule (2026-11-11): the
  assistant must be able to do everything the user can, so all three are AI
  tools in this pull request, not later.
- **Scope (D82.9, D82.11):** `SetClipSpeed` and `SetClipReverse` with their
  tools `set_clip_speed` and `set_clip_reverse`; the helper `freezeFrame` in
  modes `overwrite` and `insert` and its tool `freeze_frame`; the `speed` of
  `SetClipSpeed` taken as a multiplier (`"x0.5"`, `2`, `"x1/3"`), a number, or
  `{ num, den }`, converted by `parseSpeed` in the command, so the tool stays
  derived (D46.2); descriptions with the common speeds as multipliers; a
  fixture of model requests ("slow this clip to half speed", "play it at x2",
  "freeze the frame at 3 s for 2 s", "play the last clip backwards"), each
  checked by `executeTool` against its expected document.
- **Packages and documents:** editor-sdk, ai-sdk, the catalogue snapshot, the
  API reports (additive); D46 gets its line for the three tools.
- **Acceptance:** the catalogue holds `set_clip_speed`, `set_clip_reverse`,
  and `freeze_frame`, and the fixture reaches speed, freeze frame (both
  modes), and reverse through `executeTool` alone; each command and the helper
  undone leaves the document byte for byte; every form of D82.11 gives its
  stored speed, and `"x0.3333"` is refused with `speed-invalid` naming `x1/3`;
  every refusal of D82.9 with its code; the fixture of requests gives its
  expected documents.
- **Impact:** none on Q14, the runtime build, parity, or golden frames.
- **Not included:** ripple edits and retiming of captions (the host's, D82.7).

### PR-64 to PR-67 — D83: the frame of a text (in `main`)

- **PR-64** (D83, documents only): done; the owner accepted D83 on 2026-11-11.
- **PR-65** (font metrics and measured lines, library only): done; the runtime
  build and the Player's dist tree kept their bytes.
- **PR-66** (schema `0.25`): done; the runtime build is
  `sha256:cc74d99ce99b8010eacd6a39b28f89e8ff0e81615e43dcd5319ddb58c0d73aef`
  and the Player's dist tree
  `sha256:36dccdc3c7bea7c33a34b9b7202d6bc168b82e393b1b88d15531ff2a89b58c44`
  (71 files) as `main` builds them at `7b96921`, after the merge of PR-61 and
  PR-62.
- **PR-67** (`SetNodeSize` on a text, the budget of W6): done; no runtime
  build or Player dist tree change.

Each is recorded in the implementation notes of D83.

PR-69 to PR-73 are the pull requests of
[D84](../adr/D84-fonts-in-woff-and-woff2-measured-by-kadrion.md) (fonts in
WOFF and WOFF2 measured by Kadrion), proposed on 2026-11-13 after the owner
agreed that day that Kadrion measures WOFF and WOFF2 fonts as well, so that a
host need not convert its users' fonts before it uses them in a framed text or
in captions broken by width. They follow PR-63 and PR-68 and the release
`v0.7.0`; their plan is the implementation plan of D84.

### PR-63 — Showcases, the host guide, and the release

- Status: done, together with PR-68 of D83 (in `main` at `fe491e1`, the
  commit of the tag `v0.7.0`), with the amendment D32.12 of
  D32 (no new ADR). Two showcases, `speed` (speed, freeze frames, and reverse,
  picture and sound) and `framed-text` (D83), checked by the test of PR-42; the
  host guide and the README on mapped clips, speeds as multipliers, the costs
  of reverse, retiming words with `sceneTimesOfSource`, and text frames; every
  package is version `0.7.0` for the release `v0.7.0`, whose tag the owner
  pushes. The runtime build and the Player's dist tree keep the bytes of
  PR-66, and no pinned file changes. Deviation from this plan: the page
  resolves the proportional font of the fixtures, so that the showcases
  measure lines of differing advances (D32.12).

- **Goal:** the host sees and pins the three features.
- **Scope:** showcases of speed, freeze, and reverse in the playground, checked
  by the test of PR-42; the host guide of PR-43 and the README on mapped clips,
  speeds written as multipliers with `formatSpeed` and `parseSpeed` (D82.11),
  the costs of reverse (D82.4, D82.5), and retiming words with
  `sceneTimesOfSource`; every package at version `0.7.0`.
- **Acceptance:** every showcase loads without an error; the host flow on the
  released tarballs passes (PR-43).
- **Impact:** none on Q14 unless a pinned file changes.
- **Not included:** an evaluation of a real model.

### PR-69 to PR-73 — D84: fonts in WOFF and WOFF2

- **PR-69** (D84, documents only): done. The owner accepted D84 on 2026-11-13 (11:56 Europe/Warsaw) with the recommendations of all five questions. D84, its row in the
  index of ADRs, and these entries. Acceptance: the owner answers the
  questions of D84; `node --run format:check` and `tests/repo/adr.test.ts`
  pass. No code; no impact on Q14, the runtime build, parity, or golden
  frames.
- **PR-70** (inflate and the WOFF container, library only): `inflate` of RFC
  1950 and 1951 and the reader of the WOFF container yielding the five tables
  of D83.1, in the entry `@kadrion/runtime/woff`, which the runtime build does
  not reach; the test encoder over `node:zlib`; differential tests against
  `zlib.inflateSync`. The runtime build and the Player's dist tree keep their
  bytes (checked by their hashes, as PR-59 and PR-65 did). Status: done.
  `inflate`, `woffTables` (the five tables as `FontTables`), and
  `FontDecodeError` with the codes `font-invalid` and `font-unmeasurable` in
  `@kadrion/runtime/woff`; the runtime build stays
  `sha256:cc74d99c…0c73aef` (367 421 bytes) and the Player's dist tree
  `sha256:36dccdc3…a89b58c44`; the API report gains only the new entry.
  Deviation from D84, for PR-72 to settle: the entry throws its own
  `FontDecodeError`, since `FontMetricsErrorCode` widens to `font-invalid`
  only in PR-72; PR-72 joins the two.
- **PR-71** (Brotli, the dictionary, and the WOFF2 container, library only):
  `brotliDecode` of RFC 7932, the dictionary derived from Node's Brotli by a
  script and stored deflated with its licence record (D84.8), and the reader
  of the WOFF2 container with the transformed `hmtx`, in the same entry; the
  test encoder with the `glyf` transform; differential tests against
  `zlib.brotliDecompressSync`. The runtime build keeps its bytes (checked).
  Status: done. `brotliDecode` and `woff2Tables` in
  `@kadrion/runtime/woff`, over the table reader and `FontDecodeError` of
  PR-70; the dictionary (122 784 bytes, `sha256:20e42eb1…53f35c70`) is
  generated by `packages/runtime/scripts/brotli-dictionary.ts` from Node's
  Brotli and kept as the base64 of its deflate stream (58 776 bytes) with the
  MIT notice of the Brotli Authors, and inflated per call (D20). The WOFF2
  reader decodes the stream only to the end of the last of the five tables,
  never rebuilds `glyf` or `loca`, and rebuilds a transformed `hmtx` in the
  sfnt layout with its omitted bearings as 0. The runtime build stays
  `sha256:cc74d99c…0c73aef` (367 421 bytes) and the Player's dist tree
  `sha256:36dccdc3…a89b58c44`. Deviations and open points, for PR-72: the
  WOFF2 specification says a decoder must not reject a non-zero `reserved`
  field, which D84 refuses (D84 kept); the sum of the table lengths is not
  checked against the stream, since the stream is read only as a prefix; and
  the runtime bundle drops legal comments, so PR-72 must carry the MIT notice
  of the dictionary into the build.
- **PR-72** (`fontMetrics` reads WOFF and WOFF2 in both hosts): one reader of
  tables for sfnt, WOFF, and WOFF2; the code `font-invalid`; `measureFonts`
  passing the code on; the pinned comparison of Node and Chromium and the
  framed-text composition with its font as WOFF and WOFF2 against its golden
  frames. The runtime build and the Player's dist tree change, so Q14 reopens
  and parity is measured again; every golden PNG file stays byte for byte.
  Status: done (in `main` at `0c92279`). `fontMetrics` keeps its signature
  and reads the sfnt,
  WOFF, and WOFF2 containers into the five tables of D83.1, from which one
  reader reads the metrics, so every refusal of D83.1 reads the same in each
  format. `FontDecodeError` of PR-70 is merged into `FontMetricsError`, whose
  code is `'font-unmeasurable' | 'font-invalid'`; the decoders and the readers
  throw it, and `@kadrion/runtime`, `@kadrion/runtime/text-frame`, and
  `@kadrion/runtime/woff` export the same class. `RenderErrorCode` gains
  `font-invalid`, which `measureFonts` raises from the code of the refusal,
  read by value. The API reports change by the two widened unions and by the
  rename in the entry `woff`. The MIT notice of the Brotli dictionary reaches
  the build as an esbuild banner, the first bytes of the artifact, since the
  bundle keeps no legal comment (`legalComments: 'none'`); a banner keeps that
  option, so no comment of a source or of a later dependency enters the build
  unseen, and `runtime-build.test.ts` holds the banner's notice to the header
  of the generated dictionary module, word for word. The runtime build is
  `sha256:573cbca11d74841d1c3d07b759a8ad2711ece6cdde76f175ca729b9d4dca120f`
  (500 073 bytes, 132 652 more than 367 421, above the estimate of D84.10: the
  base64 of the dictionary's deflate stream is about 78 KB of it), and the
  Player's dist tree
  `sha256:db846bfec498728a4d64c75b2e3529825e8cedf5bf7f6ce9beac6918d17daac3`
  (77 files: `brotli.js`, `brotli-dictionary.js`, `font-decode.js`,
  `inflate.js`, `woff.js`, and `woff2.js` of the runtime join it). In the
  pinned container with `--network none`, two isolated `goldens:update`
  passes wrote all 124 golden files byte for byte the same: every PNG file as
  committed, and the twenty manifests changed in `render.runtime.contentHash`
  only; the `test:pinned` pass that followed passed 333 of 333 tests in 32
  files and wrote both parity records, every row 0/0 with the same PNG
  hashes. In that pass the twelve WOFF and WOFF2 forms of the four fixture
  fonts give the SHA-256 of the sfnt metrics in Node and in the pinned
  Chromium and load as faces through Chromium's decoder
  (`text-frame.pinned.test.ts`), and the framed-text composition with its
  font as WOFF and as WOFF2 renders its golden frames in the Producer with 0
  differing pixels (`framed-text.pinned.test.ts`). No pinned test file is
  added, so `REQUIRED_PINNED_FILES` does not change; the Q14 artifact list
  gains the two reports of that test (`framed-text/golden-comparison-woff.json`
  and `…-woff2.json`) and the three of the framed-text file that PR-66 left
  out of it.
  Q14 reopens with this change and closes by the evidence of the CI run of
  its commit. The test encoders of PR-70 and PR-71 stay in
  `packages/runtime/test` and the pinned tests import them; Chromium's
  decoder found that the WOFF2 encoder did not pad the end of a file to four
  bytes, which the encoder now does (D84 checks nothing there). The
  deviations of PR-70 and PR-71 are settled: the two errors are one, the
  amendment of D84.4 holds `reserved`, and the notice is in the build.
- **PR-73** (the host guide, the README, and the release): sections 3 and 5 of
  the host guide and the README on WOFF and WOFF2 in measured nodes,
  `font-invalid`, the limit, and the costs; every package at the version of
  question 5 of D84; the host flow on the released tarballs.
  Status: done (in `main` at `727f91b`, the commit of the tag `v0.8.0`).
  Section 5 of the host guide and the README say that a
  measured node takes an sfnt, WOFF, or WOFF2 font, stored as it is; that a
  collection and a font whose five tables would decompress past 64 MiB are
  `font-unmeasurable`, and a damaged WOFF or WOFF2 container or stream
  `font-invalid` of `FontMetricsError` and `RenderErrorCode`; and the costs:
  a WOFF or WOFF2 font is decoded synchronously on every call of
  `fontMetrics`, a WOFF2 font up to the last of its five tables, and the
  runtime build is 500 073 bytes (132 652 more, about 78 KB of it the base64
  of the dictionary) with a Player dist tree of 77 files. Section 3 says that
  the Player and the Producer still report both font codes as `page-error`
  with the page's message, since their lists of page codes hold neither
  (`playerCode`, `producerCode`) and D84.6 leaves that to the open question
  of PR-68. Every package is version `0.8.0` (question 5 of D84) for the
  release `v0.8.0`, whose tag the owner pushes from `main`; the lockfile
  names no workspace version, so it does not change. The runtime build and
  the Player's dist tree keep the bytes of PR-72, and no pinned file changes.

### PR-74 to PR-78 — D85: fades of a video's sound and volume keyframes

PR-74 to PR-78 are the pull requests of
[D85](../adr/D85-fades-of-a-video-and-volume-keyframes.md) (fades of a
video's sound and volume keyframes in decibels, schema `0.26`), proposed on
2026-11-14 at the request of a host's video editor (its requirements R1 to
R4), so that a video clip's sound fades in and out, a clip's volume follows a
curve, and the host lowers music under speech by writing volume keyframes it
computes itself (D85.9). They follow PR-73 and the release `v0.8.0`; their
plan is the implementation plan of D85, and its questions are the owner's to
answer before PR-75 starts.

- **PR-74** (D85, documents only): D85, its row in the index of ADRs, and
  these entries. Acceptance: the owner answers the questions of D85;
  `node --run format:check` and `tests/repo/adr.test.ts` pass. No code; no
  impact on Q14, the runtime build, parity, or golden frames. Status: done
  (in `main` at `179a453`).
- **PR-75** (the volume curve on the grid and the envelope, library only): the
  placement of volume keyframes on the 48 kHz grid and `volumeEnvelope`, with
  an exponent and a logarithm of Kadrion's own (`+ − · /` only), in the entry
  `@kadrion/runtime/volume`, which the runtime build does not reach; a pinned
  check of `amultiply` with an envelope on a pipe and of Chromium's
  exponential ramp against the envelope. The runtime build and the Player's
  dist tree keep their bytes (checked by their hashes, as PR-59, PR-65, and
  PR-70 did). Status: done (in `main` at `d7eaf3b`). `placeVolumeKeys` and `volumeEnvelope` in
  `@kadrion/runtime/volume`, over the exponent and logarithm of
  `volume-arithmetic.ts`, which the entry does not export; the runtime build
  stays
  `sha256:573cbca11d74841d1c3d07b759a8ad2711ece6cdde76f175ca729b9d4dca120f`
  (500 073 bytes) and the Player's dist tree
  `sha256:db846bfec498728a4d64c75b2e3529825e8cedf5bf7f6ce9beac6918d17daac3`
  (77 files), the same before and after; the API report gains only the new
  entry. `tests/pinned/volume.pinned.test.ts` is a pinned test file added
  while Q14 is open, so `REQUIRED_PINNED_FILES` and the Q14 artifact list
  (`volume/node-vs-chromium.json`, `volume/amultiply.json`) grow in this
  diff. The envelope pipe of question 8 of D85 held: no temporary file is
  needed. The implementation notes of D85 record the readings and the
  measurements.
- **PR-76** (schema `0.26`): the step from `0.25` (`fadeInUs: 0` and
  `fadeOutUs: 0` on every video node, `animations: []` on every audio clip),
  the frozen `0.25`, the row `volume`, the plan with `volumeKeys`, the
  Producer's `amultiply` step and additive manifest fields
  (`EXPORT_MANIFEST_VERSION` stays 5), the Player's gain node, and the
  existing timeline commands carrying the new fields; the mix test and the
  parity of D53.5 extended. The runtime build and the Player's dist tree
  change, so Q14 reopens and parity is measured again; no golden PNG file
  changes, and the golden manifests change in the three fields of D42 alone.
  Status: done (in `main` at `95f213f`). Schema `0.26` with the step, the frozen `0.25`, the
  pair and the corpus `compatibility/v0-26` (with `volume`, written by hand),
  and eleven invalid cases; the plan carries `volumeKeys` and a video's
  fades, `audioLayout` places the keyframes (`placeVolumeKeys` moved beside
  it and takes keyframes before composition time 0, which a definition
  placed by an instance can have), the Producer multiplies a curved sound by
  its envelope on `pipe:3` and up with additive `volumeKeys` and
  `envelopeSha256` (`EXPORT_MANIFEST_VERSION` stays 5, `MANIFEST_VERSION`
  3), and the Player adds one gain node after the fades. `MoveClip`,
  `SplitClip`, `JoinClips`, `freezeFrame`, and the IDs of the audio clip
  commands carry the new fields as D85.8 says; the two complete-clip examples
  gain `"animations":[]` (36 characters), and the budget test of D85.8 starts
  here, since W6 closed at the snapshot of `0.25`. The runtime build is
  `sha256:e98d722b156580f090d238e1913253dfc7d803b561c22bcbb14218de92bc0676`
  (502 709 bytes) and the Player's dist tree
  `sha256:5f23e9eb57430fb5073c0d4fd0a31fa4e54899fee7b4db74991aa739377233d0`
  (79 files); the twenty golden manifests change in `render.schemaVersion`,
  `render.compositionHash`, and `render.runtime.contentHash` only. The mix
  test of D52.7 and the parity of D53.5 gain a document with a faded video
  and two curved clips, one at half speed; with the pinned FFmpeg outside
  the container they measure 3.9e-8 against 1e-5 and 9.95e-6 against 1e-4.
  The Q14 artifact list gains `audio-curves-report.json`,
  `audio-curves-player-report.json`, and `audio-curves/audio.wav`. With the
  pinned FFmpeg and the workspace's Chromium outside the container, every
  pinned file passes (339 tests in 33 files; parity and the golden frames are
  gated to the container there), and the playground's import map names
  `@kadrion/runtime/volume`. The pinned run in the container (`edcce0d`)
  wrote every golden file byte for byte and both parity records for this
  build (every row 0/0), and Q14 closes by the evidence of the CI run of the
  commit. The implementation notes of D85 record the
  readings.
- **PR-77** (commands and tools): `SetClipFades` on a video node, the
  animation commands on an audio clip, `volume` in `SetKeyframeValue`, six
  descriptions, no new tool, and a test that holds the catalogue's growth over
  the snapshot of `0.25` to at most 700 characters (D85.8); a fixture of
  model requests. No runtime build or Player dist change. Status: done (in
  `main` at `544dd9a`).
  `SetClipFades` finds a node first and edits a video's fades
  (`unsupported-node` for any other node); `AddAnimation` takes an audio
  clip's ID, the animation commands find a clip's animation by its ID, and
  `SetKeyframeValue` sets `volume`. Seven entries of the catalogue change
  for the six rows of D85.8, and `trim_clip_start`, `trim_clip_end`, and
  `set_clip_speed` name a clip's fades rather than an audio clip's (the
  owner, 2026-11-16); no tool is added, and the catalogue grows by 482
  characters here and 518 over the snapshot of `0.25`, within the 700 of the
  budget test of PR-76. `packages/ai-sdk/test/sound-requests.test.ts` is the
  fixture of model requests. The runtime build stays
  `sha256:e98d722b156580f090d238e1913253dfc7d803b561c22bcbb14218de92bc0676`
  and the Player's dist tree
  `sha256:5f23e9eb57430fb5073c0d4fd0a31fa4e54899fee7b4db74991aa739377233d0`
  (79 files), the same before and after; no pinned file changes. D41 and D46
  get their lines, and the implementation notes of D85 record the readings.
- **PR-78** (the host guide, ducking as keyframes, and the release): the sound
  section of the host guide and the README on a video's fades, volume curves,
  and ducking computed by the host as keyframes with the exact product of two
  curves (D85.9); every package at version `0.9.0` for the release `v0.9.0`,
  whose tag the owner pushes from `main`; the host flow on the released
  tarballs. Status: in review; with it every pull request of D85 is done once
  it is merged. Section 5 of the host guide has the sound of a film: a
  video's fades (fields, `SetClipFades` on a video node, the timeline
  rules), volume curves (a factor from 0 to 1 times the volume and the fades,
  linear in decibels between values above 0 and in amplitude where one is 0,
  `hold`, the holder's time, the commands and tools), ducking computed by the
  host as the product of two curves at the union of their keyframe times,
  with the cases that are not exact (a segment through 0, a hold against a
  moving curve, a time off the grid) and a worked example that
  `tests/repo/ducking-example.test.ts` checks sample by sample with
  `volumeEnvelope`, and the costs; section 3 says that the Player plays them,
  and section 13 that a range hears the mix of the whole. The README says the
  same in short. Every package is version `0.9.0` (question 13 of D85) for
  the release `v0.9.0`, whose tag the owner pushes from `main`; the lockfile
  names no workspace version, so it does not change. The runtime build and
  the Player's dist tree keep the bytes of PR-76, and no pinned file changes.

### PR-79 to PR-84 — the speed of a render and of a preview with video: D86 and D87

A host's editor reported on 2026-11-21 that a film with a video clip plays
unevenly in the preview and renders slowly. The measurements behind the
answer are in D86 and D87; they found one defect besides: under load the
Producer can capture the frame before (D86). The owner accepted D86 and D87
on 2026-11-21 at 13:31 (Europe/Warsaw) with the recommendations of all their
questions: the defect is fixed first, in a patch release, then the preview.
A faster capture of exports and a first decode that seeks are proposed
separately and wait for D86. Each pull request is approved before it starts
and again before its commit and push.

- **PR-80** (D86 and D87, documents only): both ADRs, their rows in the index
  of ADRs, the `Amended by` lines of D25, D26, D28, D29, D33, D50, and D51,
  and these entries. Acceptance: `node --run format:check` and
  `tests/repo/adr.test.ts` pass. No code; no impact on Q14, the runtime build,
  parity, or golden frames.
- **PR-79** (the reader of the decoder's output): `decodeVideoWith` in
  `packages/producer/src/ffmpeg.ts` takes one frame at a time from FFmpeg's
  standard output (`frameQueue`) instead of joining its whole backlog for
  every frame, a defect and not a decision, so no ADR. Acceptance: unit tests
  of the reader (chunks, waiting reads, back-pressure, a stream that ends
  inside a frame, failures); `node --run check`; `test:pinned` in the pinned
  container; the MP4 of an export with a 1080p clip keeps its bytes (97 s to
  88 s measured outside the container). The rule "speed 1 forwards stays byte
  for byte" holds in full. Status: done; `test:pinned` in the pinned
  container passed (33 files, 339 tests) on 2026-11-21. In the same container
  the reader made the export of a 1080p clip 20 % faster (121 s to 96 s) and
  of the reference composition 36 % (79 s to 51 s), and it makes the defect
  of D86 more frequent: in the test under load of PR-81 two of four exports
  held 6 repeated frames in all with it, while on `main` one export of four
  held 1 in a first run and none did in a second.
- **PR-81** (D86, the mark of a frame): the agent's `mark()`, the frame and
  window 2 pixels taller, the read of the mark after a second barrier, the
  capture of one pixel; `tests/pinned/load.pinned.test.ts` with four renders
  at once, recorded red on `main` in the pinned container first; every
  package at `0.9.1` for the patch release `v0.9.1`, whose tag the owner
  pushes from `main`, with a note that films rendered under load before it
  may hold a repeated frame. Golden frames, manifests, and parity records
  keep their bytes. Status: done. Step 4 of D86.2 reads the mark at once
  (the owner's amendment of 2026-11-21, 14:19 Europe/Warsaw); the mark costs
  53 to 60 ms a frame in the pinned container. One golden frame changes, the
  animated captions at 1 000 000 µs, which on `main` depended on the frames
  rendered before it (D86, implementation notes); every other golden file,
  manifest, and parity record keeps its bytes.
- **PR-82** (D87, the stream and the pool): the forward stream per video
  node, the bound of 6 frames, every reason it starts again, the pool of
  workers and its fallback; library and unit tests, no protocol change. The
  Player's dist tree changes, so parity is measured again. Status: done; the
  worker's module is a bundle without imports (D87, implementation notes).
- **PR-83** (D87, protocol version 3 and the canvas): the bitmap entry, the
  `canvas` in a video node's place, the gates of D87.6. The runtime build
  changes, Q14 reopens, parity is measured again, golden frames keep their
  bytes. Status: done; a playing frame equals the sought frame at the clip's
  own size, and a clip scaled by a ratio that is not an integer differs by
  its filter (D87, implementation notes, with the measured rates).
- **PR-84** (D87, the host guide and the release): workers and the content
  security policy in the host guide, the measured frame rates, and the
  release that carries protocol version 3. Status: done; every package is
  `0.10.0` for the release `v0.10.0`, whose tag the owner pushes from
  `main`.

### PR-85 to PR-87 — a faster export with the same pixels: D88

D88 makes the capture of the frames of an export faster and lets the first
start of a decoder in an export seek, both keeping the pixels, after D86. The
owner accepted it on 2026-11-21 at 20:15 (Europe/Warsaw) with the
recommendations of all its questions; its pull requests follow those of D87.

- **PR-85** (D88, documents only): the ADR, its row in the index of ADRs,
  and these entries.
- **PR-86** (D88, the fast capture): an export captures with another
  compression of the PNG; its frames equal those of `renderFrames` in pixels;
  export manifest version 6 with the field `capture`. Status: done; the MP4 and
  every segment keep the bytes of `main`, alone and four at once, and an
  export of the reference composition takes 54.8 s instead of 63.1 s.
- **PR-87** (D88, the first start that seeks): the first start of a decoder
  in an export may seek, with the evidence of D88.4; the host guide. Status:
  done; every container reads from a late IDR picture across two more as from
  frame 0, a join that seeks writes the MP4 of one pass, and every package is
  `0.11.0` for the release `v0.11.0`, whose tag the owner pushes from
  `main`.

### PR-88 to PR-92 — stills for a graphics editor: D89

A host's graphics editor renders an image as a composition of one frame and
needs a canvas larger than 1920 pixels, transparent stills, and mirrored
nodes. D89 decides all three; the owner accepted it on 2026-11-22 at 13:30
(Europe/Warsaw) with the recommendations of all its questions, question 5
included, and its pull requests follow those of D88. Video output stays as D07 allows.

- **PR-88** (D89, documents only): the ADR, its row in the index of ADRs,
  and these entries; if the owner accepts question 5 of D89, the line of
  `AGENTS.md` that excludes "4K" and D07's quotation of it, in the same
  words, with an `Amended by` line in D07. Acceptance:
  `node --run format:check` and `tests/repo/adr.test.ts` pass. No code; no
  impact on Q14, the runtime build, parity, or golden frames. Status: done
  (#128); the owner accepted question 5, so the acceptance commit, carried
  by PR-89, changes the line of `AGENTS.md` and D07's quotation.
- **PR-89** (D89.3, the flip): schema `0.27` with `flip: { x, y }` on every
  transformable node and its step, the end of `cssTransform` and of the
  matte's `svgTransform`, `SetNodeFlip` and `set_node_flip`, and the probes of
  the flip, a flipped matte among them, in both hosts. Every document of
  `0.26` writes the transform it wrote before. Status: done (#129). Schema `0.27` with the step, the frozen `0.26`, the pair
  `migration-0-26-to-0-27`, the corpus `compatibility/v0-27` (with `flip`,
  written by hand), and six invalid cases; the flip ends the CSS transform
  and the matte's, with `0px` for a side not flipped, as the CSS Object Model
  serialises it; `SetNodeFlip` and `set_node_flip` (104 tools). The probes
  are a pinned file of their own, `tests/pinned/flip.pinned.test.ts`, so
  `REQUIRED_PINNED_FILES` and the Q14 artifact list grow by it (`flip/probes.json`,
  `flip/mirror.json`). No golden PNG file changes; the golden manifests change
  in the three fields of D42 alone, as in PR-76, since the schema version and
  the composition hash of every fixture change with the step. The runtime build
  is `sha256:b7f9b46fa735aff4b5eab5dc21cb178a629182ab86f49b839733e833b3acb97b`
  (506 099 bytes) and the Player's dist tree
  `sha256:93c12b4b7dc0178711970adcc1f4cd3b3a41585f4e014be900fbb7ae744fddbf`
  (83 files); the parity records and the evidence of Q14 are the pinned run's.
- **PR-90** (D89.2, transparent stills): schema `0.28` with `clear` and its
  step; the page's clear in the runtime build; `color-scheme: normal` on the
  frame and the page; the override of the default background on a session
  that lives with the page, for outputs that keep alpha; a copy with a white
  clear for a JPEG and every video job; `clear` in the manifests of stills,
  segments, and exports, compared by the join, at `EXPORT_MANIFEST_VERSION`
  7; `SetCompositionClear` and its tool; a transparent reference still with
  golden frames, alpha checked in every frame, and a blend mode over the
  clear. Status: done (#130). Schema `0.28`
  with the step, the frozen `0.27`, the pair `migration-0-27-to-0-28`, the
  corpus `compatibility/v0-28` (with `clear.json`, written by hand), and four
  invalid cases; `SetCompositionClear` and `set_composition_clear` (105
  tools). The override of the default background is sent on the session of
  each capture, right before it, and not once on a session kept with the
  page: in the pinned Chromium an override ends when any session of the
  page detaches, as the sessions of the presentation (D28.5) and of the mark
  (D86.2) do before every capture (D89, implementation notes of PR-90). The
  transparent reference still `clear` (640x360) enters with three golden
  frames and `tests/pinned/clear.pinned.test.ts`, so `REQUIRED_PINNED_FILES`
  and the Q14 artifact list grow by it. No existing golden PNG file changes;
  the golden manifests change in the three fields of D42 alone. The runtime
  build is
  `sha256:e3df8346dfdb1d674d8975d4e8150d02a1783510a0143add006e18c081e1c907`
  (506 805 bytes) and the Player's dist tree
  `sha256:dadc1a9b200d27e5a76820d2994d1449548189992eecf666445b03149eb08417`
  (83 files); the parity records and the evidence of Q14 are the pinned run's.
- **PR-91** (D89.1, the canvas): the gate of D89.1 measured first, then
  schema `0.29` with the bound it sets (at most 8192); video jobs refusing a
  composition or a definition with a side above 1920; `maxCanvasPixels`; the
  probe recorded by its SHA-256; the measurements D89.1 lists. Status:
  done (#131). The gate passed at 4224² in seven
  runs of seven and failed at 4352² and above, up to 8192², within today's
  timeouts and without tiles or a new argument, so the bound of `0.29` is
  4224 a side, amended into D89.1 with the measurements (D89, implementation
  notes of PR-91). Schema `0.29` with the step, the frozen `0.28`, the pair
  `migration-0-28-to-0-29`, the corpus `compatibility/v0-29` (with
  `canvas.json`, written by hand), and three new invalid cases;
  `checkVideoCanvas` refuses a side above 1920 in every video job and the
  estimate, and the join refuses a segments manifest that names one;
  `JobLimits.maxCanvasPixels` and `--max-canvas-pixels`. The gate,
  `tests/pinned/canvas.pinned.test.ts`, enters, so `REQUIRED_PINNED_FILES`
  and the Q14 artifact list grow by it; its frames are recorded by SHA-256 in
  `canvas/gate.json` only. No golden PNG file changes; the golden manifests
  change in the three fields of D42 alone. The runtime build is
  `sha256:890ab89b338d9ccae52452365a1faf7ddd6bfcd7857af32091d4d1837de73c34`
  (507 010 bytes) and the Player's dist tree
  `sha256:8716f624a87f3686347801fa15b4f8dbf5dee44cc127e1237f3ac6f3fcfcace2`
  (83 files); the parity records and the evidence of Q14 are the
  pinned run's.
- **PR-92** (D89, the host guide and the release): a large canvas scaled by
  the host, the checkerboard, a blend mode over the clear, the formula of a
  flip in the parent's space, and manifest version 7; the release after that
  of D88. Status: done; the host guide carries each of them (sections 3, 5,
  13, and 15), and every package is `0.12.0` for the release `v0.12.0`,
  whose tag the owner pushes from `main`. The runtime build and the Player's
  dist tree keep the bytes of PR-91; no pinned file changes.

### PR-93 — every changed tile rastered whole: D90

The probes of the flip found in PR-89 that a frame with content turned off
the axes inside a mask depends on the frames rendered before it (D89,
implementation notes of PR-89). The owner approved its fix on 2026-11-24.
[D90](../adr/D90-every-changed-tile-is-rastered-whole.md) finds the cause in
the partial raster of the pinned Chromium and adds one argument of
`launchChromium` against it; the owner accepted D90 on 2026-11-24 with the
recommendations of all three questions.

- **PR-93** (D90): `--disable-partial-raster` in `CHROMIUM_ARGS`;
  `tests/pinned/mask-history.pinned.test.ts`, recorded red on `v0.12.0` in the
  pinned container first (186 and 227 pixels at 1 and 1.5 s); the golden
  frames written again; the parity records and `docs/spike/report.md`; every
  package at `0.12.1` for the patch release `v0.12.1`, whose tag the owner
  pushes from `main`. No schema, runtime build, or Player dist tree changes.
  Status: done; D90 accepted by the owner on 2026-11-24.

### PR-94 to PR-97 — four corners and a number in a text: D91

A host's editor pins a layer onto a quadrilateral and counts a number in a
text. [D91](../adr/D91-four-corners-and-a-number-in-text.md) decides both;
the owner accepted it on 2026-11-24 at 20:03 (Europe/Warsaw).

- **PR-94** (D91, documents only): the ADR, its row in the index of ADRs,
  and these entries. Acceptance: `node --run format:check` and
  `tests/repo/adr.test.ts` pass. No code; no impact on Q14, the runtime
  build, parity, or golden frames. Status: done (#135).
- **PR-95** (D91.1, the corners): the probe of a matte with corners first
  (question 2 of D91); schema `0.30` with `corners`, the step
  `packages/schema/src/migration/step-0-29-to-0-30.ts`, the frozen
  `packages/schema/src/v0-29`, the pair `migration-0-29-to-0-30`, the corpus
  `compatibility/v0-30`, and invalid cases
  (`packages/schema/src/{composition-schema,types,validate-semantics,migrate}.ts`);
  the homography and the row `corners` in
  `packages/runtime/src/{evaluate,state,keyframes}.ts`; `matrix3d` in
  `packages/renderer-dom/src/css.ts` (and `masks.ts` if the probe passes);
  `SetNodeCorners` and `set_node_corners` in
  `packages/editor-sdk/src/{commands,registry,tools,describe}.ts`, which
  `packages/ai-sdk` reads (D46); the warning of `inspect` in `packages/cli`;
  `tests/pinned/corners.pinned.test.ts` with golden frames. Every document
  of `0.29` writes the transform it wrote before.
  Status: done (#136). The probe of question 2 did not pass: Chromium draws a
  perspective `matrix3d` on an SVG element inside a `<mask>` without its
  perspective (3 064 differing pixels against the same transform in HTML,
  0 against the affine part alone), so a matte refuses corners with
  `invalid-corners` and `masks.ts` is unchanged (D91 and D75 amended). As
  decided for PR-95, `corners` is required on every
  node with `flip` and four zero vectors mean none, as D16.1 asks; the step
  0.29 → 0.30 writes them, and D91 says so in its header. The gate,
  `tests/pinned/corners.pinned.test.ts`, enters, so `REQUIRED_PINNED_FILES`
  and the Q14 artifact list grow by it. No earlier golden PNG file changes;
  the golden manifests change in the three fields of D42 alone. The runtime
  build is
  `sha256:7dde65de40a17e636a0f7c4aed27b327744723642080936748db8ad62b2314bd`
  (518 267 bytes) and the Player's dist tree
  `sha256:d64f5510a01ee041dc9f083902b5c36f6d5eae643d4de91b419d49072fa10061`
  (85 files); the parity records (every row 0/0) and the evidence of Q14 are
  the pinned run's.
- **PR-96** (D91.2, the number): schema `0.31` with `number`, the step
  `step-0-30-to-0-31.ts`, the frozen `v0-30`, the pair, the corpus
  `compatibility/v0-31`, and invalid cases; the format, the widest text, the
  cells of digits, and `measuredNodes` in
  `packages/runtime/src/{text-frame,fragments,evaluate,state}.ts` and a module
  of the format; the cells in the text of `packages/renderer-dom/src`;
  `SetTextNumber` and `set_text_number`; `tests/pinned/number.pinned.test.ts`
  with golden frames.
  Status: done (#137). As decided for PR-95, `number` is required on every
  text node, `{ "kind": "none" }` for none, as D16.1 asks; the step
  0.30 → 0.31 writes it after `text`, and D91 says so in its header.
  `SetTextNumber` states the text the node keeps, so its inverse restores
  the old text. One error code, `invalid-number`. The format rounds half away
  from zero on the digits of `Number::toString`; a cubic Bézier that
  overshoots widens the box by its control values. The numbers use a fixture
  font of their own (`Kadrion Fixture Numerals`), so no earlier font or
  golden PNG file changes; the golden manifests change in the three fields
  of D42 alone. The gate, `tests/pinned/number.pinned.test.ts`, enters, so
  `REQUIRED_PINNED_FILES` and the Q14 artifact list grow by it. The runtime
  build is
  `sha256:22b773177561b753b4f2924e6d7edb2b1410420c82d2b9234b683c957bb5d09d`
  (536 253 bytes) and the Player's dist tree
  `sha256:50c7eb3436470071bfca0783930a12124c2ff0a4594a49d3c4bb46fa112de7f4`
  (86 files); the parity records (every row 0/0) and the evidence
  of Q14 are the pinned run's.
- **PR-97** (D91, the host guide and the release): a frame before corners,
  a quadrilateral that turns concave, corners from a host's tracking frame by
  frame, the font of a number, and its separators; a showcase of both; every
  package at `0.13.0` for the release `v0.13.0`, whose tag the owner pushes
  from `main`. No runtime build, Player dist tree, or pinned file changes.
  Status: done (#137). The host guide carries each of them (sections 2, 3, 5,
  6, and 13), the README the status and the tarballs at `0.13.0`; the
  showcase `corners-number` (D32.13) pins a picture and its bezel onto a
  screen by animated corners and counts two numbers, with the numeral font
  of the fixtures among the page's assets. The runtime build and the
  Player's dist tree keep the bytes of PR-96; no pinned file changes, and
  the pinned showcases test opens, plays, and edits the new showcase.

### PR-98 to PR-101 — the keys of segments and a check from the command line: D92 and D93

A host renders again only the segments of a film that changed and joins them
with segments it stored from earlier renders, and checks Custom HTML from its
worker. [D92](../adr/D92-segment-keys-and-a-join-of-earlier-segments.md)
decides the key of a segment, a grid of spans, and the join by keys, and
builds on the grid of a span of
[D80](../adr/D80-a-segment-grid-anchored-on-a-span.md);
[D93](../adr/D93-the-command-check-custom-html.md) decides the command
`kadrion check-custom-html`. The owner approved the host's proposal with
all its recommendations on 2026-11-26 at 10:50 and accepted D92 and D93,
with the recommendations of their questions, and D80, as written and
implemented (`cc66722`), on 2026-11-26 at 15:45 (Europe/Warsaw), together
with PR-98 to PR-101 without a separate approval of each.

- **PR-98** (D92, D93, documents only): the two ADRs, their rows in the
  index of ADRs, the status line and the row of D80, and these entries. Acceptance: `node --run format:check`
  and `tests/repo/adr.test.ts` pass. No code; no impact on Q14, the runtime
  build, parity, or golden frames. D47 and D48 state in their `Amended by:
K-range (D80)` lines that D80 is accepted. Status: done (#138).
- **PR-99** (D92.1, the keys): `segmentKeys` and its types in
  `packages/producer/src` (a module of its own, exported by `index.ts`), with
  the spans of D92.2 accepted by the function only; `kadrion segment-keys` in
  `packages/cli/src/cli.ts`, reading the fonts of measured nodes from
  `--assets`. Acceptance: a key stable over runs; a change of a frame's
  state, of a shown node's text, asset, html, parameters, or gradient, or of
  a pin changes the keys of the segments that show it and of no other; a
  scene moved in time keeps its keys; `font-metrics-missing` without a
  font's metrics; the test that every field of the fixture documents reaches
  the key or is listed with its reason; the time of the keys of a 10-minute
  document at 30 fps measured in the pinned container and recorded in D92
  (question 3). No render, manifest, runtime build, or Player dist tree
  changes, and the API report of the Producer grows by the new exports.
  Status: done (#139). `packages/producer/src/segment-keys.ts` documents the
  byte layout of the key; a frame's record holds, beside the state and the
  nodes, the definitions of its instances, the facts the mount reads of
  each scene (its clip transitions and its scene transitions), and
  `{ contentHash, id, type }` of every asset its record names. Segments
  carry `customHtmlNodeIds` (question 9); three error codes join
  (`font-metrics-missing`, `font-invalid`, `font-unmeasurable`), and
  `measuredFontMetrics` reads the fonts of measured nodes for the command
  line. Ten minutes at 30 fps took about 3.5 s in the pinned container
  (D92, Implementation notes). The API reports of the Producer and the CLI
  grow; the runtime build and the Player's dist tree keep the hashes of
  PR-96, and no pinned file changes.
- **PR-100** (D92.2 and D92.3, the spans and the join): `spans` in the grid
  of `packages/producer/src/segments.ts`, `span` and `key` in the manifests
  of `manifest.ts` for a grid of spans, the join by keys in `export.ts`, the
  spans in `estimate.ts`; `--spans-us` and `join --composition --assets` in
  `packages/cli`. Acceptance: the unit tests of D92 (spans and their
  refusals, a key in several slots, a segment left out, a gap, another pin,
  another audio pass); and, measured in the pinned container in
  `tests/pinned/export.pinned.test.ts`: a document rendered on spans, a
  second with one scene changed and an earlier scene made longer, its
  changed segments rendered and the others reused, joined with
  `--composition`, gives the same bytes as a fresh render of the second on
  the same grid (the MP4, every frame hash, and the manifest apart from
  `video.seekArgs`); a job without spans writes the bytes of `737be15`. No
  new pinned file, so `REQUIRED_PINNED_FILES` and the Q14 artifact list do
  not change.
  Status: in review. Jobs, manifests, the estimate, and the join take the
  spans (`GridRequest.spans`, `SegmentGrid.spans`, `ManifestGrid.spans`, and
  `span` and `key` of `ManifestSegment`), and `JoinRequest.target` (`kadrion
join --composition --assets --spans-us`) joins by keys; the readings where
  D92.3 leaves a choice are in the implementation notes of D92 (a join by keys
  requires spans; a part of the target must carry the target's key).
  Measured in the pinned container: of the 8 segments of the scenes fixture
  edited (a longer first scene and a changed last one), 5 were reused from
  the render before the edit and 3 rendered (27 of 102 frames); the join by
  keys wrote the MP4 and the manifest of a fresh render byte for byte, and
  every output a job without spans writes in `export.pinned.test.ts` keeps
  the bytes of PR-99 (D92, Implementation notes). The runtime build and the
  Player's dist tree keep their hashes; the API report of the Producer grows.
- **PR-101** (D93, the command and the release): `kadrion check-custom-html`
  in `packages/cli`, the edge `cli` → `editor-sdk` in
  `docs/architecture/package-boundaries.json`, a run of the command in
  `tests/pinned/custom-html-ai.pinned.test.ts`; the host guide: the keys and
  their store, spans at scene starts, the join by keys, reuse of a segment
  with Custom HTML only while its check is `ok` (question 9 of D92), the
  command of D93, and the links to D80 that sections 12 and 13 promise once
  it is accepted; every package at `0.14.0` for the release `v0.14.0`, whose
  tag the owner pushes from `main`. No runtime build, Player dist tree, or
  pinned file changes.
  Status: in review. `kadrion check-custom-html` launches the pinned Chromium itself and
  lends it to `checkCustomHtml`, so a refused browser exits 1, a cancelled
  job or its wall time closes it, and the limits of D48.4 and the element's
  fonts are checked before it opens (D93, Implementation notes). The API
  report of the CLI grows; no other report, the runtime build, the Player's
  dist tree, or a pinned file list changes. The host guide carries the rest
  (D92 and D93, Implementation notes of PR-101): section 11 the command, its
  exit codes, and the limits it checks; section 13 the keys of
  `segment-keys` and `keyVersion`, storing segments under their keys, the
  grid of spans of `--spans-us`, the join by keys of `join --composition
--assets --spans-us` with the manifests of the current worker only and the
  segments that fill no slot left out, and reuse of a segment with Custom
  HTML only while its check is `ok`; sections 12 and 13 link D80. The
  README states the release and the tarballs at `0.14.0`. Every package is
  `0.14.0`; the runtime build and the Player's dist tree keep the bytes of
  PR-96, and no golden file, parity record, or pinned file changes.

### PR-102 to PR-105 — a motion path, shapes matched for a morph, and assets and lists in Custom HTML: D94

A host draws routes and arrows along curves, morphs one shape into another,
and lets a model write a chart in Custom HTML with its data and a library.
[D94](../adr/D94-a-motion-path-a-morph-and-html-assets.md)
decides tangents of position keyframes and a node turned with its path
(D94.1), a pure function that brings geometries to one structure (D94.2),
image, SVG, data, and script assets of a Custom HTML element (D94.3), and a
list parameter (D94.4). The host's proposal was accepted on 2026-11-27; the
owner approved D94 and PR-102 to PR-105 on 2026-11-28, without a separate
approval of each.

- **PR-102** (D94, documents only): the ADR, its row in the index of ADRs,
  and these entries. Acceptance: `node --run format:check` and
  `tests/repo/adr.test.ts` pass. No code; no impact on Q14, the runtime
  build, parity, or golden frames.
- **PR-103** (D94.1, schema `0.32`): `inTangent`, `outTangent`, and
  `orientToPath` in `packages/schema/src/composition-schema.ts`, the frozen
  `0.31`, `step031To032`, the pair `migration-0-31-to-0-32`, the corpus
  `compatibility/v0-32`; `atan2Degrees` in the schema; the curved segment, its
  length, and the turn in `packages/runtime/src/motion-path.ts`;
  `SetKeyframeTangents` and `SetPositionOrient` with their tools. Acceptance:
  a straight segment gives the bits of `0.31` (every golden PNG file keeps
  its bytes); the unit tests of D94.1; `tests/pinned/motion-path.pinned.test.ts`
  with golden frames of the fixture `motion-path`, exact in both hosts;
  parity measured again. A new pinned file, so `REQUIRED_PINNED_FILES` and
  the Q14 artifact list grow.
  Status: done in this branch. The tangents are integer pixels, as a
  position is, and `SetKeyframeTangents` rounds them; the fixture moves an
  arrow, an image, and a text (D94.1). Every earlier golden PNG file came
  out byte for byte as committed and the twenty-three earlier manifests
  changed in the three fields of D42 alone. The runtime build is
  `sha256:27502896558fbe5c057f98b3aeca9116b5c3c968e149627744681c4af934a209`
  (545 890 bytes) and the Player's dist tree
  `sha256:27f971b268d24565b1371b37653fffae82b4aa53b5e5133283f3dd8a7121fcf9`
  (88 files); the parity records (every row 0/0) were measured again by
  the pinned gates of the motion path, the golden frames, the parity, and
  the Player's video (35 of 35 tests). The full pinned run and its Q14
  evidence were not repeated for this branch.
- **PR-104** (D94.3 and D94.4, schema `0.33`): the asset types `data` and
  `script`, `assetIds`, and the list parameter in the schema, the frozen
  `0.32`, `step032To033`, the pair `migration-0-32-to-0-33`, the corpus
  `compatibility/v0-33`; the shell, both policies, the limits, and the
  verification of data and script bytes in `packages/renderer-dom`;
  `SetCustomHtml` with `assetIds`; the static check; `too-large` in the
  render check; `check-custom-html` reading every asset of the element.
  Acceptance: the unit tests of D94.3 and D94.4; the limits measured in the
  pinned container and recorded in D94 (question 3); an element with an
  image, data, a script, and a list gives the same pixels forward and
  backward and in both hosts in `tests/pinned/custom-html-ai.pinned.test.ts`;
  every golden PNG file keeps its bytes.
  Status: done in this branch. The limits are 512 KiB for one asset and
  1 MiB for all the assets of an element, fonts counting toward neither
  (D94, implementation notes). Every golden PNG file came out byte for byte
  as committed and the twenty-four manifests changed in the three fields of
  D42 alone. The runtime build is
  `sha256:fcbc3e79a7d7e8889377ec5dc933e0913b95468e5d6c5e33cc80865a7b756ebb`
  (554 844 bytes) and the Player's dist tree
  `sha256:331424eb9ec1569f0b9ed059616ff30aaaf1c1cd195c1b113651773ea84f47d1`
  (88 files); the parity records (every row 0/0) were measured again by
  the pinned gates of the golden frames, the parity, the Player's video, the
  motion path, and Custom HTML. The full pinned run and its Q14 evidence
  were not repeated for this branch.
- **PR-105** (D94.2 and the release): `matchShapeGeometries` and
  `shapeMorph` in `packages/editor-sdk`, the tool `morph_shape`; the host
  guide (the steps from `0.31`, tangents and the turn, handles from
  `motionPathSegments`, the morph, the assets and their policy, the limits, a
  list parameter); every package at `0.15.0` for the release `v0.15.0`, whose
  tag the owner pushes from `main`. No runtime build, Player dist tree, or
  pinned file changes.
  Status: done in this branch. `matchShapeGeometries`, `shapeMorph`,
  `shapeMorphArgumentsSchema`, and `MAX_MATCHED_COMMANDS` in
  `packages/editor-sdk/src/shape-morph.ts`; `morph_shape` after
  `freeze_frame` (110 tools); a shape that already morphs is refused with
  `duplicate-animation-target` (D94, implementation notes). The host guide
  carries the steps from `0.31`, the tangents and the turn, the handles from
  `motionPathSegments`, the morph, the assets and their policy and limits,
  and the list parameter. Every package is `0.15.0`; the runtime build and
  the Player's dist tree keep the bytes of PR-104.

### PR-106 — a permanent WebRTC block in Custom HTML: D95

A trusted Custom HTML element in the Player could reach the network through
WebRTC (D36). [D95](../adr/D95-a-permanent-webrtc-block-in-custom-html.md)
decides a layered block: a capability lock in the shell, no nested document,
a refusal the host sees as `custom-html-refused`, and an argument of the
Producer's Chromium. The owner approved the block on 2026-11-29 and
confirmed the layered variant the same day (decision card, 02:13
Europe/Warsaw).

- **PR-106** (D95 and the release): the ADR and its row in the index; the
  capability lock, the observer, and the refusal in
  `packages/renderer-dom/src/sandbox.ts`; `kadrion:refused` in
  `synchronize.ts`; the mount's refusal of `shadowrootmode`; the argument
  `--webrtc-ip-handling-policy=disable_non_proxied_udp` and the refusal of
  nested frames in `packages/producer`; `custom-html-refused` in the
  renderer, the Producer, and the Player; `nested-document` in
  `checkCustomHtmlSource` and `refused` in the render check; the host guide
  and the README; every package at `0.16.0` for the release `v0.16.0`, whose
  tag the owner pushes from `main`. Acceptance: the unit tests of D95; in
  the pinned Chromium, in both hosts, no nested document of any way tried
  runs with `RTCPeerConnection` and the removed names are locked; every
  golden PNG file keeps its bytes; parity measured again.
  Status: done in this branch. The error path is one more message of
  protocol version 1, `kadrion:refused`, in the shape of the acknowledgement
  (D95.3). Every golden PNG file came out byte for byte as committed in two
  isolated `goldens:update` passes, and the twenty-four manifests changed in
  `environment.args` and `render.runtime.contentHash` alone. The runtime
  build is
  `sha256:3c9f471d60e58b2b8bbce548023092a6ea8aced3a2fb3dd8beb09aa82e7710ff`
  (559 717 bytes) and the Player's dist tree
  `sha256:393364380827f3bc876a0f99228ab8383d5745ee048ed97b719e2420ca6ded21`
  (88 files); the parity records (every row 0/0) were written by a full
  `test:pinned` pass in the pinned container (386 of 387; the barrier test
  whose element held a frame of its own was rewritten, and the files of the
  Producer, Custom HTML, and the Player then passed, 81 of 81). Every
  package is `0.16.0`.

### PR-107 to PR-111 — dashes in pixels, the heads of a stroke, and the points of a shape: D96

A host's editor draws dashed connectors whose dashes keep their length, arrows
at the end of a line that draws itself, and curves whose points a user drags.
[D96](../adr/D96-dashes-in-pixels-heads-of-a-stroke-and-points.md) decides a
dash list with its unit (D96.1), an outline measured by the runtime for the
shapes that need it (D96.2), heads of an open stroke (D96.3, D96.4), four
commands of points (D96.5), and dashes of SVG assets in pixels (D96.7). The
owner approved D96 and PR-107 to PR-111 on 2026-11-29, without a separate
approval of each.

- **PR-107** (D96, documents only): the ADR, its row in the index of ADRs,
  the `Amended by` lines of D35, D46, D73, and D74, and these entries.
  Acceptance: `node --run format:check` and `tests/repo/adr.test.ts` pass.
  No code; no impact on Q14, the runtime build, parity, or golden frames.
- **PR-108** (D96.1, D96.2, D96.7, schema `0.34`): the union of dashes in
  `packages/schema/src/composition-schema.ts`, `stroke-dash-zero`, the frozen
  `0.33`, `step033To034`, the pair `migration-0-33-to-0-34`, the corpus
  `compatibility/v0-34`; `packages/runtime/src/outline.ts` and the dash array
  in pixels with `dashUnit`; no `pathLength` in the renderer for a measured
  shape; the description of `SetShapeStroke`; `svgToShapes` converting a
  dash array in user units. Acceptance: every shape of `0.33` has the state
  and the markup it had (every golden PNG file keeps its bytes); lengths of
  the measure against closed forms; a pattern in pixels keeps its lengths in
  pinned Chromium (`tests/pinned/shapes.pinned.test.ts`); parity measured
  again. Status: done; the measurements are in the implementation notes of
  D96.
- **PR-109** (D96.3, D96.4, D96.6, schema `0.35`): `heads` in the schema,
  `head-on-closed-outline`, the frozen `0.34`, `step034To035`, the pair
  `migration-0-34-to-0-35`, the corpus `compatibility/v0-35`; the geometry of
  heads in the runtime and their paths in the renderer; `SetShapeStroke`
  with heads. Acceptance: heads under a trim, a morph, and an animated width
  in unit tests; golden frames of a fixture of heads, exact in both hosts;
  the drift probe below 0.5 pixel at 1080p, recorded in D96; every earlier
  golden PNG file keeps its bytes; parity measured again. Status: done; the
  measurements, and the measure in 64 chords that the drift probe required,
  are in the implementation notes of D96.
- **PR-110** (D96.5): `MoveShapePoint`, `InsertShapePoint`,
  `DeleteShapePoint`, and `SetShapeSegmentCurve` with their tools and the
  catalogue's snapshot. No runtime build, Player dist tree, or pinned file
  changes. Status: done; the indices and refusals are in the implementation
  notes of D96.
- **PR-111** (D96 and the release): the host guide (the steps from `0.33`,
  dashes in pixels, heads, the commands of points), a showcase, every package
  at `0.17.0` for the release `v0.17.0`, whose tag the owner pushes from
  `main`. Status: done; every package is
  `0.17.0`, the showcase `strokes` is D32.14, and the host guide carries the
  steps from `0.33`, dashes in pixels, heads, and the commands of points
  (sections 2, 5, and 6). The tag is the owner's.

### PR-112 — every frame loop skips ahead by a seek: D97

A host's AI editor reads a sheet of frames of the film it cut, and every sheet
of a film cut from a long recording ran past its limit of 240 s, because
`renderFrames` decoded each video node from frame 0 (D88.3 left it there). The
owner approved the fix on 2026-12-03.
[D97](../adr/D97-every-frame-loop-skips-ahead-by-a-seek.md) gives every frame
loop the first start by a seek of D88.3 and adds a skip ahead by the same seek.

- **PR-112** (D97): the option `firstSeek` of the frame loop removed, so
  `renderFrames`, a still, and the Custom HTML check start late by a seek as
  an export does; a node skips ahead by a seek to a frame 256 or more source
  frames ahead when the IDR picture before it is ahead of the decoder; unit
  tests of the decoder's reads and a pinned test of `renderFrames` against a
  read on from frame 0; every package at `0.17.1` for the patch release
  `v0.17.1`, whose tag the owner pushes from `main`. No schema, runtime
  build, Player dist tree, golden frame, or parity record changes. Status:
  proposed; D97 waits for the owner's acceptance.

### PR-113 to PR-119 — a video node with alpha from a second video asset: D99

A host's video editor cuts an object out of a clip and needs it as an
ordinary clip with a transparent background, over any background.
[D99](../adr/D99-a-video-node-with-alpha-from-a-second-video-asset.md) decides
`alpha` on a video node: a second video asset whose luma is the alpha of the
picture, frame for frame (D99.1, D99.2), a pair both hosts check and refuse
with the same reasons (D99.3), one index and one merge into straight RGBA
(D99.4), the Producer's second decoder (D99.5), the Player's sought and
playing frames (D99.6), and a command with its tool (D99.8). The exported MP4
stays opaque. The owner decided on 2026-12-04 that the transparency is real
alpha in the engine, not a key by colour, and approved D99 and PR-113 to
PR-119 the same day, without a separate approval of each, on one condition:
if the measurement of PR-114 does not bear the decision out, the series stops
before PR-115 and the decision returns to the owner (D99.11).

Another proposal, not yet accepted, asks for the next schema step too, and
the number D98 is kept for it. The step that lands first is `0.36`; if it is
the other one, PR-115 writes `0.37`, and the number of the release follows by
the same rule (D99.11).

- **PR-113** (D99, documents only): the ADR, its row in the index of ADRs,
  and these entries. The `Amended by` lines of D35, D46, D50, D51, D81, and
  D87 are written in the pull requests that bring them into force, as D92
  and D94 did. Acceptance: `node --run format:check` and
  `tests/repo/adr.test.ts` pass. No code; no impact on Q14, the runtime
  build, parity, or golden frames.
- **PR-114** (D99.9, a measurement only): in the pinned container, a bitmap
  with alpha on a canvas against an image of the same RGBA PNG, over each
  background: at the clip's own size, at half and at twice its size, with
  `cover`, with opacity, a blend mode, and a shadow, for each
  premultiplication option of `createImageBitmap`; the arguments of the
  pinned FFmpeg that return the luma plane byte for byte as WebCodecs
  returns it, in MP4 and Matroska and for a turned alpha; the bleed of a
  hidden colour under a scale; what the reference recipe does to a flat 0
  and 255; and the cost of a second decode at 1080 × 1920. It adds the
  recipes of a small alpha pair to `@kadrion/test-fixtures`, made by the
  pinned FFmpeg and never committed, and writes the numbers into D99. No
  schema, runtime build, renderer, or Player dist tree changes. Acceptance:
  the luma is equal byte for byte; a clip at its own size is equal pixel for
  pixel; the hidden colour does not bleed beyond the threshold the pull
  request records; the rows of a scaled clip are recorded as D87.6 recorded
  its own. If the luma, the clip at its own size, or the bleed fails, the
  series stops and D99 returns to the owner before PR-115.
  Status: done in this branch. None of the three stop conditions is met: the
  luma is equal byte for byte in eight files with `-vf extractplanes=y`, a
  clip at its own size is equal pixel for pixel in all 36 rows with each
  option of `premultiplyAlpha`, and no level of the hidden colour reaches a
  frame of exact pixels at any of five sizes; `cover` at 8/9 differs in
  5 589 to 6 730 of 25 600 pixels by up to 65 levels, recorded as D87.6
  recorded its own. The numbers, the arguments of the alpha decoder, the
  threshold of the bleed, and the cost are in the implementation notes of
  D99. The measurement stays as `tests/pinned/alpha-probe.pinned.test.ts`,
  so `REQUIRED_PINNED_FILES` and the Q14 artifact list grow by it; Q14 does
  not reopen by its rule‡.
- **PR-115** (D99.1 to D99.5, schema `0.36`): `alpha` on a video node in
  `packages/schema/src/composition-schema.ts`, the two reference errors at
  `alpha/assetId`, the frozen `0.35`, `step035To036`, the pair
  `migration-0-35-to-0-36`, the corpus `compatibility/v0-36`; the check of a
  pair, the merge, and the turn of a luma plane in `packages/renderer-dom`;
  in `packages/producer`, the probe of alpha assets and their colour range,
  `video-alpha-invalid`, a second decoder per node with alpha, PNG frames of
  colour type 6, and the two additive fields of the manifest; a reference
  composition with golden frames and `tests/pinned/alpha.pinned.test.ts`.
  The Player refuses a document with a node with alpha until PR-116.
  Acceptance: a node without alpha gets the bytes of `v0.17.1` (every golden
  PNG file keeps its bytes, golden manifests change in the three fields of
  D42 alone, and a document without alpha writes the same frames and MP4);
  both decoders are asked for the same index forwards, backwards, at a
  freeze frame, after a late start, and after a skip ahead; each wrong pair
  is refused with its reasons before a page opens; an MP4 is drawn over
  white and a frame of a transparent document keeps the alpha; the segment
  keys of D99.5; parity measured again. A new pinned file, so
  `REQUIRED_PINNED_FILES` and the Q14 artifact list grow.
  Status: done in this branch. Every one of the 122 golden PNG files keeps
  its bytes in two passes of `goldens:update`, and each of the 25 golden
  manifests changes in the three fields of D42 alone; the alpha of a
  cut-out's frame equals the decoded luma in every pixel of all 75 frames of
  the reference pair; nine wrong pairs are refused with their reasons before
  a page opens; the MP4 of a cut-out is the same file with a transparent and
  with a white clear. Where a boundary was open, the smaller slice was
  taken: the Player refuses with its existing code `video-unsupported`, and
  `video-alpha-invalid` enters `PlayerErrorCode` with PR-116; no command,
  tool, or description of a tool changes before PR-118. The measurements,
  and that an MP4 picture with a Matroska alpha is refused with `time-base`,
  are in the implementation notes of D99.
- **PR-116** (D99.6, sought frames): the Player resolves and verifies the
  alpha asset, checks the pair on a load and on an update with the reasons
  of the Producer, merges the cached planes of both assets, keeps its PNG
  frames by the pair, and sends a PNG of colour type 6; `inspectVideoAlpha`.
  While a film plays, a node with alpha takes the path of a sought frame
  until PR-117. Acceptance: the merged frame of the Player equals the
  Producer's, byte for byte, for every frame of the reference pair; both
  hosts refuse each wrong pair with the same reasons; the parity of D33 on
  the alpha composition is zero differing pixels and zero channel
  difference; the earlier parity records are measured again.
  Status: done in this branch, in `@kadrion/player` alone; the runtime build
  keeps its hash. The Player's PNG of all 75 frames of the reference pair
  decodes to the Producer's merge, 0 differing bytes; the parity record of
  the alpha composition and the two earlier records are 0 and 0 in every
  row; two passes of `goldens:update` leave all 154 golden files as
  committed. Eight of the nine wrong pairs are refused by both hosts with
  the same code, words, reasons, and asset; the ninth is the Matroska file
  the Player does not read at all (D79.3), which it refuses as
  `video-unsupported` before a pair is checked, as the notes of PR-114 in
  D99 say. The comparison "byte for byte" is of the decoded RGBA: the two
  hosts write their PNG files with different deflate encoders. The pinned
  file of PR-115 gains the Player's tests, so `REQUIRED_PINNED_FILES` does
  not change and the Q14 artifact list grows by four reports. The notes are
  in D99.
- **PR-117** (D99.6, playing frames): a second stream over the alpha asset
  for a playing node with alpha that is not reversed, and one job of a
  worker that merges both frames into a bitmap. Acceptance: the bytes of a
  worker equal those of the sought path (zero); a playing frame at the
  clip's own size equals the sought frame of the same time over each
  background (zero); the rows of a scaled clip are measured and recorded as
  D87.6 says; the pull request states frames per second before and after
  for a film of 1080 × 1920 with an opaque clip and its cut-out. Parity
  measured again.
  Status: done in this branch, in `@kadrion/player` alone; the runtime build
  keeps its hash. A worker's bitmap equals the RGBA of the sought path for
  all 75 frames of the pair in MP4, in Matroska, and turned (0 differing);
  a playing frame equals the sought frame at the clip's own size over
  white, a colour, an image, and another video, and at half and at twice
  its size (0 pixels); a clip cropped by `cover` at 8/9 differs by its
  filter, as D87 recorded, and its rows are recorded. Frames per second
  under the Player's clock, the film of 1080 × 1920 for 8 s in the pinned
  container, before and after: in a film of 10 fps the cut-out alone 2.6
  and 8.9 (the opaque clip alone 9.1 and 9.2), the opaque clip with its
  cut-out 1.4 and 2.0 to 3.0; in a film of 25 fps, the rate of the source,
  nothing gains (the cut-out 2.8 and 2.7, both 1.3 and 1.5), because this
  container does not keep up with that size at that rate for the opaque
  clip either (3.5 and 3.3). The numbers and what they mean are in the
  notes of D99.
- **PR-118** (D99.8): `SetVideoAlpha` and its tool `set_video_alpha`, with
  undo and redo; `SetVideoAsset` refuses a node with alpha; `alpha` in
  `add_node` and in `describe_document`; `video-alpha-invalid` in the bus.
  Acceptance: a split, a freeze frame, a join, both trims, speed, reverse,
  a new source start, a duplicate, and the removal of an asset carry or
  refuse the alpha, each with a test; the catalogue has 109 command tools
  and 115 tools, and a test pins its growth to the tool, its name in
  `run_transaction`, and `alpha` in `add_node`. No schema, runtime build,
  Player dist tree, or pinned file changes. Status: done in this branch. The
  bus judges a pair of picture and alpha that a result brings, whatever
  command brought it, and none the document held already; `RemoveAsset`
  needed the one change the notes of D99 record; the catalogue grows by
  2 075 characters (1 943, 18, and 114).
- **PR-119** (D99 and the release): the host guide (the step from `0.35`,
  how to encode an alpha asset, the rules of a pair and the reasons of its
  refusal, the known difference of a scaled playing frame if PR-117 records
  one, and the colour of the old background at a soft edge), a showcase,
  and every package at `0.18.0` for the release `v0.18.0`, whose tag the
  owner pushes from `main`. A check of a pair in `kadrion inspect` enters
  only if the owner asks for it (D99.12). Status: done in this branch; every
  package is `0.18.0`, the showcase `cutout` is D32.15, and the host guide
  carries the step from `0.35`, the encode of an alpha asset, the rules of a
  pair with the refusal `time-base` the owner kept on 2026-12-04, the
  numbers of a soft edge, the old background's colour, the known difference
  of a scaled playing frame, the command, and the tool (sections 2 to 6 and
  13). No check of a pair entered `kadrion inspect`. The tag is the owner's.

### PR-120 — a word that grows keeps the spaces beside it: D100

A host's film with a highlight of scale about 1.1 over an outline lost the
spaces beside every spoken word, since D70.4 let a scaled word overlap its
neighbours.
[D100](../adr/D100-a-word-that-grows-keeps-the-spaces-beside-it.md),
accepted by the owner on 2026-12-08, makes a word that grows move the other
words of its line apart by a transform. Its change of the renderer, the
descriptions of the highlight with the catalogue snapshot, and the golden
frames and parity records of the new runtime build are in `main` (pull
request 153).

- **PR-120** (D100 and the release): the host guide (the step from `v0.18`,
  which needs no host change, and the highlight in section 5), the README,
  and every package at `0.19.0` for the release `v0.19.0`, whose tag the
  owner pushes from `main`. No schema, runtime build, Player dist tree,
  golden frame, or parity record changes beyond those of D100 itself.
  Status: done in this branch. The tag is the owner's.

### PR-121 — a faster hand-off of a video frame to the page, with the same bytes

A host's export of a film with a full-frame clip spent most of a frame
handing the clip's decoded frame to the page (the second row of D88's table,
left out by D88.6). Measured on 2026-12-09 in a container with four virtual
processors, a PNG deflated at level 6 on Node's main thread took 351 ms per
1080p frame, the renderer's base64 written out in JavaScript 232 ms, and the
agent's loop over `atob` 19 to 63 ms, and the decode, turn, and PNG of a frame
ran before the page's frame instead of beside it. PR-121 changes none of the
bytes of D50.4 and D50.5 (the PNG, its base64, the bytes the runtime gets) and
no rendered byte, so it needs no decision:

- **PR-121**: the renderer's `base64` uses `Uint8Array.prototype.toBase64`
  where the platform has it (the pinned Chromium does), and the text written
  out as before elsewhere; the Producer's agent decodes with
  `Uint8Array.fromBase64` where it exists, and with `atob` as before
  elsewhere; `encodePng` deflates with `node:zlib`'s `deflate` on the thread
  pool, the bytes of `deflateSync` with the same options; the frame loop
  reads the video frames of the next frame while the page renders this one,
  one call of the source at a time and in the order of the frames
  (`framesInTurn`); and a segment's encoder finishes while the next segment's
  frames stream into their own, one at a time, with the progress events held
  so that their order is that of D48.1. The runtime build changes, so the
  golden manifests change in `render.runtime.contentHash` alone and the parity
  records are written again; no golden PNG file changes. On the profile's
  films, a range of 4 s at 1080p takes 797 ms per frame instead of 1 204, and
  2 s of a 4K clip 1 649 instead of 2 637, each with the MP4 and every frame
  hash of `main`. Status: merged (#155, with D101); released in `v0.19.1`.

### PR-122 — D101 in the host guide and `v0.19.1`

D101 (a film frame shows the source frame at its exact time) joined the
phase with PR-121 in #155.

- **PR-122**: the host guide (the step from `v0.19.0`), the README, and every
  package at `0.19.1` for the release `v0.19.1`, whose tag the owner pushes
  from `main` after this PR merges. It changes no runtime build, Player dist
  tree, or golden file.

### PR-123 — a word of captions starts a page: D102

[D102](../adr/D102-a-word-of-captions-can-start-a-page.md) (proposed) joined
the phase after `v0.19.1`, at a host's request: its captions pages end where
a line fills, not where a thought ends.

- **PR-123**: `pageStart` on a caption word in schema `0.37` with the step
  from `0.36`, the page break in both ways of breaking lines, the command
  `SetCaptionPageStarts` and its tool `set_caption_page_starts`, and the
  words of a template binding. It changes the runtime build and the Player's dist tree, so the parity
  records are produced again; no golden PNG changes.
- **PR-124**: the host guide (the step from `v0.19.1`), the README, and every
  package at `0.20.0` for the release `v0.20.0`, whose tag the owner pushes
  from `main` after this PR merges.

### PR-125 to PR-130 — layout facts of a rendered frame: D103

[D103](../adr/D103-layout-facts-of-a-rendered-frame.md) (accepted by the owner
on 2026-12-14 with its five recommendations) joined after `v0.20.0`, outside
the plan of D82: a host checks the composition of a frame (text cut off,
captions over another element, low contrast) from the frame Kadrion renders.

- **PR-125**: D103 (documents only).
- **PR-126** (KL1): `layout-facts.ts` in `@kadrion/renderer-dom` and
  `KadrionRuntime.layoutFacts` in the page entry (D21 amended): for every node
  of the state but a matte, in the order of paint, its quad and box, effective
  opacity, coverage on a grid of 8 × 8 by `elementsFromPoint`, and for a text
  and captions its size in pixels, colour, lines, words, and highlight; the
  runs of text of Custom HTML are `null`. The host lends the computed styles of
  the render page's window, as it lends the timer (D24 keeps
  `getComputedStyle` out of the renderer). The types `NodeLayout`,
  `NodeCoverage`, `LayoutRect`, `ElementTextRuns`, and
  `MAX_ELEMENT_TEXT_RUNS` join the public surface. A new pinned file,
  `tests/pinned/layout-facts.pinned.test.ts`, joins `REQUIRED_PINNED_FILES`.
  It changes the runtime build and the Player's dist tree, so Q14 reopens and
  the parity records are produced again in the pinned container; no golden
  PNG changes.
- **PR-127** (KL2): the agent's call `kadrionProducer.layoutFacts` (the
  computed styles of its window lent as the host's), `RenderSession.layout`
  after the capture, `inspectLayout` without regions (each instant's
  `frameSha256`, `regions` empty), the limits `layoutInstants` (64) and
  `layoutNodes` (512, counted on the state without a browser), and the job
  `kadrion layout-facts`, which writes `layout-facts.json` in canonical JSON.
  `layout-request-invalid` moves to KL4: only a region can make a request
  invalid. The runtime build does not change.
- **PR-128** (KL3): the messages `kadrion:layout` and `kadrion:layout-reply`,
  the shell's listener (after the capability lock, before the author's), and
  the mapping of the runs through the frame's accumulated transform;
  `layoutFacts` resolves once every drawn element answered or the host's
  timer expired (`no-reply`). A colour in another form than `rgb()` is `null`.
  The runtime build changes again, so the parity records, the golden
  manifests, and the hashes of the spike report are written again; no PNG
  changes.
- **PR-129** (KL4): `png.ts` (every PNG row filter undone; `firstPixel`
  moves onto it), the statistics of regions (luma P10/P50/P90 by nearest
  rank and the mean RGB, to 0.01), `layout-request-invalid`, the limit
  `layoutRegions` (256), `regionsDocument` and the transparent clear measured
  in a second render session over white, `--regions`, and
  `--regions-composition`. The runtime build does not change.
- **PR-130** (KL5): the host guide (section 16, "Check the layout of a
  frame", and the step from `v0.20.0`), the README, the host flow (which runs
  `layout-facts` with one region on the tarballs of the release), and every
  package at `0.21.0` for the release `v0.21.0`, whose tag the owner pushes
  from `main` after this PR merges.

### PR-131 to PR-138 — the host's media in elements: D104

[D104](../adr/D104-the-hosts-media-in-elements.md) (the owner approved its
start on 2026-12-16, with its questions open, each with a recommendation)
joined after `v0.21.0`, outside the plan of D82, at a host's request: an
element defined once and placed many times shows the host's media chosen per
placement (videos side by side, images, sounds, and Custom HTML with its
data), and a step of its animation starts on a spoken word. The series
follows the recommendations of D104 until the owner answers otherwise, and
stops before PR-134 if the measurement of PR-132 does not bear the decision
out (D104.10).

- **PR-131**: D104, its row in the index of ADRs, and these rows (documents
  only).
- **PR-132** (E1, a measurement only): in the pinned container, a reference
  definition with a video and a Custom HTML element placed 1, 4, 16, and 32
  times: the wall time per frame, the memory of the Producer's decoders and
  of the render page, the bytes of a page whose frames each hold 1 MiB, and
  the Player's sought and playing frames of 4 placements against the
  Producer's. It proposes `MAX_PLACED_VIDEOS`, `MAX_PLACED_CUSTOM_HTML`, and
  the bound of a page's frame bytes, and writes the numbers into D104.
  Acceptance: a placed video at its own size is pixel for pixel the frame of
  the same node placed directly, in the Producer and in the Player's sought
  frames; otherwise the series stops before PR-134 and D104 returns to the
  owner. It changes no package.
  Status: done in this branch. The stop condition is not met: a placed video
  at its own size, stood in for by the node placed directly with the
  instance's times folded in and by an instance whose image holds the frame
  the hosts decode, is 0 differing pixels in all 60 rows of the Producer and
  the Player's sought frames, and the playing frames of 4 placements equal
  the Producer's. It proposes `MAX_PLACED_VIDEOS` = 16,
  `MAX_PLACED_CUSTOM_HTML` = 32, and 32 MiB for a page's frame bytes; the
  numbers are in the implementation notes of D104. The measurement stays as
  `tests/pinned/placements-probe.pinned.test.ts`, so `REQUIRED_PINNED_FILES`
  and the Q14 artifact list grow by it; Q14 does not reopen by its rule‖.
- **PR-133** (E2, D104.1 and D104.2, schema `0.38`): the input types `asset`
  and `time`, the list field type `time`, the bindings `asset-id` (image and
  video nodes, alpha, audio clips of a definition) and `cue`, the values of
  an instance, the conversion of a time of the holder in `template-fill.ts`,
  the refusals in a document's template, the step from `0.37` and the frozen
  `v0-37`. The slots of a video node and of its alpha take effect with
  PR-134, when a definition can hold one. `SetInstanceInput` and
  `ClearInstanceInput` take the two types, checked by the validator as every
  command is (D30.6); the checks of their own come with PR-137. A composition
  of an element with a photo, a sound, and a cued title placed three times,
  with golden frames and a pinned file. Acceptance: every document of `0.37`
  renders byte for byte; the keys of segments change only for the segments
  that show another value (D92.1). The runtime build changes, so Q14 reopens
  and parity is measured again.
  Status: done in this branch. Schema `0.38` with the step from `0.37`, the
  frozen `v0-37`, a compatibility corpus of `0.38` with an entry for every
  saved document of `0.37`, and `element-media` (three cards of one element
  with other photos, sounds, and cues) with 4 golden frames and
  `tests/pinned/element-media.pinned.test.ts`, so `REQUIRED_PINNED_FILES`
  and the Q14 artifact list grow by it. In the pinned container every
  existing golden PNG file keeps its bytes, the 26 golden manifests change in
  the three fields of D42 alone, each card is 0 differing pixels from its
  definition instantiated and placed directly at 6 times, and parity is 0
  differing pixels in the reference, video, and alpha records; the runtime
  build is `sha256:e10e08eb…`. The keys of segments change for the segments
  of the scene that shows an instance with another value, a sound included,
  and for no other. The details are in the implementation notes of D104.
- **PR-134** (E3, D104.3, schema `0.39`): `video` in a definition,
  `placedVideos` through instances with paths and integer offsets, the
  sampled range per placement, the Producer's decoder per placed video, the
  pair of D99 per placement, the sound of a placed video in the audio plan,
  `MAX_PLACED_VIDEOS` and `placements-exceeded`, the step from `0.38` and the
  frozen `v0-38`. The Player refuses a document with a video in a definition
  until PR-135. The comparison composition (two videos left and right, one
  pair with alpha, one trimmed at speed 2) with golden frames and a pinned
  file. Acceptance: an instance that fills its canvas renders the pixels,
  the frame hashes, and the MP4 of its nodes placed directly; a range job
  that starts inside an instance writes the frames of a full render; a
  document without a video in a definition writes the frames, sound, and
  manifests of `v0.21.0` but for the three fields of D42.
  Status: done in this branch. Schema `0.39` with the step from `0.38`, the
  frozen `v0-38`, a compatibility corpus of `0.39` with an entry for every
  saved document of `0.38`, and `comparison` (four cards of one element of
  two videos) with 4 golden frames and
  `tests/pinned/comparison.pinned.test.ts`, so `REQUIRED_PINNED_FILES` and
  the Q14 artifact list grow by it. In the pinned container every existing
  golden PNG file keeps its bytes, the 27 golden manifests change in the
  three fields of D42 alone, each card is 0 differing pixels from its nodes
  placed directly at 5 times and writes the same MP4, a range job from
  inside an instance writes the frames of a full render, and parity is 0
  differing pixels in the reference, video, and alpha records; the runtime
  build is `sha256:3f85c4a8…`. The Player refuses a video in a definition
  until PR-135. The details are in the implementation notes of D104.
- **PR-135** (E4, D104.3): the Player's sought frames and streams keyed by
  path, the planes of the cache still by content hash, the refusal of
  PR-134 replaced. A parity record of the comparison composition. Acceptance:
  sought frames at zero differing pixels (D34.1, D51.6), playing frames by
  the rule of D87.6. Expected not to change the runtime build, and says so
  with the hash.
  Status: done in this branch. The Player shows a video in a definition: its
  sought frames kept by path, the planes of the cache by content hash, its
  streams by path, the refusal of PR-134 removed; the record
  `docs/spike/comparison-parity-measurement.json` beside the reference,
  video, and alpha records. In the pinned container the sought frames of
  the comparison composition are the Producer's at 18 times, forwards and
  backwards, its parity record is 0 differing pixels at its 4 golden times,
  the playing frames of each card at its own size are its sought frames to
  the pixel (D87.6), and parity is 0 differing pixels in the reference,
  video, and alpha records; the runtime build is unchanged,
  `sha256:3f85c4a8…`, and the Player's dist tree is `sha256:8cb222f9…`. The
  details are in the implementation notes of D104.
- **PR-136** (E5, D104.4 and D104.5, schema `0.40`): `custom-html` in a
  definition, one frame per placement named by its path, the seed by the
  node's document ID, the parameter type `asset`, the binding `parameter`
  of `asset` and `time` inputs and of lists with `time` fields, the limits of
  D94.3 per placement, `MAX_PLACED_CUSTOM_HTML` and the bound of a page's
  frame bytes, `check-custom-html` over definitions, the step from `0.39` and
  the frozen `v0-39`. A composition of a chart drawn from a data asset and
  pulsing from a list, placed twice, with golden frames and a pinned file;
  `layout-facts` of it twice gives the same file. Acceptance: every existing
  element keeps its bytes (a path in a scene is its node ID); each placement
  renders the pixels of the element placed directly.
  Status: done in this branch. Schema `0.40` with the step from `0.39`, the
  frozen `v0-39`, a compatibility corpus of `0.40` with an entry for every
  saved document of `0.39`, and `placed-html` (one chart element placed
  twice) with 4 golden frames and `tests/pinned/placed-html.pinned.test.ts`,
  so `REQUIRED_PINNED_FILES` and the Q14 artifact list grow by it. In the
  pinned container every existing golden PNG file keeps its bytes, the 28
  golden manifests change in the three fields of D42 alone, each placement
  is 0 differing pixels from the element placed directly at 7 times, the
  frames are named by their paths, `layout-facts` of it twice gives the same
  file, the Player's sought frames are the Producer's, and parity is 0
  differing pixels in the reference, video, alpha, and comparison records;
  the runtime build is `sha256:50fc6c07…` and the Player's dist tree
  `sha256:a2387b03…`. The details are in the implementation notes of D104.
- **PR-137** (E6, D104.6): the checks of the bus on a value (asset type,
  media facts, sampled range, the duration of an alpha pair), the bound of
  placements in the bus, `binding-in-use` on a bound slot, parameter, or cue,
  the definition time of each `time` value in `describe_document`, the
  session's walk of videos for media facts through instances, and the
  descriptions and input schemas of `set_instance_input`, `add_node`,
  `add_definition`, `replace_definition`, `set_custom_html`, and
  `describe_document`. No command or tool is added; the catalogue snapshot
  changes in those six tools alone, and the growth in characters is recorded
  in the amendment of D46.
  Status: done in this branch. The bus checks the asset of a value
  (`unknown-asset`, `asset-type-mismatch`), the facts, sampled range, and
  alpha of every video a definition places, by its path, and refuses a
  command over the bound of placements with `placements-exceeded`, its only
  new code; `SetVideoAsset` on a bound video names its binding;
  `describe_document` states `definitionTimes`; the session reads the facts
  of placed videos. No command or tool is added; the catalogue grows by
  3 040 characters in the six tools and, by the shared paragraph on
  definitions, which lost two clauses no longer true, in four more. No
  schema, runtime build (`sha256:50fc6c07…`), or Player dist tree changes.
  The details are in the implementation notes of D104.
- **PR-138** (E7): the host guide (a task "Put the host's media in an
  element", with a word cue and an envelope of loudness computed by the host,
  and the step from `v0.21.0`), a showcase, the README, and every package at
  `0.22.0` for the release `v0.22.0`, whose tag the owner pushes from `main`
  after this PR merges.
  Status: done in this branch. The host guide has section 11, "Put the
  host's media in an element" (the asset and time inputs, the bindings
  `asset-id`, `cue`, and `parameter`, the time of the holder, a cue on a
  spoken word, a move refused by a cue and accepted with the new value in one
  transaction, video and Custom HTML in a definition and their paths, an
  envelope of loudness as a list or a data asset, the checks, and the
  bounds), the step from `v0.21.0` in section 2, and the values of
  `set_instance_input` in section 6; the sections after it move by one. The
  showcase `placed-media` is D32.16. Every package is `0.22.0`; the runtime
  build (`sha256:50fc6c07…`) and the Player's dist tree do not change, and no
  golden file or parity record changes. The tag is the owner's.

- **PR-139** (D92.6, after `v0.22.0`, outside the plan of D82; owner's
  approval 2026-12-19): the key of a segment reads only the nodes a frame
  draws, `SEGMENT_KEY_VERSION` 2, the host guide and D92, and every package at
  `0.23.0` for the release `v0.23.0`, whose tag the owner pushes from `main`
  after this PR merges.
  Status: done in this branch. No schema, runtime build, renderer, or Player
  change; no golden file or parity record changes.

- **PR-140** (D92.7, after `v0.23.0`, outside the plan of D82; the owner
  approved its start on 2026-12-23): the keys of a film of maps in a fraction
  of the time, every key unchanged, `SEGMENT_KEY_VERSION` still 2; the host
  guide and D92; every package at `0.23.1` for the release `v0.23.1`, whose
  tag the owner pushes from `main` after this PR merges.
  Status: done in this branch. No schema, runtime build, renderer, or Player
  change; no golden file or parity record changes.

## Impact on Q14, parity, and golden frames

- PR-60 and PR-61 change the Player's dist tree, so parity is measured again in
  each; PR-61 changes the runtime build and reopens Q14; PR-59 is expected not
  to, and says so with the hash.
- PR-72 (D84) changes the runtime build and the Player's dist tree, so Q14
  reopens and parity is measured again; PR-70 and PR-71 are expected not to,
  and say so with the hashes. No golden PNG file changes: the browser draws
  WOFF and WOFF2 from their own bytes as it does today, and only the measure is
  new.
- PR-76 (D85) changes the runtime build and the Player's dist tree, so Q14
  reopens and parity is measured again; PR-75 is expected not to, and says so
  with the hashes (it did not: the hashes in its status are those of PR-72). No golden PNG file changes (the change is of sound only);
  the golden manifests change in the three fields of D42, and a render of a
  document without a volume animation or a video's fades writes the same audio
  and manifests as before.
- The golden PNG files of every earlier composition stay byte for byte; one new
  composition with its golden frames enters in PR-61, so
  `REQUIRED_PINNED_FILES` and the Q14 artifact list grow in the same diff.
- Renders without a mapped clip keep every byte of their manifests (rules
  above).
- PR-79 and PR-81 (D86) change no runtime build, Player dist tree, or parity
  record; PR-81 adds a pinned file, so `REQUIRED_PINNED_FILES` grows in its
  diff, and writes again the one golden frame of `main` that depended on the
  frames before it (the animated captions at 1 000 000 µs) with its manifest. PR-82 (D87) changes the Player's
  dist tree and PR-83 the runtime build, so parity is measured again in each
  and Q14 reopens in PR-83; no golden PNG file changes.
- PR-89, PR-90, and PR-91 (D89) each change the schema, the runtime build,
  and the Player's dist tree, so Q14 reopens and parity is measured again in
  each. Every existing golden PNG file, golden manifest, and parity record
  keeps its bytes, the colour scheme that PR-90 states for every document
  included. PR-90 adds a transparent reference still with its golden frames,
  so `REQUIRED_PINNED_FILES` grows in its diff; PR-91 records its probe by
  SHA-256 only, and no large PNG enters Git.
- PR-93 (D90) changes no runtime build or Player dist tree, but the
  arguments of Chromium, a field of every environment manifest: every golden
  manifest and parity record is written again, and six golden PNG files of
  compositing, shapes, and svg change to the frames rendered alone, so Q14
  reopens. It adds a pinned file, so `REQUIRED_PINNED_FILES` grows in its
  diff.
- PR-95 and PR-96 (D91) each change the schema, the runtime build, and the
  Player's dist tree, so Q14 reopens and parity is measured again in each.
  Every existing golden PNG file keeps its bytes; the golden manifests change
  in the three fields of D42 alone. Each adds a pinned file with golden
  frames, so `REQUIRED_PINNED_FILES` and the Q14 artifact list grow in its
  diff.
- PR-98 to PR-101 (D92, D93) change no schema, runtime build, renderer, or
  Player dist tree, so Q14 does not reopen; golden frames and parity records
  keep their bytes. PR-100 and PR-101 add measurements to existing pinned
  files, whose pinned runs are their evidence; `REQUIRED_PINNED_FILES` does
  not change.
- PR-103 and PR-104 (D94.1, D94.3, D94.4) are schema steps and change the
  runtime build, so Q14 reopens in each and parity is measured again; every
  existing golden PNG file keeps its bytes, and golden manifests change in
  the three fields of D42 alone. PR-103 adds a pinned file with golden
  frames, so `REQUIRED_PINNED_FILES` and the Q14 artifact list grow; PR-104
  adds measurements to an existing pinned file. PR-105 changes no runtime
  build or Player dist tree.
- PR-106 (D95) changes the runtime build, the Player's dist tree, and the
  arguments of Chromium, a field of every environment manifest: Q14 reopens,
  every golden manifest and parity record is written again, and every golden
  PNG file keeps its bytes. It adds measurements to existing pinned files, so
  `REQUIRED_PINNED_FILES` does not change.
- PR-108 and PR-109 (D96) are schema steps and change the runtime build, so
  Q14 reopens in each and parity is measured again; every existing golden PNG
  file keeps its bytes, and golden manifests change in the three fields of
  D42 alone. PR-108 adds measurements to an existing pinned file; PR-109 adds
  a fixture of heads with golden frames, so `REQUIRED_PINNED_FILES` and the
  Q14 artifact list grow if it enters as a pinned file of its own. PR-107,
  PR-110, and PR-111 change no runtime build or Player dist tree.
- PR-112 (D97) changes no runtime build, Player dist tree, golden frame, or
  parity record. It adds a test to an existing pinned file, so
  `REQUIRED_PINNED_FILES` does not change.
- PR-115 (D99) is a schema step and changes the runtime build and the
  Player's dist tree, so Q14 reopens and parity is measured again; every
  existing golden PNG file keeps its bytes, and golden manifests change in
  the three fields of D42 alone. It adds a reference composition with golden
  frames and a pinned file, so `REQUIRED_PINNED_FILES` and the Q14 artifact
  list grow in its diff. PR-116 and PR-117 change the Player's dist tree, so
  parity is measured again in each, with a record of the alpha composition
  from PR-116; they are expected not to change the runtime build, and say so
  with the hash. PR-114 changes no schema, runtime build, renderer, or Player
  dist tree; if its measurement stays as a pinned file,
  `REQUIRED_PINNED_FILES` grows in its diff. PR-113, PR-118, and PR-119
  change no runtime build or Player dist tree.
- PR-121 changes the runtime build and the Player's dist tree (the
  renderer's `base64`) without changing any rendered byte, so Q14 reopens and
  parity is measured again; every golden PNG file keeps its bytes, and the
  golden manifests change in `render.runtime.contentHash` alone.
- PR-126 and PR-128 (D103, KL1 and KL3) change the runtime build and the
  Player's dist tree without changing any rendered byte (`layoutFacts` writes
  nothing, and only the Producer's agent calls it), so Q14 reopens and parity
  is measured again in each; every golden PNG file keeps its bytes, and the
  golden manifests change in `render.runtime.contentHash` alone. PR-126 adds
  a pinned file, so `REQUIRED_PINNED_FILES` grows in its diff.
- PR-133, PR-134, and PR-136 (D104, E2, E3, and E5) are schema steps and
  change the runtime build and the Player's dist tree, so Q14 reopens in each
  and parity is measured again; every existing golden PNG file keeps its
  bytes, and golden manifests change in the three fields of D42 alone. Each
  adds a reference composition with golden frames and a pinned file, so
  `REQUIRED_PINNED_FILES` and the Q14 artifact list grow in its diff. PR-135
  changes the Player's dist tree, so parity is measured again, with a record
  of the comparison composition; it is expected not to change the runtime
  build, and says so with the hash. PR-132 changes no package; if its
  measurement stays as a pinned file, `REQUIRED_PINNED_FILES` grows in its
  diff. PR-131, PR-137, and PR-138 change no runtime build or Player dist
  tree.

## Debts carried into this phase

- From phase four and five: "a playback rate other than 1". This phase closes
  the speed of a clip; the playback rate of the Player's preview stays deferred
  (D82.10).
- Still deferred: speed ramps, frame blending, resampled sound, speed of
  instances, and the items phase five deferred.

## Questions for the owner, with recommendations

Answered by the owner on 2026-11-11 at 10:44 (Europe/Warsaw): every question
of D82 and every question below as recommended. Question 1 of D82 is completed
by the multiplier notation (D82.11) and question 12 of D82 is confirmed; the
owner added that the assistant must be able to do everything the user can
(PR-62). Question 1 below is carried out with the acceptance of this plan:
`AGENTS.md` names phase six as current, and its excluded list does not change.

The technical questions are those of D82 (1 to 15). Three more belong to the
plan:

1. **`AGENTS.md` for this phase.** Recommendation: on acceptance, "Current
   phase" names phase six; the excluded line "Full timeline UI, advanced
   trimming, or 3D scenes" stays, since speed, freeze, and reverse are edits
   of a clip's map and not a timeline UI.
2. **The order and the cut of pull requests.** Recommendation: as in the
   table: the two library pieces first (PR-59, PR-60), one schema step
   (PR-61), the commands after it (PR-62), as phase three put the timeline
   commands after their schema.
3. **The release.** Recommendation: `v0.7.0` after PR-63, pushed by the owner,
   with an intermediate release after PR-61 if the host asks for it. No
   intermediate release was asked for; D83 joined the phase (question 13 of
   D83), so PR-63 and PR-68 set every package to `0.7.0`, and the owner pushes
   the tag `v0.7.0` from `main` after them. D84 joined the phase after that
   release; by its question 5 PR-73 sets every package to `0.8.0`, and the
   owner pushes the tag `v0.8.0` from `main` after it. D85 joined the phase
   after that; by its question 13 PR-78 sets every package to `0.9.0`, and
   the owner pushes the tag `v0.9.0` from `main` after it. D86 and D87 joined
   the phase after that; by question 5 of D86 PR-81 sets every package to
   `0.9.1`, and by question 6 of D87 PR-84 makes the next release. D90 joined the
   phase after `v0.12.0`; by its question 2 PR-93 sets every package to
   `0.12.1`. D91 joined the phase after `v0.12.1`; PR-97 sets every package to `0.13.0`, and the owner pushes the tag `v0.13.0` from `main` after it. D92 and D93 joined the phase after `v0.13.0`; PR-101 sets every package to `0.14.0`, and the owner pushes the tag `v0.14.0` from `main` after it. D94 joined the phase after `v0.14.0`; PR-105 sets every package to `0.15.0`, and the owner pushes the tag `v0.15.0` from `main` after it. D95 joined the phase after `v0.15.0`; PR-106 sets every package to `0.16.0`, and the owner pushes the tag `v0.16.0` from `main` after it. D96 joined the phase after `v0.16.0`; PR-111 sets every package to `0.17.0`, and the owner pushes the tag `v0.17.0` from `main` after it. D97 joined the phase after `v0.17.0`; PR-112 sets every package to `0.17.1`, and the owner pushes the tag `v0.17.1` from `main` after it. D99 joined the phase after `v0.17.1`; PR-119 sets every package to `0.18.0`, and the owner pushes the tag `v0.18.0` from `main` after it. D100 joined the phase after `v0.18.0`; PR-120 sets every package to `0.19.0`, and the owner pushes the tag `v0.19.0` from `main` after it. PR-121 and D101 joined the phase after `v0.19.0`; PR-122 sets every package to `0.19.1`, and the owner pushes the tag `v0.19.1` from `main` after it. D102 joined the phase after `v0.19.1`; PR-124 sets every package to `0.20.0`, and the owner pushes the tag `v0.20.0` from `main` after it. D103 joined after `v0.20.0`, outside the plan of D82; PR-130 sets every package to `0.21.0`, and the owner pushes the tag `v0.21.0` from `main` after it. D104 joined after `v0.21.0`, outside the plan of D82; PR-138 sets every package to `0.22.0`, and the owner pushes the tag `v0.22.0` from `main` after it. D104 joined after `v0.21.0`, outside the plan of D82; PR-138 sets every package to `0.22.0`, and the owner pushes the tag `v0.22.0` from `main` after it (question 8 of D104). D92.6 joined after `v0.22.0`, outside the plan of D82; PR-139 sets every package to `0.23.0`, and the owner pushes the tag `v0.23.0` from `main` after it. D92.7 joined after `v0.23.0`, outside the plan of D82; PR-140 sets every package to `0.23.1`, and the owner pushes the tag `v0.23.1` from `main` after it.
