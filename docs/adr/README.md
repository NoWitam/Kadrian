# Architecture Decision Records

This directory is the decision log for Kadrion. Accepted decisions are
**constraints**: if implementation evidence suggests one must change, stop and
propose a new ADR instead of silently bypassing it (see `AGENTS.md`).

## Index

| ID                                                              | Title                                                                                        | Status            |
| --------------------------------------------------------------- | -------------------------------------------------------------------------------------------- | ----------------- |
| [D01](D01-engine-sdk-not-application.md)                        | Kadrion is always an engine/SDK, never an application                                        | Accepted          |
| [D02](D02-kadrion-owns-composition-schema.md)                   | Taskio stores project versions; Kadrion owns the composition schema                          | Accepted          |
| [D03](D03-dom-svg-rendering-for-mvp.md)                         | MVP rendering uses DOM/SVG; Canvas/WebGL are later extensions                                | Accepted          |
| [D04](D04-integer-microsecond-time.md)                          | Persistent time values are integer microseconds                                              | Accepted          |
| [D05](D05-isolated-custom-html.md)                              | Custom HTML is supported only as an isolated, capability-limited element                     | Accepted          |
| [D06](D06-reference-producer.md)                                | Kadrion includes its own reference Producer                                                  | Accepted          |
| [D07](D07-h264-mp4-720p-1080p-output.md)                        | Initial output is H.264 MP4 in 720p and 1080p                                                | Accepted          |
| [D08](D08-no-realtime-collaboration-in-mvp.md)                  | Real-time collaboration is outside MVP                                                       | Accepted          |
| [D09](D09-ai-edits-through-typed-domain-tools.md)               | AI edits films, animations, and assets through typed domain tools                            | Accepted          |
| [D10](D10-private-repo-designed-for-open-source.md)             | The repository is private initially and designed for possible future open source             | Superseded by D37 |
| [D11](D11-monorepo-tooling-baseline.md)                         | Monorepo tooling baseline                                                                    | Accepted          |
| [D12](D12-package-dependency-map.md)                            | Package dependencies follow a machine-checked map                                            | Accepted          |
| [D13](D13-frame-grid-and-integer-frame-rate.md)                 | Frame grid rule and integer frame rate                                                       | Accepted          |
| [D14](D14-content-addressed-assets.md)                          | Assets are pinned by content hash and resolved by the host                                   | Accepted          |
| [D15](D15-spatial-units-and-numeric-types.md)                   | Spatial units and numeric types                                                              | Accepted          |
| [D16](D16-composition-document-conventions.md)                  | Composition document conventions for schema 0.1                                              | Accepted          |
| [D17](D17-derived-types-and-dependency-free-validation.md)      | Derived types and dependency-free validation                                                 | Accepted          |
| [D18](D18-keyframe-sampling-and-arithmetic.md)                  | Keyframe sampling and evaluation arithmetic                                                  | Accepted          |
| [D19](D19-evaluation-api-and-state-shape.md)                    | Evaluation API and state shape                                                               | Accepted          |
| [D20](D20-dom-renderer-package-and-host-clock.md)               | The DOM renderer is a package of its own, and the clock belongs to the host                  | Accepted          |
| [D21](D21-runtime-build-artifact.md)                            | The runtime build artifact                                                                   | Accepted          |
| [D22](D22-dom-mapping-and-css-serialisation.md)                 | DOM mapping and CSS serialisation                                                            | Accepted          |
| [D23](D23-custom-html-sandbox-and-time-contract.md)             | Custom HTML sandbox, message protocol, and time contract                                     | Accepted          |
| [D24](D24-schema-under-the-determinism-guardrail.md)            | The schema joins the determinism guardrail, with one named exception                         | Accepted          |
| [D25](D25-player-host-and-render-page.md)                       | The Player host, the shared render page, and frame readiness                                 | Accepted          |
| [D26](D26-pinned-render-environment.md)                         | The pinned render environment                                                                | Accepted          |
| [D27](D27-fonts-and-the-load-step.md)                           | Fonts from asset bytes, the load step of the runtime build, and the fixture assets           | Accepted          |
| [D28](D28-producer-frame-capture.md)                            | The Producer: render page, frame capture, render manifest, and CLI                           | Accepted          |
| [D29](D29-mp4-export.md)                                        | The MP4 export: pinned FFmpeg, streamed frames, presets, and audio mux                       | Accepted          |
| [D30](D30-command-bus-and-undo.md)                              | The command bus, `SetNodePosition`, and undo/redo                                            | Accepted          |
| [D31](D31-ai-tool-contract.md)                                  | The AI tool contract `set_node_position`                                                     | Accepted          |
| [D32](D32-playground-showcases.md)                              | Playground showcases and documents of the user's own                                         | Accepted          |
| [D33](D33-parity-measurement.md)                                | Measuring parity between the Player and the Producer                                         | Accepted          |
| [D34](D34-parity-thresholds.md)                                 | Parity thresholds from the first measurement                                                 | Accepted          |
| [D35](D35-schema-migration-policy.md)                           | How schema `0.x` changes after the spike: versions and forward migrations                    | Accepted          |
| [D36](D36-webrtc-in-the-player.md)                              | WebRTC and the network isolation of Custom HTML in the Player                                | Accepted          |
| [D37](D37-publicly-visible-proprietary-repository.md)           | The repository is publicly visible, and the code stays proprietary                           | Accepted          |
| [D38](D38-authoring-foundation.md)                              | Authoring foundation: command registry, transactions, events, and history limit              | Accepted          |
| [D39](D39-structural-commands-and-node-identifiers.md)          | Structural commands and node identifiers                                                     | Accepted          |
| [D40](D40-property-and-asset-commands.md)                       | Property and asset commands                                                                  | Accepted          |
| [D41](D41-authoring-animations-and-keyframes.md)                | Authoring animations and keyframes                                                           | Accepted          |
| [D42](D42-schema-0-2-element-lifetime-and-first-migration.md)   | Schema `0.2`: element lifetime and the first forward migration                               | Accepted          |
| [D43](D43-saved-compositions-and-compatibility.md)              | Saved compositions: the JSON text, explicit loading, and the compatibility corpus            | Accepted          |
| [D44](D44-host-facade-and-live-preview.md)                      | The host facade and the live preview                                                         | Accepted          |
| [D45](D45-delivering-packages-as-release-tarballs.md)           | Delivering the packages as tarballs of a GitHub release                                      | Accepted          |
| [D46](D46-tool-catalogue-from-the-command-registry.md)          | The tool catalogue derived from the command registry                                         | Accepted          |
| [D47](D47-segmented-rendering-join-and-stills.md)               | Segmented rendering, the join, and still frames                                              | Accepted          |
| [D48](D48-render-job-contract.md)                               | The render job contract: progress, cancellation, limits, exit codes, the estimate            | Accepted          |
| [D49](D49-the-timeline-model.md)                                | The timeline model: clips, layers, scenes, transitions, and media facts                      | Accepted          |
| [D50](D50-video-nodes-and-fit.md)                               | Video nodes and `fit`: schema 0.3, the source frame, and video in the Producer               | Accepted          |
| [D51](D51-video-in-the-player.md)                               | Video in the Player: decoding in the host window, exact colour, and media facts              | Accepted          |
| [D52](D52-audio-clips-volume-fades-and-the-mix.md)              | Audio: clips, volume, fades, and the mix in the Producer                                     | Accepted          |
| [D53](D53-audio-in-the-player.md)                               | Audio in the Player: the plan on the Producer's grid, the audio clock, and audio media facts | Accepted          |
| [D54](D54-scenes-in-sequence.md)                                | Scenes in sequence: schema 0.5, scene time, and the scene commands                           | Accepted          |
| [D55](D55-timeline-commands.md)                                 | Timeline commands: move, trim, split, and join a clip                                        | Accepted          |
| [D56](D56-transitions.md)                                       | Transitions: schema 0.6, four scene effects, the clip crossfade, and their commands          | Accepted          |
| [D57](D57-captions.md)                                          | Captions: schema 0.7, timed words, lines and pages from the runtime, and commands            | Accepted          |
| [D58](D58-templates-inputs-bindings-and-instantiation.md)       | Templates: schema 0.8, inputs, bindings, and instantiation                                   | Accepted          |
| [D59](D59-templates-conditions-and-repetition.md)               | Templates: schema 0.9, conditions, and repetition                                            | Accepted          |
| [D60](D60-api-reports-and-document-object.md)                   | API reports and the name `DocumentObject`                                                    | Accepted          |
| [D61](D61-player-playback-events.md)                            | The Player's playback events                                                                 | Accepted          |
| [D62](D62-image-facts.md)                                       | Image facts                                                                                  | Accepted          |
| [D63](D63-the-focus-point-of-cover.md)                          | The focus point of images and videos: schema 0.10                                            | Accepted          |
| [D64](D64-video-and-audio-read-by-path.md)                      | Video and audio read by path in the Producer                                                 | Accepted          |
| [D65](D65-the-motion-model-and-rendering-probes.md)             | The motion model and the rendering probes                                                    | Accepted          |
| [D66](D66-clip-transitions-in-the-canvas-frame.md)              | Clip transitions of every kind: schema 0.11                                                  | Accepted          |
| [D67](D67-easing-curves.md)                                     | Easing curves: schema 0.12                                                                   | Accepted          |
| [D68](D68-rotation-origin-and-more-animated-properties.md)      | Rotation, origin, animated properties: schema 0.13                                           | Accepted          |
| [D69](D69-text-styles-and-text-animated-in-fragments.md)        | Text styles and fragments: schema 0.14                                                       | Accepted          |
| [D70](D70-animated-captions-and-the-safe-area.md)               | Animated captions and the safe area: schema 0.15                                             | Accepted          |
| [D71](D71-effects-of-css-filters.md)                            | Effects of CSS filters: schema 0.16                                                          | Accepted          |
| [D72](D72-effects-of-svg-filters.md)                            | Effects of SVG filters: schema 0.17                                                          | Accepted          |
| [D73](D73-vector-shapes-and-paths.md)                           | Vector shapes and paths: schema 0.18                                                         | Accepted          |
| [D74](D74-svg-assets.md)                                        | SVG assets: schema 0.19                                                                      | Accepted          |
| [D75](D75-blend-modes-masks-and-mattes.md)                      | Blend modes, masks, and mattes: schema 0.20                                                  | Accepted          |
| [D76](D76-nested-compositions.md)                               | Nested compositions: schema 0.21                                                             | Accepted          |
| [D77](D77-elements.md)                                          | Elements: nested templates with inputs, schema 0.22                                          | Accepted          |
| [D78](D78-custom-html-for-ai-authors.md)                        | Custom HTML for AI authors: a managed clock, fonts, and parameters, schema 0.23              | Accepted          |
| [D79](D79-video-containers-read-with-mediabunny.md)             | Video containers read with Mediabunny, and the verdict of `inspectVideo`                     | Proposed          |
| [D80](D80-a-segment-grid-anchored-on-a-span.md)                 | A segment grid anchored on a span, with a shortest last segment                              | Accepted          |
| [D81](D81-video-turned-by-its-container.md)                     | Video turned by its container: the display matrix applied after the conversion to RGB        | Proposed          |
| [D82](D82-clip-speed-freeze-frames-and-reverse-playback.md)     | Clip speed, freeze frames, and reverse playback: a rational time map, schema 0.24            | Accepted          |
| [D83](D83-a-text-frame-and-lines-measured-from-the-font.md)     | A text frame, alignment, and lines measured from the font: schema 0.25                       | Accepted          |
| [D84](D84-fonts-in-woff-and-woff2-measured-by-kadrion.md)       | Fonts in WOFF and WOFF2 measured by Kadrion: its own inflate and Brotli in the runtime       | Accepted          |
| [D85](D85-fades-of-a-video-and-volume-keyframes.md)             | Fades of a video's sound and volume keyframes in decibels: schema 0.26                       | Accepted          |
| [D86](D86-a-frame-is-captured-after-its-mark-is-read.md)        | A frame is captured only after its mark is read from the surface                             | Accepted          |
| [D87](D87-video-played-at-the-films-frame-rate.md)              | Video played at the film's frame rate: decoded forward, converted in workers                 | Accepted          |
| [D88](D88-a-faster-export-with-the-same-pixels.md)              | A faster export with the same pixels: a fast capture and a first decode that seeks           | Accepted          |
| [D89](D89-stills-a-larger-canvas-transparency-and-flip.md)      | Stills: a canvas up to 8192 pixels, transparency, and a mirror flip of nodes                 | Accepted          |
| [D90](D90-every-changed-tile-is-rastered-whole.md)              | Every changed tile is rastered whole                                                         | Accepted          |
| [D91](D91-four-corners-and-a-number-in-text.md)                 | Four corners of a node and a number in a text: schema 0.30 and 0.31                          | Accepted          |
| [D92](D92-segment-keys-and-a-join-of-earlier-segments.md)       | The key of a segment, a grid of spans, and a join of segments of earlier renders             | Accepted          |
| [D93](D93-the-command-check-custom-html.md)                     | The command `kadrion check-custom-html`                                                      | Accepted          |
| [D94](D94-a-motion-path-a-morph-and-html-assets.md)             | A motion path, shapes matched for a morph, and assets and a list in Custom HTML              | Accepted          |
| [D95](D95-a-permanent-webrtc-block-in-custom-html.md)           | A permanent WebRTC block in Custom HTML: a capability lock, no nested document, a refusal    | Accepted          |
| [D96](D96-dashes-in-pixels-heads-of-a-stroke-and-points.md)     | Dashes in pixels, the heads of a stroke, and the points of a shape                           | Accepted          |
| [D97](D97-every-frame-loop-skips-ahead-by-a-seek.md)            | Every frame loop skips ahead by a seek                                                       | Proposed          |
| [D99](D99-a-video-node-with-alpha-from-a-second-video-asset.md) | A video node with alpha from a second video asset                                            | Accepted          |
| [D100](D100-a-word-that-grows-keeps-the-spaces-beside-it.md)    | A word that grows keeps the spaces beside it                                                 | Accepted          |
| [D101](D101-a-film-frame-at-its-exact-source-time.md)           | A film frame shows the source frame at its exact time                                        | Proposed          |
| [D102](D102-a-word-of-captions-can-start-a-page.md)             | A word of captions can start a page                                                          | Proposed          |
| [D103](D103-layout-facts-of-a-rendered-frame.md)                | Layout facts of a rendered frame                                                             | Accepted          |
| [D104](D104-the-hosts-media-in-elements.md)                     | The host's media in elements: asset and time inputs, video and Custom HTML in a definition   | Accepted          |

## Provenance of D01–D10

D01–D10 were accepted by the project owner **before** this repository was
bootstrapped. Their authoritative wording is the one-line statement in
`AGENTS.md` ("Accepted architectural decisions"), and each ADR quotes it
verbatim. `AGENTS.md` does not record why the decisions were taken, so these
ADRs do not contain a reconstructed rationale: the **Rationale** section says
"not recorded" until the project owner supplies it. The **Related rules**
sections contain verbatim quotations from `AGENTS.md` only.
`tests/repo/adr.test.ts` fails when a quotation drifts from `AGENTS.md`.

D10 was superseded by D37 on 2026-09-28 (PR-17): the repository is publicly
visible, and the code stays proprietary. `AGENTS.md` lists D37 in its place, so
D37 quotes its decision and related rules verbatim in the same way, and D10
keeps its text as it was accepted.

## Conventions

- **Identifiers** continue the project's own numbering: `D01`, `D02`, … New
  ADRs take the next free number. Identifiers are never reused.
- **File name**: `D<NN>-<kebab-case-slug>.md`.
- **Header**: every ADR starts with `# D<NN> — <Title>` followed by a metadata
  list that contains `- Status: <status>`.
- **Statuses**: `Proposed` → `Accepted` → (`Superseded by D<NN>` | `Deprecated`).
  `Rejected` is kept for the record when a proposal is declined.
- Only the project owner accepts an ADR. A `Proposed` ADR may describe something
  a pull request already implements provisionally; it still becomes `Accepted`
  only by explicit approval.
- Accepted ADRs are immutable in substance. To change a decision, write a new
  ADR that supersedes it and update the status line of the old one.
- An Accepted ADR may receive an additive clarification or amendment on the
  project owner's explicit instruction. Such a change must not silently reverse
  the original decision. It carries an `Amended by` line in the header, with
  its date and a reference: the pull request and the numbered section. A change
  to the substance of the decision still needs a new ADR that supersedes the
  old one.
- Every ADR is listed in the index above with its current status.

## Proposing a decision

1. Copy [`TEMPLATE.md`](TEMPLATE.md) to `D<NN>-<slug>.md` with status `Proposed`.
2. Describe the evidence that triggered the proposal (failing test, measurement,
   spike finding) and the alternatives considered.
3. Add the ADR to the index in the same change.
4. Dependent implementation lands only after the project owner accepts it, or
   is clearly marked as provisional until then.
