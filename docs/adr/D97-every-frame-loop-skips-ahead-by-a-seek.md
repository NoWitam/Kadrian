# D97 — Every frame loop skips ahead by a seek

- Status: Proposed
- Date: 2026-12-03
- Supersedes: —
- Extends, with an `Amended by` line written on acceptance and in force from
  PR-112: D88 (88.3 and 88.5: the first start of a decoder by a seek holds in
  every frame loop, not only in an export and a range job, so `renderFrames`
  and a still record `seekArgs` when they seek)
- Related: D47, D49, D50, D79, D82 (82.5), D88

## Context

A host's AI editor looks at the film it has just cut: it asks `renderFrames`
for a sheet of frames spread over the film and reads them before it answers.
In the host's test of its editor on 2026-12-03, every sheet of a film cut from
a long recording (a talk of 90 s, a match of several minutes, a screen
recording) ran past the host's limit of 240 s, so the editor saw no frame of
those films. Sheets of films made of pictures took seconds. The owner
approved the fix on 2026-12-03.

The cause, read in `packages/producer/src/video.ts` at `ca6c463` (`v0.17.0`):

- **`renderFrames` starts every decoder at frame 0.** D88.3 gave the first
  start by a seek to an export and a range job only, and left `renderFrames`,
  a still, and the Custom HTML check at frame 0 "whatever the frame", so that
  their manifests gain nothing. A film cut from one recording has one video
  node per cut, and each node's decoder reads every frame of the recording
  before the first frame of its cut. A sheet of a film of `n` cuts spread over
  a recording decodes about `n / 2` times the whole recording.
- **A node reads every frame between two frames it needs.** A sheet that
  takes one frame every few seconds of a long cut decodes all the frames
  between them. D82.5 seeks only to go back.

What the pinned FFmpeg costs for it, measured on 2026-12-03 on a source of
90 s at 1080 × 1920 and 30 fps, 16 Mbit/s with the noise of a camera, key
pictures where `libx264` placed them (the longest distance 250 frames),
decoded with the arguments of D50.5 and D82.5 (one thread, RGB) on four
virtual processors, without the page:

| Decode                                                                   |    Time |
| ------------------------------------------------------------------------ | ------: |
| from frame 0 to the last frame (2 700 frames)                            |  27.3 s |
| by a seek to the IDR picture before the last frame, up to it (233)       |   2.3 s |
| one frame of each of 12 cuts 7.5 s apart, each from frame 0 (14 862)     | 142.4 s |
| the same 12 frames, each cut from the IDR picture before its frame (897) |  10.5 s |

The decode alone of a sheet of a film of 12 cuts of a 90 s recording takes
more than half of the host's limit, and it grows with the length of the
recording times the number of cuts. With the seek it grows with the number
of cuts alone.

The frames are not at stake. D88.4 proved for every container the Producer
reads (MP4, fragmented MP4, MOV, MKV, and a turned video of D81) that a
decoder started at a late IDR picture and read across two later ones returns
the frames of a decoder read from frame 0, byte for byte. A frame of
`renderFrames` is the reference capture of a page given that decoded frame,
so it keeps its bytes.

## Decision

> D97: Every frame loop (an export, a range job, `renderFrames`, and so a still and the Custom HTML check) starts a node's first decoder by the seek of D88.3 when its first frame is at source frame 256 or later, and skips ahead by the same seek when a frame lies 256 or more source frames ahead of its decoder and the IDR picture before that frame is ahead of the decoder. The frames keep their bytes; a manifest records `seekArgs` when its loop sought.

### D97.1 One rule for every frame loop (amends D88.3 and D88.5)

- The option of the frame loop that D88.3 added (`firstSeek`, set by an
  export and a range job) is removed: the rule of D88.3 holds in every frame
  loop. Neither the option nor the loop's settings are in an API report.
- A still and the Custom HTML check render through `renderFrames`, so they
  follow it.

### D97.2 Skipping ahead

- When a node needs source frame `i` and its decoder will next return frame
  `p`, with `i − p` at least 256 (`FIRST_SEEK_FRAMES`), the node reads the IDR
  pictures of the video (once per library, D82.5) and takes the last sample at
  or before frame `i` that holds one (D79.5). When that frame is after `p`, it
  closes the decoder and opens one there by the input seek of D82.5, counting
  presentation indices from it. Otherwise it reads on.
- **The window stays as it was.** The window of D82.5 holds frames of the
  source by index, whichever decoder read them; a skip ahead neither opens it
  nor empties it.
- **Why 256.** The constant of D88.3, for its reason: below the default
  distance of key pictures of `libx264` (250) the IDR picture before the frame
  is usually behind the decoder, and the scan would be paid for nothing. It is
  a function of the document and the grid only, never of a measured time.
- **An export never skips ahead.** It reads each node's frames in order, at
  most `4 × source fps / film fps` source frames apart at the fastest speed of
  D82: far below 256 for any source the Producer reads. Its frames, manifests,
  and MP4 bytes are those of `v0.17.0`.

### D97.3 Manifests

- `MANIFEST_VERSION` of `renderFrames` stays 3. Its additive field
  `video.seekArgs` (D82.5), written so far when a loop went back, is also
  written when a node started late or skipped ahead.
- A grid whose clips all start before source frame 256 and whose frames of a
  node lie less than 256 apart writes the manifest of `v0.17.0`. No golden
  composition starts a clip that late or skips that far, so the golden frames
  and their manifests do not change.

## Alternatives considered

- **Keep the option and set it in `renderFrames` too.** Every frame loop would
  then set it, and the option would only keep a second path alive for tests.
- **Leave it to the host.** The host could cut the sheet out of an exported
  MP4, but an export of a long film takes minutes and its editor needs frames
  of a draft it has not saved; or it could ask fewer frames, which does not
  help, since one late frame per cut already decodes the recording up to it.
- **Seek for every frame ahead.** A new decoder and the scan for every frame,
  also for frames a few apart, where reading on is cheaper.

## Consequences

- `@kadrion/producer` only: `video.ts`, `render.ts`, and `export.ts`. No
  schema, runtime build, Player dist tree, golden frame, or parity record
  changes, so Q14 and parity are not measured again.
- The manifest of `renderFrames` or of a still may now carry `video.seekArgs`
  for a document whose manifest of `v0.17.0` did not. Its `frames` hashes are
  the same.
- A sheet of a film cut from a long recording decodes at most about one
  distance of key pictures per cut, instead of the recording up to each cut.
- Released as the patch release `v0.17.1`: every package at `0.17.1`, whose
  tag the owner pushes from `main`.

## Verification

- `packages/producer/test/video.test.ts`, with a decoder that logs what it
  reads: the first decoder of a loop opened without options starts at the IDR
  picture before a late frame; a frame 299 ahead is reached by a seek to the
  IDR picture before it and records `seekArgs`; a frame 255 ahead, or one
  whose IDR picture is behind the decoder, is read on without a seek or
  `seekArgs`; after a skip ahead, a frame of the window opened by an earlier
  seek back is not decoded again.
- `tests/pinned/video.pinned.test.ts`, in the pinned container, on a source
  made by the pinned FFmpeg with an IDR picture every 120 frames:
  `renderFrames` of frame 300 alone (a late start) and of frames 0 and 300 (a
  skip ahead) return the PNG of frame 300 rendered after reading on from frame
  0, byte for byte, and record `seekArgs`, which the read on does not.
- `tests/pinned/goldens.pinned.test.ts` passes without a change of the golden
  frames or their manifests.
