/**
 * @kadrion/schema — JSON Schema, TypeScript types, validation, migrations.
 *
 * Schema 0.40, as decided by D13–D17, D42, D50, D52, D54, D56, D57, D58, D59, D63, D66, D67,
 * D68, D69, D70, D71, D72, D73, D74, D75, D76, D77, D78, D82, D83, D85, D89, D91, D94, D96, D99, D102, and D104: the one version this build validates (D35.1). The schemas of 0.1 to 0.39 and the forward migration live behind
 * the entry point `@kadrion/schema/migrate`, so that the render page, which imports this entry
 * only, carries none of them (D21, D42.8). The instantiation of a template is exported by
 * `@kadrion/schema/template`; its core lies in this entry since elements are instantiated
 * wherever an instance is evaluated (D58.4, D77). The time map of a clip and the
 * multiplier notation of a speed (D82) are exported here, and by the entry
 * `@kadrion/schema/time-map` as well.
 */
export { atan2Degrees } from './angles.js';
export { audioPlan, heardSourceRange } from './audio-plan.js';
export type { AudioPlan, AudioPlanEntry, AudioPlanVolumeKey } from './audio-plan.js';
export { BLEND_MODES, compositionSchema, SCHEMA_VERSION } from './composition-schema.js';
export {
  CORNER_KEYS,
  cosSinOfDegrees,
  hasCorners,
  isConvexQuadrilateral,
  movedCorners,
} from './corners.js';
export type { CornerOffsets, CornerPoint, CornerTransform, Quadrilateral } from './corners.js';
export {
  definitionTimeUs,
  instanceDefinition,
  INSTANCE_PATH_SEPARATOR,
  MAX_INSTANCE_DEPTH,
} from './definitions.js';
export type { ValidationError, ValidationErrorCode, ValidationResult } from './errors.js';
export {
  MAX_PLACED_CUSTOM_HTML,
  MAX_PLACED_VIDEOS,
  placedCustomHtml,
  placedVideos,
  placedVideoSourceRange,
  scenePlacements,
  scenesAt,
  sceneTransitionAt,
  videoSceneTimeUs,
  videosInDefinitions,
} from './scenes.js';
export type {
  PlacedCustomHtml,
  PlacedVideo,
  PlacingInstance,
  SceneInstant,
  ScenePlacement,
  SceneSequence,
  SceneSpan,
  TransitionInstant,
  TransitionSpan,
} from './scenes.js';
export { isTemplate } from './template-values.js';
export { frameCount, frameToTimeUs, timeUsToFrame } from './frame-grid.js';
export {
  clipFrameIndex,
  sampledSourceRange,
  sourceDurationUs,
  sourceFrameIndex,
  sourceRangeFits,
  sourceTimeUs,
} from './source-frame.js';
export type { SourceMapping, SourceRange, TimeBase } from './source-frame.js';
export {
  advanceClipSource,
  clipSourceRange,
  clipSourceRangeWithin,
  clipTimeMap,
  formatSpeed,
  MAX_SPEED_DEN,
  parseSpeed,
  sceneTimesOfSource,
  shiftedTimeMap,
  sourceTimeOfMap,
  sourceTimeOfScene,
  speedProblem,
  timeMapSourceRange,
} from './time-map.js';
export type {
  AdvancedSource,
  ClipTimeMap,
  ClipTiming,
  Speed,
  SpeedReading,
  TimeRange,
} from './time-map.js';
export type {
  AnimatedProperty,
  AnimationKeyframe,
  Asset,
  AudioClip,
  BackgroundNode,
  BlendMode,
  CaptionHighlight,
  CaptionPageAnimation,
  CaptionStyle,
  CaptionsNode,
  CaptionWord,
  Clear,
  Composition,
  ClipTransition,
  ClipTransitionEffect,
  Corners,
  Crop,
  CustomHtmlNode,
  CustomHtmlParameter,
  Definition,
  DefinitionNode,
  Easing,
  Effect,
  EffectAnimation,
  EffectKind,
  Fit,
  Flip,
  Focus,
  FragmentTrack,
  FragmentUnit,
  GroupNode,
  ImageNode,
  InstanceInput,
  InstanceNode,
  Mask,
  MaskAnimation,
  Matte,
  NodeAnimation,
  PositionAnimation,
  PositionKeyframe,
  Origin,
  PathCommand,
  SafeArea,
  Scene,
  SceneNode,
  SceneTransition,
  SceneTransitionEffect,
  ShapeFill,
  ShapeGeometry,
  ShapeNode,
  ShapeDash,
  ShapeHead,
  ShapeStroke,
  ShapeTrim,
  Template,
  VideoAlpha,
  TemplateBinding,
  TemplateCondition,
  TemplateField,
  TemplateFieldValue,
  TemplateInput,
  TemplateInputType,
  TemplateRepeat,
  TextAnimation,
  TextFrame,
  TextNumber,
  TextNumberFormat,
  TextNode,
  TextStyle,
  TransitionDirection,
  TransitionEffect,
  ValidatedComposition,
  VideoNode,
  VolumeAnimation,
} from './types.js';
export { validateComposition } from './validate.js';
export {
  readSvg,
  svgColor,
  svgLength,
  svgMultiply,
  svgPaint,
  svgPathCommands,
  svgTransform,
  SVG_IDENTITY,
  SVG_NAMESPACE,
} from './svg.js';
export type {
  SvgDrawing,
  SvgElement,
  SvgElementName,
  SvgError,
  SvgErrorCode,
  SvgMatrix,
  SvgPaint,
  SvgPathCommand,
  SvgReading,
  SvgViewBox,
} from './svg.js';
