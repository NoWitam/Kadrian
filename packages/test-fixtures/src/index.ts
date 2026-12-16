/**
 * @kadrion/test-fixtures — reference compositions and golden frames.
 *
 * Pure data without `@kadrion/*` dependencies (D12). Documents are exported as
 * `unknown` so that every consumer goes through `validateComposition`, and they
 * are deeply frozen because all consumers share the same module instance.
 *
 * The asset hashes are the SHA-256 of the bytes that `generateReferenceAssets`
 * makes (D14, D27.5); no binary asset is committed. The Custom HTML element
 * speaks protocol version 1 of D23.3.
 */
import captions from './compositions/captions.json' with { type: 'json' };
import expectedRender from './compositions/reference.expected-render.json' with { type: 'json' };
import expectedStates from './compositions/reference.expected-state.json' with { type: 'json' };
import lifetimeExpectations from './compositions/lifetime.expected.json' with { type: 'json' };
import lifetime from './compositions/lifetime.json' with { type: 'json' };
import migrationAfter from './compositions/migration-0-1-to-0-2.after.json' with { type: 'json' };
import migrationBefore from './compositions/migration-0-1-to-0-2.before.json' with { type: 'json' };
import migration03After from './compositions/migration-0-2-to-0-3.after.json' with { type: 'json' };
import migration03Before from './compositions/migration-0-2-to-0-3.before.json' with { type: 'json' };
import migration04After from './compositions/migration-0-3-to-0-4.after.json' with { type: 'json' };
import migration04Before from './compositions/migration-0-3-to-0-4.before.json' with { type: 'json' };
import migration05After from './compositions/migration-0-4-to-0-5.after.json' with { type: 'json' };
import migration05Before from './compositions/migration-0-4-to-0-5.before.json' with { type: 'json' };
import migration06After from './compositions/migration-0-5-to-0-6.after.json' with { type: 'json' };
import migration06Before from './compositions/migration-0-5-to-0-6.before.json' with { type: 'json' };
import migration07After from './compositions/migration-0-6-to-0-7.after.json' with { type: 'json' };
import migration07Before from './compositions/migration-0-6-to-0-7.before.json' with { type: 'json' };
import migration08After from './compositions/migration-0-7-to-0-8.after.json' with { type: 'json' };
import migration08Before from './compositions/migration-0-7-to-0-8.before.json' with { type: 'json' };
import migration09After from './compositions/migration-0-8-to-0-9.after.json' with { type: 'json' };
import migration09Before from './compositions/migration-0-8-to-0-9.before.json' with { type: 'json' };
import migration10After from './compositions/migration-0-9-to-0-10.after.json' with { type: 'json' };
import migration10Before from './compositions/migration-0-9-to-0-10.before.json' with { type: 'json' };
import migration11After from './compositions/migration-0-10-to-0-11.after.json' with { type: 'json' };
import migration11Before from './compositions/migration-0-10-to-0-11.before.json' with { type: 'json' };
import migration12After from './compositions/migration-0-11-to-0-12.after.json' with { type: 'json' };
import migration12Before from './compositions/migration-0-11-to-0-12.before.json' with { type: 'json' };
import migration13After from './compositions/migration-0-12-to-0-13.after.json' with { type: 'json' };
import migration13Before from './compositions/migration-0-12-to-0-13.before.json' with { type: 'json' };
import migration14After from './compositions/migration-0-13-to-0-14.after.json' with { type: 'json' };
import migration14Before from './compositions/migration-0-13-to-0-14.before.json' with { type: 'json' };
import migration15After from './compositions/migration-0-14-to-0-15.after.json' with { type: 'json' };
import migration15Before from './compositions/migration-0-14-to-0-15.before.json' with { type: 'json' };
import migration16After from './compositions/migration-0-15-to-0-16.after.json' with { type: 'json' };
import migration16Before from './compositions/migration-0-15-to-0-16.before.json' with { type: 'json' };
import migration17After from './compositions/migration-0-16-to-0-17.after.json' with { type: 'json' };
import migration17Before from './compositions/migration-0-16-to-0-17.before.json' with { type: 'json' };
import migration18After from './compositions/migration-0-17-to-0-18.after.json' with { type: 'json' };
import migration18Before from './compositions/migration-0-17-to-0-18.before.json' with { type: 'json' };
import migration19After from './compositions/migration-0-18-to-0-19.after.json' with { type: 'json' };
import migration19Before from './compositions/migration-0-18-to-0-19.before.json' with { type: 'json' };
import migration20After from './compositions/migration-0-19-to-0-20.after.json' with { type: 'json' };
import migration20Before from './compositions/migration-0-19-to-0-20.before.json' with { type: 'json' };
import migration21After from './compositions/migration-0-20-to-0-21.after.json' with { type: 'json' };
import migration21Before from './compositions/migration-0-20-to-0-21.before.json' with { type: 'json' };
import migration22After from './compositions/migration-0-21-to-0-22.after.json' with { type: 'json' };
import migration22Before from './compositions/migration-0-21-to-0-22.before.json' with { type: 'json' };
import migration23After from './compositions/migration-0-22-to-0-23.after.json' with { type: 'json' };
import migration23Before from './compositions/migration-0-22-to-0-23.before.json' with { type: 'json' };
import migration24After from './compositions/migration-0-23-to-0-24.after.json' with { type: 'json' };
import migration24Before from './compositions/migration-0-23-to-0-24.before.json' with { type: 'json' };
import migration25After from './compositions/migration-0-24-to-0-25.after.json' with { type: 'json' };
import migration25Before from './compositions/migration-0-24-to-0-25.before.json' with { type: 'json' };
import migration26After from './compositions/migration-0-25-to-0-26.after.json' with { type: 'json' };
import migration26Before from './compositions/migration-0-25-to-0-26.before.json' with { type: 'json' };
import migration27After from './compositions/migration-0-26-to-0-27.after.json' with { type: 'json' };
import migration27Before from './compositions/migration-0-26-to-0-27.before.json' with { type: 'json' };
import migration28After from './compositions/migration-0-27-to-0-28.after.json' with { type: 'json' };
import migration28Before from './compositions/migration-0-27-to-0-28.before.json' with { type: 'json' };
import migration29After from './compositions/migration-0-28-to-0-29.after.json' with { type: 'json' };
import migration29Before from './compositions/migration-0-28-to-0-29.before.json' with { type: 'json' };
import migration30After from './compositions/migration-0-29-to-0-30.after.json' with { type: 'json' };
import migration30Before from './compositions/migration-0-29-to-0-30.before.json' with { type: 'json' };
import migration31After from './compositions/migration-0-30-to-0-31.after.json' with { type: 'json' };
import migration31Before from './compositions/migration-0-30-to-0-31.before.json' with { type: 'json' };
import migration32After from './compositions/migration-0-31-to-0-32.after.json' with { type: 'json' };
import migration32Before from './compositions/migration-0-31-to-0-32.before.json' with { type: 'json' };
import migration33After from './compositions/migration-0-32-to-0-33.after.json' with { type: 'json' };
import migration33Before from './compositions/migration-0-32-to-0-33.before.json' with { type: 'json' };
import migration34After from './compositions/migration-0-33-to-0-34.after.json' with { type: 'json' };
import migration35After from './compositions/migration-0-34-to-0-35.after.json' with { type: 'json' };
import migration34Before from './compositions/migration-0-33-to-0-34.before.json' with { type: 'json' };
import migration35Before from './compositions/migration-0-34-to-0-35.before.json' with { type: 'json' };
import migration36After from './compositions/migration-0-35-to-0-36.after.json' with { type: 'json' };
import migration36Before from './compositions/migration-0-35-to-0-36.before.json' with { type: 'json' };
import migration37After from './compositions/migration-0-36-to-0-37.after.json' with { type: 'json' };
import migration37Before from './compositions/migration-0-36-to-0-37.before.json' with { type: 'json' };
import migration38After from './compositions/migration-0-37-to-0-38.after.json' with { type: 'json' };
import migration38Before from './compositions/migration-0-37-to-0-38.before.json' with { type: 'json' };
import migration39After from './compositions/migration-0-38-to-0-39.after.json' with { type: 'json' };
import migration39Before from './compositions/migration-0-38-to-0-39.before.json' with { type: 'json' };
import migration40After from './compositions/migration-0-39-to-0-40.after.json' with { type: 'json' };
import migration40Before from './compositions/migration-0-39-to-0-40.before.json' with { type: 'json' };
import nested from './compositions/nested.json' with { type: 'json' };
import customHtml from './compositions/custom-html.json' with { type: 'json' };
import elements from './compositions/elements.json' with { type: 'json' };
import elementMedia from './compositions/element-media.json' with { type: 'json' };
import comparison from './compositions/comparison.json' with { type: 'json' };
import placedHtml from './compositions/placed-html.json' with { type: 'json' };
import compositing from './compositions/compositing.json' with { type: 'json' };
import captionsMotion from './compositions/captions-motion.json' with { type: 'json' };
import effectsSvg from './compositions/effects-svg.json' with { type: 'json' };
import effects from './compositions/effects.json' with { type: 'json' };
import shapes from './compositions/shapes.json' with { type: 'json' };
import svg from './compositions/svg.json' with { type: 'json' };
import motion from './compositions/motion.json' with { type: 'json' };
import text from './compositions/text.json' with { type: 'json' };
import focus from './compositions/focus.json' with { type: 'json' };
import invalidCases from './compositions/reference.invalid.json' with { type: 'json' };
import reference from './compositions/reference.json' with { type: 'json' };
import scenes from './compositions/scenes.json' with { type: 'json' };
import repeatsExpected from './compositions/repeats.expected.json' with { type: 'json' };
import repeats from './compositions/repeats.json' with { type: 'json' };
import template from './compositions/template.json' with { type: 'json' };
import transitions from './compositions/transitions.json' with { type: 'json' };
import clipTransitions from './compositions/clip-transitions.json' with { type: 'json' };
import easing from './compositions/easing.json' with { type: 'json' };
import video from './compositions/video.json' with { type: 'json' };
import speed from './compositions/speed.json' with { type: 'json' };
import framedText from './compositions/framed-text.json' with { type: 'json' };
import clear from './compositions/clear.json' with { type: 'json' };
import corners from './compositions/corners.json' with { type: 'json' };
import motionPath from './compositions/motion-path.json' with { type: 'json' };
import customHtmlAssets from './compositions/custom-html-assets.json' with { type: 'json' };
import heads from './compositions/heads.json' with { type: 'json' };
import alpha from './compositions/alpha.json' with { type: 'json' };
import number from './compositions/number.json' with { type: 'json' };
import invalidCasesV01 from './compositions/reference.v0-1.invalid.json' with { type: 'json' };
import referenceV01 from './compositions/reference.v0-1.json' with { type: 'json' };
import invalidCasesV02 from './compositions/reference.v0-2.invalid.json' with { type: 'json' };
import referenceV02 from './compositions/reference.v0-2.json' with { type: 'json' };
import invalidCasesV03 from './compositions/reference.v0-3.invalid.json' with { type: 'json' };
import referenceV03 from './compositions/reference.v0-3.json' with { type: 'json' };
import invalidCasesV04 from './compositions/reference.v0-4.invalid.json' with { type: 'json' };
import referenceV04 from './compositions/reference.v0-4.json' with { type: 'json' };
import invalidCasesV05 from './compositions/reference.v0-5.invalid.json' with { type: 'json' };
import referenceV05 from './compositions/reference.v0-5.json' with { type: 'json' };
import invalidCasesV06 from './compositions/reference.v0-6.invalid.json' with { type: 'json' };
import referenceV06 from './compositions/reference.v0-6.json' with { type: 'json' };
import invalidCasesV07 from './compositions/reference.v0-7.invalid.json' with { type: 'json' };
import referenceV07 from './compositions/reference.v0-7.json' with { type: 'json' };
import invalidCasesV08 from './compositions/reference.v0-8.invalid.json' with { type: 'json' };
import referenceV08 from './compositions/reference.v0-8.json' with { type: 'json' };
import invalidCasesV09 from './compositions/reference.v0-9.invalid.json' with { type: 'json' };
import referenceV09 from './compositions/reference.v0-9.json' with { type: 'json' };
import invalidCasesV010 from './compositions/reference.v0-10.invalid.json' with { type: 'json' };
import referenceV010 from './compositions/reference.v0-10.json' with { type: 'json' };
import invalidCasesV011 from './compositions/reference.v0-11.invalid.json' with { type: 'json' };
import referenceV011 from './compositions/reference.v0-11.json' with { type: 'json' };
import invalidCasesV012 from './compositions/reference.v0-12.invalid.json' with { type: 'json' };
import referenceV012 from './compositions/reference.v0-12.json' with { type: 'json' };
import invalidCasesV013 from './compositions/reference.v0-13.invalid.json' with { type: 'json' };
import referenceV013 from './compositions/reference.v0-13.json' with { type: 'json' };
import invalidCasesV014 from './compositions/reference.v0-14.invalid.json' with { type: 'json' };
import referenceV014 from './compositions/reference.v0-14.json' with { type: 'json' };
import invalidCasesV015 from './compositions/reference.v0-15.invalid.json' with { type: 'json' };
import referenceV015 from './compositions/reference.v0-15.json' with { type: 'json' };
import invalidCasesV016 from './compositions/reference.v0-16.invalid.json' with { type: 'json' };
import referenceV016 from './compositions/reference.v0-16.json' with { type: 'json' };
import invalidCasesV017 from './compositions/reference.v0-17.invalid.json' with { type: 'json' };
import referenceV017 from './compositions/reference.v0-17.json' with { type: 'json' };
import invalidCasesV018 from './compositions/reference.v0-18.invalid.json' with { type: 'json' };
import referenceV018 from './compositions/reference.v0-18.json' with { type: 'json' };
import invalidCasesV019 from './compositions/reference.v0-19.invalid.json' with { type: 'json' };
import referenceV019 from './compositions/reference.v0-19.json' with { type: 'json' };
import invalidCasesV020 from './compositions/reference.v0-20.invalid.json' with { type: 'json' };
import referenceV020 from './compositions/reference.v0-20.json' with { type: 'json' };
import invalidCasesV021 from './compositions/reference.v0-21.invalid.json' with { type: 'json' };
import referenceV021 from './compositions/reference.v0-21.json' with { type: 'json' };
import invalidCasesV022 from './compositions/reference.v0-22.invalid.json' with { type: 'json' };
import referenceV022 from './compositions/reference.v0-22.json' with { type: 'json' };
import invalidCasesV023 from './compositions/reference.v0-23.invalid.json' with { type: 'json' };
import referenceV023 from './compositions/reference.v0-23.json' with { type: 'json' };
import invalidCasesV024 from './compositions/reference.v0-24.invalid.json' with { type: 'json' };
import referenceV024 from './compositions/reference.v0-24.json' with { type: 'json' };
import invalidCasesV025 from './compositions/reference.v0-25.invalid.json' with { type: 'json' };
import referenceV025 from './compositions/reference.v0-25.json' with { type: 'json' };
import invalidCasesV026 from './compositions/reference.v0-26.invalid.json' with { type: 'json' };
import referenceV026 from './compositions/reference.v0-26.json' with { type: 'json' };
import invalidCasesV027 from './compositions/reference.v0-27.invalid.json' with { type: 'json' };
import referenceV027 from './compositions/reference.v0-27.json' with { type: 'json' };
import invalidCasesV028 from './compositions/reference.v0-28.invalid.json' with { type: 'json' };
import referenceV028 from './compositions/reference.v0-28.json' with { type: 'json' };
import invalidCasesV029 from './compositions/reference.v0-29.invalid.json' with { type: 'json' };
import referenceV029 from './compositions/reference.v0-29.json' with { type: 'json' };
import invalidCasesV030 from './compositions/reference.v0-30.invalid.json' with { type: 'json' };
import referenceV030 from './compositions/reference.v0-30.json' with { type: 'json' };
import invalidCasesV031 from './compositions/reference.v0-31.invalid.json' with { type: 'json' };
import referenceV031 from './compositions/reference.v0-31.json' with { type: 'json' };
import invalidCasesV032 from './compositions/reference.v0-32.invalid.json' with { type: 'json' };
import referenceV032 from './compositions/reference.v0-32.json' with { type: 'json' };
import invalidCasesV033 from './compositions/reference.v0-33.invalid.json' with { type: 'json' };
import invalidCasesV034 from './compositions/reference.v0-34.invalid.json' with { type: 'json' };
import referenceV033 from './compositions/reference.v0-33.json' with { type: 'json' };
import referenceV034 from './compositions/reference.v0-34.json' with { type: 'json' };
import invalidCasesV035 from './compositions/reference.v0-35.invalid.json' with { type: 'json' };
import referenceV035 from './compositions/reference.v0-35.json' with { type: 'json' };
import invalidCasesV036 from './compositions/reference.v0-36.invalid.json' with { type: 'json' };
import referenceV036 from './compositions/reference.v0-36.json' with { type: 'json' };
import invalidCasesV037 from './compositions/reference.v0-37.invalid.json' with { type: 'json' };
import referenceV037 from './compositions/reference.v0-37.json' with { type: 'json' };
import invalidCasesV038 from './compositions/reference.v0-38.invalid.json' with { type: 'json' };
import referenceV038 from './compositions/reference.v0-38.json' with { type: 'json' };
import invalidCasesV039 from './compositions/reference.v0-39.invalid.json' with { type: 'json' };
import referenceV039 from './compositions/reference.v0-39.json' with { type: 'json' };

export {
  AUDIO_SAMPLE_RATE,
  AUDIO_SECONDS,
  FONT_FAMILY_NAME,
  FONT_GLYPHS,
  FONT_NOTDEF_ADVANCE,
  FONT_UNITS_PER_EM,
  fixtureSine,
  generateNumeralFont,
  generateNumeralFontAsset,
  generateProportionalFont,
  generateProportionalFontAsset,
  CHART_DATA,
  CHART_LIBRARY,
  generateCustomHtmlAssets,
  generateElementMediaAssets,
  generatePlacedHtmlAssets,
  PLACED_SERIES,
  generateReferenceAssets,
  generateSoundFixture,
  generateSvgAsset,
  IMAGE_SIZE,
  NUMERAL_FONT_ADVANCES,
  NUMERAL_FONT_FAMILY_NAME,
  NUMERAL_FONT_GLYPHS,
  PROPORTIONAL_FONT_ADVANCES,
  PROPORTIONAL_FONT_FAMILY_NAME,
  PROPORTIONAL_FONT_GLYPHS,
  SOUND_FIXTURES,
  SOUND_SAMPLE_RATE,
  SVG_BADGE,
  SVG_BADGE_SIZE,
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
} from './assets/index.js';
export type {
  FixtureAsset,
  FixtureFontCmap,
  RotatedVideoFixture,
  SoundFixture,
} from './assets/index.js';

/** One step of an RFC 6902 JSON Patch, restricted to `add`, `replace`, and `remove`. */
export interface FixturePatchOperation {
  readonly op: 'add' | 'replace' | 'remove';
  /** RFC 6901 JSON Pointer; a trailing `-` appends to an array. */
  readonly path: string;
  readonly value?: unknown;
}

/** The reference composition plus exactly one defect, and the typed errors it must produce. */
export interface InvalidCompositionCase {
  readonly name: string;
  readonly description: string;
  readonly patch: readonly FixturePatchOperation[];
  readonly expectedErrors: readonly { readonly code: string; readonly path: string }[];
}

/** Golden timestamps with their frame index at 30 fps (specification §3.3). */
export interface GoldenTimestamp {
  readonly timeUs: number;
  readonly frame: number;
}

/** The evaluated state of the reference composition at one golden timestamp. */
export interface ExpectedGoldenState {
  readonly timeUs: number;
  /** How every animated value was derived by hand, step by step. */
  readonly derivation: readonly string[];
  /**
   * Exactly what `evaluateComposition` of `@kadrion/runtime` must return. It is
   * `unknown` because the runtime owns the state types, and fixtures stay free
   * of `@kadrion/*` dependencies (D12).
   */
  readonly state: unknown;
}

/** Hand-derived expectations together with the rule they were derived with. */
export interface ExpectedStates {
  readonly description: string;
  readonly rule: readonly string[];
  readonly golden: readonly ExpectedGoldenState[];
}

/** A text node of an expected DOM tree. */
export interface ExpectedText {
  readonly text: string;
}

/** An element of an expected DOM tree: everything it has, and nothing else. */
export interface ExpectedElement {
  readonly tag: string;
  readonly attributes: Readonly<Record<string, string>>;
  /** Every inline style declaration, by property name. */
  readonly style: Readonly<Record<string, string>>;
  readonly children: readonly (ExpectedElement | ExpectedText)[];
}

/** A message of the Custom HTML time contract (D23.3). */
export interface ExpectedCustomHtmlMessage {
  readonly type: string;
  readonly version: number;
  /** The node ID, which the element reads from its shell. */
  readonly instanceId: string;
  /** Chosen by the host; the fixture assumes the frame index of the golden timestamp. */
  readonly requestId: number;
  readonly timeUs: number;
}

/** What the host posts to one Custom HTML element, and the one answer it accepts. */
export interface ExpectedCustomHtmlExchange {
  readonly nodeId: string;
  readonly post: ExpectedCustomHtmlMessage;
  readonly acknowledgement: ExpectedCustomHtmlMessage;
}

/** The DOM tree that the renderer must produce at one golden timestamp. */
export interface ExpectedGoldenRender {
  readonly timeUs: number;
  /** How every evaluated value became CSS text, step by step. */
  readonly derivation: readonly string[];
  /** The one element that the renderer places in its root. */
  readonly tree: ExpectedElement;
  /** Every Custom HTML element in document order, with its messages (D23). */
  readonly customHtml: readonly ExpectedCustomHtmlExchange[];
}

/** Hand-derived DOM trees together with the rule and the asset URLs they assume (D22). */
export interface ExpectedRender {
  readonly description: string;
  readonly rule: readonly string[];
  /** What the host passes as asset URLs, by asset ID. */
  readonly assetUrls: Readonly<Record<string, string>>;
  readonly golden: readonly ExpectedGoldenRender[];
}

function deepFreeze<T>(value: T): T {
  if (typeof value === 'object' && value !== null && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const child of Object.values(value)) deepFreeze(child);
  }
  return value;
}

/** The 10 s, 1080x1920, 30 fps reference composition (specification §3), in schema 0.40. */
export const referenceComposition: unknown = deepFreeze(reference);

/** Patches over `referenceComposition`; the consumer applies them to a copy. */
export const invalidCompositionCases = deepFreeze(
  invalidCases,
) as readonly InvalidCompositionCase[];

/**
 * The reference composition as schema 0.1 had it, byte for byte: the file is
 * frozen (D35.4, D35.5). Its canonical hash is the `compositionHash` the golden
 * manifest of 0.1 held. `migrateComposition` must carry it to
 * `referenceComposition`, which was written by hand and not by the migration.
 */
export const referenceCompositionV01: unknown = deepFreeze(referenceV01);

/** The negative corpus of schema 0.1, frozen with it: patches over `referenceCompositionV01`. */
export const invalidCompositionCasesV01 = deepFreeze(
  invalidCasesV01,
) as readonly InvalidCompositionCase[];

/**
 * The reference composition as schema 0.2 had it, byte for byte: the file is
 * frozen (D35.4, D35.5). `migrateComposition` must carry it to
 * `referenceComposition`, which was written by hand and not by the migration.
 */
export const referenceCompositionV02: unknown = deepFreeze(referenceV02);

/** The negative corpus of schema 0.2, frozen with it: patches over `referenceCompositionV02`. */
export const invalidCompositionCasesV02 = deepFreeze(
  invalidCasesV02,
) as readonly InvalidCompositionCase[];

/**
 * The reference composition as schema 0.3 had it, byte for byte: the file is
 * frozen (D35.4, D35.5). `migrateComposition` must carry it to
 * `referenceComposition`, which was written by hand and not by the migration.
 */
export const referenceCompositionV03: unknown = deepFreeze(referenceV03);

/** The negative corpus of schema 0.3, frozen with it: patches over `referenceCompositionV03`. */
export const invalidCompositionCasesV03 = deepFreeze(
  invalidCasesV03,
) as readonly InvalidCompositionCase[];

/**
 * The reference composition as schema 0.4 had it, byte for byte: the file is
 * frozen (D35.4, D35.5). `migrateComposition` must carry it to
 * `referenceComposition`, which was written by hand and not by the migration.
 */
export const referenceCompositionV04: unknown = deepFreeze(referenceV04);

/** The negative corpus of schema 0.4, frozen with it: patches over `referenceCompositionV04`. */
export const invalidCompositionCasesV04 = deepFreeze(
  invalidCasesV04,
) as readonly InvalidCompositionCase[];

/**
 * The reference composition as schema 0.5 had it, byte for byte: the file is
 * frozen (D35.4, D35.5). `migrateComposition` must carry it to
 * `referenceComposition`, which was written by hand and not by the migration.
 */
export const referenceCompositionV05: unknown = deepFreeze(referenceV05);

/** The negative corpus of schema 0.5, frozen with it: patches over `referenceCompositionV05`. */
export const invalidCompositionCasesV05 = deepFreeze(
  invalidCasesV05,
) as readonly InvalidCompositionCase[];

/**
 * The reference composition as schema 0.6 had it, byte for byte: the file is
 * frozen (D35.4, D35.5). `migrateComposition` must carry it to
 * `referenceComposition`, which was written by hand and not by the migration.
 */
export const referenceCompositionV06: unknown = deepFreeze(referenceV06);

/** The negative corpus of schema 0.6, frozen with it: patches over `referenceCompositionV06`. */
export const invalidCompositionCasesV06 = deepFreeze(
  invalidCasesV06,
) as readonly InvalidCompositionCase[];

/**
 * The reference composition as schema 0.7 had it, byte for byte: the file is
 * frozen (D35.4, D35.5). `migrateComposition` must carry it to
 * `referenceComposition`, which was written by hand and not by the migration.
 */
export const referenceCompositionV07: unknown = deepFreeze(referenceV07);

/** The negative corpus of schema 0.7, frozen with it: patches over `referenceCompositionV07`. */
export const invalidCompositionCasesV07 = deepFreeze(
  invalidCasesV07,
) as readonly InvalidCompositionCase[];

/**
 * The reference composition as schema 0.8 had it, byte for byte: the file is
 * frozen (D35.4, D35.5). `migrateComposition` must carry it to
 * `referenceComposition`, which was written by hand and not by the migration.
 */
export const referenceCompositionV08: unknown = deepFreeze(referenceV08);

/** The negative corpus of schema 0.8, frozen with it: patches over `referenceCompositionV08`. */
export const invalidCompositionCasesV08 = deepFreeze(
  invalidCasesV08,
) as readonly InvalidCompositionCase[];

/**
 * The reference composition as schema 0.9 had it, byte for byte: the file is
 * frozen (D35.4, D35.5). `migrateComposition` must carry it to
 * `referenceComposition`, which was written by hand and not by the migration.
 */
export const referenceCompositionV09: unknown = deepFreeze(referenceV09);

/** The negative corpus of schema 0.9, frozen with it: patches over `referenceCompositionV09`. */
export const invalidCompositionCasesV09 = deepFreeze(
  invalidCasesV09,
) as readonly InvalidCompositionCase[];

/** The reference composition as the last build of schema 0.10 had it, frozen (D35.4, D66). */
export const referenceCompositionV010: unknown = deepFreeze(referenceV010);

/** The negative corpus of schema 0.10, frozen with it: patches over `referenceCompositionV010`. */
export const invalidCompositionCasesV010 = deepFreeze(
  invalidCasesV010,
) as readonly InvalidCompositionCase[];

/** The reference composition as the last build of schema 0.11 had it, frozen (D35.4, D67). */
export const referenceCompositionV011: unknown = deepFreeze(referenceV011);

/** The negative corpus of schema 0.11, frozen with it: patches over `referenceCompositionV011`. */
export const invalidCompositionCasesV011 = deepFreeze(
  invalidCasesV011,
) as readonly InvalidCompositionCase[];

/** The reference composition as the last build of schema 0.12 had it, frozen (D35.4, D68). */
export const referenceCompositionV012: unknown = deepFreeze(referenceV012);

/** The negative corpus of schema 0.12, frozen with it: patches over `referenceCompositionV012`. */
export const invalidCompositionCasesV012 = deepFreeze(
  invalidCasesV012,
) as readonly InvalidCompositionCase[];

/** The reference composition as the last build of schema 0.13 had it, frozen (D35.4, D69). */
export const referenceCompositionV013: unknown = deepFreeze(referenceV013);

/** The negative corpus of schema 0.13, frozen with it: patches over `referenceCompositionV013`. */
export const invalidCompositionCasesV013 = deepFreeze(
  invalidCasesV013,
) as readonly InvalidCompositionCase[];

/** The reference composition as the last build of schema 0.14 had it, frozen (D35.4, D70). */
export const referenceCompositionV014: unknown = deepFreeze(referenceV014);

/** The negative corpus of schema 0.14, frozen with it: patches over `referenceCompositionV014`. */
export const invalidCompositionCasesV014 = deepFreeze(
  invalidCasesV014,
) as readonly InvalidCompositionCase[];

/** The reference composition as the last build of schema 0.15 had it, frozen (D35.4, D71). */
export const referenceCompositionV015: unknown = deepFreeze(referenceV015);

/** The negative corpus of schema 0.15, frozen with it: patches over `referenceCompositionV015`. */
export const invalidCompositionCasesV015 = deepFreeze(
  invalidCasesV015,
) as readonly InvalidCompositionCase[];

/** The reference composition as the last build of schema 0.16 had it, frozen (D35.4, D72). */
export const referenceCompositionV016: unknown = deepFreeze(referenceV016);

/** The negative corpus of schema 0.16, frozen with it: patches over `referenceCompositionV016`. */
export const invalidCompositionCasesV016 = deepFreeze(
  invalidCasesV016,
) as readonly InvalidCompositionCase[];

/** The reference composition as the last build of schema 0.17 had it, frozen (D35.4, D73). */
export const referenceCompositionV017: unknown = deepFreeze(referenceV017);

/** The negative corpus of schema 0.17, frozen with it: patches over `referenceCompositionV017`. */
export const invalidCompositionCasesV017 = deepFreeze(
  invalidCasesV017,
) as readonly InvalidCompositionCase[];

/** The reference composition as the last build of schema 0.18 had it, frozen (D35.4, D74). */
export const referenceCompositionV018: unknown = deepFreeze(referenceV018);

/** The negative corpus of schema 0.18, frozen with it: patches over `referenceCompositionV018`. */
export const invalidCompositionCasesV018 = deepFreeze(
  invalidCasesV018,
) as readonly InvalidCompositionCase[];

/** The reference composition as the last build of schema 0.19 had it, frozen (D35.4, D75). */
export const referenceCompositionV019: unknown = deepFreeze(referenceV019);

/** The negative corpus of schema 0.19, frozen with it: patches over `referenceCompositionV019`. */
export const invalidCompositionCasesV019 = deepFreeze(
  invalidCasesV019,
) as readonly InvalidCompositionCase[];

/** The reference composition as the last build of schema 0.20 had it, frozen (D35.4, D76). */
export const referenceCompositionV020: unknown = deepFreeze(referenceV020);

/** The negative corpus of schema 0.20, frozen with it: patches over `referenceCompositionV020`. */
export const invalidCompositionCasesV020 = deepFreeze(
  invalidCasesV020,
) as readonly InvalidCompositionCase[];

/** The reference composition as the last build of schema 0.21 had it, frozen (D35.4, D77). */
export const referenceCompositionV021: unknown = deepFreeze(referenceV021);

/** The negative corpus of schema 0.21, frozen with it: patches over `referenceCompositionV021`. */
export const invalidCompositionCasesV021 = deepFreeze(
  invalidCasesV021,
) as readonly InvalidCompositionCase[];

/** The reference composition as the last build of schema 0.22 had it, frozen (D35.4, D78). */
export const referenceCompositionV022: unknown = deepFreeze(referenceV022);

/** The negative corpus of schema 0.22, frozen with it: patches over `referenceCompositionV022`. */
export const invalidCompositionCasesV022 = deepFreeze(
  invalidCasesV022,
) as readonly InvalidCompositionCase[];

/** The reference composition as the last build of schema 0.23 had it, frozen (D35.4, D82.8). */
export const referenceCompositionV023: unknown = deepFreeze(referenceV023);

/** The negative corpus of schema 0.23, frozen with it: patches over `referenceCompositionV023`. */
export const invalidCompositionCasesV023 = deepFreeze(
  invalidCasesV023,
) as readonly InvalidCompositionCase[];

/** The reference composition as the last build of schema 0.24 had it, frozen (D35.4, D83.9). */
export const referenceCompositionV024: unknown = deepFreeze(referenceV024);

/** The negative corpus of schema 0.24, frozen with it: patches over `referenceCompositionV024`. */
export const invalidCompositionCasesV024 = deepFreeze(
  invalidCasesV024,
) as readonly InvalidCompositionCase[];

/** The reference composition as the last build of schema 0.25 had it, frozen (D35.4, D85.7). */
export const referenceCompositionV025: unknown = deepFreeze(referenceV025);

/** The negative corpus of schema 0.25, frozen with it: patches over `referenceCompositionV025`. */
export const invalidCompositionCasesV025 = deepFreeze(
  invalidCasesV025,
) as readonly InvalidCompositionCase[];

/** The reference composition as the last build of schema 0.26 had it, frozen (D35.4, D89.3). */
export const referenceCompositionV026: unknown = deepFreeze(referenceV026);

/** The negative corpus of schema 0.26, frozen with it: patches over `referenceCompositionV026`. */
export const invalidCompositionCasesV026 = deepFreeze(
  invalidCasesV026,
) as readonly InvalidCompositionCase[];

/** The reference composition as the last build of schema 0.27 had it, frozen (D35.4, D89.2). */
export const referenceCompositionV027: unknown = deepFreeze(referenceV027);

/** The negative corpus of schema 0.27, frozen with it: patches over `referenceCompositionV027`. */
export const invalidCompositionCasesV027 = deepFreeze(
  invalidCasesV027,
) as readonly InvalidCompositionCase[];

/** The reference composition as the last build of schema 0.28 had it, frozen (D35.4, D89.1). */
export const referenceCompositionV028: unknown = deepFreeze(referenceV028);

/** The negative corpus of schema 0.28, frozen with it: patches over `referenceCompositionV028`. */
export const invalidCompositionCasesV028 = deepFreeze(
  invalidCasesV028,
) as readonly InvalidCompositionCase[];

/** The reference composition as the last build of schema 0.29 had it, frozen (D35.4, D91.1). */
export const referenceCompositionV029: unknown = deepFreeze(referenceV029);

/** The negative corpus of schema 0.29, frozen with it: patches over `referenceCompositionV029`. */
export const invalidCompositionCasesV029 = deepFreeze(
  invalidCasesV029,
) as readonly InvalidCompositionCase[];

/** The reference composition as the last build of schema 0.30 had it, frozen (D35.4, D91.2). */
export const referenceCompositionV030: unknown = deepFreeze(referenceV030);

/** The negative corpus of schema 0.30, frozen with it: patches over `referenceCompositionV030`. */
export const invalidCompositionCasesV030 = deepFreeze(
  invalidCasesV030,
) as readonly InvalidCompositionCase[];

/** The reference composition as the last build of schema 0.31 had it, frozen (D35.4, D94.1). */
export const referenceCompositionV031: unknown = deepFreeze(referenceV031);

/** The negative corpus of schema 0.31, frozen with it: patches over `referenceCompositionV031`. */
export const invalidCompositionCasesV031 = deepFreeze(
  invalidCasesV031,
) as readonly InvalidCompositionCase[];

/** The reference composition as the last build of schema 0.32 had it, frozen (D35.4, D94.3). */
export const referenceCompositionV032: unknown = deepFreeze(referenceV032);

/** The negative corpus of schema 0.32, frozen with it: patches over `referenceCompositionV032`. */
export const invalidCompositionCasesV032 = deepFreeze(
  invalidCasesV032,
) as readonly InvalidCompositionCase[];

/** The reference composition as the last build of schema 0.33 had it, frozen (D35.4, D96.1). */
export const referenceCompositionV033: unknown = deepFreeze(referenceV033);

/** The negative corpus of schema 0.33, frozen with it: patches over `referenceCompositionV033`. */
export const invalidCompositionCasesV033 = deepFreeze(
  invalidCasesV033,
) as readonly InvalidCompositionCase[];

/** The reference composition as the last build of schema 0.34 had it, frozen (D35.4, D96.3). */
export const referenceCompositionV034: unknown = deepFreeze(referenceV034);

/** The negative corpus of schema 0.34, frozen with it: patches over `referenceCompositionV034`. */
export const invalidCompositionCasesV034 = deepFreeze(
  invalidCasesV034,
) as readonly InvalidCompositionCase[];

/** The reference composition as the last build of schema 0.35 had it, frozen (D35.4, D99.1). */
export const referenceCompositionV035: unknown = deepFreeze(referenceV035);

/** The negative corpus of schema 0.35, frozen with it: patches over `referenceCompositionV035`. */
export const invalidCompositionCasesV035 = deepFreeze(
  invalidCasesV035,
) as readonly InvalidCompositionCase[];

/** The reference composition as the last build of schema 0.36 had it, frozen (D35.4, D102). */
export const referenceCompositionV036: unknown = deepFreeze(referenceV036);

/** The negative corpus of schema 0.36, frozen with it: patches over `referenceCompositionV036`. */
export const invalidCompositionCasesV036 = deepFreeze(
  invalidCasesV036,
) as readonly InvalidCompositionCase[];

/** The reference composition as the last build of schema 0.37 had it, frozen (D35.4, D104). */
export const referenceCompositionV037: unknown = deepFreeze(referenceV037);

/** The negative corpus of schema 0.37, frozen with it: patches over `referenceCompositionV037`. */
export const invalidCompositionCasesV037 = deepFreeze(
  invalidCasesV037,
) as readonly InvalidCompositionCase[];

/** The reference composition as the last build of schema 0.38 had it, frozen (D35.4, D104). */
export const referenceCompositionV038: unknown = deepFreeze(referenceV038);

/** The negative corpus of schema 0.38, frozen with it: patches over `referenceCompositionV038`. */
export const invalidCompositionCasesV038 = deepFreeze(
  invalidCasesV038,
) as readonly InvalidCompositionCase[];

/** The reference composition as the last build of schema 0.39 had it, frozen (D35.4, D104). */
export const referenceCompositionV039: unknown = deepFreeze(referenceV039);

/** The negative corpus of schema 0.39, frozen with it: patches over `referenceCompositionV039`. */
export const invalidCompositionCasesV039 = deepFreeze(
  invalidCasesV039,
) as readonly InvalidCompositionCase[];

/**
 * A template of schema 0.40 (D58): a 2 s card, 640x360, 30 fps, with seven
 * inputs — a text `name` and a number `rank` filling the placeholders of the
 * title, a colour `brand` bound to the background, a text `tagline` bound to
 * the tagline, an image `photo` bound to the photo's asset, a boolean
 * `show-photo` and a list `team` that nothing reads — and every bound
 * property and asset holding its input's default.
 */
export const templateComposition: unknown = deepFreeze(template);

/**
 * A template of schema 0.40 with conditions and repeats (D59): 640x360, 30 fps;
 * an intro scene kept while the boolean `show-intro` holds, then a scene
 * repeated for each person of the list `people` for the duration its item
 * names, with the colour, the name, and the portrait of the item, and a
 * credits scene whose line repeats for each person, a note kept while the list
 * is empty, and a line kept while the text `mood` equals `stars`.
 */
export const repeatsComposition: unknown = deepFreeze(repeats);

/**
 * The instantiation of `repeatsComposition` with its defaults, written by hand
 * (D59.4): two person scenes of 0.8 s and 1.2 s with the IDs of copies 0 and 1,
 * two credit lines 0.4 s apart, one portrait asset per person, the transition
 * into the first copy, no empty note, and 3.8 s in all.
 */
export const repeatsInstantiated: unknown = deepFreeze(repeatsExpected);

/**
 * A composition of schema 0.40 with captions (D57): 3 s, 640x360, 30 fps, one
 * scene with a background and a captions node of ten words, centred at the
 * bottom of its box, at most 16 characters a line and two lines a page, so
 * that the words make four lines and two pages. The first word starts at
 * 200 ms, and a pause from 1.6 s to 1.8 s ends the first page. Every word uses
 * only characters of `FONT_GLYPHS`.
 */
export const captionsComposition: unknown = deepFreeze(captions);

/**
 * The golden timestamps of the captions composition (D57): before the first
 * word, the first word spoken, a word of the second line, the pause at the end
 * of the first page, a word of the second page, and its last word.
 */
export const captionsGoldenTimestamps: readonly GoldenTimestamp[] = Object.freeze(
  [
    { timeUs: 0, frame: 0 },
    { timeUs: 300_000, frame: 9 },
    { timeUs: 1_200_000, frame: 36 },
    { timeUs: 1_700_000, frame: 51 },
    { timeUs: 2_600_000, frame: 78 },
    { timeUs: 2_966_666, frame: 89 },
  ].map((timestamp) => Object.freeze(timestamp)),
);

/**
 * A composition of schema 0.40 with five scenes and a transition of each kind
 * between them (D56): a crossfade, a fade through white, a slide to the left,
 * and a wipe upwards, each 400 ms, and in the last scene a crossfade of 400 ms
 * between an image and a text of one layer. Every scene and every transition
 * starts on the frame grid of 30 fps.
 */
export const transitionsComposition: unknown = deepFreeze(transitions);

/**
 * The golden timestamps of the transitions composition (D56): the middle of the
 * crossfade, a quarter and three quarters of the fade through a colour, the
 * middle of the slide and of the wipe, and the middle of the clip crossfade.
 */
export const transitionsGoldenTimestamps: readonly GoldenTimestamp[] = Object.freeze(
  [
    { timeUs: 800_000, frame: 24 },
    { timeUs: 1_300_000, frame: 39 },
    { timeUs: 1_500_000, frame: 45 },
    { timeUs: 2_000_000, frame: 60 },
    { timeUs: 2_600_000, frame: 78 },
    { timeUs: 3_000_000, frame: 90 },
  ].map((timestamp) => Object.freeze(timestamp)),
);

/**
 * A composition of schema 0.40 with clip transitions of every kind (D66):
 * 11 s, 640x360, 30 fps, four scenes. In `scene-up` eight clips of one layer
 * follow each other, images and texts of 800 ms every 600 ms, each later one
 * above the one before it, joined by transitions of 200 ms of the seven kinds
 * in this order: crossfade, fade through a colour, slide left, wipe down, push
 * up, zoom from 0.25, and iris from a point at the bottom left. `scene-down`
 * has the same chain with the clips listed the other way round, so that each
 * outgoing clip lies above the incoming one. `scene-group` slides one child of
 * a scaled group into the place of another, in the frame of the group. The
 * scenes are joined by a push to the left, a zoom from 2, and an iris from the
 * centre, each 400 ms. Every value is an integer or a short decimal.
 */
export const clipTransitionsComposition: unknown = deepFreeze(clipTransitions);

/**
 * The golden timestamps of `clipTransitionsComposition`, with their frame index
 * at 30 fps: the middle of each clip transition of `scene-up`, of the scene
 * push, of each clip transition of `scene-down`, of the scene zoom, of the
 * slide in the group, and of the scene iris.
 */
export const clipTransitionsGoldenTimestamps: readonly GoldenTimestamp[] = Object.freeze(
  [
    { timeUs: 700_000, frame: 21 },
    { timeUs: 1_300_000, frame: 39 },
    { timeUs: 1_900_000, frame: 57 },
    { timeUs: 2_500_000, frame: 75 },
    { timeUs: 3_100_000, frame: 93 },
    { timeUs: 3_700_000, frame: 111 },
    { timeUs: 4_300_000, frame: 129 },
    { timeUs: 4_800_000, frame: 144 },
    { timeUs: 5_300_000, frame: 159 },
    { timeUs: 5_900_000, frame: 177 },
    { timeUs: 6_500_000, frame: 195 },
    { timeUs: 7_100_000, frame: 213 },
    { timeUs: 7_700_000, frame: 231 },
    { timeUs: 8_300_000, frame: 249 },
    { timeUs: 8_900_000, frame: 267 },
    { timeUs: 9_400_000, frame: 282 },
    { timeUs: 9_900_000, frame: 297 },
    { timeUs: 10_400_000, frame: 312 },
  ].map((timestamp) => Object.freeze(timestamp)),
);

/**
 * A composition of schema 0.40 with eased motion (D67): 2.6 s, 640x360, 30 fps,
 * two scenes. In `scene-motion` seven images of 40x40 move from x 40 to x 480
 * over the first 1.6 s, one row each, with the easings linear, hold, ease-in,
 * ease-out, ease-in-out, a cubic Bézier that overshoots (0.34, 1.56, 0.64,
 * 1), and four steps at their ends. A slide to the left eased in and out over
 * 400 ms leads to `scene-end`, where an image grows from scale 1 to 6, eased
 * out, over 800 ms.
 */
export const easingComposition: unknown = deepFreeze(easing);

/**
 * The golden timestamps of `easingComposition`, with their frame index at 30
 * fps: a quarter, a half, and three quarters of the motion, a quarter of the
 * slide, where ease-in-out is not yet half way, and three quarters of the
 * growth.
 */
export const easingGoldenTimestamps: readonly GoldenTimestamp[] = Object.freeze(
  [
    { timeUs: 400_000, frame: 12 },
    { timeUs: 800_000, frame: 24 },
    { timeUs: 1_200_000, frame: 36 },
    { timeUs: 1_700_000, frame: 51 },
    { timeUs: 2_200_000, frame: 66 },
  ].map((timestamp) => Object.freeze(timestamp)),
);

/**
 * A composition of schema 0.40 with every property of D68 (2 s, 640x360, 30
 * fps, one scene): a background whose colour moves from #1d2939 to #f79009;
 * an image rotated by 10 degrees about its centre that turns 300 degrees more,
 * eased in and out; an image under cover whose crop grows to 200, 300, 200,
 * and 100 per mille over the first second, eased out; an image whose corners
 * round to 60 px while its box grows from 120x120 to 180x90; a text rotated by
 * -8 degrees about its bottom-left corner whose colour moves from white to
 * #12b76a; and a group about the centre of the canvas that turns 20 degrees,
 * holding a video cropped to its middle half with rounded corners.
 */
export const motionComposition: unknown = deepFreeze(motion);

/**
 * The golden timestamps of `motionComposition`, with their frame index at 30
 * fps: the start, a quarter, a half, and three quarters.
 */
export const motionGoldenTimestamps: readonly GoldenTimestamp[] = Object.freeze(
  [
    { timeUs: 0, frame: 0 },
    { timeUs: 500_000, frame: 15 },
    { timeUs: 1_000_000, frame: 30 },
    { timeUs: 1_500_000, frame: 45 },
  ].map((timestamp) => Object.freeze(timestamp)),
);

/**
 * A composition of schema 0.40 with text styles and text animated in fragments
 * (D69): 2 s, 640x360, 30 fps, one scene with four texts of 40 px on a dark
 * background. `Kadrion danced` has an outline outside its glyphs and enters
 * letter by letter, forward, 60 ms apart, each letter rising 30 px while it
 * fades in over 300 ms, eased out. `big dancing stars` casts a soft shadow and
 * enters word by word from the centre, 150 ms apart, each word growing from
 * nothing and turning from -30 degrees over 400 ms. `Kadrion` and `is steady`
 * stand on a rounded translucent box and leave line by line, backward, 200
 * ms apart, so that the last line has gone at the node's end. `radiant comets`
 * flashes amber and hops letter by letter in a random order of seed 7 from
 * 0.8 s, 40 ms apart, while its two words, from the edges, sway by 8 degrees
 * and fade in from 0.4 over the first 500 ms.
 */
export const textComposition: unknown = deepFreeze(text);

/**
 * The golden timestamps of `textComposition`, with their frame index at 30 fps:
 * the letters and words in mid-stagger, the random letters in mid-stagger
 * twice, and the lines leaving one after the other.
 */
export const textGoldenTimestamps: readonly GoldenTimestamp[] = Object.freeze(
  [
    { timeUs: 300_000, frame: 9 },
    { timeUs: 900_000, frame: 27 },
    { timeUs: 1_500_000, frame: 45 },
    { timeUs: 1_800_000, frame: 54 },
  ].map((timestamp) => Object.freeze(timestamp)),
);

/**
 * A composition of schema 0.40 with animated captions (D70): 2 s, 640x360, 30
 * fps, one scene with a background, a safe area, and two captions nodes of 32
 * px, two lines a page. `captions-pop` has an outline outside its glyphs; its
 * spoken word turns amber, grows by 1.25, and is underlined; each page enters
 * word by word, forward, 80 ms apart, every word rising 20 px while it fades in
 * over 200 ms, and leaves from the edges, 50 ms apart, every word fading out
 * over 150 ms. `captions-bounce` casts a soft shadow over a rounded translucent
 * box behind every line; its spoken word turns white on a red box, hops 12 px
 * and turns from -6 degrees over 200 ms; each page enters line by line,
 * backward, 120 ms apart, every line growing from nothing while it turns from
 * green to its colour over 240 ms.
 */
export const captionsMotionComposition: unknown = deepFreeze(captionsMotion);

/**
 * The golden timestamps of `captionsMotionComposition`, with their frame index
 * at 30 fps: both first pages entering, a word grown and underlined beside a
 * word mid-hop, the first page of `captions-pop` leaving, and its last page
 * leaving while a word of the second page of `captions-bounce` hops on its box.
 */
export const captionsMotionGoldenTimestamps: readonly GoldenTimestamp[] = Object.freeze(
  [
    { timeUs: 200_000, frame: 6 },
    { timeUs: 500_000, frame: 15 },
    { timeUs: 1_000_000, frame: 30 },
    { timeUs: 1_600_000, frame: 48 },
  ].map((timestamp) => Object.freeze(timestamp)),
);

/**
 * A composition of schema 0.40 with effects (D71): 2.2 s, 640x360, 30 fps,
 * three scenes, the first two joined by a blur dissolve of 400 ms and radius
 * 12. `scene-effects`,
 * saturated by 1.2 as a whole, holds an image whose blur falls from 8 to 0 over
 * 600 ms, eased out; a rounded image whose black shadow moves out to (10, 12);
 * a video in grey with more contrast; an image whose hue turns 180 degrees over
 * the scene, a quarter inverted; a group brightened from 0.5 to 1.3 around a
 * saturated image and a text with a sharp red shadow; and a slightly blurred
 * text whose soft shadow turns from green to violet. `scene-dissolve`, its
 * contrast falling from 1 to 0.6, dissolves an image into a text through a
 * blur of radius 10 over 200 ms. `scene-kinds`, 400 ms, shows every kind at
 * rest over an image, a text, and a video, one column per kind. Its texts use
 * only characters of `FONT_GLYPHS`.
 */
export const effectsComposition: unknown = deepFreeze(effects);

/**
 * The golden timestamps of `effectsComposition`, with their frame index at 30
 * fps: the blur and the shadow on their way, every effect at rest, the middle
 * of the scene transition, the middle of the clip transition, the end of the
 * dissolve with the text alone, and every kind at rest.
 */
export const effectsGoldenTimestamps: readonly GoldenTimestamp[] = Object.freeze(
  [
    { timeUs: 200_000, frame: 6 },
    { timeUs: 600_000, frame: 18 },
    { timeUs: 1_000_000, frame: 30 },
    { timeUs: 1_300_000, frame: 39 },
    { timeUs: 1_600_000, frame: 48 },
    { timeUs: 2_000_000, frame: 60 },
  ].map((timestamp) => Object.freeze(timestamp)),
);

/**
 * A composition of schema 0.40 with the effects of SVG filters (D72): 1.6 s,
 * 640x360, 30 fps, two scenes. `scene-svg`, whose vignette deepens from 0 to
 * 0.5 over 1 s, holds an image whose curves mix in from 0 to 1, eased in and
 * out; a video graded from cool to warm; a text whose orange glow spreads from
 * 2 to 10, eased out; a strip of the image brightened, its red channel
 * inverted by curves, and blurred, in that order, CSS and SVG filters in one
 * chain; a group glowing from violet to green around a vignetted image and a
 * text; and the green screen of `GREEN_SCREEN_FIXTURE` keyed by its green
 * channel over the image, its spill suppressed from 0 to 1. `scene-kinds`,
 * 400 ms, shows every kind at rest over an image, a green text, and a video,
 * one column per kind, and a strip of the video keyed by its blue channel. Its
 * texts use only characters of `FONT_GLYPHS`.
 */
export const effectsSvgComposition: unknown = deepFreeze(effectsSvg);

/**
 * The golden timestamps of `effectsSvgComposition`, with their frame index at
 * 30 fps: every animation at its start, on its way, and at its end, and every
 * kind at rest.
 */
export const effectsSvgGoldenTimestamps: readonly GoldenTimestamp[] = Object.freeze(
  [
    { timeUs: 0, frame: 0 },
    { timeUs: 500_000, frame: 15 },
    { timeUs: 1_000_000, frame: 30 },
    { timeUs: 1_400_000, frame: 42 },
  ].map((timestamp) => Object.freeze(timestamp)),
);

/**
 * A composition of schema 0.40 with vector shapes (D73): 1.6 s, 640x360, 30
 * fps, one scene on a dark background. A rectangle filled with a linear
 * gradient, its stroke dashed, grows and rounds its corners, eased in and out;
 * an ellipse filled with a radial gradient thickens its stroke and turns it
 * red; a star, a polygon of ten points, is drawn on by its stroke over 1 s
 * while its fill turns from amber to green; a path of every kind of command,
 * with a hole by the even-odd rule, morphs into a path of the same commands
 * over 1.2 s, eased in and out; and a turning group holds an open curve whose
 * drawn half runs from its start to its end, and, from 200 ms for 1.2 s, a
 * badge scaled about its centre with a dash pattern and a drop shadow.
 */
export const shapesComposition: unknown = deepFreeze(shapes);

/**
 * The golden timestamps of `shapesComposition`, with their frame index at 30
 * fps: every geometry at its start, the star drawn half way, every animation
 * at its end, and the group still turning.
 */
export const shapesGoldenTimestamps: readonly GoldenTimestamp[] = Object.freeze(
  [
    { timeUs: 0, frame: 0 },
    { timeUs: 500_000, frame: 15 },
    { timeUs: 1_000_000, frame: 30 },
    { timeUs: 1_400_000, frame: 42 },
  ].map((timestamp) => Object.freeze(timestamp)),
);

/**
 * A composition of schema 0.40 with the heads of strokes (D96.3, D96.4): 1.6 s,
 * 640x360, 30 fps, one scene on a dark background. A line draws itself over
 * 1 s with an arrow at its end and a bar at its start; a cubic with dashes in
 * pixels carries a circle at its start and a triangle at its end, sized by its
 * width, which grows; an arc is trimmed from both ends with an arrow at each;
 * a quadratic with dashes in per mille morphs under a triangle; and a group
 * holds a polyline of two subpaths whose first and last points carry a circle
 * and a bar.
 */
export const headsComposition: unknown = deepFreeze(heads);

/**
 * The golden timestamps of `headsComposition`, with their frame index at 30
 * fps: the line not yet drawn, half drawn, and drawn whole, and every other
 * animation on its way and at its end.
 */
export const headsGoldenTimestamps: readonly GoldenTimestamp[] = Object.freeze(
  [
    { timeUs: 0, frame: 0 },
    { timeUs: 500_000, frame: 15 },
    { timeUs: 1_000_000, frame: 30 },
    { timeUs: 1_400_000, frame: 42 },
  ].map((timestamp) => Object.freeze(timestamp)),
);

/**
 * A composition of schema 0.40 with an SVG asset (D74): 1.6 s, 640x360, 30
 * fps, one scene on a dark background. The badge of `generateSvgAsset` is
 * shown by an image node on the left; on the right stand the shape nodes that
 * `svgToShapes` gave for the same drawing, in a box of the same size — the
 * star turns 90° over 1 s, eased in and out, the curve is drawn on over 1 s,
 * and the sun fades to 0.4 over 1.2 s; and a smaller image of the same asset,
 * contained in its box, turns from -20° to 20° over 1.4 s.
 */
export const svgComposition: unknown = deepFreeze(svg);

/**
 * The golden timestamps of `svgComposition`, with their frame index at 30
 * fps: the drawing at its start, half way, at the end of the star and the
 * curve, and with the image still turning.
 */
export const svgGoldenTimestamps: readonly GoldenTimestamp[] = Object.freeze(
  [
    { timeUs: 0, frame: 0 },
    { timeUs: 500_000, frame: 15 },
    { timeUs: 1_000_000, frame: 30 },
    { timeUs: 1_400_000, frame: 42 },
  ].map((timestamp) => Object.freeze(timestamp)),
);

/**
 * A composition of schema 0.40 with blend modes, masks, and mattes (D75): 2 s,
 * 640x360, 30 fps, one scene on a dark background. On the left, sixteen
 * ellipses with a vertical gradient from green to red, one per blend mode in
 * the order of the schema, lie over a horizontal gradient from violet through
 * white to amber, and under them a bar of amber is shown through the image
 * asset by its luminance. On the right, a photo is masked by a rectangle whose
 * corners round to a circle over 1.5 s, eased in and out, while its edge
 * softens to a feather of 12 over 1 s; a text has a diagonal band cut out of
 * it by an inverted, feathered polygon mask that crosses it over 1.9 s; a
 * group that blends by lighten holds a photo matted by the alpha of a star
 * that turns 72° about its centre over 1.5 s; and a photo is matted, inverted,
 * by the luminance of a white-to-black gradient that is active from 0.5 s and
 * slides 100 pixels to the right over 1 s.
 */
export const compositingComposition: unknown = deepFreeze(compositing);

/**
 * The golden timestamps of `compositingComposition`, with their frame index at
 * 30 fps: every mask at its start with the gradient matte not yet active, the
 * matte just active, the feather at its end, and every animation but the band
 * at its end.
 */
export const compositingGoldenTimestamps: readonly GoldenTimestamp[] = Object.freeze(
  [
    { timeUs: 0, frame: 0 },
    { timeUs: 500_000, frame: 15 },
    { timeUs: 1_000_000, frame: 30 },
    { timeUs: 1_500_000, frame: 45 },
  ].map((timestamp) => Object.freeze(timestamp)),
);

/**
 * A composition of schema 0.40 with nested compositions (D76): 2 s, 640x360,
 * 30 fps, one scene on a dark background, and two definitions. `card`, 320x180
 * and 1.5 s, holds a background, a photo masked by a feathered ellipse that
 * slides 24 pixels to the right, the text `Kadrion` with an amber glow that
 * spreads from 2 to 10, two bars of one layer joined by a crossfade of 300 ms,
 * an instance of `badge` from 0.2 s, and a sound of 1 s with fades. `badge`,
 * 80x80 and 1 s, holds a red disc and an amber square that turns 90° about
 * its centre, eased in and out. The scene places `card` three times — at the
 * top left as its own size, at the bottom right half a second later, and
 * turned by 6°, at 0.85 opacity, covering a box of 240x120 cut to rounded
 * corners from 0.3 s — and `badge` alone at 1.5 times its size, blurred.
 */
export const nestedComposition: unknown = deepFreeze(nested);

/**
 * The golden timestamps of `nestedComposition`, with their frame index at 30
 * fps: every instance at its start but the two that start later, the
 * crossfade of the bars under way in the left card, the badge of the left card
 * near its end, and the right card after the left one ends.
 */
export const nestedGoldenTimestamps: readonly GoldenTimestamp[] = Object.freeze(
  [
    { timeUs: 0, frame: 0 },
    { timeUs: 800_000, frame: 24 },
    { timeUs: 1_100_000, frame: 33 },
    { timeUs: 1_600_000, frame: 48 },
  ].map((timestamp) => Object.freeze(timestamp)),
);

/**
 * A composition of schema 0.40 with elements (D77): 2 s, 640x360, 30 fps, one
 * scene on a dark background, and two definitions with templates. `lower-third`,
 * 360x80, holds a background bound to the colour input `accent`, the text
 * `{{title}}` filled from the text input `title`, and a white disc kept while
 * the boolean `show-badge` holds; its source hash is the one a host gave it.
 * `speech`, 640x120, holds two captions nodes whose words are bound to the list
 * of timed words `words`, one kept while the text `style` is `plain` and the
 * other while it is `bold`. The scene places `lower-third` twice — green with
 * the title `Dance`, and with its default colour, the title `Kadrion design`,
 * and no disc — and `speech` once, bold, with five words of its own. Every
 * text uses only characters of `FONT_GLYPHS`.
 */
export const elementsComposition: unknown = deepFreeze(elements);

/**
 * The golden timestamps of `elementsComposition`, with their frame index at 30
 * fps: the first spoken word, the second, the third, and the last.
 */
export const elementsGoldenTimestamps: readonly GoldenTimestamp[] = Object.freeze(
  [
    { timeUs: 0, frame: 0 },
    { timeUs: 500_000, frame: 15 },
    { timeUs: 1_000_000, frame: 30 },
    { timeUs: 1_600_000, frame: 48 },
  ].map((timestamp) => Object.freeze(timestamp)),
);

/**
 * A composition of schema 0.40 with the host's media in an element (D104.1,
 * D104.2, D104.11): 3 s, 640x360, 30 fps, one scene on a dark background. The
 * element `card`, 200x300, holds a background, a photo of 128x128 whose asset
 * is the asset input `photo`, a sound whose asset is the asset input `sound`,
 * and the title `Kadrion`, which the time input `cue` starts, by default at 1 s
 * of the definition, and which fades in over 300 ms. The scene places it three
 * times side by side: `card-a` with its defaults; `card-b` with the second
 * photo, the 960 Hz tone, and a cue at 0.5 s of the scene; and `card-c`, which
 * shows the definition from 200 ms and is 2.8 s long, with the third photo, the
 * 240 Hz tone, and a cue at 1.7 s of the scene, which it converts to 1.9 s of
 * the definition, so that its title starts at 1.7 s of the scene all the same.
 * Its other photos and sounds are those of `generateElementMediaAssets`.
 */
export const elementMediaComposition: unknown = deepFreeze(elementMedia);

/**
 * The golden timestamps of `elementMediaComposition`, with their frame index at
 * 30 fps: no title yet, the title of `card-b` fading in, that of `card-a` fading
 * in, and every title shown in full.
 */
export const elementMediaGoldenTimestamps: readonly GoldenTimestamp[] = Object.freeze(
  [
    { timeUs: 0, frame: 0 },
    { timeUs: 700_000, frame: 21 },
    { timeUs: 1_200_000, frame: 36 },
    { timeUs: 2_000_000, frame: 60 },
  ].map((timestamp) => Object.freeze(timestamp)),
);

/**
 * A composition of schema 0.40 with videos in a definition (D104.3, D104.11):
 * 3 s, 640x360, 30 fps, one scene. The element `compare`, 640x360 and 2 s,
 * holds a background, a video at the left whose asset is the asset input
 * `left`, the same video cut out by the alpha video of the asset input
 * `matte`, shown in place of it when the boolean input `cut-out` is true, a
 * video at the right whose asset is the asset input `right`, the same at speed
 * 2 for 1.4 s with sound, shown in place of it when the boolean input `fast`
 * is true, a divider, and the text input `label`. The scene places it four
 * times, each 320x180: `cmp-a` with its defaults; `cmp-b` from 0.5 s with the
 * two pictures swapped and another label; `cmp-c` cut out; and `cmp-d` from
 * 1 s for 1.2 s, showing the definition from 300 ms, with the green screen at
 * the left and the video with sound at speed 2 at the right. So the scene
 * places 8 videos, every one by its path (`cmp-d/cmp-right-fast`). Its videos
 * are the fixtures `video`, `alpha`, `green-screen`, and `video-sound`.
 */
export const comparisonComposition: unknown = deepFreeze(comparison);

/**
 * The golden timestamps of `comparisonComposition`, with their frame index at
 * 30 fps: `cmp-a` and `cmp-c` alone, `cmp-b` started, `cmp-d` at speed 2, and
 * `cmp-b` and `cmp-d` after the others ended.
 */
export const comparisonGoldenTimestamps: readonly GoldenTimestamp[] = Object.freeze(
  [
    { timeUs: 0, frame: 0 },
    { timeUs: 600_000, frame: 18 },
    { timeUs: 1_300_000, frame: 39 },
    { timeUs: 2_100_000, frame: 63 },
  ].map((timestamp) => Object.freeze(timestamp)),
);

/**
 * A composition of schema 0.40 with Custom HTML in a definition (D104.4,
 * D104.5, D104.11): 2 s, 640x360, 30 fps, one scene. The element
 * `chart-card`, 640x360 and 2 s, holds a background and, from 100 ms, the
 * Custom HTML element `card-chart` of its whole canvas, which draws the bars
 * and the title of the data asset its asset parameter `series` names, grows
 * the bars over 800 ms, pulses a circle at every beat of its list parameter
 * `beats` (a time and a level each, the time a number of the element's own
 * time), fills a bar from the number parameter `zero` (the holder's 0 in the
 * element's time), and places six dots by the seeded `Math.random`. Its
 * inputs are the asset input `series` (data), the list `beats` with a `time`
 * field, and the time input `zero`, each bound to its parameter. The scene
 * places it twice, each 320x180: `chart-a` with its defaults, and `chart-b`
 * from 300 ms for 1.7 s, showing the definition from 100 ms, with the series
 * `asset-series-b`, beats at 0.7 s and 1.3 s of the scene, and `zero` at 0 of
 * the scene. Each is a frame of its own, named by its path
 * (`chart-b/card-chart`). Its data assets are those of
 * `generatePlacedHtmlAssets`.
 */
export const placedHtmlComposition: unknown = deepFreeze(placedHtml);

/**
 * The golden timestamps of `placedHtmlComposition`, with their frame index at
 * 30 fps: `chart-a` alone before its element starts, the first beat of
 * `chart-a` with `chart-b` started, the first beat of `chart-b`, and the
 * second beats of both.
 */
export const placedHtmlGoldenTimestamps: readonly GoldenTimestamp[] = Object.freeze(
  [
    { timeUs: 0, frame: 0 },
    { timeUs: 600_000, frame: 18 },
    { timeUs: 800_000, frame: 24 },
    { timeUs: 1_300_000, frame: 39 },
  ].map((timestamp) => Object.freeze(timestamp)),
);

/**
 * A composition of schema 0.40 with two Custom HTML elements for AI authors
 * (D78): 10 s, 640x360, 30 fps, on a dark background. `html-css`, 640x220 at
 * the top for the whole 10 s, is CSS alone: a ball sized by the number
 * parameter `ball` and coloured by the colour parameter `accent` slides,
 * turns, and rounds its corners, the word `Kadrion` in the font `asset-font`
 * rises, and a bar fills over the 10 s. `html-script`, 640x140 below it from
 * 1 s for 9 s, is script: twelve dots placed by the seeded `Math.random` and
 * dimmed by it each frame, and the text parameter `label` revealed letter by
 * letter from `Date.now` and moved by `performance.now`, in a
 * `requestAnimationFrame` callback. Both read only the managed clock, so each
 * frame depends on its time alone. Every text uses only characters of
 * `FONT_GLYPHS`.
 */
export const customHtmlComposition: unknown = deepFreeze(customHtml);

/**
 * The golden timestamps of `customHtmlComposition`, with their frame index at
 * 30 fps: the five of the reference spike.
 */
export const customHtmlGoldenTimestamps: readonly GoldenTimestamp[] = Object.freeze(
  [
    { timeUs: 0, frame: 0 },
    { timeUs: 2_500_000, frame: 75 },
    { timeUs: 5_000_000, frame: 150 },
    { timeUs: 7_500_000, frame: 225 },
    { timeUs: 9_900_000, frame: 297 },
  ].map((timestamp) => Object.freeze(timestamp)),
);

/**
 * A composition of schema 0.5 with three scenes in sequence (D54): 1 s, 1.5 s,
 * and 0.7 s, each starting on the frame grid of 30 fps, with nodes in scene
 * time — keyframes, an image, a Custom HTML element, a text whose lifetime
 * reaches past its scene — a clip of the middle scene, and a composition clip
 * that spans all three.
 */
export const scenesComposition: unknown = deepFreeze(scenes);

/** A document before a migration step and what the step must make of it, both written by hand. */
export interface MigrationPair {
  readonly before: unknown;
  readonly after: unknown;
}

/**
 * The hand-written pair of the step 0.1 → 0.2 (D35.5, D42.7): keys out of their
 * usual order, a `type` in the first and in the last place, every node type, a
 * keyframe past the end, and a duration that is not the reference's.
 */
export const migrationPair01To02: MigrationPair = deepFreeze({
  before: migrationBefore,
  after: migrationAfter,
});

/**
 * The hand-written pair of the step 0.2 → 0.3 (D35.5, D50.7): the document the
 * pair of 0.1 → 0.2 ends with, whose image child, a key out of its usual
 * order, is the only node that gains a key: `fit: "fill"` at its end.
 */
export const migrationPair02To03: MigrationPair = deepFreeze({
  before: migration03Before,
  after: migration03After,
});

/**
 * The hand-written pair of the step 0.3 → 0.4 (D35.5, D52.6): the document the
 * pair of 0.2 → 0.3 ends with, plus a video node whose `type` is its last key,
 * a video child of the group whose `fit` is its second key, and a clip whose
 * keys are in reverse order. Each video gains `volume: 0` at its end, and the
 * clip `sourceStartUs: 0`, `volume: 1`, `fadeInUs: 0`, and `fadeOutUs: 0`.
 */
export const migrationPair03To04: MigrationPair = deepFreeze({
  before: migration04Before,
  after: migration04After,
});

/**
 * The hand-written pair of the step 0.4 → 0.5 (D35.5, D54.4): the document the
 * pair of 0.3 → 0.4 ends with, whose one scene gains `durationUs: 3000000`, the
 * composition's, directly after its `id`, and `clips: []` at its end.
 */
export const migrationPair04To05: MigrationPair = deepFreeze({
  before: migration05Before,
  after: migration05After,
});

/**
 * The hand-written pair of the step 0.5 → 0.6 (D35.5, D56): the document the
 * pair of 0.4 → 0.5 ends with, whose one scene gains `transitions: []` at its
 * end, and so does the composition.
 */
export const migrationPair05To06: MigrationPair = deepFreeze({
  before: migration06Before,
  after: migration06After,
});

/**
 * The hand-written pair of the step 0.6 → 0.7 (D35.5, D57): the document the
 * pair of 0.5 → 0.6 ends with, whose `schemaVersion` alone changes.
 */
export const migrationPair06To07: MigrationPair = deepFreeze({
  before: migration07Before,
  after: migration07After,
});

/**
 * The hand-written pair of the step 0.7 → 0.8 (D35.5, D58): the document the
 * pair of 0.6 → 0.7 ends with, whose `schemaVersion` changes and which gains an
 * empty template section at its end.
 */
export const migrationPair07To08: MigrationPair = deepFreeze({
  before: migration08Before,
  after: migration08After,
});

/**
 * The hand-written pair of the step 0.8 → 0.9 (D35.5, D59): the document the
 * pair of 0.7 → 0.8 ends with, whose `schemaVersion` changes and whose template
 * section gains an empty list of conditions and of repeats.
 */
export const migrationPair08To09: MigrationPair = deepFreeze({
  before: migration09Before,
  after: migration09After,
});

/**
 * The hand-written pair of the step 0.9 → 0.10 (D35.5, D63): the document the
 * pair of 0.8 → 0.9 ends with, whose `schemaVersion` changes and whose image
 * and two videos, the image and one video children of a group, gain the
 * centred focus `{ x: 500, y: 500 }` right after their `fit`.
 */
export const migrationPair09To10: MigrationPair = deepFreeze({
  before: migration10Before,
  after: migration10After,
});

/**
 * The hand-written pair of the step 0.10 → 0.11 (D35.5, D66): the document the
 * pair of 0.9 → 0.10 ends with, whose `schemaVersion` alone changes.
 */
export const migrationPair010To011: MigrationPair = deepFreeze({
  before: migration11Before,
  after: migration11After,
});

/**
 * The hand-written pair of the step 0.11 → 0.12 (D35.5, D67): the document the
 * pair of 0.10 → 0.11 ends with, whose `schemaVersion` changes, whose two
 * animations lose their `interpolation`, and each of whose keyframes gains
 * `easing: { kind: 'linear' }` right after its `value`. It has no transition,
 * so the compatibility corpus carries the transitions of the step.
 */
export const migrationPair011To012: MigrationPair = deepFreeze({
  before: migration12Before,
  after: migration12After,
});

/**
 * The hand-written pair of the step 0.12 → 0.13 (D35.5, D68): the document the
 * pair of 0.11 → 0.12 ends with, whose `schemaVersion` changes, each of whose
 * transformable nodes gains `rotation: 0` and `origin: { x: 0, y: 0 }` right
 * after its `scale`, each of whose images and videos gains a crop of four
 * zero insets and `cornerRadius: 0` right after its `focus`, and whose
 * background gains an empty `animations` right after its `color`.
 */
export const migrationPair012To013: MigrationPair = deepFreeze({
  before: migration13Before,
  after: migration13After,
});

/**
 * The hand-written pair of the step 0.13 → 0.14 (D35.5, D69): the document the
 * pair of 0.12 → 0.13 ends with, whose `schemaVersion` changes and each of
 * whose text nodes gains a style with no stroke, no shadow, and no box and an
 * empty `textAnimations` right after its `color`.
 */
export const migrationPair013To014: MigrationPair = deepFreeze({
  before: migration14Before,
  after: migration14After,
});

/**
 * The hand-written pair of the step 0.14 → 0.15 (D35.5, D70): the document the
 * pair of 0.13 → 0.14 ends with, whose `schemaVersion` changes and which gains
 * a safe area of the whole canvas right after its `height`; it has no captions,
 * whose style the step changes, so the unit tests of the step state those.
 */
export const migrationPair014To015: MigrationPair = deepFreeze({
  before: migration15Before,
  after: migration15After,
});

/**
 * The hand-written pair of the step 0.15 → 0.16 (D35.5, D71): the document the
 * pair of 0.14 → 0.15 ends with, whose `schemaVersion` changes and whose scene,
 * group, and the image, video, and text in the group and the scene gain an
 * empty list of effects as their last field; Custom HTML gains none.
 */
export const migrationPair015To016: MigrationPair = deepFreeze({
  before: migration16Before,
  after: migration16After,
});

/**
 * The hand-written pair of the step 0.16 → 0.17 (D35.5, D72): the document the
 * pair of 0.15 → 0.16 ends with, whose `schemaVersion` changes and nothing
 * else, since 0.17 only adds kinds of effects.
 */
export const migrationPair016To017: MigrationPair = deepFreeze({
  before: migration17Before,
  after: migration17After,
});

/**
 * The hand-written pair of the step 0.17 → 0.18 (D35.5, D73): the document the
 * pair of 0.16 → 0.17 ends with, whose `schemaVersion` changes and nothing
 * else, since 0.18 only adds the node type `shape`.
 */
export const migrationPair017To018: MigrationPair = deepFreeze({
  before: migration18Before,
  after: migration18After,
});

/**
 * The hand-written pair of the step 0.18 → 0.19 (D35.5, D74): the document the
 * pair of 0.17 → 0.18 ends with, whose `schemaVersion` changes and nothing
 * else, since 0.19 only adds the asset type `svg`.
 */
export const migrationPair018To019: MigrationPair = deepFreeze({
  before: migration19Before,
  after: migration19After,
});

/**
 * The hand-written pair of the step 0.19 → 0.20 (D35.5, D75): the document the
 * pair of 0.18 → 0.19 ends with, whose `schemaVersion` changes and whose
 * images, videos, texts, captions, shapes, and groups, at any depth, end with
 * no mask, no matte, and the normal blend mode.
 */
export const migrationPair019To020: MigrationPair = deepFreeze({
  before: migration20Before,
  after: migration20After,
});

/**
 * The hand-written pair of the step 0.20 → 0.21 (D35.5, D76): the document the
 * pair of 0.19 → 0.20 ends with, whose `schemaVersion` changes and which gains
 * an empty list of definitions directly before its template.
 */
export const migrationPair020To021: MigrationPair = deepFreeze({
  before: migration21Before,
  after: migration21After,
});

/**
 * The hand-written pair of the step 0.21 → 0.22 (D35.5, D77): the document the
 * pair of 0.20 → 0.21 ends with, whose `schemaVersion` changes; it has no
 * definition and no instance, so nothing else does.
 */
export const migrationPair021To022: MigrationPair = deepFreeze({
  before: migration22Before,
  after: migration22After,
});

/**
 * The hand-written pair of the step 0.22 → 0.23 (D35.5, D78): the document the
 * pair of 0.21 → 0.22 ends with, whose `schemaVersion` changes and whose one
 * Custom HTML element gains an empty list of fonts and of parameters.
 */
export const migrationPair022To023: MigrationPair = deepFreeze({
  before: migration23Before,
  after: migration23After,
});

/**
 * The hand-written pair of the step 0.23 → 0.24 (D35.5, D82.8): the document
 * the pair of 0.22 → 0.23 ends with, whose `schemaVersion` changes and whose
 * video nodes and audio clips each gain the time map of speed 1 forwards —
 * `sourceStartRemainder: 0`, `speed: { num: 1, den: 1 }`, and `reverse: false`
 * — after `sourceStartUs`.
 */
export const migrationPair023To024: MigrationPair = deepFreeze({
  before: migration24Before,
  after: migration24After,
});

/**
 * The hand-written pair of the step 0.24 → 0.25 (D35.5, D83.9): the document
 * the pair of 0.23 → 0.24 ends with, whose `schemaVersion` changes and whose
 * text nodes each gain `frame: { kind: 'none' }` after `fontSize` and
 * `align: 'left'` and `verticalAlign: 'top'` after the `box` of their style.
 */
export const migrationPair024To025: MigrationPair = deepFreeze({
  before: migration25Before,
  after: migration25After,
});

/**
 * The hand-written pair of the step 0.25 → 0.26 (D35.5, D85.7): the document
 * the pair of 0.24 → 0.25 ends with, whose `schemaVersion` changes, whose
 * video nodes each gain `fadeInUs: 0` and `fadeOutUs: 0` after `volume`, and
 * whose audio clips each gain `animations: []` after `fadeOutUs`.
 */
export const migrationPair025To026: MigrationPair = deepFreeze({
  before: migration26Before,
  after: migration26After,
});

/**
 * The hand-written pair of the step 0.26 → 0.27 (D35.5, D89.3): the document
 * the pair of 0.25 → 0.26 ends with, whose `schemaVersion` changes and whose
 * transformable nodes, in scenes and in groups, each gain
 * `flip: { x: false, y: false }` after `origin`; its background has none.
 */
export const migrationPair026To027: MigrationPair = deepFreeze({
  before: migration27Before,
  after: migration27After,
});

/**
 * The hand-written pair of the step 0.27 → 0.28 (D35.5, D89.2): the document
 * the pair of 0.26 → 0.27 ends with, whose `schemaVersion` changes and which
 * gains `clear: 'white'` after its `safeArea`; nothing else changes.
 */
export const migrationPair027To028: MigrationPair = deepFreeze({
  before: migration28Before,
  after: migration28After,
});

/**
 * The hand-written pair of the step 0.28 → 0.29 (D35.5, D89.1): the document
 * the pair of 0.27 → 0.28 ends with, whose `schemaVersion` changes and nothing
 * else, since 0.29 only widens the bound of a side of the canvas.
 */
export const migrationPair028To029: MigrationPair = deepFreeze({
  before: migration29Before,
  after: migration29After,
});

/**
 * The hand-written pair of the step 0.29 → 0.30 (D35.5, D91.1): the document
 * the pair of 0.28 → 0.29 ends with, whose `schemaVersion` changes and whose
 * every transformable node, a group's children and the nodes of a definition
 * included, gets four zero corners after its flip; a background gets none.
 */
export const migrationPair029To030: MigrationPair = deepFreeze({
  before: migration30Before,
  after: migration30After,
});

/**
 * The hand-written pair of the step 0.30 → 0.31 (D35.5, D91.2): the document
 * the pair of 0.29 → 0.30 ends with, whose `schemaVersion` changes and whose
 * two text nodes, a group's child among them, get the number `none` after
 * their text; no other node gets one.
 */
export const migrationPair030To031: MigrationPair = deepFreeze({
  before: migration31Before,
  after: migration31After,
});

/**
 * The hand-written pair of the step 0.31 → 0.32 (D35.5, D94.1): the document
 * the pair of 0.30 → 0.31 ends with, whose `schemaVersion` changes and whose
 * position animation, that of a group, gets `orientToPath: false` after its
 * property and zero tangents after the easing of each keyframe, whatever the
 * order of the keyframe's keys; no other animation changes.
 */
export const migrationPair031To032: MigrationPair = deepFreeze({
  before: migration32Before,
  after: migration32After,
});

/**
 * The hand-written pair of the step 0.32 → 0.33 (D35.5, D94.3): the document
 * the pair of 0.31 → 0.32 ends with, whose `schemaVersion` changes and whose
 * Custom HTML element gets `assetIds: []` after its `fontAssetIds`; no other
 * node changes.
 */
export const migrationPair032To033: MigrationPair = deepFreeze({
  before: migration33Before,
  after: migration33After,
});

/**
 * The hand-written pair of the step 0.33 → 0.34 (D35.5, D96.1): the composition
 * of shapes as 0.33 had it, whose `schemaVersion` changes and the `dash` array
 * of every shape's stroke, in the scene and in its group, becomes
 * `{ unit: 'permille', lengths }` in its place; no other key changes.
 */
export const migrationPair033To034: MigrationPair = deepFreeze({
  before: migration34Before,
  after: migration34After,
});

/**
 * The hand-written pair of the step 0.34 → 0.35 (D35.5, D96.3): the composition
 * of shapes as 0.34 had it, whose `schemaVersion` changes and whose every
 * shape's stroke, in the scene and in its group, gains heads of none after its
 * `join`; no other key changes.
 */
export const migrationPair034To035: MigrationPair = deepFreeze({
  before: migration35Before,
  after: migration35After,
});

/**
 * The hand-written pair of the step 0.35 → 0.36 (D35.5, D99.1): the second
 * reference composition as 0.35 had it, whose `schemaVersion` changes and
 * whose three video nodes, two in the scene and one in its group, gain
 * `alpha: { kind: 'none' }` after their `assetId`; no other key changes.
 */
export const migrationPair035To036: MigrationPair = deepFreeze({
  before: migration36Before,
  after: migration36After,
});

/**
 * The hand-written pair of the step 0.36 → 0.37 (D35.5, D102): the captions
 * composition as 0.36 had it, whose `schemaVersion` changes and whose ten
 * words gain `pageStart: false` after their `durationUs`; no other key
 * changes.
 */
export const migrationPair036To037: MigrationPair = deepFreeze({
  before: migration37Before,
  after: migration37After,
});

/**
 * The hand-written pair of the step 0.37 → 0.38 (D35.5, D104): the elements
 * composition as 0.37 had it, whose `schemaVersion` alone changes; every other
 * key, its place, and its value stay, since 0.38 adds only members of unions
 * that no document of 0.37 holds.
 */
export const migrationPair037To038: MigrationPair = deepFreeze({
  before: migration38Before,
  after: migration38After,
});

/**
 * The hand-written pair of the step 0.38 → 0.39 (D35.5, D104.3): the composition
 * of the element media as 0.38 had it, whose `schemaVersion` alone changes;
 * every other key, its place, and its value stay, since 0.39 adds only the
 * video node to the nodes of a definition, which no document of 0.38 holds.
 */
export const migrationPair038To039: MigrationPair = deepFreeze({
  before: migration39Before,
  after: migration39After,
});

/**
 * The hand-written pair of the step 0.39 → 0.40 (D35.5, D104.4): the comparison
 * composition as 0.39 had it, whose `schemaVersion` alone changes; every other
 * key, its place, and its value stay, since 0.40 adds only the Custom HTML node
 * to the nodes of a definition and the asset parameter, which no document of
 * 0.39 holds.
 */
export const migrationPair039To040: MigrationPair = deepFreeze({
  before: migration40Before,
  after: migration40After,
});

/** Which nodes of `lifetimeComposition` are active and which are shown at one time. */
export interface ExpectedLifetime {
  readonly timeUs: number;
  /** The nodes whose state says `active: true`, in document order (D42.3). */
  readonly active: readonly string[];
  /** The nodes whose element is not hidden, in document order (D42.4). */
  readonly shown: readonly string[];
  /** The evaluated x of `life-text`, which is evaluated whether or not it is active. */
  readonly positionX: number;
}

/** Hand-derived activity together with the rule it was derived with. */
export interface ExpectedLifetimes {
  readonly description: string;
  readonly rule: readonly string[];
  readonly times: readonly ExpectedLifetime[];
}

/** A small composition of schema 0.40 whose nodes begin and end inside it (D42.2). */
export const lifetimeComposition: unknown = deepFreeze(lifetime);

/**
 * What the runtime and the renderer must make of `lifetimeComposition` at its
 * boundary times. Derived by hand, never generated by an implementation.
 */
export const lifetimeExpected: ExpectedLifetimes = deepFreeze(lifetimeExpectations);

/**
 * What the runtime must produce for `referenceComposition` at the golden
 * timestamps. Derived by hand, never generated by an implementation.
 */
export const referenceExpectedStates: ExpectedStates = deepFreeze(expectedStates);

/**
 * What the DOM renderer must produce for `referenceComposition` at the golden
 * timestamps. Derived by hand from `referenceExpectedStates` and D22, never
 * generated by an implementation.
 */
export const referenceExpectedRender: ExpectedRender = deepFreeze(expectedRender);

/**
 * The second reference composition (D50.8): 2 s, 640x360, 30 fps, with the
 * video of `VIDEO_FIXTURE` in three nodes — at its own size with `fill`, with
 * `cover` from a later source time, and with `contain` inside a moving group
 * for part of the composition — and the reference image with `contain` and
 * `cover`. Its assets are the image of `generateReferenceAssets` and the video
 * that `videoFixtureArguments` makes.
 */
export const videoComposition: unknown = deepFreeze(video);

/**
 * A composition of schema 0.40 whose pictures are placed off their centre
 * (D63): 1 s, 640x360, 30 fps, one scene with a background and the reference
 * image and the video of `VIDEO_FIXTURE` twice each — the image with `cover` in
 * a tall box, focused on its left edge, and with `contain` in a wide box,
 * focused on its top right corner; the video with `cover` in a tall box,
 * focused at 850 per mille of its width, and with `contain` in a tall box,
 * focused on its bottom edge.
 */
export const focusComposition: unknown = deepFreeze(focus);

/** The golden timestamps of `focusComposition`, with their frame index at 30 fps. */
export const focusGoldenTimestamps: readonly GoldenTimestamp[] = deepFreeze([
  { timeUs: 0, frame: 0 },
  { timeUs: 500_000, frame: 15 },
]);

/**
 * A composition of schema 0.40 whose clips play at another speed, frozen, or
 * reversed (D82): 2 s, 640x360, 30 fps, one scene with a background and the
 * video with sound of `VIDEO_SOUND_FIXTURE` in six nodes — at a quarter of
 * its speed with a remainder, at half, at three halves, at four times,
 * reversed, and frozen (silent) — and two audio clips of the reference sound,
 * one at half speed and one reversed at three halves. Its assets are the video
 * that `videoSoundFixtureArguments` makes and the sound of
 * `generateReferenceAssets`.
 */
export const speedComposition: unknown = deepFreeze(speed);

/** The golden timestamps of `speedComposition`, with their frame index at 30 fps. */
export const speedGoldenTimestamps: readonly GoldenTimestamp[] = deepFreeze([
  { timeUs: 0, frame: 0 },
  { timeUs: 500_000, frame: 15 },
  { timeUs: 1_000_000, frame: 30 },
  { timeUs: 1_500_000, frame: 45 },
  { timeUs: 1_966_666, frame: 59 },
]);

/**
 * A composition of schema 0.40 whose texts lie in frames and whose captions
 * break by width (D83): 2 s, 640x360, 30 fps, two scenes of 1 s. The first
 * holds nine texts in frames of 190x104, one in each alignment, each with a
 * box behind its block of lines; the second a word wider than its frame,
 * more lines than a frame holds, a framed text with line feeds, a run of two
 * spaces, an outline, a shadow, and an entrance by line, a text without a
 * frame aligned to the centre of its widest line, and captions broken by
 * width whose spoken word has an outline and a shadow of its own (W5). Every
 * text is in the proportional font of `generateProportionalFontAsset`, and
 * every character has a glyph in it.
 */
export const framedTextComposition: unknown = deepFreeze(framedText);

/** The golden timestamps of `framedTextComposition`, with their frame index at 30 fps. */
export const framedTextGoldenTimestamps: readonly GoldenTimestamp[] = deepFreeze([
  { timeUs: 500_000, frame: 15 },
  { timeUs: 1_100_000, frame: 33 },
  { timeUs: 1_200_000, frame: 36 },
  { timeUs: 1_500_000, frame: 45 },
  { timeUs: 1_966_666, frame: 59 },
]);

/**
 * A composition of schema 0.40 with a transparent clear and no background
 * (D89.2): 1 s, 640x360, 30 fps, no assets. An opaque square; a disc whose
 * opacity grows from 0.25 to 0.75 as it moves over the clear; a rectangle
 * filled with a gradient from transparent to opaque red; and an orange square
 * of blend mode `multiply`, half over the opaque square and half over the
 * clear (D75). What no node covers is transparent black in its frames, and no
 * node has a mask or a matte.
 */
export const clearComposition: unknown = deepFreeze(clear);

/** The golden timestamps of `clearComposition`, with their frame index at 30 fps. */
export const clearGoldenTimestamps: readonly GoldenTimestamp[] = deepFreeze([
  { timeUs: 0, frame: 0 },
  { timeUs: 500_000, frame: 15 },
  { timeUs: 966_666, frame: 29 },
]);

/**
 * A composition of schema 0.40 whose nodes draw onto quadrilaterals by their
 * four corners (D91.1): 1 s, 640x360, 30 fps, one scene on a dark background.
 * An image with a crop, a corner radius, a shape mask, and a drop shadow, in
 * perspective; a text in a frame of 170x96 narrowed towards its right; a
 * rounded rectangle turned by 30° about 250, 750 and flipped left to right,
 * its corners moved after both; a group of a bar and a framed text, whose box
 * is the canvas, narrowed towards its right; an instance of a definition of a
 * disc and a square, its top corners drawn in; and a square whose top-left
 * corner moves towards its centre and beyond, linearly over the second: convex
 * at 0 and 500 000 µs, and from 566 666 µs a quadrilateral that is not convex,
 * when the square draws nothing. Its assets are the image of the reference and
 * the proportional font of the framed texts.
 */
export const cornersComposition: unknown = deepFreeze(corners);

/** The golden timestamps of `cornersComposition`, with their frame index at 30 fps. */
export const cornersGoldenTimestamps: readonly GoldenTimestamp[] = deepFreeze([
  { timeUs: 0, frame: 0 },
  { timeUs: 500_000, frame: 15 },
  { timeUs: 966_666, frame: 29 },
]);

/**
 * A composition of schema 0.40 whose texts show numbers (D91.2): 1 s, 640x360,
 * 30 fps, one scene on a dark background, its texts in the numeral font. A
 * count from 0 to 1 234 567,89, grouped by spaces with a decimal comma, on a
 * box, aligned right; a whole number from -3 through zero to 3 with the
 * suffix ` units`; six decimals after `$` in a frame of 260x60, eased by a
 * curve that overshoots; a score from 0 to 100 with a prefix and a suffix in
 * a frame of 120x80, its letters fading in one after another; `$` and a count
 * grouped by full stops that jumps in four steps; and a still number below
 * half a millionth that shows `0,000000` without a sign.
 */
export const numberComposition: unknown = deepFreeze(number);

/** The golden timestamps of `numberComposition`, with their frame index at 30 fps. */
export const numberGoldenTimestamps: readonly GoldenTimestamp[] = deepFreeze([
  { timeUs: 0, frame: 0 },
  { timeUs: 500_000, frame: 15 },
  { timeUs: 966_666, frame: 29 },
]);

/**
 * A composition of schema 0.40 whose nodes move along curved paths (D94.1):
 * 1.6 s, 640x360, 30 fps, one scene on a dark background. An arrow turned to
 * the direction of its path, along an S of two cubic Bézier segments, the
 * second eased in and out; an image along a curve eased out, a curve with
 * linear timing, a hold that jumps at 1.1 s, and a segment whose start tangent
 * alone is zero; and the text `Kadrion`, turned to its path, along a curve
 * whose timing overshoots past both ends, then in four steps. Its assets are
 * the image of the reference and the proportional font of the framed texts.
 */
export const motionPathComposition: unknown = deepFreeze(motionPath);

/** The golden timestamps of `motionPathComposition`, with their frame index at 30 fps. */
export const motionPathGoldenTimestamps: readonly GoldenTimestamp[] = deepFreeze([
  { timeUs: 0, frame: 0 },
  { timeUs: 400_000, frame: 12 },
  { timeUs: 800_000, frame: 24 },
  { timeUs: 1_200_000, frame: 36 },
  { timeUs: 1_566_666, frame: 47 },
]);

/**
 * A composition of schema 0.40 with a Custom HTML element that uses assets and
 * a list (D94.3, D94.4): 1.6 s, 640x360, 30 fps, one scene on a dark
 * background. The element runs the script asset `asset-chart-library` before
 * its html, shows the reference image and the SVG badge from
 * `kadrion.assets`, the title of the data asset `asset-chart-data`, its bars
 * growing over the first second, and the rows of the list parameter `rows`
 * that are shown. Its assets are the reference image and font, the SVG badge,
 * and the two assets of `generateCustomHtmlAssets`.
 */
export const customHtmlAssetsComposition: unknown = deepFreeze(customHtmlAssets);

/**
 * The reference composition of D99: a video node with alpha from a second
 * video asset. 2.6 s, 640x360, 30 fps, two scenes joined by a crossfade of
 * 400 ms. `scene-alpha`, 2 s on a backdrop of the reference image, holds the
 * video of `VIDEO_FIXTURE` cut out by the matte of `ALPHA_FIXTURE` in fifteen
 * nodes of 160x90: over the opaque clip with a bar between them, the use the
 * decision is for; with `cover`, a focus, and a corner radius; with
 * `contain`; cropped; at half its opacity; multiplied with the backdrop; with
 * a drop shadow and with a glow, which follow the outline of the alpha; under
 * a feathered mask and through a matte; reversed, at three halves of its
 * speed, and frozen; in a moving group for part of the scene; turned, scaled,
 * and mirrored; and the matte as its own picture and alpha. `scene-clips`,
 * 1 s, holds two cut-outs of one layer joined by a wipe of 200 ms. Its assets
 * are the reference image and the videos that `videoFixtureArguments` and
 * `alphaFixtureArguments` make.
 */
export const alphaComposition: unknown = deepFreeze(alpha);

/**
 * The golden timestamps of `alphaComposition`, with their frame index at 30
 * fps: its first frame, two frames of the first scene, the middle of the
 * crossfade of the scenes, the middle of the wipe of the clips, and its last
 * frame.
 */
export const alphaGoldenTimestamps: readonly GoldenTimestamp[] = deepFreeze([
  { timeUs: 0, frame: 0 },
  { timeUs: 500_000, frame: 15 },
  { timeUs: 1_000_000, frame: 30 },
  { timeUs: 1_800_000, frame: 54 },
  { timeUs: 2_100_000, frame: 63 },
  { timeUs: 2_566_666, frame: 77 },
]);

/** The golden timestamps of `videoComposition`, with their frame index at 30 fps. */
export const videoGoldenTimestamps: readonly GoldenTimestamp[] = deepFreeze([
  { timeUs: 0, frame: 0 },
  { timeUs: 500_000, frame: 15 },
  { timeUs: 1_000_000, frame: 30 },
  { timeUs: 1_500_000, frame: 45 },
  { timeUs: 1_966_666, frame: 59 },
]);

export const goldenTimestamps: readonly GoldenTimestamp[] = deepFreeze([
  { timeUs: 0, frame: 0 },
  { timeUs: 2_500_000, frame: 75 },
  { timeUs: 5_000_000, frame: 150 },
  { timeUs: 7_500_000, frame: 225 },
  { timeUs: 9_900_000, frame: 297 },
]);
