/**
 * The assets of the reference composition, generated from code (D27.5): no
 * binary asset is committed, and the bytes are the same on every platform
 * because every generator uses integer arithmetic and no platform API.
 * `reference.json` pins their SHA-256; `tests/repo/fixture-assets.test.ts`
 * fails when a generator and a hash drift apart.
 */
import { generateAudio } from './audio.js';
import { generateChartData, generateChartLibrary, generateSeries } from './custom-html.js';
import { generateFont, generateNumeralFont, generateProportionalFont } from './font.js';
import { generateImage } from './image.js';
import { generateSvg } from './svg.js';

export { AUDIO_SAMPLE_RATE, AUDIO_SECONDS } from './audio.js';
export { CHART_DATA, CHART_LIBRARY, PLACED_SERIES } from './custom-html.js';
export {
  FONT_FAMILY_NAME,
  FONT_GLYPHS,
  FONT_NOTDEF_ADVANCE,
  FONT_UNITS_PER_EM,
  generateNumeralFont,
  generateProportionalFont,
  NUMERAL_FONT_ADVANCES,
  NUMERAL_FONT_FAMILY_NAME,
  NUMERAL_FONT_GLYPHS,
  PROPORTIONAL_FONT_ADVANCES,
  PROPORTIONAL_FONT_FAMILY_NAME,
  PROPORTIONAL_FONT_GLYPHS,
} from './font.js';
export type { FixtureFontCmap } from './font.js';
export { IMAGE_SIZE } from './image.js';
export { fixtureSine, generateSoundFixture, SOUND_FIXTURES, SOUND_SAMPLE_RATE } from './sounds.js';
export type { SoundFixture } from './sounds.js';
export { SVG_BADGE, SVG_BADGE_SIZE } from './svg.js';
export {
  ALPHA_FIXTURE,
  ALPHA_FIXTURE_SOURCE,
  alphaFixtureArguments,
  GREEN_SCREEN_FIXTURE,
  greenScreenFixtureArguments,
  HIDDEN_COLOUR_FIXTURE,
  hiddenColourFixtureArguments,
  ROTATED_VIDEO_FIXTURES,
  rotatedVideoFixtureArguments,
  TILTED_VIDEO_FIXTURE,
  VIDEO_FIXTURE,
  VIDEO_SOUND_FIXTURE,
  videoFixtureArguments,
  videoSoundFixtureArguments,
} from './video.js';
export type { RotatedVideoFixture } from './video.js';

/** The bytes of one asset of the reference composition and the media type a host serves them with. */
export interface FixtureAsset {
  readonly id: string;
  readonly mediaType: string;
  readonly bytes: Uint8Array;
}

/** Fresh bytes on every call, so that no consumer can change what another one sees. */
export function generateReferenceAssets(): readonly FixtureAsset[] {
  return [
    { id: 'asset-image', mediaType: 'image/png', bytes: generateImage() },
    { id: 'asset-audio', mediaType: 'audio/wav', bytes: generateAudio() },
    { id: 'asset-font', mediaType: 'font/ttf', bytes: generateFont() },
  ];
}

/**
 * The other photos and sounds that the composition of element media places
 * (D104.11), apart from the reference assets: two images whose quadrants are
 * turned by one and two places, and the tones of 960 Hz and 240 Hz. Fresh
 * bytes on every call.
 */
export function generateElementMediaAssets(): readonly FixtureAsset[] {
  return [
    { id: 'asset-photo-b', mediaType: 'image/png', bytes: generateImage(1) },
    { id: 'asset-photo-c', mediaType: 'image/png', bytes: generateImage(2) },
    { id: 'asset-tone-b', mediaType: 'audio/wav', bytes: generateAudio(50) },
    { id: 'asset-tone-c', mediaType: 'audio/wav', bytes: generateAudio(200) },
  ];
}

/**
 * The SVG asset of the composition of SVG assets (D74), apart from the
 * reference assets: fresh bytes on every call.
 */
export function generateSvgAsset(): FixtureAsset {
  return { id: 'asset-svg', mediaType: 'image/svg+xml', bytes: generateSvg() };
}

/**
 * The data and script assets of the composition of Custom HTML assets
 * (D94.3), apart from the reference assets: fresh bytes on every call.
 */
export function generateCustomHtmlAssets(): readonly FixtureAsset[] {
  return [
    { id: 'asset-chart-data', mediaType: 'application/json', bytes: generateChartData() },
    { id: 'asset-chart-library', mediaType: 'text/javascript', bytes: generateChartLibrary() },
  ];
}

/**
 * The data assets of the composition of placed Custom HTML (D104.4,
 * D104.11), apart from the reference assets: the two series of
 * `PLACED_SERIES`, fresh bytes on every call.
 */
export function generatePlacedHtmlAssets(): readonly FixtureAsset[] {
  return [
    {
      id: 'asset-series-a',
      mediaType: 'application/json',
      bytes: generateSeries('asset-series-a'),
    },
    {
      id: 'asset-series-b',
      mediaType: 'application/json',
      bytes: generateSeries('asset-series-b'),
    },
  ];
}

/**
 * The proportional font of the framed-text composition (D83), apart from the
 * reference assets: the bytes of `generateProportionalFont`, fresh on every
 * call.
 */
export function generateProportionalFontAsset(): FixtureAsset {
  return {
    id: 'asset-font-proportional',
    mediaType: 'font/ttf',
    bytes: generateProportionalFont(),
  };
}

/**
 * The numeral font of the number composition (D91.2), apart from the
 * reference assets: the bytes of `generateNumeralFont`, fresh on every call.
 */
export function generateNumeralFontAsset(): FixtureAsset {
  return { id: 'asset-font-numerals', mediaType: 'font/ttf', bytes: generateNumeralFont() };
}
