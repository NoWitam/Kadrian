# D101 — A film frame shows the source frame at its exact time

- Status: Proposed
- Date: 2026-12-09
- Supersedes: — (amends the frame choice of D49.5 and the paragraph "The frame
  at a source time that is not a whole microsecond" of D82)
- Related: D04, D13, D49 (49.5), D50, D82 (82.1), D87, D99 (99.4)

## Context

A film frame samples `frameToTimeUs(f) = ⌊f · 1 000 000 / fps⌋` (D13): its exact
time rounded down to a microsecond. Until now both hosts chose a video frame by
`sourceFrameIndex(timestamps, timeBase, sourceTimeUs(node, timeUs))`: the last
source frame at or before the floored source time (D49.5, D82.1). A source
frame whose exact presentation time lies inside that last microsecond, such as
frame 1 of a 30 fps source at 33 333.3… µs seen by film frame 1 at 33 333 µs,
is then shown one film frame late. D82 recorded this as accepted; a profile of
a host's film showed it as judder.

Measured over 10 s in films at 24, 25, 30, and 60 fps (sources at speed 1,
`packages/schema/test/source-frame.test.ts`), the old rule shows film frames of
a 30 fps source in ticks of 1/15 360 or 1/90 000 as source frames 0, 0, 1, 3,
3, 4, 6, 6, 7 …: in a 30 fps film 100 repeats and 99 skips, 200 frames of 300
other than the frame at the exact time. A 24 fps source in a 24 fps film gives
80 repeats and 79 skips, a 60 fps source in a 60 fps film 200 and 199, and a 30
fps source at speed 2 steps 1, 2, 3 instead of 2. Rates whose frame times are
whole microseconds in the film (25, 50, 30000/1001, 60000/1001 in most films)
are not affected. The Player and the Producer agree, so parity holds; the
motion is wrong in both.

## Decision

The frame a video node shows at the instant `timeUs` is chosen from its exact
time map (D82.1), not from the floored source time: the instant stands for the
exact times `[timeUs, timeUs + 1)`, and with `E = (intercept + slope · (timeUs

- 1)) / den`the image of its end, the frame is the last one whose presentation
time is before`E`forwards and at or before`E`reversed; a freeze frame shows
the last frame before`sourceStartUs + 1`, the frame a clip at speed 1 shows at
that instant. Presentation times count from the first frame and are compared in
`BigInt`, as in D49.5. The function is `clipFrameIndex(timestamps, timeBase,
  clip, timeUs)`of`@kadrion/schema`; the Player (seek and playback, and the
frame ranges a run keeps) and the Producer use it, and the alpha video of a
node uses the same index (D99.4). Persistent time stays integer microseconds
(D04), the state is still a function of `(composition, timeUs)`, and
`VideoNodeState.sourceTimeUs`keeps its floored value;`sourceFrameIndex`
  stays for a source time without a clip.

## Alternatives considered

- **A fixed tolerance of 1 µs on the floored source time** — fixes speed 1 but
  not speed 2 or above, where the floor of the scene time loses up to `speed`
  microseconds of source time, and moves reversed clips onto the wrong frame.
- **Rounding film frame times to the nearest microsecond** — changes D13 and
  every keyframe time, only moves the problem to frames half a microsecond away.

## Consequences

- A source at the film's rate maps one to one; for the rates above, every film
  frame shows the last source frame at or before its exact time. Reversed clips
  at speed 1 and 2 show what they showed before.
- Golden frames and parity records of films with video at an affected rate
  change, and must be regenerated in the pinned containers; others stay.
- A host that chose frames by `sourceFrameIndex(sourceTimeUs(…))` itself moves
  to `clipFrameIndex` to keep showing what Kadrion renders.

## Verification

`packages/schema/test/source-frame.test.ts` (D101 block) checks one-to-one
mapping for 30 fps in 1/15 360 and 1/90 000, the exact frame for seven source
rates in four film rates, speed 2, reverse, and the freeze frame. The pinned
video tests compare Producer frames and Player frames with `clipFrameIndex`.
