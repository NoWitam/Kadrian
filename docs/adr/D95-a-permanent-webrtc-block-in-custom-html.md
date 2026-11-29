# D95 — A permanent WebRTC block in Custom HTML: a capability lock, no nested document, and a refusal

- Status: Accepted (owner 2026-11-29, layered variant)
- Date: 2026-11-29
- Supersedes: —
- Amends, each with an `Amended by: PR-106 (D95)` line:
  - D23 (23.2: the shell's script begins with the capability lock; 23.3: an
    element refused by its shell answers `kadrion:refused` in the shape of
    the acknowledgement);
  - D26 (26.3: the arguments of Chromium gain
    `--webrtc-ip-handling-policy=disable_non_proxied_udp`);
  - D29 (29.7: a frame nested in an element's frame ends the render);
  - D36 (option C, which it rejected as a control, is now one layer of a
    control, beside two more);
  - D78 (78.1: the lock runs before the managed clock; 78.6: the static check
    reports `nested-document`, and the render check the problem `refused`).
- Related: D05, D12, D16, D20, D24, D25, D28 (28.9), D33, D45, D93, D94

## Context

D36 records that a Custom HTML element in the Player is not isolated from the
network: no sandbox token and no directive of the element's policy governs
WebRTC. An element can name a STUN server, which discloses the user's public
address; a TURN user name and a STUN or TURN host name carry data; and a data
channel to a server whose description the author wrote into the html opens a
channel both ways. D36 kept the isolation of the Producer in its missing
network (D28.9) and left the Player's to the host's opt-in. It rejected
removing `RTCPeerConnection` from the element's realm as a control, for three
reasons: a nested frame has a fresh realm, aliases and prototypes offer other
paths, and every new API needs a new entry.

The owner approved on 2026-11-29 a permanent block of WebRTC in the frame of
an element. Before deciding how, the following was measured in the pinned
Chromium 153.0.8010.12 (revision 1243) on the development machine. The
harness was a page with the policy of the render page holding a frame
`sandbox="allow-scripts"` whose `srcdoc` began with the shell of D23.2.

- **The globals can be locked.** `Object.defineProperty(window, name, {
value: undefined, writable: false, enumerable: false, configurable: false
})` succeeded for every name of 95.1, on `window` and, for `mediaDevices`
  and `sendBeacon`, on `Navigator.prototype` and on `navigator`. After it,
  every name reads `undefined`; `new RTCPeerConnection()` throws
  `TypeError`; an assignment changes nothing (and throws in strict code);
  `defineProperty` throws `TypeError`; `delete` returns `false`; and no
  prototype of `window` holds the name.
- **A nested `about:blank` frame is not the gap.** Its window is of another
  origin than the element's: `frame.contentWindow.RTCPeerConnection` and
  `window[0].RTCPeerConnection` throw `SecurityError`. A getter on
  `HTMLIFrameElement.prototype.contentWindow` would add nothing.
- **A nested `srcdoc` frame is the gap.** It inherits the element's policy,
  so its inline script runs, and its realm has `RTCPeerConnection` as a
  function. This was so for all five ways tried: a frame made by the DOM,
  one by `innerHTML`, one in the author's static markup, one in a closed
  shadow root of `attachShadow`, and one in a declared closed shadow root
  (`<template shadowrootmode="closed">`). `default-src 'none'` already
  governs `frame-src` and `child-src`; adding `frame-src 'none'; child-src
'none'` explicitly changed nothing. Only a frame of a `data:` URL was
  refused ("Framing '' violates … frame-src").
- **A mutation observer closes three of five.** One that removes iframe,
  frame, object, and embed elements when they are added stopped the frames of
  the DOM, of `innerHTML`, and of the static markup before their script ran:
  a `srcdoc` document commits on a later task, after the observer's
  microtask. It did not see into either shadow root, and `window.length`
  counts no frame in a shadow tree.
- **CSP `webrtc`.** The pinned Chromium reports "Unrecognized
  Content-Security-Policy directive 'webrtc'".
- **Command-line options.** With `--webrtc-ip-handling-policy=disable_non_proxied_udp`,
  a page gathered no candidate, its gathering state was `complete`, and the
  net log held no lookup of either STUN host name (two lookups without it).
  `--force-webrtc-ip-handling-policy=disable_non_proxied_udp` alone changed
  nothing measurable: a host UDP candidate was still gathered.

## Decision

> D95: The shell of every Custom HTML element begins with a capability lock that runs before the managed clock and any byte of the author's: it defines the WebRTC globals, every other `RTC` global, the network globals the policy refuses anyway, `navigator.mediaDevices` and `navigator.sendBeacon`, and the parsers that can attach a declared shadow root or replace the document as `undefined`, not writable, not configurable; it wraps `attachShadow` so every new root is observed; and a mutation observer of the document and of every root removes each frame, object, and embed before its document loads. The mount refuses html that declares a shadow root. A failed lock or a removed element refuses the element for the rest of its life, and it answers `kadrion:refused` in place of the acknowledgement, which ends a render with `custom-html-refused`. The Producer launches Chromium with `--webrtc-ip-handling-policy=disable_non_proxied_udp` and refuses a frame nested in an element's frame.

### 95.1 The globals

The lock defines, on `window`, as `undefined`, not writable, not enumerable,
and not configurable:

- `RTCPeerConnection`, `webkitRTCPeerConnection`, `RTCDataChannel`,
  `RTCIceCandidate`, `RTCSessionDescription`, `RTCRtpSender`,
  `RTCRtpReceiver`, `RTCRtpTransceiver`, `RTCDtlsTransport`,
  `RTCIceTransport`, `RTCSctpTransport`, and `RTCCertificate`
  (`REMOVED_GLOBALS` of `packages/renderer-dom/src/sandbox.ts`);
- then every other own property of `window` whose name begins with `RTC` or
  `webkitRTC`, so that a WebRTC interface a later browser adds goes too;
- `WebTransport`, `WebSocket`, `EventSource`, `Worker`, and `SharedWorker`,
  which the policy already refuses (D23.2); removing them makes the refusal
  visible as a missing name and not a later error.

`mediaDevices` and `sendBeacon` are defined so on `Navigator.prototype` and
on `navigator` (`REMOVED_NAVIGATOR_MEMBERS`). A name the browser does not
have is defined all the same, so author code cannot add it later. The lock
reads each property back; any that is not exactly so is a failed lock (95.3).

### 95.2 No nested document

A nested document runs script in a fresh realm, so the lock alone does not
block WebRTC (Context). Four parts together do:

- **The observer.** A `MutationObserver` of the document, with `childList`
  and `subtree`, removes every element of
  `iframe,frame,object,embed,fencedframe,portal`
  (`NESTED_DOCUMENT_SELECTOR`) that is added, as itself or as a descendant
  of an added node, and refuses the element.
- **Shadow roots made by script are observed.** `Element.prototype.attachShadow`
  becomes a function that calls the browser's and then observes the root,
  open or closed, with the same observer; it is defined not writable and not
  configurable, so author code cannot remove the observation.
- **The parsers that attach declared shadow roots are removed.**
  `Element.prototype.setHTMLUnsafe`, `ShadowRoot.prototype.setHTMLUnsafe`,
  `Document.parseHTMLUnsafe`, and `Document.prototype.write`, `writeln`, and
  `open` are defined `undefined` the same way (`REMOVED_PARSERS`).
  `document.open` would also clear the shell's listeners.
- **The mount refuses a declared shadow root.** The parser of the frame
  attaches a declared shadow root only for the attribute `shadowrootmode`
  spelled out. `sandboxFrame` refuses html that holds the text
  `shadowrootmode` in any case with the `RenderError` code
  `custom-html-refused`, before the frame exists (`declaresShadowRoot`). The
  test of the text is conservative: a comment or a string that holds the word
  is refused too, and the static check reports it as `nested-document`.

The intrinsics the lock calls later (`Reflect.apply`, the getters of
`MessageEvent`, `MutationRecord`, `NodeList`, and `Node`, `Element.prototype`'s
`matches`, `querySelectorAll`, and `remove`, `MutationObserver.prototype.observe`,
and the sorting and joining of arrays) are captured before the author runs,
so an author who changes a prototype does not change what the lock does.

### 95.3 The refusal, and the error path

A property the lock could not define (95.1), or any element the observer
removed (95.2), refuses the element for the rest of its life:

- every later `message` event of the element's window is stopped by a
  listener registered before any of the author's (`stopImmediatePropagation`
  in the capture phase), so no listener of the author, and not the managed
  clock, sees a time again: the element cannot answer for itself;
- a valid `kadrion:time` of D23.3 is answered, to the parent captured before
  the author ran, with `{ type: 'kadrion:refused', version: 1, instanceId,
requestId, timeUs }`: exactly the five keys of the acknowledgement, with
  the values of the time it answers;
- a failed lock also stops the parser (`window.stop()`), so the author's html
  is not run at all.

`synchronizeCustomHtml` accepts that answer only as it accepts an
acknowledgement: from that element's frame, with the origin `null`, of the
exact shape and of the pending request and time. It then rejects at once with
the `RenderError` code `custom-html-refused`, which names the element. The
Producer maps it to its `ProducerError` code of the same name, the Player to
its `PlayerError` code of the same name, and the render check of D78.6 to the
problem `refused`.

**Why this path.** The decision was to be explicit, never a silent timeout,
with the least change of the protocol. Three ways were weighed against the
review checklist of `kadrion-architect` (Kadrion's own guidance for security
boundaries and public contracts, applied by hand; the subagent itself could
not be started in this session):

- **A self-navigation of the refused frame**, which the renderer already
  reports as `custom-html-navigated` (D23.9). No protocol change, but it names
  another cause, and in the Producer it depends on a navigation the render
  page's policy refuses.
- **Silence**, so the host reports `custom-html-timeout`. No change at all,
  but it is the silent failure this decision must avoid, and it costs the
  whole wait.
- **One more element-to-host message in the shape of the acknowledgement**
  (chosen). The protocol keeps its version and its five keys; a host that
  does not know the message ignores it and times out, as before; the message
  carries nothing an author writes, so it carries no reason. An element can
  forge it only to fail its own render, which it could do by not answering.

### 95.4 The Producer

- **The arguments of Chromium** gain
  `--webrtc-ip-handling-policy=disable_non_proxied_udp` (D26.3). It is a
  layer beside the missing network of the reference run (D28.9), which stays
  the isolation; `--force-webrtc-ip-handling-policy` is not used, since it
  changed nothing measurable. The argument is a field of every environment
  manifest, so every golden manifest and parity record is written again.
- **The documents of 29.7** list every frame below an element's frame. One
  that the tree still holds when the documents are compared ends the render
  with `custom-html-refused`, as the shell's refusal would. The shell removes
  such a frame first, so this check is a second layer.

### 95.5 Not included

- **CSP `webrtc 'block'`.** Unrecognised by the pinned Chromium; not added.
  Once a browser supports it, a new decision adds it to both policies.
- **`frame-src 'none'` and `child-src 'none'` written out.** `default-src
'none'` already holds them, and they block no `srcdoc` frame (Context), so
  the policy keeps the bytes of D94.3.
- **A ban of nested frames in the html.** A frame in the html is removed and
  refuses the element at run time; the mount does not read the html for it.
- **Browsers other than the pinned Chromium.** As D36: nothing was measured
  in Firefox, WebKit, or an embedded WebView. Where a browser keeps a removed
  name non-configurable the lock fails, and the element is refused, not run
  unlocked.
- **The host's network controls.** A host that runs the Player keeps D36's
  opt-in and its own page's headers; this decision closes the paths measured,
  in the frame the engine builds.

## Alternatives considered

- **Removing the globals alone (D36, option C).** Measured: every `srcdoc`
  frame has the constructors again.
- **A getter on `contentWindow` of nested frames.** Measured: a nested
  `about:blank` window is of another origin already, and a `srcdoc` frame runs
  its own script without the parent touching it.
- **`frame-src 'none'` and `child-src 'none'`.** Measured: no effect on
  `srcdoc` frames.
- **Trusted Types for `srcdoc` and `innerHTML`.** It would refuse
  `innerHTML` that charts and libraries use, and still not see a frame of the
  static markup or a clone of an inert template.
- **Refusing every `<iframe` in the html at the mount.** A library that holds
  the text in a string would be refused, and the observer removes such a frame
  anyway.
- **A new protocol version for the refusal.** Every conforming element and
  host would change for one message the shell alone sends.

## Consequences

- `@kadrion/renderer-dom`: the capability lock in the shell's script, before
  the managed clock; the mount's refusal of a declared shadow root;
  `synchronizeCustomHtml` reads `kadrion:refused`; `RenderErrorCode` gains
  `custom-html-refused`. The runtime build changes, and with it the hash of
  the runtime build and the Player's dist tree, so parity is measured again.
- `@kadrion/producer`: the argument of Chromium; the check of 29.7 refuses
  nested frames; `ProducerErrorCode` gains `custom-html-refused`; the problem
  `refused` of the render check.
- `@kadrion/player`: `PlayerErrorCode` gains `custom-html-refused`.
- `@kadrion/editor-sdk`: `checkCustomHtmlSource` reports `nested-document`
  for a frame, an object, an embed, a fenced frame, a portal, the text
  `shadowrootmode`, `setHTMLUnsafe`, `parseHTMLUnsafe`, and `document.write`,
  `writeln`, and `open`; a frame is no longer reported as `network`.
  `@kadrion/ai-sdk`: the description of `check_custom_html` names
  `nested-document` and `refused`.
- The API changes additively: a new error code in three unions, a finding
  code, and a problem code. A host that switches over these codes exhaustively
  gains a case.
- The golden frames keep their pixels: an element that adds no nested
  document draws as before. The golden manifests change in
  `environment.args` and `render.runtime.contentHash`.
- A host (Taskio) that pins the release: an element whose html declares a
  shadow root, writes the document, or adds a frame stops rendering with
  `custom-html-refused`; one that used WebSocket, EventSource, a worker, or
  `sendBeacon`, which the policy already refused, now sees the name
  `undefined`. The host page's policy needs nothing new.

## Verification

- Unit tests (jsdom), `packages/renderer-dom/test/capability-lock.test.ts`:
  every name of 95.1 is `undefined`, not writable, and not configurable before
  the author runs; no author code puts one back; an element without a nested
  document answers as before; a frame of the DOM, of `innerHTML`, in a closed
  shadow root, in an open shadow root added later, an object, an embed, and a
  frame are removed and the element answers `kadrion:refused` for every later
  time while the author hears none; a global that cannot be locked refuses
  the element and stops the parser; changed prototypes do not silence the
  lock; the mount refuses `shadowrootmode` in any case before the frame
  exists.
- `packages/renderer-dom/test/custom-html.test.ts`: `kadrion:refused` of the
  pending request rejects with `custom-html-refused`, and one of another
  request, time, window, or shape does not.
- `packages/editor-sdk/test/custom-html.test.ts`: `nested-document` for each
  form, and nothing for common code. `packages/producer/test` and
  `packages/player/test`: the codes map; the render check reports `refused`.
- In the pinned Chromium, in both hosts (`tests/pinned/custom-html.pinned.test.ts`
  for the Producer and `tests/pinned/player.pinned.test.ts` for the Player):
  every removed name is `undefined` and locked inside an element, and the
  element still renders; a frame made by the DOM, by `innerHTML`, in a closed
  and an open shadow root, a declared shadow root built by `DOMParser` and by
  a range, and a frame cloned from an inert template each run no script, and
  the next frame is refused; `setHTMLUnsafe` and `document.write` throw; a
  frame of the static markup is refused before its script runs; a declared
  shadow root is refused at the mount. No nested document reported
  `RTCPeerConnection` in either host. With the observer disabled, the static
  frame's document reported it as a function, and the dynamic frames were
  caught by the Producer's check of 29.7 instead.
- Every golden PNG file keeps its bytes (the pinned run of PR-106).

## Implementation notes

- **Measured on 2026-11-29**, on the development machine, in the pinned
  Chromium: the D95 tests in both hosts passed (7 of 7). The measurement
  scripts of Context are not part of the repository.
- **PR-106, the pinned container** (`--network none`): two isolated
  `goldens:update` passes wrote all 142 golden files byte for byte the same;
  every PNG file came out as committed, and the twenty-four manifests changed
  in `environment.args` and `render.runtime.contentHash` alone. A full
  `test:pinned` pass (386 of 387) wrote the parity records, every row 0/0;
  its one failure was the barrier test of D28.5 whose element added a frame
  of its own, which D95 removes. That test now adds its late frame to the
  host page, a new test checks the removal and the refusal, and the files of
  the Producer, Custom HTML, and the Player passed in the container, 81 of 81. The runtime build is
  `sha256:3c9f471d60e58b2b8bbce548023092a6ea8aced3a2fb3dd8beb09aa82e7710ff`
  (559 717 bytes), the Player's dist tree
  `sha256:393364380827f3bc876a0f99228ab8383d5745ee048ed97b719e2420ca6ded21`
  (88 files).
- **The parsers.** `DOMParser` and a range built a declared shadow root
  whose frame never ran: the frame is removed when its host enters the
  document, as the measurement of 95.2 in both hosts shows.
- **The release.** Every package is `0.16.0`; the owner pushes the tag
  `v0.16.0` from `main`.
