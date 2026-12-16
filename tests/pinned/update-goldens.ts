/**
 * `node --run goldens:update` (D26.5): renders the golden timestamps of the
 * reference composition, of the video composition (D50.8), of the
 * transitions composition (D56), of the clip transitions composition (D66),
 * of the captions composition (D57), of the focus composition (D63), of the
 * easing composition (D67), of the motion composition (D68), of the text
 * composition (D69), of the animated captions composition (D70), and of the
 * effects composition (D71), of the SVG effects composition (D72), of the composition of shapes (D73), of the heads of strokes (D96.4), of the SVG composition (D74), and of the
 * composition of compositing (D75), of the nested composition (D76), of the elements (D77), of Custom HTML for AI authors (D78), of clips at another speed, frozen, and reversed (D82), of texts in frames and captions broken by width (D83), of the transparent clear (D89.2), of the four corners of a node (D91.1), of a number in a text (D91.2), of a video node with alpha (D99), and of an element with the host's media (D104) with the
 * Producer and writes the golden frames and their manifests into
 * `packages/test-fixtures/src/golden-frames/`. The video needs the pinned
 * FFmpeg of `KADRION_FFMPEG` and `KADRION_FFPROBE`. It refuses
 * to write anything unless the environment is the pinned container (D26.2)
 * without a network (D28.9);
 * the diff of the images is reviewed like code. Self-contained, because it
 * runs with `--experimental-strip-types`, which resolves no `.js` to `.ts`.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';

import {
  environmentManifest,
  goldenRefusal,
  launchChromium,
  renderFrames,
  sha256,
} from '@kadrion/producer';
import {
  ALPHA_FIXTURE,
  alphaComposition,
  alphaGoldenTimestamps,
  clearComposition,
  clearGoldenTimestamps,
  cornersComposition,
  cornersGoldenTimestamps,
  framedTextComposition,
  framedTextGoldenTimestamps,
  generateElementMediaAssets,
  generatePlacedHtmlAssets,
  generateNumeralFontAsset,
  generateProportionalFontAsset,
  generateReferenceAssets,
  generateSvgAsset,
  goldenTimestamps,
  motionPathComposition,
  motionPathGoldenTimestamps,
  numberComposition,
  numberGoldenTimestamps,
  referenceComposition,
  captionsComposition,
  compositingComposition,
  compositingGoldenTimestamps,
  captionsGoldenTimestamps,
  captionsMotionComposition,
  captionsMotionGoldenTimestamps,
  clipTransitionsComposition,
  clipTransitionsGoldenTimestamps,
  easingComposition,
  easingGoldenTimestamps,
  effectsComposition,
  effectsGoldenTimestamps,
  effectsSvgComposition,
  effectsSvgGoldenTimestamps,
  focusComposition,
  focusGoldenTimestamps,
  GREEN_SCREEN_FIXTURE,
  motionComposition,
  motionGoldenTimestamps,
  nestedComposition,
  nestedGoldenTimestamps,
  comparisonComposition,
  comparisonGoldenTimestamps,
  customHtmlComposition,
  customHtmlGoldenTimestamps,
  speedComposition,
  speedGoldenTimestamps,
  elementMediaComposition,
  elementMediaGoldenTimestamps,
  placedHtmlComposition,
  placedHtmlGoldenTimestamps,
  elementsComposition,
  elementsGoldenTimestamps,
  shapesComposition,
  shapesGoldenTimestamps,
  headsComposition,
  headsGoldenTimestamps,
  svgComposition,
  svgGoldenTimestamps,
  textComposition,
  textGoldenTimestamps,
  transitionsComposition,
  transitionsGoldenTimestamps,
  VIDEO_FIXTURE,
  VIDEO_SOUND_FIXTURE,
  videoComposition,
  videoGoldenTimestamps,
} from '@kadrion/test-fixtures';

import {
  makeGreenScreenFixture,
  makeAlphaFixture,
  makeVideoFixture,
  makeVideoSoundFixture,
} from './video-fixture.ts';

const directory = fileURLToPath(
  new URL('../../packages/test-fixtures/src/golden-frames/', import.meta.url),
);
const assets = Object.fromEntries(
  [
    ...generateReferenceAssets(),
    ...generateElementMediaAssets(),
    ...generatePlacedHtmlAssets(),
    generateSvgAsset(),
    generateProportionalFontAsset(),
    generateNumeralFontAsset(),
  ].map((asset) => [asset.id, asset]),
);

const chromium = await launchChromium();
try {
  const environment = environmentManifest(chromium.reportedVersion, { width: 1080, height: 1920 });
  const refusal = goldenRefusal(environment);
  const ffmpegPath = process.env.KADRION_FFMPEG;
  const ffprobePath = process.env.KADRION_FFPROBE;
  if (refusal !== null) {
    console.error(`Refusing to write golden frames: ${refusal}.`);
    process.exitCode = 1;
  } else if (ffmpegPath === undefined || ffprobePath === undefined) {
    console.error(
      'Refusing to write golden frames: KADRION_FFMPEG and KADRION_FFPROBE are not set.',
    );
    process.exitCode = 1;
  } else {
    const result = await renderFrames({
      document: referenceComposition,
      resolveAsset: ({ id }) => assets[id] ?? null,
      timesUs: goldenTimestamps.map(({ timeUs }) => timeUs),
      chromium,
    });
    mkdirSync(directory, { recursive: true });
    const frames = result.frames.map(({ index, timeUs, png }) => {
      const file = `reference-${String(timeUs)}.png`;
      writeFileSync(join(directory, file), png);
      return { file, timeUs, index, sha256: sha256(png) };
    });
    const manifest = { render: result.manifest, environment, frames };
    writeFileSync(
      join(directory, 'reference.golden-frames.json'),
      `${JSON.stringify(manifest, null, 2)}\n`,
    );
    for (const frame of frames) console.log(`${frame.file} ${frame.sha256}`);

    // The second reference composition: video nodes, decoded by the pinned FFmpeg (D50.8).
    const video = await makeVideoFixture(ffmpegPath);
    const videoResult = await renderFrames({
      document: videoComposition,
      resolveAsset: ({ id }) =>
        id === VIDEO_FIXTURE.id
          ? { bytes: video, mediaType: VIDEO_FIXTURE.mediaType }
          : (assets[id] ?? null),
      timesUs: videoGoldenTimestamps.map(({ timeUs }) => timeUs),
      chromium,
      ffmpeg: { ffmpegPath, ffprobePath },
    });
    const videoFrames = videoResult.frames.map(({ index, timeUs, png }) => {
      const file = `video-${String(timeUs)}.png`;
      writeFileSync(join(directory, file), png);
      return { file, timeUs, index, sha256: sha256(png) };
    });
    writeFileSync(
      join(directory, 'video.golden-frames.json'),
      `${JSON.stringify({ render: videoResult.manifest, environment, frames: videoFrames }, null, 2)}\n`,
    );
    for (const frame of videoFrames) console.log(`${frame.file} ${frame.sha256}`);

    // The transitions composition: the middle of each effect and of the clip crossfade (D56).
    const transitionsResult = await renderFrames({
      document: transitionsComposition,
      resolveAsset: ({ id }) => assets[id] ?? null,
      timesUs: transitionsGoldenTimestamps.map(({ timeUs }) => timeUs),
      chromium,
    });
    const transitionFrames = transitionsResult.frames.map(({ index, timeUs, png }) => {
      const file = `transitions-${String(timeUs)}.png`;
      writeFileSync(join(directory, file), png);
      return { file, timeUs, index, sha256: sha256(png) };
    });
    writeFileSync(
      join(directory, 'transitions.golden-frames.json'),
      `${JSON.stringify({ render: transitionsResult.manifest, environment, frames: transitionFrames }, null, 2)}\n`,
    );
    for (const frame of transitionFrames) console.log(`${frame.file} ${frame.sha256}`);

    // The clip transitions composition: the middle of each kind between clips and scenes (D66).
    const clipTransitionsResult = await renderFrames({
      document: clipTransitionsComposition,
      resolveAsset: ({ id }) => assets[id] ?? null,
      timesUs: clipTransitionsGoldenTimestamps.map(({ timeUs }) => timeUs),
      chromium,
    });
    const clipTransitionFrames = clipTransitionsResult.frames.map(({ index, timeUs, png }) => {
      const file = `clip-transitions-${String(timeUs)}.png`;
      writeFileSync(join(directory, file), png);
      return { file, timeUs, index, sha256: sha256(png) };
    });
    writeFileSync(
      join(directory, 'clip-transitions.golden-frames.json'),
      `${JSON.stringify({ render: clipTransitionsResult.manifest, environment, frames: clipTransitionFrames }, null, 2)}\n`,
    );
    for (const frame of clipTransitionFrames) console.log(`${frame.file} ${frame.sha256}`);

    // The easing composition: eased motion of every kind, an eased slide, and an eased growth (D67).
    const easingResult = await renderFrames({
      document: easingComposition,
      resolveAsset: ({ id }) => assets[id] ?? null,
      timesUs: easingGoldenTimestamps.map(({ timeUs }) => timeUs),
      chromium,
    });
    const easingFrames = easingResult.frames.map(({ index, timeUs, png }) => {
      const file = `easing-${String(timeUs)}.png`;
      writeFileSync(join(directory, file), png);
      return { file, timeUs, index, sha256: sha256(png) };
    });
    writeFileSync(
      join(directory, 'easing.golden-frames.json'),
      `${JSON.stringify({ render: easingResult.manifest, environment, frames: easingFrames }, null, 2)}\n`,
    );
    for (const frame of easingFrames) console.log(`${frame.file} ${frame.sha256}`);

    // The captions composition: before the first word, words of both pages, and a pause (D57).
    const captionsResult = await renderFrames({
      document: captionsComposition,
      resolveAsset: ({ id }) => assets[id] ?? null,
      timesUs: captionsGoldenTimestamps.map(({ timeUs }) => timeUs),
      chromium,
    });
    const captionFrames = captionsResult.frames.map(({ index, timeUs, png }) => {
      const file = `captions-${String(timeUs)}.png`;
      writeFileSync(join(directory, file), png);
      return { file, timeUs, index, sha256: sha256(png) };
    });
    writeFileSync(
      join(directory, 'captions.golden-frames.json'),
      `${JSON.stringify({ render: captionsResult.manifest, environment, frames: captionFrames }, null, 2)}\n`,
    );
    for (const frame of captionFrames) console.log(`${frame.file} ${frame.sha256}`);

    // The focus composition: images and videos placed off their centre (D63).
    const focusResult = await renderFrames({
      document: focusComposition,
      resolveAsset: ({ id }) =>
        id === VIDEO_FIXTURE.id
          ? { bytes: video, mediaType: VIDEO_FIXTURE.mediaType }
          : (assets[id] ?? null),
      timesUs: focusGoldenTimestamps.map(({ timeUs }) => timeUs),
      chromium,
      ffmpeg: { ffmpegPath, ffprobePath },
    });
    const focusFrames = focusResult.frames.map(({ index, timeUs, png }) => {
      const file = `focus-${String(timeUs)}.png`;
      writeFileSync(join(directory, file), png);
      return { file, timeUs, index, sha256: sha256(png) };
    });
    writeFileSync(
      join(directory, 'focus.golden-frames.json'),
      `${JSON.stringify({ render: focusResult.manifest, environment, frames: focusFrames }, null, 2)}\n`,
    );
    for (const frame of focusFrames) console.log(`${frame.file} ${frame.sha256}`);

    // The motion composition: rotation, origin, crop, and corner radius (D68).
    const motionResult = await renderFrames({
      document: motionComposition,
      resolveAsset: ({ id }) =>
        id === VIDEO_FIXTURE.id
          ? { bytes: video, mediaType: VIDEO_FIXTURE.mediaType }
          : (assets[id] ?? null),
      timesUs: motionGoldenTimestamps.map(({ timeUs }) => timeUs),
      chromium,
      ffmpeg: { ffmpegPath, ffprobePath },
    });
    const motionFrames = motionResult.frames.map(({ index, timeUs, png }) => {
      const file = `motion-${String(timeUs)}.png`;
      writeFileSync(join(directory, file), png);
      return { file, timeUs, index, sha256: sha256(png) };
    });
    writeFileSync(
      join(directory, 'motion.golden-frames.json'),
      `${JSON.stringify({ render: motionResult.manifest, environment, frames: motionFrames }, null, 2)}\n`,
    );
    for (const frame of motionFrames) console.log(`${frame.file} ${frame.sha256}`);

    // The text composition: a stroke, a shadow, a box, and fragments of every unit and order (D69).
    const textResult = await renderFrames({
      document: textComposition,
      resolveAsset: ({ id }) => assets[id] ?? null,
      timesUs: textGoldenTimestamps.map(({ timeUs }) => timeUs),
      chromium,
    });
    const textFrames = textResult.frames.map(({ index, timeUs, png }) => {
      const file = `text-${String(timeUs)}.png`;
      writeFileSync(join(directory, file), png);
      return { file, timeUs, index, sha256: sha256(png) };
    });
    writeFileSync(
      join(directory, 'text.golden-frames.json'),
      `${JSON.stringify({ render: textResult.manifest, environment, frames: textFrames }, null, 2)}
`,
    );
    for (const frame of textFrames) console.log(`${frame.file} ${frame.sha256}`);

    // The animated captions composition: entrances, a highlight that moves, and an exit (D70).
    const captionsMotionResult = await renderFrames({
      document: captionsMotionComposition,
      resolveAsset: ({ id }) => assets[id] ?? null,
      timesUs: captionsMotionGoldenTimestamps.map(({ timeUs }) => timeUs),
      chromium,
    });
    const captionsMotionFrames = captionsMotionResult.frames.map(({ index, timeUs, png }) => {
      const file = `captions-motion-${String(timeUs)}.png`;
      writeFileSync(join(directory, file), png);
      return { file, timeUs, index, sha256: sha256(png) };
    });
    writeFileSync(
      join(directory, 'captions-motion.golden-frames.json'),
      `${JSON.stringify({ render: captionsMotionResult.manifest, environment, frames: captionsMotionFrames }, null, 2)}\n`,
    );
    for (const frame of captionsMotionFrames) console.log(`${frame.file} ${frame.sha256}`);

    // The effects composition: every kind over an image, a text, and a video, and the blur dissolve (D71).
    const effectsResult = await renderFrames({
      document: effectsComposition,
      resolveAsset: ({ id }) =>
        id === VIDEO_FIXTURE.id
          ? { bytes: video, mediaType: VIDEO_FIXTURE.mediaType }
          : (assets[id] ?? null),
      timesUs: effectsGoldenTimestamps.map(({ timeUs }) => timeUs),
      chromium,
      ffmpeg: { ffmpegPath, ffprobePath },
    });
    const effectsFrames = effectsResult.frames.map(({ index, timeUs, png }) => {
      const file = `effects-${String(timeUs)}.png`;
      writeFileSync(join(directory, file), png);
      return { file, timeUs, index, sha256: sha256(png) };
    });
    writeFileSync(
      join(directory, 'effects.golden-frames.json'),
      `${JSON.stringify({ render: effectsResult.manifest, environment, frames: effectsFrames }, null, 2)}\n`,
    );
    for (const frame of effectsFrames) console.log(`${frame.file} ${frame.sha256}`);

    // The SVG effects composition: every kind over an image, a text, and a video, and a key (D72).
    const green = await makeGreenScreenFixture(ffmpegPath);
    const effectsSvgResult = await renderFrames({
      document: effectsSvgComposition,
      resolveAsset: ({ id }) => {
        if (id === VIDEO_FIXTURE.id) return { bytes: video, mediaType: VIDEO_FIXTURE.mediaType };
        if (id === GREEN_SCREEN_FIXTURE.id) {
          return { bytes: green, mediaType: GREEN_SCREEN_FIXTURE.mediaType };
        }
        return assets[id] ?? null;
      },
      timesUs: effectsSvgGoldenTimestamps.map(({ timeUs }) => timeUs),
      chromium,
      ffmpeg: { ffmpegPath, ffprobePath },
    });
    const effectsSvgFrames = effectsSvgResult.frames.map(({ index, timeUs, png }) => {
      const file = `effects-svg-${String(timeUs)}.png`;
      writeFileSync(join(directory, file), png);
      return { file, timeUs, index, sha256: sha256(png) };
    });
    writeFileSync(
      join(directory, 'effects-svg.golden-frames.json'),
      `${JSON.stringify({ render: effectsSvgResult.manifest, environment, frames: effectsSvgFrames }, null, 2)}\n`,
    );
    for (const frame of effectsSvgFrames) console.log(`${frame.file} ${frame.sha256}`);

    // The composition of shapes: geometries, gradients, strokes, trims, and a morph (D73).
    const shapesResult = await renderFrames({
      document: shapesComposition,
      resolveAsset: ({ id }) => assets[id] ?? null,
      timesUs: shapesGoldenTimestamps.map(({ timeUs }) => timeUs),
      chromium,
    });
    const shapesFrames = shapesResult.frames.map(({ index, timeUs, png }) => {
      const file = `shapes-${String(timeUs)}.png`;
      writeFileSync(join(directory, file), png);
      return { file, timeUs, index, sha256: sha256(png) };
    });
    writeFileSync(
      join(directory, 'shapes.golden-frames.json'),
      `${JSON.stringify({ render: shapesResult.manifest, environment, frames: shapesFrames }, null, 2)}\n`,
    );
    for (const frame of shapesFrames) console.log(`${frame.file} ${frame.sha256}`);

    // The composition of heads: arrows, triangles, circles, and bars at the ends of strokes (D96.4).
    const headsResult = await renderFrames({
      document: headsComposition,
      resolveAsset: ({ id }) => assets[id] ?? null,
      timesUs: headsGoldenTimestamps.map(({ timeUs }) => timeUs),
      chromium,
    });
    const headsFrames = headsResult.frames.map(({ index, timeUs, png }) => {
      const file = `heads-${String(timeUs)}.png`;
      writeFileSync(join(directory, file), png);
      return { file, timeUs, index, sha256: sha256(png) };
    });
    writeFileSync(
      join(directory, 'heads.golden-frames.json'),
      `${JSON.stringify({ render: headsResult.manifest, environment, frames: headsFrames }, null, 2)}\n`,
    );
    for (const frame of headsFrames) console.log(`${frame.file} ${frame.sha256}`);

    // The SVG composition: an SVG asset shown as an image, and its shapes (D74).
    const svgResult = await renderFrames({
      document: svgComposition,
      resolveAsset: ({ id }) => assets[id] ?? null,
      timesUs: svgGoldenTimestamps.map(({ timeUs }) => timeUs),
      chromium,
    });
    const svgFrames = svgResult.frames.map(({ index, timeUs, png }) => {
      const file = `svg-${String(timeUs)}.png`;
      writeFileSync(join(directory, file), png);
      return { file, timeUs, index, sha256: sha256(png) };
    });
    writeFileSync(
      join(directory, 'svg.golden-frames.json'),
      `${JSON.stringify({ render: svgResult.manifest, environment, frames: svgFrames }, null, 2)}\n`,
    );
    for (const frame of svgFrames) console.log(`${frame.file} ${frame.sha256}`);

    // The composition of compositing: blend modes, masks, and mattes (D75).
    const compositingResult = await renderFrames({
      document: compositingComposition,
      resolveAsset: ({ id }) => assets[id] ?? null,
      timesUs: compositingGoldenTimestamps.map(({ timeUs }) => timeUs),
      chromium,
    });
    const compositingFrames = compositingResult.frames.map(({ index, timeUs, png }) => {
      const file = `compositing-${String(timeUs)}.png`;
      writeFileSync(join(directory, file), png);
      return { file, timeUs, index, sha256: sha256(png) };
    });
    writeFileSync(
      join(directory, 'compositing.golden-frames.json'),
      `${JSON.stringify({ render: compositingResult.manifest, environment, frames: compositingFrames }, null, 2)}\n`,
    );
    for (const frame of compositingFrames) console.log(`${frame.file} ${frame.sha256}`);

    // The nested composition: definitions placed by instances (D76).
    const nestedResult = await renderFrames({
      document: nestedComposition,
      resolveAsset: ({ id }) => assets[id] ?? null,
      timesUs: nestedGoldenTimestamps.map(({ timeUs }) => timeUs),
      chromium,
    });
    const nestedFrames = nestedResult.frames.map(({ index, timeUs, png }) => {
      const file = `nested-${String(timeUs)}.png`;
      writeFileSync(join(directory, file), png);
      return { file, timeUs, index, sha256: sha256(png) };
    });
    writeFileSync(
      join(directory, 'nested.golden-frames.json'),
      `${JSON.stringify({ render: nestedResult.manifest, environment, frames: nestedFrames }, null, 2)}\n`,
    );
    for (const frame of nestedFrames) console.log(`${frame.file} ${frame.sha256}`);

    // The elements: definitions with templates, instantiated with each instance's values (D77).
    const elementsResult = await renderFrames({
      document: elementsComposition,
      resolveAsset: ({ id }) => assets[id] ?? null,
      timesUs: elementsGoldenTimestamps.map(({ timeUs }) => timeUs),
      chromium,
    });
    const elementsFrames = elementsResult.frames.map(({ index, timeUs, png }) => {
      const file = `elements-${String(timeUs)}.png`;
      writeFileSync(join(directory, file), png);
      return { file, timeUs, index, sha256: sha256(png) };
    });
    writeFileSync(
      join(directory, 'elements.golden-frames.json'),
      `${JSON.stringify({ render: elementsResult.manifest, environment, frames: elementsFrames }, null, 2)}\n`,
    );
    for (const frame of elementsFrames) console.log(`${frame.file} ${frame.sha256}`);

    // An element with the host's media: photos, sounds, and cued titles per instance (D104).
    const elementMediaResult = await renderFrames({
      document: elementMediaComposition,
      resolveAsset: ({ id }) => assets[id] ?? null,
      timesUs: elementMediaGoldenTimestamps.map(({ timeUs }) => timeUs),
      chromium,
    });
    const elementMediaFrames = elementMediaResult.frames.map(({ index, timeUs, png }) => {
      const file = `element-media-${String(timeUs)}.png`;
      writeFileSync(join(directory, file), png);
      return { file, timeUs, index, sha256: sha256(png) };
    });
    writeFileSync(
      join(directory, 'element-media.golden-frames.json'),
      `${JSON.stringify({ render: elementMediaResult.manifest, environment, frames: elementMediaFrames }, null, 2)}\n`,
    );
    for (const frame of elementMediaFrames) console.log(`${frame.file} ${frame.sha256}`);

    // Custom HTML in a definition: a chart placed twice with other data and beats (D104.4).
    const placedHtmlResult = await renderFrames({
      document: placedHtmlComposition,
      resolveAsset: ({ id }) => assets[id] ?? null,
      timesUs: placedHtmlGoldenTimestamps.map(({ timeUs }) => timeUs),
      chromium,
    });
    const placedHtmlFrames = placedHtmlResult.frames.map(({ index, timeUs, png }) => {
      const file = `placed-html-${String(timeUs)}.png`;
      writeFileSync(join(directory, file), png);
      return { file, timeUs, index, sha256: sha256(png) };
    });
    writeFileSync(
      join(directory, 'placed-html.golden-frames.json'),
      `${JSON.stringify({ render: placedHtmlResult.manifest, environment, frames: placedHtmlFrames }, null, 2)}\n`,
    );
    for (const frame of placedHtmlFrames) console.log(`${frame.file} ${frame.sha256}`);

    // Custom HTML for AI authors: CSS animations and script on the managed clock (D78).
    const customHtmlResult = await renderFrames({
      document: customHtmlComposition,
      resolveAsset: ({ id }) => assets[id] ?? null,
      timesUs: customHtmlGoldenTimestamps.map(({ timeUs }) => timeUs),
      chromium,
    });
    const customHtmlFrames = customHtmlResult.frames.map(({ index, timeUs, png }) => {
      const file = `custom-html-${String(timeUs)}.png`;
      writeFileSync(join(directory, file), png);
      return { file, timeUs, index, sha256: sha256(png) };
    });
    writeFileSync(
      join(directory, 'custom-html.golden-frames.json'),
      `${JSON.stringify({ render: customHtmlResult.manifest, environment, frames: customHtmlFrames }, null, 2)}\n`,
    );
    for (const frame of customHtmlFrames) console.log(`${frame.file} ${frame.sha256}`);

    // Clips at another speed, frozen, and reversed: the video with sound of D52.7 (D82).
    const videoSound = await makeVideoSoundFixture(ffmpegPath);
    const speedResult = await renderFrames({
      document: speedComposition,
      resolveAsset: ({ id }) =>
        id === VIDEO_SOUND_FIXTURE.id
          ? { bytes: videoSound, mediaType: VIDEO_SOUND_FIXTURE.mediaType }
          : (assets[id] ?? null),
      timesUs: speedGoldenTimestamps.map(({ timeUs }) => timeUs),
      chromium,
      ffmpeg: { ffmpegPath, ffprobePath },
    });
    const speedFrames = speedResult.frames.map(({ index, timeUs, png }) => {
      const file = `speed-${String(timeUs)}.png`;
      writeFileSync(join(directory, file), png);
      return { file, timeUs, index, sha256: sha256(png) };
    });
    writeFileSync(
      join(directory, 'speed.golden-frames.json'),
      `${JSON.stringify({ render: speedResult.manifest, environment, frames: speedFrames }, null, 2)}\n`,
    );
    for (const frame of speedFrames) console.log(`${frame.file} ${frame.sha256}`);

    // Texts in frames and captions broken by width, in the proportional font (D83).
    const framedTextResult = await renderFrames({
      document: framedTextComposition,
      resolveAsset: ({ id }) => assets[id] ?? null,
      timesUs: framedTextGoldenTimestamps.map(({ timeUs }) => timeUs),
      chromium,
    });
    const framedTextFrames = framedTextResult.frames.map(({ index, timeUs, png }) => {
      const file = `framed-text-${String(timeUs)}.png`;
      writeFileSync(join(directory, file), png);
      return { file, timeUs, index, sha256: sha256(png) };
    });
    writeFileSync(
      join(directory, 'framed-text.golden-frames.json'),
      `${JSON.stringify({ render: framedTextResult.manifest, environment, frames: framedTextFrames }, null, 2)}\n`,
    );
    for (const frame of framedTextFrames) console.log(`${frame.file} ${frame.sha256}`);

    // The transparent clear: what no node covers stays alpha in the frames (D89.2).
    const clearResult = await renderFrames({
      document: clearComposition,
      resolveAsset: ({ id }) => assets[id] ?? null,
      timesUs: clearGoldenTimestamps.map(({ timeUs }) => timeUs),
      chromium,
    });
    const clearFrames = clearResult.frames.map(({ index, timeUs, png }) => {
      const file = `clear-${String(timeUs)}.png`;
      writeFileSync(join(directory, file), png);
      return { file, timeUs, index, sha256: sha256(png) };
    });
    writeFileSync(
      join(directory, 'clear.golden-frames.json'),
      `${JSON.stringify({ render: clearResult.manifest, environment, frames: clearFrames }, null, 2)}\n`,
    );
    for (const frame of clearFrames) console.log(`${frame.file} ${frame.sha256}`);

    // The four corners of a node: a homography of its box (D91.1).
    const cornersResult = await renderFrames({
      document: cornersComposition,
      resolveAsset: ({ id }) => assets[id] ?? null,
      timesUs: cornersGoldenTimestamps.map(({ timeUs }) => timeUs),
      chromium,
    });
    const cornersFrames = cornersResult.frames.map(({ index, timeUs, png }) => {
      const file = `corners-${String(timeUs)}.png`;
      writeFileSync(join(directory, file), png);
      return { file, timeUs, index, sha256: sha256(png) };
    });
    writeFileSync(
      join(directory, 'corners.golden-frames.json'),
      `${JSON.stringify({ render: cornersResult.manifest, environment, frames: cornersFrames }, null, 2)}\n`,
    );
    for (const frame of cornersFrames) console.log(`${frame.file} ${frame.sha256}`);

    // A motion path: curved position keyframes, a node turned to its path (D94.1).
    const motionPathResult = await renderFrames({
      document: motionPathComposition,
      resolveAsset: ({ id }) => assets[id] ?? null,
      timesUs: motionPathGoldenTimestamps.map(({ timeUs }) => timeUs),
      chromium,
    });
    const motionPathFrames = motionPathResult.frames.map(({ index, timeUs, png }) => {
      const file = `motion-path-${String(timeUs)}.png`;
      writeFileSync(join(directory, file), png);
      return { file, timeUs, index, sha256: sha256(png) };
    });
    writeFileSync(
      join(directory, 'motion-path.golden-frames.json'),
      `${JSON.stringify({ render: motionPathResult.manifest, environment, frames: motionPathFrames }, null, 2)}\n`,
    );
    for (const frame of motionPathFrames) console.log(`${frame.file} ${frame.sha256}`);

    // A number in a text: its digits in cells, its box that of its widest text (D91.2).
    const numberResult = await renderFrames({
      document: numberComposition,
      resolveAsset: ({ id }) => assets[id] ?? null,
      timesUs: numberGoldenTimestamps.map(({ timeUs }) => timeUs),
      chromium,
    });
    const numberFrames = numberResult.frames.map(({ index, timeUs, png }) => {
      const file = `number-${String(timeUs)}.png`;
      writeFileSync(join(directory, file), png);
      return { file, timeUs, index, sha256: sha256(png) };
    });
    writeFileSync(
      join(directory, 'number.golden-frames.json'),
      `${JSON.stringify({ render: numberResult.manifest, environment, frames: numberFrames }, null, 2)}\n`,
    );
    for (const frame of numberFrames) console.log(`${frame.file} ${frame.sha256}`);

    // A video node with alpha from a second video asset: the matte of D99.2 (D99).
    const matte = await makeAlphaFixture(ffmpegPath);
    const alphaResult = await renderFrames({
      document: alphaComposition,
      resolveAsset: ({ id }) =>
        id === VIDEO_FIXTURE.id
          ? { bytes: video, mediaType: VIDEO_FIXTURE.mediaType }
          : id === ALPHA_FIXTURE.id
            ? { bytes: matte, mediaType: ALPHA_FIXTURE.mediaType }
            : (assets[id] ?? null),
      timesUs: alphaGoldenTimestamps.map(({ timeUs }) => timeUs),
      chromium,
      ffmpeg: { ffmpegPath, ffprobePath },
    });
    const alphaFrames = alphaResult.frames.map(({ index, timeUs, png }) => {
      const file = `alpha-${String(timeUs)}.png`;
      writeFileSync(join(directory, file), png);
      return { file, timeUs, index, sha256: sha256(png) };
    });
    writeFileSync(
      join(directory, 'alpha.golden-frames.json'),
      `${JSON.stringify({ render: alphaResult.manifest, environment, frames: alphaFrames }, null, 2)}\n`,
    );
    for (const frame of alphaFrames) console.log(`${frame.file} ${frame.sha256}`);

    // Videos in a definition: one element of four videos placed four times (D104.3).
    const comparisonVideos: Record<string, { bytes: Uint8Array; mediaType: string }> = {
      [VIDEO_FIXTURE.id]: { bytes: video, mediaType: VIDEO_FIXTURE.mediaType },
      [ALPHA_FIXTURE.id]: { bytes: matte, mediaType: ALPHA_FIXTURE.mediaType },
      [GREEN_SCREEN_FIXTURE.id]: { bytes: green, mediaType: GREEN_SCREEN_FIXTURE.mediaType },
      [VIDEO_SOUND_FIXTURE.id]: { bytes: videoSound, mediaType: VIDEO_SOUND_FIXTURE.mediaType },
    };
    const comparisonResult = await renderFrames({
      document: comparisonComposition,
      resolveAsset: ({ id }) => comparisonVideos[id] ?? assets[id] ?? null,
      timesUs: comparisonGoldenTimestamps.map(({ timeUs }) => timeUs),
      chromium,
      ffmpeg: { ffmpegPath, ffprobePath },
    });
    const comparisonFrames = comparisonResult.frames.map(({ index, timeUs, png }) => {
      const file = `comparison-${String(timeUs)}.png`;
      writeFileSync(join(directory, file), png);
      return { file, timeUs, index, sha256: sha256(png) };
    });
    writeFileSync(
      join(directory, 'comparison.golden-frames.json'),
      `${JSON.stringify({ render: comparisonResult.manifest, environment, frames: comparisonFrames }, null, 2)}\n`,
    );
    for (const frame of comparisonFrames) console.log(`${frame.file} ${frame.sha256}`);
  }
} finally {
  await chromium.browser.close();
}
