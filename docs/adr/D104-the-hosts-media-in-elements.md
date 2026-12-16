# D104 — The host's media in elements: asset and time inputs, video and Custom HTML in a definition

- Status: Accepted (the owner approved the start on 2026-12-16 at 09:31,
  Europe/Warsaw; the questions at the end are open, each with a
  recommendation, and the pull requests follow the recommendations until the
  owner answers otherwise). PR-132 measured on 2026-12-16: the stop condition
  of D104.10 is not met, and the bounds of question 2 are proposed from its
  numbers (Implementation notes of PR-132). PR-133 brings 104.1 and 104.2
  into force in schema `0.38` (Implementation notes of PR-133). PR-134
  brings 104.3 into force in schema `0.39` in the Producer, the Player
  refusing a video in a definition until PR-135 (Implementation notes of
  PR-134). PR-135 brings 104.3 into force in the Player, with no change of
  schema or runtime build (Implementation notes of PR-135). PR-136 brings
  104.4 and 104.5 into force in schema `0.40` in the Producer and the Player
  (Implementation notes of PR-136). PR-137 brings 104.6 into force in the
  bus, the session, and the tools, with no change of schema or runtime build
  (Implementation notes of PR-137). PR-138 ends the series with the host
  guide, the showcase `placed-media`, and every package at `0.22.0` for the
  release `v0.22.0` (Implementation notes of PR-138)
- Date: 2026-12-16
- Supersedes: —
- Extends, each with an `Amended by` line written in the pull request that
  brings it into force, so that no accepted ADR states more than `main` does:
  - D76 (76.1: a definition may hold a video node and a Custom HTML node;
    76.10: the item "Video and Custom HTML inside a definition" leaves the
    list) and D77 (77.1: an element may have inputs of the type `asset` and
    `time`, and the bindings `asset-id` and `cue`; 77.8: the item "Inputs of
    an asset type in an element" is answered by 104.1) (E2, E3, E5).
  - D35: the steps from `0.37` to `0.38`, from `0.38` to `0.39`, and from
    `0.39` to `0.40`, and the frozen schemas of `0.37`, `0.38`, and `0.39`
    (E2, E3, E5).
  - D49 (49.6: the sampled range of a placed video) and D50 (50.5: one
    decoder of the Producer per placed video, named by its path) (E3); D51
    (51.4: the sought frames of a placed video) and D87 (87.1: a stream per
    placed video) (E4); D85 (the sound of a placed video is heard once per
    placement) (E3).
  - D23 (23.2 and 23.3: the instance ID of an element is its path), D78
    (78.1: the seed of the managed clock hashes the node's document ID; 78.3:
    a parameter of the type `asset`, and a `time` input bound to a number
    parameter), D94 (94.3: the asset of an asset parameter is one of the
    element's assets, and the limits hold for each placed element), and D93
    (the command reads the Custom HTML of definitions) (E5).
  - D46: the descriptions and input schemas of `set_instance_input`,
    `add_node`, `add_definition`, `replace_definition`, `set_custom_html`,
    and `describe_document` (E6).
- Related: D04, D05, D14, D16, D19, D21, D23, D24, D33, D34, D36, D42, D46,
  D49, D50, D51, D57, D58, D59, D65, D76, D77, D78, D79, D82, D85, D86, D87,
  D88, D92, D93, D94, D95, D97, D99, D101, D102, D103

## Context

A host's editor builds a visual once and places it many times in a film: a
comparison with one video on the left and another on the right, a card with a
photo and a title, a chart drawn by Custom HTML from data, a word that pops
when a voice says it. Each placement shows the host's own media, chosen per
placement, and keeps the visual's native keyframes. Kadrion has the reuse
(definitions and instances, D76) and the values per placement (elements,
D77), but not the media.

What the repository fixes, read from `main` at `85731f3` (every package at
`0.21.0`, schema `0.37`) on 2026-12-16:

- **A definition holds no video and no Custom HTML.** `definitionNodeSchema`
  (`packages/schema/src/composition-schema.ts`) is every node of a scene
  except `video` and `custom-html`, because "a video needs the frame plan of
  the Producer per placed source (D51), and a Custom HTML element is one
  isolated frame per node (D23), neither of which this step multiplies"
  (D76.1).
- **An element has no input of an asset type.** `checkElements`
  (`packages/schema/src/validate-semantics.ts`) refuses an input of the type
  `image`, `video`, or `audio`, and the bindings `asset` and `item-asset`,
  with `element-asset-input` (D77.1): a template's asset input rewrites the
  `contentHash` of an asset of the document (D58.2), and per placement that
  would make the set of assets of a document depend on the values of its
  instances.
- **Every video is found in the scenes only.** `placedVideos`
  (`packages/schema/src/scenes.ts`), `videoNodes` of the Producer
  (`packages/producer/src/video.ts`) and of the Player
  (`packages/player/src/video.ts`), and the session's own walk
  (`packages/editor-session/src/session.ts`) visit scenes and groups, not
  instances. The Producer decodes one node with one process of the pinned
  FFmpeg (D50.5); the Player keys its sought frames by content hash (D82.4)
  and its streams by node (D87.1); `applyVideoFrames`
  (`packages/renderer-dom/src/video.ts`) matches frames to the IDs of the
  state, which inside an instance are already paths (D76.3).
- **An element's frame is named by its node ID.** The shell writes the ID
  into the frame unescaped, since the schema restricts it to
  `[A-Za-z0-9_-]` (`sandboxShell`, `packages/renderer-dom/src/sandbox.ts`),
  seeds the managed clock with a hash of it (D78.1), and subtracts the node's
  `startUs` from the time the parent posts, which is the time of the node's
  holder (`synchronize.ts`). The assets of an element are a list of IDs,
  `assetIds`, given as `kadrion.assets` and `kadrion.data` by ID, at most
  512 KiB each and 1 MiB per element (`MAX_CUSTOM_HTML_ASSET_BYTES`,
  `MAX_CUSTOM_HTML_ELEMENT_BYTES`, D94.3).
- **The keys of segments already see an element's values.** A frame's record
  holds the definitions its instances place and every asset whose ID is a
  string anywhere in it, "an element's asset input included"
  (`packages/producer/src/segment-keys.ts`, D92.1).
- **Times inside a definition are definition times.** A node's `startUs` and
  its keyframes' `timeUs` are in the time of what holds it (D49.3); an
  instance shows definition time `sourceStartUs + (t − startUs)` at time `t`
  of its holder, with speed 1 (D76.2). Words of captions are scene times
  (D57).

A host asked for two more things: a time in the film at which a spoken word
starts, given to an element so that a step of its animation starts on the
word; and the loudness of a sound over time, given to an element so that it
pulses with it. Nothing was measured for this ADR; E1 measures before any
package changes (104.10).

## Decision

> D104: An element takes the host's media per placement by asset ID, never by content hash: an input of the type `asset` names an asset of the document, of one asset type, and the bindings `asset-id` and `parameter` write it into an image, a video, its alpha, an audio clip, or a Custom HTML parameter. A definition may hold video nodes and Custom HTML nodes; every placement is its own video and its own isolated frame, named by its path, timed by the instance's offset, which is an integer, and bounded by a count of placements. An input of the type `time` is a time of the instance's holder that Kadrion converts into definition time, so that a binding `cue` starts a node on a word and stays there when the instance moves. The loudness of a sound is the host's to compute; it reaches an element as a list or a data asset. Every document of `0.37` renders byte for byte.

### 104.1 Asset inputs of an element (schema `0.38`, E2)

- **The input.** A definition's template may declare
  `{ id, type: 'asset', assetType, default }`: `assetType` is `image`,
  `svg`, `video`, `audio`, or `data`; `default` is the ID of an asset of the
  document of that type (`unresolved-asset-reference`,
  `asset-type-mismatch`). A bound target holds the default, so a definition
  stays valid and renderable as it stands (D58.3).
- **The value.** An instance's value is `{ inputId, type: 'asset', value }`,
  `value` the ID of an asset of the document of the input's `assetType`,
  checked at `…/inputs/<n>/value` with the same two codes. The value is never
  a content hash and never a URL: every asset an instance can show is in the
  document's one list, which the host resolves and the engine verifies before
  any frame (D14). That is the reason of D77.1, kept: the set of assets does
  not depend on the values, only the choice among them does.
- **The binding `asset-id`.** `{ id, kind: 'asset-id', targetId, slot,
inputId }` writes the value into one asset reference of the definition:
  `slot: 'asset'` is the `assetId` of an image node (`image` or `svg`), of a
  video node (`video`), or of an audio clip of the definition (`audio`);
  `slot: 'alpha'` is the alpha asset of a video node whose `alpha` is
  `{ kind: 'video', … }` (D99.1). Another target or slot, or an input of
  another asset type, is `binding-type-mismatch`; one slot bound twice is
  `duplicate-binding-target`.
- **Custom HTML** takes an asset through a parameter (104.5).
- **What stays as it was.** The inputs `image`, `video`, and `audio` and the
  bindings `asset` and `item-asset` stay a document template's (D58, D59),
  and an element still refuses them with `element-asset-input`. An input of
  the type `asset` in a document's template is refused with
  `template-input-invalid`: a document template already replaces an asset's
  bytes, and two ways to one result would disagree. A list field of the type
  `asset` is not included.
- **Use.** Validation counts an asset named by a default or a value as used,
  so `RemoveAsset` refuses it with `asset-in-use` and its users.

### 104.2 Time inputs of an element and the binding `cue` (schema `0.38`, E2)

- **The input.** `{ id, type: 'time', default }`, `default` a definition
  time in integer microseconds (D04). A list field may have the type `time`
  too.
- **The value is a time of the holder.** An instance gives
  `{ inputId, type: 'time', value }`, a time of what holds the instance:
  scene time for an instance in a scene (D49.3), the definition time of the
  outer definition for an instance in one. Instantiation converts it once,
  by the instance's own fields: `d = sourceStartUs + (value − startUs)`, an
  integer that may be negative. A time the instance does not give takes the
  default, which is already a definition time. So a host gives the time of a
  word as the scene states it (D57), and the cue stays on the word when a
  command moves the instance on the timeline.
- **The binding `cue`.** `{ id, kind: 'cue', nodeId, inputId }` moves a node
  of the definition, and everything under it, by `d − default`: the
  `startUs` of the node and of its descendants and the `timeUs` of every
  keyframe of their animations, masks included. Source times
  (`sourceStartUs`) and durations do not move, so a cued video starts
  playing from the same source frame at the cue. The bound node's `startUs`
  holds the default (`binding-value-mismatch`); a captions node is not a
  target (`binding-type-mismatch`), since its words are bound by `words`
  (D77.4).
- **No silent clamp.** A moved node is validated as every node of the
  instantiated definition (D77.3): a time below 0, or a clip transition
  whose sides no longer meet, is `instance-input-invalid`. A command that
  moves an instance so that a cue leaves the definition is refused with
  `instance-inputs-mismatch` (D77.5), and the host sets or clears the value
  in the same transaction (question 4).
- **Into Custom HTML**, a `time` input or a `time` field becomes a number in
  the element's own time (104.5).

### 104.3 Video in a definition (schema `0.39`, E3 and E4)

- **Schema.** `definitionNodeSchema` gains `video`; a definition's group may
  hold one, as a scene's does. Every rule of a video node holds inside a
  definition: the time map of D82 (speed, reverse, freeze), the fades and
  volume curve of its sound (D85), `fit`, `focus`, `crop`, `alpha` (D99),
  and the rest.
- **One placement, one video.** A placed video is a video node of an
  instance's instantiated definition, named by its path (D76.3):
  `cmp-left/clip-a`, or `row/cmp-left/clip-a` two instances deep. Two
  instances of one definition with different values are two placed videos
  with their own assets; two without values are two placed videos of one
  asset. `placedVideos` of `@kadrion/schema` walks instances at any depth and
  returns, for each placed video, its path, its instantiated node, and the
  integer offset from scene time to its holder's time, the sum of
  `sourceStartUs − startUs` of the instances around it. The Producer, the
  Player, the session, and the bus read this one function; none walks
  instances on its own.
- **Time.** At scene time `t` a placed video's holder is at
  `d = t + offset`, and its source time is the node's time map at `d`
  (D82.1); the frame is `sourceFrameIndex` over the picture's timestamps
  (D49, D101). The offset is an integer and an instance has speed 1 (D76.2),
  so the source time of a placed video is the source time of the same node
  placed directly at `d`: the exact time of D101 and the frame rate of D87
  hold unchanged.
- **Sampled range (amends D49.6).** A placed video samples its node's range
  cut to the part of the definition the instance shows, and that cut to the
  instance's own holder, at every level. A range outside the source is
  `source-range-exceeded`, named by the path, in the Producer before a page
  opens, in the Player on load and on every update, and in the bus where it
  has the media facts (104.6).
- **The Producer (amends D50.5).** `prepareVideos` probes every asset a
  placed video names, as picture or alpha, and starts one decoder per placed
  video, keyed by its path, which starts, seeks back, starts late, and skips
  ahead by the rules of D82.5, D88.3, and D97 in its own source time. A
  placed video with alpha has its second decoder and its pair check (D99.3,
  D99.5) per placement; the pair is checked once per distinct pair of
  assets. The manifest names a placed video by its path where it names a
  node today; E3 states, with its tests, whether `MANIFEST_VERSION` changes.
  A document without a video in a definition writes the frames, sound, and
  manifests of `v0.21.0`.
- **Sound (amends D85).** The sound of a placed video is heard once per
  placement, cut to what the instance shows by the rule of 76.5 for a
  definition's clip, with its fades and curve in definition time; its entry
  of the audio plan carries the path.
- **The Player (E4, amends D51.4 and D87.1).** From E3 to E4 the Player
  refuses a document with a video in a definition, by the precedent of D99.6
  and D50.6, so a preview never shows a placed video wrong. E4 keys the
  sought frames kept for a repeated seek and the streams by path, keeps the
  planes of the cache keyed by content hash (D82.4), so a source shown by
  two placements is decoded once for sought frames, and sends frames named
  by path. The messages keep their shape; protocol version 3 stays (D87.3).
- **Bound.** At most `MAX_PLACED_VIDEOS` placed videos in a document, counted
  over every instance of every scene after instantiation; more is
  `placements-exceeded`, a new code of `@kadrion/schema`, with the count and
  the maximum. Only a video that a definition places counts; a video node
  of a scene itself does not, so a film with many clips of its own is never
  refused by this bound, which guards against the multiplication alone. The
  value comes from E1's measurement (question 2): E1 proposes 16 (the
  Implementation notes of PR-132); a nesting of 8 levels (D76.4) could
  otherwise multiply decoders without a bound.

### 104.4 Custom HTML in a definition (schema `0.40`, E5)

- **Schema.** `definitionNodeSchema` gains `custom-html`. Every rule of D23,
  D78, D94, and D95 holds inside a definition.
- **One placement, one frame.** Each placed element is one `iframe` of its
  own, with the shell, policy, capability lock, and WebRTC block of an
  element in a scene (D05, D23.1, D36, D95). Nothing is shared between two
  placements, and a placement learns nothing of the instance that holds it
  but its own path.
- **Its name is its path (amends D23.2 and D23.3).** The instance ID of the
  frame, `kadrion.instanceId`, and the `instanceId` of `kadrion:time`,
  `kadrion:layout`, and their answers are the placed element's path. A path
  adds `/` to the characters of D23.2 and still needs no escaping. In a
  scene the path is the node ID, so every existing element keeps its bytes.
- **Its time.** The parent posts the time of the element's holder, the
  definition time of its instance (D76.7), and the shell subtracts the
  node's `startUs` as it does in a scene, so `kadrion.timeUs` is the
  element's own time wherever it is placed.
- **Its seed (amends D78.1).** The managed clock's random source is seeded by
  a hash of the node's document ID, the last segment of its path, not of the
  instance ID: every placement with the same values draws the same numbers,
  and `ConvertToDefinition` of an element keeps its pixels (D76.8). In a
  scene the two strings are equal.
- **Its bytes.** The limits of D94.3 hold for each placed element after
  instantiation: its fonts and assets, the asset of every asset parameter
  included, at most 1 MiB, one asset at most 512 KiB; the mount refuses more
  with `custom-html-too-large`, named by the path. At most
  `MAX_PLACED_CUSTOM_HTML` placed elements in a document, counted as videos
  are (104.3), with `placements-exceeded`; the value and a bound of the bytes
  of all frames of a page come from E1 (question 2), which proposes 32 placed
  elements and 32 MiB (the Implementation notes of PR-132).
- **The checks.** `kadrion check-custom-html` (D93) and the render check of
  D78.6 read the Custom HTML of definitions, once per placement, so that a
  value that makes one placement too large is reported with its path.

### 104.5 What a Custom HTML element receives per placement (schema `0.40`, E5)

- **An asset parameter (amends D78.3 and D94.3).** A parameter may be
  `{ key, type: 'asset', value }`, `value` the ID of an `image`, `svg`, or
  `data` asset of the document. The asset joins the element's assets as if
  `assetIds` listed it (once, whichever lists it), so it is in
  `kadrion.assets` or `kadrion.data` by its ID and the policy grows as D94.3
  says; `kadrion.parameters.<key>` is the ID, so a script reads
  `kadrion.data[kadrion.parameters.series]` without knowing which asset a
  placement chose. An asset parameter is no CSS property. A `script` or
  `font` asset is not a parameter: an element's code and fonts are its
  definition's, the same in every placement.
- **Bindings.** The binding `parameter` (D78.3) writes an `asset` input of
  the type `image`, `svg`, or `data` into an asset parameter; a `time` input
  into a `number` parameter as `d − startUs` of the element, a number in the
  element's own time that may be negative; and a list input with `time`
  fields into a list parameter, each `time` field as a number in the
  element's time (D94.4). Any other pairing is `binding-type-mismatch`.
- **Nothing else.** No video, audio, or live stream enters a frame; no URL,
  host API, credential, or message channel of the host is given (D05). A
  placement's values reach it only through its shell, before any byte of
  the author's (D78.1).

### 104.6 Commands and tools (E6)

- **No new command.** The values go through `SetInstanceInput` and
  `ClearInstanceInput` (D77.5), which take the types `asset` and `time`; the
  template of an element is edited by `ReplaceDefinition`, the one way to
  edit it (D77.5). `AddNode` takes a video or a Custom HTML node under a
  definition or its group, and the node, clip, and Custom HTML commands
  (`SetVideoSource`, `SetClipSpeed`, `SetClipReverse`, `SetVideoAlpha`,
  `SetCustomHtml`, and the rest) work inside a definition by its document
  IDs (D76.8); `ConvertToDefinition` and `ExpandInstance` take runs and
  definitions with them.
- **Checks of the bus.** `SetInstanceInput` with an asset checks that the
  asset exists and has the input's asset type (`instance-input-invalid`);
  with a video for a slot it needs the media facts of the asset
  (`media-facts-missing`) and refuses a sampled range outside it
  (`source-range-exceeded`), and for an alpha slot a duration other than the
  picture's (`video-alpha-invalid`), the necessary part of D99.8. A command
  that would push the count of placements over its bound is refused with
  `placements-exceeded`. A command that changes a bound slot, a bound
  parameter, or a cued node's `startUs` inside the definition is refused
  with `binding-in-use` (D77.5), so `SetVideoAsset` on a bound video names
  the binding. New codes of the bus: `placements-exceeded` only.
- **`describe_document`** lists, for each instance, its values as stored
  and, for each `time` value, the definition time it converts to, so a model
  sees where a cue lands without computing it.
- **Tools (amends D46).** No tool is added. The input schemas and
  descriptions of `set_instance_input`, `add_node`, `add_definition`,
  `replace_definition`, `set_custom_html`, and `describe_document` state the
  new types, the binding kinds, the time of the holder, and the bound; E6
  records the growth of the catalogue in characters, as D99.8 did. A person
  and a model reach the same commands (D09).

### 104.7 Word cues and the loudness of a sound

- **A word cue is Kadrion's (104.2).** Only the engine applies the
  instance's offset at every frame, so only a time of the holder stays right
  when the instance moves, splits, or is trimmed. A host that wrote
  definition times would have to rewrite every value after every timeline
  command, and an undone move would leave them wrong. The smallest surface
  is one scalar type, `time`, one conversion, and one binding, `cue`; the
  word itself stays the host's choice: it reads the word's `startUs` from
  its captions or its transcription and gives it as the value.
- **The loudness is the host's to compute.** Kadrion does not analyse
  sound: the Player mixes with Web Audio and the Producer with FFmpeg
  (D52.5, D53), and an envelope measured twice would need its own parity;
  what is loud, how it is smoothed, and at which rate it is sampled are the
  host's, as making a matte is (D99.10). The host computes the envelope of
  the asset it placed and gives it in one of two forms, both already
  carried by this ADR:
  - **A list input** with the fields `timeUs` (`time`) and `level`
    (`number`), at most 10 000 items (D58.1), bound into a list parameter of
    a Custom HTML element; Kadrion converts each `timeUs` into the element's
    time, so the samples stay on the sound when the instance moves. At 30
    samples a second this covers 5 min 33 s.
  - **A `data` asset** of the host's JSON, bound through an asset parameter,
    for a longer or denser envelope (at most 512 KiB, D94.3), with a `time`
    input of value 0 bound to a number parameter: it is the element's time
    at the holder's 0, so the element maps its time to the holder's by one
    subtraction.
- **Not a native binding yet.** A binding that writes a list into the
  keyframes of a native animation would let a shape pulse without Custom
  HTML, but needs a rule for samples outside the part an instance shows and
  measured costs of thousands of keyframes per placement. It is not
  included (question 5).

### 104.8 Determinism

- The instantiation stays one pure function in the main entry of
  `@kadrion/schema` (D77.3), the conversion of 104.2 included: no clock, no
  cache, no state, and the same values give the same bytes.
- The state of a frame is a function of `(composition, timeUs)` (D19): a
  placed video's source time and a placed element's time come from integer
  offsets of the document, never from the order of rendering, the frames
  before, or the playback.
- The assets are the document's list, verified before any frame (D14); an
  input names one of them and adds none.
- An element's randomness is seeded by the document (104.4); its time is
  posted, never read from a clock (D23.4, D78.1).
- The keys of segments (D92.1) cover a value without change: a frame's
  record holds the definitions and every asset whose ID appears in the
  instances, so another value changes the keys of the segments that show
  it, and no others. E2 adds the test.

### 104.9 What stays forbidden

- A value by content hash, a URL, or an asset an instance declares: values
  are IDs of the document's assets (104.1).
- The bindings `asset` and `item-asset` and the inputs `image`, `video`, and
  `audio` in an element (`element-asset-input`); an `asset` or `time` input
  in a document's template; a list field of the type `asset`.
- A script or a font chosen per placement (104.5).
- Video, audio, or a stream inside Custom HTML; any host capability in a
  frame (D05, D36, D95).
- A binding of a document's input into an instance's values (D77.8), a
  binding into the values of an instance nested in a definition, and `time`
  fields in the binding `words`.
- An instance that loops or plays at another speed (D76.10).
- A video as a mask or a matte (D75, D99.10).
- An envelope computed by Kadrion, and a native binding of a list into
  keyframes (104.7).

### 104.10 The series and its condition

- **E1 measures first** and changes no package, like PR-114 (D99.11): in the
  pinned container, a reference definition with a video and a Custom HTML
  element placed 1, 4, 16, and 32 times. It records the wall time per frame
  and the memory of the Producer's decoders and of the render page with the
  frames of the placements; the Player's sought and playing frames of 4
  placements against the Producer's; and the bytes of a page whose frames
  each hold 1 MiB. It proposes `MAX_PLACED_VIDEOS`, `MAX_PLACED_CUSTOM_HTML`,
  and the bound of a page's frame bytes, and writes the numbers into this
  ADR. **If a placed video at its own size is not pixel for pixel the
  frame of the same node placed directly, in the Producer or in the
  Player's sought frames, the series stops before E3 and the decision
  returns to the owner.** Measured by PR-132: not met; 0 differing pixels
  in all 60 rows of both hosts (the Implementation notes of PR-132).
- **E2** schema `0.38`: 104.1 and 104.2. **E3** schema `0.39`: 104.3 in the
  schema and the Producer, the Player refusing. **E4**: 104.3 in the
  Player. **E5** schema `0.40`: 104.4 and 104.5. **E6**: 104.6. **E7**: the
  host guide, a showcase, the README, and every package at `0.22.0`.
- Their rows and acceptance criteria are in the
  [roadmap of phase six](../roadmap/phase-6.md), as PR-131 to PR-138. The
  owner approves each pull request on its own, before it starts and again
  before its commit and push.

## Alternatives considered

- **Asset values by content hash, the element's own asset list.** An
  instance would declare bytes the document does not list; a host's
  resolver, the Player's load, the Producer's probe, and `RemoveAsset` would
  each need a second list, and two instances could name one hash under two
  types. The document already holds one list of verified assets (D14); a
  value that chooses from it keeps every reader of assets as it is.
- **The binding `asset` of D58 inside an element.** It rewrites the
  `contentHash` of an asset of the document, so two instances with two values
  would need two copies of the asset made by instantiation: the set of
  assets would depend on the values, the reason of D77.1.
- **Expand each placement into the scene (the host instantiates).** It loses
  the element, its updates by `ReplaceDefinition`, and the one edit that
  changes every placement; the host would maintain copies.
- **One decoder per asset in the Producer, shared by placements.** A decoder
  reads one timeline forwards (D50.5, D88); two placements of one asset at
  two source times would need a shared window and a merge of two seek plans.
  A decoder per placement keeps the existing rules and is bounded by
  `MAX_PLACED_VIDEOS`; sharing can come later with a measurement.
- **One frame for all placements of an element.** The placements could see
  each other's values and time, and a placement's failure or refusal (D95.3)
  would take the others with it; isolation per node is D05's.
- **A seed by path.** Every placement would draw other numbers, and
  `ConvertToDefinition` would change an element's pixels.
- **A `time` value in definition time, or as a number.** It goes stale with
  every move of the instance (104.7); a number input cannot say which clock
  it is in.
- **A `time` value in composition time.** The instantiation would need the
  scene's place in the film and every instance above, so it would no longer
  read the instance alone; the holder's time is the time every other time of
  the document is written in (D49.3).
- **An envelope computed by Kadrion from an audio asset.** Two decoders of
  sound, two envelopes, and a parity of their own (104.7).
- **A native `keyframes` binding now.** See 104.7 and question 5.

## Consequences

- `@kadrion/schema`: schema `0.38`, `0.39`, and `0.40`, each with its step and
  frozen reader (D35); each step sets `schemaVersion` alone, since every
  addition is a new member of a union or a new node allowed where none was,
  so every document of `0.37` is a document of `0.40` that renders byte for
  byte. The input types `asset` and `time`, the field type `time`, the
  bindings `asset-id` and `cue`, the parameter type `asset`, the conversion of
  104.2 in `template-fill.ts`, `placedVideos` through instances, the audio plan
  of placed videos, `MAX_PLACED_VIDEOS`, `MAX_PLACED_CUSTOM_HTML`, and the code
  `placements-exceeded`.
- `@kadrion/runtime`: no new rule; it evaluates video and Custom HTML nodes
  of definitions through `instanceDefinition`, as it evaluates the others.
- `@kadrion/renderer-dom`: the mount of video and Custom HTML in an
  instance's canvas, the frame named by its path, the seed by document ID,
  the asset parameter, the limits per placement, `synchronizeCustomHtml` and
  `applyVideoFrames` over paths. The runtime build changes in E2, E3, and E5.
- `@kadrion/player` (E3 refusing, E4 showing): `placedVideos` from the
  schema, the sought frames and streams by path, the source ranges per
  placement, the pair check per placement.
- `@kadrion/producer` (E3): the decoders per placed video, the manifests by
  path, the sound of placed videos; the job limits of D48 unchanged.
- `@kadrion/editor-sdk` and `@kadrion/editor-session` (E6): the values,
  checks, and descriptions of 104.6; the session's walk of videos for media
  facts through instances. `@kadrion/ai-sdk`: descriptions and schemas, no
  new tool.
- `@kadrion/cli`: `check-custom-html` over definitions (E5); no new job.
- `@kadrion/test-fixtures`: three compositions, each with golden frames and
  a pinned file (104.11), the corpora of `0.38`, `0.39`, and `0.40`, and the
  negative cases of every new rule.
- The change of the API is additive (types, codes, constants) and breaking
  (three schema versions in `SCHEMA_VERSION`; the unions of inputs, values,
  fields, bindings, parameters, and definition nodes gain members), so the
  release is `v0.22.0`.
- Cost: a placed video costs what a video node in a scene costs, a decoder in
  the Producer and a stream while the Player plays; a placed element costs
  an `iframe` and its bytes. Both grow with the placements, up to their
  bounds.
- No package edge changes (D12).

## Verification

- **Schema** (`packages/schema/test/elements.test.ts`, a new
  `elements-media.test.ts`, the migration and invalid corpora): each step
  with its migration pair; an asset value of each type and each refusal; the
  binding `asset-id` on every slot and its refusals; `element-asset-input`
  still for the old types; the conversion of a time at both ends of an
  instance, nested, and negative; a cue that moves a group, its children,
  and their keyframes, and one that is refused; `placedVideos` two instances
  deep with the offsets; the count of placements and `placements-exceeded`;
  the same instantiation whatever was instantiated before.
- **Runtime and renderer**: every placed video and element of the fixtures
  has the state and tree of its definition instantiated and placed directly
  (the property of D77's tests); the frame's instance ID and seed; the asset
  parameter in the shell; the limits per placement.
- **Commands** (`packages/editor-sdk/test/elements-media.test.ts`): each value
  set and cleared and undone to the same bytes, the checks of 104.6, and a
  move of an instance refused by a cue and accepted in one transaction with
  the new value.
- **AI**: the catalogue snapshot changes in the six tools of 104.6 alone,
  with no tool added.
- **Segment keys**: another asset value changes the keys of the segments
  that show the instance, and no others.

### 104.11 Golden frames and the pinned container

- **E2**: a composition of an element with a photo, an audio clip, and a
  cued title, placed three times with other photos, sounds, and cues; its 4
  golden frames; a pinned file, so `REQUIRED_PINNED_FILES` and the Q14
  artifact list grow.
- **E3**: a comparison element (640×360: two videos left and right, a
  divider shape, a label), placed twice with other video pairs, once with an
  alpha pair (D99), once trimmed and at speed 2 (D82), and once in a range
  job that starts inside it; its golden frames; in the pinned container, an
  instance that fills its canvas renders the pixels of its nodes placed
  directly, video frames included, at five times, and its MP4 and frame
  hashes equal those of the same document with the nodes placed directly.
- **E4**: the parity of D33 on the composition of E3 at its golden times,
  with the thresholds of D34.1 and D51.6 for sought frames (zero differing
  pixels) and the rule of D87.6 for playing frames.
- **E5**: a composition of a Custom HTML element that draws a chart from a
  data asset and pulses from a list with `time` fields, placed twice with
  other data; its golden frames; the frames of both placements in the
  pinned container, their `kadrion.instanceId`, and the same pixels as the
  element placed directly; `layout-facts` (D103) of the composition run
  twice gives the same file, with the text runs of both placements.
- **Every existing golden PNG file keeps its bytes**, and golden manifests
  change in the three fields of D42 alone. Q14 reopens in E2, E3, and E5,
  which change the schema and the runtime build; parity is measured again in
  each of them and in E4, which changes the Player's dist tree and is
  expected not to change the runtime build, and says so with the hash, as
  PR-116 did. E1 changes no package; its pinned run is its evidence.

## Implementation notes (PR-132)

PR-132 is the measurement of D104.10. It changes no schema, runtime build,
renderer, or Player dist tree, and no package. It adds one required pinned
file, `tests/pinned/placements-probe.pinned.test.ts`, which writes its
records to `.kadrion-out/placements-probe/`: `own-size.json`, `playing.json`,
`cost-producer.json`, and `frame-bytes.json`. The readings below are those of
the pinned container (the image of D26.2, Chromium 153.0.8010.12, the pinned
FFmpeg, four processors, 15 GiB) with the file run alone, once, on
2026-12-16; every count of pixels is a gate or a deterministic record, the
times and memory are of that one run.

- **The stand-in.** A definition cannot hold a video or a Custom HTML node
  before E3 and E5, so a placement is stood in for by what each host will
  make of it, and the numbers are of that stand-in:
  - _Time._ A placed video at scene time `t` shows its node at definition
    time `t + offset` (104.3). The same node placed directly in the scene
    with the instance's times folded in, as `ExpandInstance` writes it
    (D76.8), is compared at `t` with one video node placed directly at
    `t + offset`.
  - _Place._ Both hosts show a video as an image of the source frame they
    decode (D50.4, D51.4). An instance at its own size of a definition whose
    image node holds exactly those pixels, where E3 mounts a placed video, is
    compared with the video nodes placed directly.
  - _Cost._ One decoder per placed video (104.3, D50.5) is one decoder per
    video node, and one frame per placed element (104.4) is one frame per
    Custom HTML node, so N placements are measured as N nodes placed
    directly. What E3 and E5 add on top (the walk of instances, a path per
    frame) is not in these numbers.
- **The stop condition of D104.10.** A comparison of 640 × 360 at 30 fps
  with four placements of the video fixture at its own size (320 × 180),
  whose offsets are 0, +500 ms, −300 ms, and +700 ms, at frames 13, 30, 49,
  and 59:

  | Rows                                                                    | Producer | Player, sought |
  | ----------------------------------------------------------------------- | -------- | -------------- |
  | Each placement folded, against the node placed directly at `t + offset` | 16 × 0   | 16 × 0         |
  | Four instances against the four video nodes placed directly             | 4 × 0    | 4 × 0          |
  | The Player against the Producer, the nodes placed directly              | —        | 20 × 0         |

  Every row is 0 differing pixels and 0 levels, so the condition is not
  met and the series goes on to E2. The rows stay a gate at zero in the
  pinned file.

- **Playing frames of 4 placements** (D87.6), at frames 14, 31, and 50: all
  four nodes are canvases of a stream, and each playing frame equals the
  Producer's frame and the Player's sought frame, 0 differing pixels.
- **The Producer's cost** of a film of 1080 × 1920 at 30 fps: the wall time
  of a frame between the 5th and the 35th, the time of the first 5 frames
  (the page and the decoders starting), and the peaks of a pass of its own,
  sampled every 50 ms (Chromium's proportional set size, idle at 241 MiB;
  the decoders' proportional and resident sets, and the largest decoder):

  | Placements                   |   N | ms / frame | First 5 frames | Chromium | Decoders, PSS | Decoders, RSS | One decoder |
  | ---------------------------- | --: | ---------: | -------------: | -------: | ------------: | ------------: | ----------: |
  | Videos, fixture 320 × 180    |   1 |        164 |          2.2 s |  394 MiB |        40 MiB |        42 MiB |      42 MiB |
  |                              |   4 |        187 |          2.6 s |  397 MiB |        84 MiB |       169 MiB |      43 MiB |
  |                              |  16 |        240 |          3.9 s |  427 MiB |       237 MiB |       687 MiB |      44 MiB |
  |                              |  32 |        334 |          4.7 s |  454 MiB |       440 MiB |       1.3 GiB |      44 MiB |
  | Videos, a clip of 1280 × 720 |   1 |        190 |          2.6 s |  491 MiB |        93 MiB |        95 MiB |      95 MiB |
  |                              |   4 |        271 |          3.7 s |  548 MiB |       304 MiB |       390 MiB |     100 MiB |
  |                              |  16 |        508 |          7.7 s |  929 MiB |       1.2 GiB |       1.6 GiB |     111 MiB |
  |                              |  32 |       1007 |         13.7 s |  1.1 GiB |       2.2 GiB |       3.1 GiB |     113 MiB |
  | Custom HTML elements         |   1 |        146 |          1.2 s |  404 MiB |             — |             — |           — |
  |                              |   4 |        159 |          1.1 s |  412 MiB |             — |             — |           — |
  |                              |  16 |        190 |          1.4 s |  442 MiB |             — |             — |           — |
  |                              |  32 |        212 |          1.7 s |  479 MiB |             — |             — |           — |
  | Both, the clip of 1280 × 720 |   1 |        182 |          2.9 s |  512 MiB |        97 MiB |        99 MiB |      99 MiB |
  |                              |   4 |        268 |          3.8 s |  610 MiB |       301 MiB |       392 MiB |      98 MiB |
  |                              |  16 |        561 |          8.5 s |  937 MiB |       1.1 GiB |       1.5 GiB |     107 MiB |
  |                              |  32 |        986 |         15.4 s |  1.2 GiB |       2.2 GiB |       3.1 GiB |     111 MiB |

  A frame of the film costs about 146 ms with nothing placed (its capture at
  1080 × 1920). Placed clips of 1280 × 720 cost about 20 ms a frame each
  (the decode and the PNG of each frame, D50.4) and 70 MiB of decoder each;
  placed elements about 2 ms and 2.4 MiB each.

- **A page whose frames each hold 1 MiB**: elements with two `data` assets
  of 512 KiB each, the limits of D94.3, rendered at time 0 by the Producer
  (the least of three runs; the peak of Chromium over its idle) and loaded
  and sought by the Player (its frames' `srcdoc`; Chromium after over
  before). Every frame read the 1 048 572 characters of its data.

  | Frames | Assets | Producer, first frame | Chromium | Player, load and seek | `srcdoc`, characters | Chromium |
  | -----: | -----: | --------------------: | -------: | --------------------: | -------------------: | -------: |
  |      1 |  1 MiB |                 0.6 s |  102 MiB |                 1.0 s |            1 411 179 |  241 MiB |
  |      4 |  4 MiB |                 0.8 s |  199 MiB |                 1.3 s |            5 644 716 |  192 MiB |
  |     16 | 16 MiB |                 1.4 s |  304 MiB |                 1.8 s |           22 578 876 |  279 MiB |
  |     32 | 32 MiB |                 2.3 s |  483 MiB |                 2.8 s |           45 157 772 |  405 MiB |

  A frame of 1 MiB is 1.41 million characters of `srcdoc` (the bytes as
  base64, and the shell), and each MiB of a page adds about 12 MiB of
  Chromium and 55 ms to its first frame in the Producer.

- **The bounds proposed** (question 2). `MAX_PLACED_VIDEOS` = **16**: at 16
  placed clips of 1280 × 720 a frame takes 2.7 times a frame with one, and
  the decoders 1.2 GiB beside Chromium's 0.9 GiB; 32 doubles the time and
  the memory again, to about 3.3 GiB for one render on a machine of four
  processors, with no picture a host asked for that needs it.
  `MAX_PLACED_CUSTOM_HTML` = **32**: 32 elements add 66 ms a frame and
  75 MiB, well inside the cost of the videos. The bytes of a page: **32 MiB**
  for the assets of every Custom HTML frame of a page, those of the scenes
  and the placed ones together, counted as D94.3 counts an element's (the
  decoded bytes, fonts excluded): 32 frames of 1 MiB render their first
  frame in 2.3 s and take under 0.5 GiB more in either host; past that the
  growth is linear and nothing measured here holds it. E3 and E5 write
  these values with their tests; a host that needs more raises them by a
  later decision with its own measurement.

## Implementation notes (PR-133)

PR-133 is E2: 104.1 and 104.2 in schema `0.38`, with the step from `0.37`
(the version alone: no document of `0.37` holds an input of the type `asset`
or `time`, or a binding `asset-id` or `cue`) and the frozen `v0-37` schema.
What it decided where the text above leaves room:

- **Where a time is converted.** `valuesOf` in `template-fill.ts` converts
  every `time` value and every `time` field of a list of an instance by
  `holderToDefinitionUs` (`d = sourceStartUs + (value − startUs)`, exact in
  `BigInt`) before instantiation, so the instantiation and its verdict see
  definition times alone, and two instances whose times land alike share one
  verdict. `instanceDefinition` and `shownDefinition` read the instance's
  `startUs` and `sourceStartUs` for it.
- **No silent clamp.** A cue that moves its node, a descendant, or a
  keyframe below 0 is `instance-input-invalid` at `…/inputs`, one error for
  each field of the instantiated definition the schema refuses; the bus
  turns it into `instance-inputs-mismatch` for a command other than the
  instance's own, as D77.5 does. A cue that moves the node past the
  definition's end is not refused: a node of a definition may outlast it
  today, and is not shown after it.
- **What judges an asset reference.** The verdict of an instantiation leaves
  out `unresolved-asset-reference` and `asset-type-mismatch`, which are
  judged where the reference is written: at the default
  (`…/template/inputs/<n>/default`), at the value (`…/inputs/<n>/value`), or
  at the node. So `RemoveAsset` of an asset that a value names is
  `asset-in-use` with the instance, and of a default with the definition and
  its bound node, never `instance-inputs-mismatch`. The binding `asset-id`
  writes only into a slot its target has, and only an ID.
- **The bus.** `SetInstanceInput` and `ClearInstanceInput` take both types
  through the validator (D30.6). Another sound for a placed audio clip reads
  other source time, so it needs the media facts of its asset as any clip
  does (`media-facts-missing`, D49.6); the checks of 104.6 come with E6.
- **The keys of segments.** The record of a frame holds every node of its
  scene whole, the values of an instance included, so another value changes
  the keys of every segment of the scene that shows the instance, another
  sound too, and of no other scene. A sound that changes keys renders
  nothing again that a host could not reuse otherwise: it is the price of a
  record that does not interpret values.
- **Not yet in force.** The slot `asset` of a video node and the slot
  `alpha` are validated as 104.1 states, but no definition can hold a video
  before E3. The tool descriptions and input schemas of 104.6 are E6's; the
  catalogue snapshot does not change.

Measured in the pinned container (the image of D26.2, Chromium
153.0.8010.12) on 2026-12-16, with the affected pinned files alone
(`element-media`, `nested`, `parity`, `player-video`, `alpha`), not the
whole suite: every existing golden PNG file keeps its bytes (128 of 128);
the 26 golden manifests change in the three fields of D42 alone; each of the
three cards is 0 differing pixels from its definition instantiated and
placed directly, at 6 times each; the 4 golden frames of `element-media`
are new; parity is 0 differing pixels in the reference, video, and alpha
records. The runtime build is
`sha256:e10e08eb75f0943ea628edf05d375afa2ac26f20567fb543fc0949d07a2dd020`
(622 942 bytes); the Player's dist tree
`sha256:f101027068e23f03204f76d8f0887e57e75e89cfbfdbd7f97c594d45217e031d`.

## Implementation notes (PR-134)

PR-134 is E3: 104.3 in schema `0.39`, with the step from `0.38` (the version
alone: no document of `0.38` holds a video node in a definition) and the
frozen `v0-38` schema. What it decided where the text above leaves room:

- **One walk.** `placedVideos` in `scenes.ts` walks the scenes, their
  groups, and their instances at any depth, and instantiates (D77) only the
  instances of a definition that holds a video, itself, in a group, or
  through its own instances; so a document without a video in a definition
  gives what it gave before. Each entry is the node of the instantiated
  definition (its ID the path), the instances around it outermost first,
  `offsetUs`, and `shown`: the part of the definition's time the scene
  shows, cut at every level. `videosInDefinitions` keeps those an instance
  places. The Producer (`videoNodes`, `prepareVideos`, the frame loop), the
  audio plan, the bound, and the Player's refusal read it.
- **Which placement shows a frame.** A placed video shows a frame while its
  scene, every instance around it, and its own lifetime contain the time
  (`videoSceneTimeUs`), at the time of its holder `t + offsetUs`. The runtime
  evaluates the nodes of an inactive instance at the nearest instant of its
  lifetime (D76), so a video node there can be active in the state though
  nothing of the instance is shown. `applyVideoFrames` of
  `@kadrion/renderer-dom` therefore asks a frame of an active video node
  outside an inactive instance alone (50.4), and the Producer decodes none
  for the others; the lifetime of a group is still not consulted (D42.3). A
  test of `renderer-dom` checks that the two sets are one at every golden
  time and around every edge of the comparison.
- **The sampled range.** `placedVideoSourceRange` cuts the node's lifetime
  to `shown` and maps it by the time map (`clipSourceRangeWithin` in
  `time-map.ts`, exact in `BigInt`); for a video of a scene it is
  `sampledSourceRange` as before. The error names the path.
- **The sound.** A video of a scene and a placed video share one entry
  function; the placed entries follow those of the videos of the scenes, in
  the order of the scenes and instances. As for a clip of a definition
  (76.5), `lifetimeUs` is what is left of the node from where it is heard,
  and the fade-in is kept only when it is heard from its start.
- **The bound.** `placements-exceeded` is judged in `validateSemantics`
  after the definitions and the values of the instances hold, for `0.39`
  alone, at `/scenes`, with the count and the maximum. An instance that its
  scene never shows (one that starts at or after the scene's end) places
  nothing and counts nothing.
- **The manifest versions stay.** `MANIFEST_VERSION` 3 and
  `EXPORT_MANIFEST_VERSION` 7 do not change: the `video` manifest lists its
  sources by asset, and a sound of the mix is named by its `id`, which holds
  the path (`cmp-d/cmp-right-fast`). A test of the Producer states it.
- **The Player.** `video-unsupported` with one detail per placement,
  `<path>: in a definition`, before any asset is asked for, on a load and on
  an update.
- **Found on the way.** Since `0.21` the group of a definition could hold a
  video node, as a scene's group can; validation accepted such a document,
  the Producer never decoded the node, and the step from `0.35` to `0.36`
  gave it no `alpha`, so such a document of `0.35` is refused by the
  migration. From `0.39` such a video is placed as any other; the older
  steps are not changed (D35), and no corpus document holds one.
- **The comparison composition.** `comparison` (3 s, 640x360): one element
  of a left and a right video, the left one cut out by an alpha video and
  the right one at speed 2 with sound behind boolean inputs, placed four
  times with other assets, labels, and times, so 8 placed videos. The MP4
  presets never upscale (D07), so its MP4 checks place a card, and the whole
  composition for the range job, on a canvas of 1280x720 over the
  definition's own background.

Measured in the pinned container (the image of D26.2, Chromium
153.0.8010.12) on 2026-12-16, with the affected pinned files alone
(`comparison`, `element-media`, `nested`, `speed`, `parity`, `goldens`,
`alpha`, `player-video`, `video`, `audio`, `producer`), not the whole suite:
every existing golden PNG file keeps its bytes (132 of 132); the 27 golden
manifests change in the three fields of D42 alone; the 4 golden frames of
`comparison` are new. Each of the four cards is 0 differing pixels from its
definition instantiated and placed directly, at 5 times each; the MP4 of
each card, as an instance and placed directly, is the same file by its
SHA-256; a range job from 1.5 s writes the frames of a full render (45 of
90); parity is 0 differing pixels in the reference, video, and alpha
records. The runtime build is
`sha256:3f85c4a8f9dbea5acc706b438634996328bd120cb86694beedde40f2d7c6b4fc`
(626 882 bytes); the Player's dist tree
`sha256:0e798fc3f8957497128dc166fe0872bc7ce47c60b8c4d55ad6f0eaec83e31a8e`.
The measurement of PR-132 (`placements-probe`) was run again: its rows of
the fixture (1, 4, 16, 32 placements) and of the host clip at 1 and 4 are
within 8 % of PR-132's in the time of a frame, none of them slower, and
Chromium crashed at 16 placements of the clip
with the container's disk all but full, so that row and the rest of the run
are not measured again here.

## Implementation notes (PR-135)

PR-135 is E4: 104.3 in the Player. It changes no schema and no runtime
build; the Player's dist tree changes. What it decided where the text above
leaves room:

- **The refusal of PR-134 is gone.** A document with a video in a
  definition loads and updates as any other; `video-unsupported` is again
  only a video the window cannot read or decode.
- **Everything reads `placedVideos`.** The videos the Player resolves and
  reads (`videoNodes`), the check of sampled ranges (`checkSourceRanges`,
  through `placedVideoSourceRange`, so `source-range-exceeded` names the
  path), the pair check of D99.3 (once per distinct pair of assets, as in
  the Producer), the frames a run keeps (`sampledFrames`, each placement's
  lifetime cut to `shown`), the sought frames, and the streams. An asset is
  still asked for, verified, and read once, however many placements show it.
- **What is keyed by what.** The PNG frames kept for a repeated seek (four
  per key, D51.4) are kept by the node's ID, which for a placed video is its
  path, no longer by the content hash of the picture or of the pair: two
  placements of one source at other times keep their own frames, and a node
  shows one picture and one alpha for the life of a frame source, which a
  load or an update makes anew. The planes of the cache of runs stay keyed
  by content hash (D82.4), so a source that two placements show is decoded
  once for sought frames. The streams of D87.1 are keyed by the node's ID,
  so by path, as PR-134 had already written them; the messages keep their
  shape and protocol version 3 stays (D87.3).
- **Tests.** The unit tests of the Player load the comparison composition
  over stand-in sources and check the frames of all 8 placements by path at
  the time of their holders, a source decoded once for two placements, the
  frames kept per path, `source-range-exceeded` named by the path on a load
  and an update, and a stream per placement while a film plays.
  `tests/pinned/comparison.pinned.test.ts` gains three tests and the record
  `comparison-parity/comparison-parity-measurement.json`, kept as
  `docs/spike/comparison-parity-measurement.json` and checked by
  `tests/repo/parity-record.test.ts`; the Q14 artifact list grows by it and
  by `comparison/player-sought.json` and `comparison/player-playing.json`.

Measured in the pinned container (the image of D26.2, Chromium
153.0.8010.12) on 2026-12-16, with the affected pinned files alone
(`comparison`, `player-video`, `parity`, `alpha`, `nested`), not the whole
suite, 55 of 55 tests: the Player's sought frames of the comparison
composition are the Producer's of the same run, 0 differing pixels and a
maximum channel difference of 0, at 18 times (the golden times and both
sides of the start and end of every card and of the video at speed 2),
forwards and backwards, every one of the 8 placements shown at some of them;
its parity record against the 4 golden frames is gated and 0 differing
pixels in every row, the PNG of each row the golden PNG; its playing frames
(D87.6) of each card at its own size, at 3 times each, every placed video a
canvas, are its sought frames and the Producer's frames, 0 differing pixels,
and those of the whole composition, which shows the videos at half their
size, measured at 4 times, are 0 as well. Parity is 0 differing pixels in
the reference, video, and alpha records, which change in the Player's dist
tree alone. The runtime build is unchanged,
`sha256:3f85c4a8f9dbea5acc706b438634996328bd120cb86694beedde40f2d7c6b4fc`
(626 882 bytes), so no golden frame was rendered again; the Player's dist
tree is
`sha256:8cb222f9592245d4214096d1776324811dd39badef27349bfe208e2b6e35909e`
(92 files).

## Implementation notes (PR-136)

PR-136 is E5: 104.4 and 104.5 in schema `0.40`, with the step from `0.39`
(the version alone: no document of `0.39` holds a Custom HTML node in a
definition or a parameter of the type `asset`) and the frozen `v0-39` schema.
What it decided where the text above leaves room:

- **One walk for both.** The walk of PR-134 is `placedOf(type)` in
  `scenes.ts`; `placedVideos` and the new `placedCustomHtml` read it, so a
  placed element has its path, the instances around it, `offsetUs`, and
  `shown` as a placed video has. Unlike `placedVideos`, `placedCustomHtml`
  lists the elements of the scenes too, with no instance and an offset of 0.
- **The bound.** `MAX_PLACED_CUSTOM_HTML` (32) is judged beside the bound of
  videos, for `0.40` alone, with the same code and path; an instance its
  scene never shows counts nothing, an element of a scene nothing either.
- **The seed.** The shell of a placed element hashes its document ID
  literally (`hash("card-chart",…)`); in a scene, where that ID is the
  instance ID, it keeps `hash(INSTANCE,…)`, so the shell of every element of
  a scene keeps its bytes and the reference's expected tree does not change.
- **The time of a value.** A `time` input is a time of the holder,
  converted into definition time as in 104.2, then less the element's
  `startUs` (exact in `BigInt`); the template's default is a definition time
  already. A definition stores the parameter its default gives, so a
  binding holds only if the stored number is `default − startUs`, and a list
  stores its `time` fields as `number` fields. The conversion is written
  after every binding of the instance, so it uses the element's final
  `startUs` whatever the order of the bindings.
- **Gated by version.** The new pairings of the binding `parameter` are
  judged for a definition of `0.40` alone; a document of `0.38` or `0.39`
  keeps its refusals, and its frozen schema has no asset parameter.
- **The bytes of a page.** `MAX_CUSTOM_HTML_PAGE_BYTES` (32 MiB) is checked
  by the trusted mount after every element's own check, over the frames of
  the scenes, their groups, and their instances at any depth, each counted
  as D94.3 counts it; the error is `custom-html-too-large` with the count of
  frames. The Producer's count of frames (D29.7) counts every mounted
  placement.
- **The checks.** `customHtmlPlacements` of `@kadrion/producer` finds the
  node of a scene or a group, else every placement of a node of a
  definition (by its document ID or by a path), else the node of a
  definition no instance shows. The render check renders each placement's
  document alone under its document ID with its own values and assets and
  prefixes a problem with `The placement "<path>": `; `timesUs` is the first
  placement's. `kadrion check-custom-html` reads the assets of every
  placement and counts the frames of each.
- **Commands and tools are E6's.** `ConvertToDefinition` of a run with
  Custom HTML now succeeds, because validation accepts its result; no
  command, tool, or description changes here.
- **The composition of placed Custom HTML.** `placed-html` (2 s, 640x360):
  one element, a chart drawn from a data asset with a pulse at the times of
  a list and a bar from a time, placed twice with other series, beats, and
  times, the second from 300000 with `sourceStartUs` 100000.

Measured in the pinned container (the image of D26.2, Chromium
153.0.8010.12) on 2026-12-16, with the affected pinned files alone
(`placed-html`, `custom-html`, `custom-html-ai`, `comparison`,
`element-media`, `nested`, `parity`, `layout-facts`, `alpha`,
`player-video`, `goldens`), not the whole suite, 116 of 116 tests: every
existing golden PNG file keeps its bytes (136 of 136); the 28 golden
manifests change in the three fields of D42 alone; the 4 golden frames of
`placed-html` are new. Each placement, as an instance and as its definition
instantiated and placed directly, is 0 differing pixels at 7 times each;
the frames of the page are named `chart-a/card-chart` and
`chart-b/card-chart` and hold the values of their instances; two runs of
`inspectLayout` give the same file and each drawn placement answers `ok`
with its runs; the Player's sought frames are the Producer's, 0 differing
pixels at 10 times forwards and backwards; parity is 0 differing pixels in
the reference, video, alpha, and comparison records. The runtime build is
`sha256:50fc6c0748eda15573e8c4764e2d2cec3a20f22f211a3c42c9a8309e3e3f23b4`
(632 398 bytes); the Player's dist tree
`sha256:a2387b03023898e80c52c1816e98431db7cc2b4e63d71326cef769cc962625e2`
(92 files).

## Implementation notes (PR-137)

PR-137 is E6: 104.6 in `@kadrion/editor-sdk`, `@kadrion/editor-session`, and
`@kadrion/ai-sdk`. It changes no schema, runtime build, renderer, or Player
dist tree. What it decided where the text above leaves room:

- **The asset of a value.** `SetInstanceInput` with a value of the type
  `asset` checks, before the document is validated, that the asset exists
  and has the input's `assetType`, with the codes every command that names an
  asset already gives, `unknown-asset` and `asset-type-mismatch`.
  `instance-input-invalid` is a code of validation, not of the bus, and 104.6
  adds `placements-exceeded` alone to the bus, so the refusal names the asset
  with a code of the bus that exists.
- **The media facts of a placed video.** `checkSourceRanges` and
  `checkVideoAlphas` read `placedVideos`, so a video that a definition places
  is checked by its path with the asset and the range of its placement: a
  value that gives it another video needs that video's facts
  (`media-facts-missing`), and is refused with `source-range-exceeded` or, for
  an alpha slot, `video-alpha-invalid`, named by the path; a move of an
  instance that makes a placement sample more is checked too. A video, or the
  sound of a video, that samples exactly what the node of the same document ID
  (the last segment of its path) sampled of the same source reads nothing new
  and needs no facts, so `ConvertToDefinition` and `ExpandInstance` of a run
  with a video need none; a copy under another ID still does, as before.
- **The bound.** `placements-exceeded` of validation becomes the bus's code of
  the same name for any command (an instance added or moved into its scene, a
  value that shows another node, a node added to a definition), with the
  messages of validation, which state each count and its maximum, as details.
- **`binding-in-use`.** A bound alpha, a bound image, a bound parameter, and a
  cued `startUs` were already refused by validation (`binding-value-mismatch`,
  read back to the binding since D77). `SetVideoAsset` on a bound video names
  its binding `asset-id` before it refuses a video with alpha, so a host is
  sent to `SetInstanceInput` or `ReplaceDefinition`, not to `SetVideoAlpha`,
  which the binding of the alpha would refuse in turn.
- **`describe_document`.** An instance that gives a `time` value has
  `definitionTimes` after its `inputs`, which stay as stored:
  `{ inputId, definitionUs }` for a `time` input and
  `{ inputId, item, key, definitionUs }` for a `time` field of a list, exact.
  An instance without a `time` value is described as before.
- **The session.** `createEditorSession` reads the facts of every video
  `placedVideos` returns, as a picture or an alpha, and the sound of each above
  volume 0, before the load, so an undo of a value finds them.
- **The tools.** The paragraph on definitions that seven tools share said that
  a definition holds no video or Custom HTML and that an element's inputs hold
  no assets, which `main` no longer holds true since PR-133 and PR-136; it
  loses both clauses, so four tools beside the six change by that alone
  (−69 characters each), and `convert_to_definition` names
  `placements-exceeded` in place of a node no definition could hold. No tool
  is added; the catalogue keeps 116 entries and grows by 3 040 characters over
  the snapshot of `0.40` after PR-136 (272 350 → 275 390): `describe_document`
  107, `add_node` 289, `add_definition` 887, `set_instance_input` 684,
  `replace_definition` 968, `set_custom_html` 369, `remove_definition`,
  `expand_instance`, and `clear_instance_input` −69 each, and
  `convert_to_definition` −57. `packages/ai-sdk/test/catalogue.test.ts`
  states each.
- **Tests.** `packages/editor-sdk/test/elements-media.test.ts` gains the
  checks above on the comparison, element-media, and placed-html
  compositions: the codes of an asset value; the facts, range, and alpha of a
  video value, each refusal named by its path; a value accepted and undone to
  the same bytes; a run with a video converted and expanded without facts;
  `placements-exceeded` at the 17th and 18th placed video and the 33rd placed
  element; `binding-in-use` on a bound video, alpha, cue, and parameter; and
  `definitionTimes`. `packages/editor-session/test/session.test.ts` checks
  that a session reads the facts of every video the comparison places.

The runtime build is unchanged,
`sha256:50fc6c0748eda15573e8c4764e2d2cec3a20f22f211a3c42c9a8309e3e3f23b4`
(632 398 bytes), and no package the Player bundles changed, so Q14 does not
reopen, no golden frame or parity record changes, and the pinned container
was not run.

## Implementation notes (PR-138)

PR-138 is E7. It changes no schema, runtime build, renderer, or Player dist
tree; every package is `0.22.0`, which no hash reads.

- **The host guide.** A task of its own, section 11, "Put the host's media in
  an element", after the templates of section 10, since an element's inputs
  are a template's: the two input types and the field type, the three
  bindings, the time of the holder and its conversion, a cue on a spoken
  word, the move that a cue does not survive and the transaction that sets
  the new value with it, video and Custom HTML in a definition named by their
  paths, an envelope of loudness as a list or a `data` asset, the refusals of
  validation, the bus, the Player, and the Producer, and the bounds with the
  costs of PR-132. Section 2 has the step from `v0.21.0` and section 6 the
  values of `set_instance_input`; the sections after 10 move by one, and
  the references to them follow, two of which still named the jobs of
  section 16 that PR-130 had made 17. The host flow does not run the task:
  it changes no call of the flow, whose document has no element, and the
  guide's test counts 18 tasks.
- **The showcase.** `placed-media` (D32.16): the element `media-card`, a
  video bound by `asset-id`, a title cued by a `time` input, and a Custom
  HTML bar bound to an envelope (a list with a `time` field), placed twice,
  the right placement 0.5 s later with the matte of the alpha fixture as its
  video, each cue at the start of a word of the scene's captions. Its tool
  call moves the right cue to another word. `tests/repo/showcases.test.ts`
  checks the placements, their source ranges by path, the bindings, and that
  every cue is the start of a spoken word; the pinned showcases test plays it
  with no change of a pinned file.

The runtime build is unchanged,
`sha256:50fc6c0748eda15573e8c4764e2d2cec3a20f22f211a3c42c9a8309e3e3f23b4`
(632 398 bytes), so Q14 does not reopen and the pinned container was not run.

## Questions for the owner, with recommendations

1. **Values by asset ID.** Recommendation: yes, as 104.1. An instance never
   carries a content hash; a host that brings new media adds the asset to
   the document first (`AddAsset`) and then sets the value, in one
   transaction.
2. **The bounds of placements.** Recommendation: fix them by E1's
   measurement before E3; as a starting point for the measurement, 16
   placed videos and 32 placed Custom HTML elements per document, and 32 MiB
   for the bytes of all frames of a page. A host that needs more raises it
   by a later decision with its own measurement. Measured by PR-132 (its
   Implementation notes): `MAX_PLACED_VIDEOS` = 16, where a frame of
   1080 × 1920 with 16 placed clips of 1280 × 720 takes 508 ms in the
   Producer (190 ms with one) and its decoders 1.2 GiB, and 32 would double
   both; `MAX_PLACED_CUSTOM_HTML` = 32, where 32 elements add 66 ms a frame
   and 75 MiB; and 32 MiB for the assets of all Custom HTML frames of a
   page, counted as D94.3 counts them, which 32 frames of 1 MiB reach with
   a first frame in 2.3 s and 0.5 GiB more of Chromium.
3. **The seed of a placed element.** Recommendation: the node's document ID
   (104.4), so that placements look alike and a conversion keeps its
   pixels. The other way, a seed by path, makes every placement draw its
   own numbers; an author who wants that can bind a `number` input.
4. **A cue that leaves the definition.** Recommendation: refuse
   (`instance-input-invalid`, and `instance-inputs-mismatch` on a command
   that moves the instance), as D77.5 refuses values that no longer fit; the
   host updates the cue in the same transaction. The other way, a clamp to
   the definition's span, would show a step at a time nobody gave.
5. **A native binding of a list into keyframes.** Recommendation: not in
   this series. Custom HTML covers a pulse now (104.7); a later ADR adds a
   `keyframes` binding if a host needs a native node to pulse, with a rule
   for samples outside the instance and a measurement of its cost.
6. **The Player between E3 and E4.** Recommendation: it refuses a document
   with a video in a definition, as from PR-115 to PR-116 it refused a
   video with alpha, so no preview shows a placed video wrong.
7. **An audio slot.** Recommendation: yes, the binding `asset-id` takes the
   `assetId` of a definition's audio clip, so an element brings its own
   sound per placement (a whoosh, a voice line); its plan is that of 76.5.
8. **Three schema versions in one release.** Recommendation: yes, one per
   schema change as the phase's rule says (`0.38`, `0.39`, `0.40`), and one
   release, `v0.22.0`, at E7, as `v0.7.0` carried `0.24` and `0.25`; an
   intermediate release only if the host asks.
