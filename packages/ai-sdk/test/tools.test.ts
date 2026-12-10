/**
 * Every tool of the catalogue on the host's bus (D46.4, D31.9). For every
 * command, the tool and the command give the same document byte for byte, the
 * same inverse, and the same created IDs; a refused call leaves the document
 * and the history untouched; and each tool accepts exactly the arguments its
 * own `inputSchema` accepts. `run_transaction` is one `dispatchTransaction`,
 * one history entry; `describe_document` reads and never writes.
 */
import { Ajv2020 } from 'ajv/dist/2020.js';
import {
  COMMAND_TOOL_METADATA,
  COMMAND_TYPES,
  clipTransitionAtCut,
  createCommandBus,
  describeDocument,
  type Command,
  type CommandBus,
  type MediaFacts,
} from '@kadrion/editor-sdk';
import { clipTransitionsComposition, referenceComposition } from '@kadrion/test-fixtures';
import { describe, expect, it } from 'vitest';

import { executeTool, TOOL_CATALOGUE, toolNameOf, type ToolBus } from '../src/index.js';

import { codeOf, isDeepFrozen, json, stateOf } from './support.js';

const HASH = 'sha256:2c26b46b68ffc68ff99b453c1d30413413422d706483bfa0f98a5e886266e7ae';
const VIDEO_HASH = `sha256:${'b'.repeat(64)}`;
const CLIP_HASH = `sha256:${'c'.repeat(64)}`;
const AUDIO_HASH = 'sha256:a383506e57b39f51b8952cff8a82f2a058e4d07b8c970068b8af84f72d058f97';

/** The media facts the host of these tests knows: both videos and their sound last 10 s, the reference sound 20 s (D49.6, D53). */
function mediaFacts(contentHash: string): MediaFacts | null {
  if (contentHash === VIDEO_HASH || contentHash === CLIP_HASH) {
    return { type: 'video', durationUs: 10_000_000, audioDurationUs: 10_000_000 };
  }
  return contentHash === AUDIO_HASH ? { type: 'audio', durationUs: 20_000_000 } : null;
}

/** A video node of the examples, and its asset (D50). */
const VIDEO_SETUP: readonly Command[] = [
  {
    type: 'AddAsset',
    asset: { id: 'asset-video', type: 'video', contentHash: VIDEO_HASH },
    index: 0,
  },
  {
    type: 'AddNode',
    parentId: 'scene-main',
    index: 4,
    node: {
      id: 'node-video',
      type: 'video',
      startUs: 0,
      durationUs: 1_000_000,
      position: { x: 0, y: 0 },
      scale: { x: 1, y: 1 },
      rotation: 0,
      origin: { x: 0, y: 0 },
      flip: { x: false, y: false },
      corners: {
        topLeft: { x: 0, y: 0 },
        topRight: { x: 0, y: 0 },
        bottomRight: { x: 0, y: 0 },
        bottomLeft: { x: 0, y: 0 },
      },
      opacity: 1,
      animations: [],
      assetId: 'asset-video',
      alpha: { kind: 'none' },
      sourceStartUs: 0,
      sourceStartRemainder: 0,
      speed: { num: 1, den: 1 },
      reverse: false,
      width: 320,
      height: 180,
      fit: 'contain',
      focus: { x: 500, y: 500 },
      crop: { top: 0, right: 0, bottom: 0, left: 0 },
      cornerRadius: 0,
      volume: 0,
      fadeInUs: 0,
      fadeOutUs: 0,
      effects: [],
      mask: { kind: 'none' },
      matte: { kind: 'none' },
      blendMode: 'normal',
    },
  },
];

/**
 * What a document needs before the example of a command changes it: the
 * reference composition has no second font or image, no unused asset, and no
 * animation with a keyframe to spare. Typed by the registry, so a new command
 * without a row fails compilation.
 */
/** The input of the examples of the template tools, and its binding (D58.6). */
const INPUT_SETUP: readonly Command[] = [
  {
    type: 'AddTemplateInput',
    index: 0,
    input: { id: 'headline', type: 'text', minLength: 1, maxLength: 40, default: 'Kadrion' },
  },
];
const BINDING_SETUP: readonly Command[] = [
  ...INPUT_SETUP,
  {
    type: 'AddTemplateBinding',
    index: 0,
    binding: {
      id: 'bind-headline',
      kind: 'property',
      nodeId: 'node-title',
      property: 'text',
      inputId: 'headline',
    },
  },
];

/** The inputs of the examples of the condition and repeat tools, and those of the examples (D59.6). */
const SWITCH_SETUP: readonly Command[] = [
  {
    type: 'AddTemplateInput',
    index: 0,
    input: { id: 'show-title', type: 'boolean', default: true },
  },
];
const CONDITION_SETUP: readonly Command[] = [
  ...SWITCH_SETUP,
  {
    type: 'AddTemplateCondition',
    index: 0,
    condition: { id: 'when-title', test: 'true', targetId: 'node-title', inputId: 'show-title' },
  },
];
const LIST_SETUP: readonly Command[] = [
  {
    type: 'AddTemplateInput',
    index: 0,
    input: {
      id: 'people',
      type: 'list',
      minItems: 0,
      maxItems: 8,
      fields: [{ key: 'name', type: 'text', minLength: 1, maxLength: 24 }],
      default: [[{ key: 'name', type: 'text', value: 'Kim' }]],
    },
  },
];
const REPEAT_SETUP: readonly Command[] = [
  ...LIST_SETUP,
  {
    type: 'AddTemplateRepeat',
    index: 0,
    repeat: { id: 'each-title', duration: 'target', targetId: 'node-title', inputId: 'people' },
  },
];

/** A definition, as the example of `AddDefinition` adds it (D76). */
const DEFINITION_SETUP: readonly Command[] = [
  {
    type: 'AddDefinition',
    index: 0,
    definition: {
      id: 'definition-badge',
      sourceHash: '',
      width: 200,
      height: 200,
      durationUs: 1_000_000,
      nodes: [
        {
          id: 'node-badge-background',
          type: 'background',
          startUs: 0,
          durationUs: 1_000_000,
          color: '#000000',
          animations: [],
        },
      ],
      clips: [],
      transitions: [],
      template: { inputs: [], bindings: [], conditions: [], repeats: [] },
    },
  },
];

/** An element with a title input and an instance of it, as the examples of D77 name them. */
const ELEMENT_SETUP: readonly Command[] = [
  {
    type: 'AddDefinition',
    index: 0,
    definition: {
      id: 'definition-lower-third',
      sourceHash: '',
      width: 400,
      height: 100,
      durationUs: 1_000_000,
      nodes: [
        {
          id: 'node-lower-third-title',
          type: 'text',
          startUs: 0,
          durationUs: 1_000_000,
          position: { x: 10, y: 10 },
          scale: { x: 1, y: 1 },
          rotation: 0,
          origin: { x: 0, y: 0 },
          flip: { x: false, y: false },
          corners: {
            topLeft: { x: 0, y: 0 },
            topRight: { x: 0, y: 0 },
            bottomRight: { x: 0, y: 0 },
            bottomLeft: { x: 0, y: 0 },
          },
          opacity: 1,
          animations: [],
          text: 'Name',
          number: { kind: 'none' },
          fontAssetId: 'asset-font',
          fontSize: 48,
          frame: { kind: 'none' },
          color: '#ffffff',
          style: {
            stroke: { kind: 'none' },
            shadow: { kind: 'none' },
            box: { kind: 'none' },
            align: 'left',
            verticalAlign: 'top',
          },
          textAnimations: [],
          effects: [],
          mask: { kind: 'none' },
          matte: { kind: 'none' },
          blendMode: 'normal',
        },
      ],
      clips: [],
      transitions: [],
      template: {
        inputs: [{ id: 'title', type: 'text', minLength: 1, maxLength: 40, default: 'Name' }],
        bindings: [
          {
            id: 'lower-third-title',
            kind: 'property',
            nodeId: 'node-lower-third-title',
            property: 'text',
            inputId: 'title',
          },
        ],
        conditions: [],
        repeats: [],
      },
    },
  },
  {
    type: 'AddNode',
    parentId: 'scene-main',
    index: 0,
    node: {
      id: 'node-lower-third',
      type: 'instance',
      startUs: 0,
      durationUs: 1_000_000,
      position: { x: 0, y: 0 },
      scale: { x: 1, y: 1 },
      rotation: 0,
      origin: { x: 0, y: 0 },
      flip: { x: false, y: false },
      corners: {
        topLeft: { x: 0, y: 0 },
        topRight: { x: 0, y: 0 },
        bottomRight: { x: 0, y: 0 },
        bottomLeft: { x: 0, y: 0 },
      },
      opacity: 1,
      animations: [],
      definitionId: 'definition-lower-third',
      inputs: [],
      sourceStartUs: 0,
      width: 400,
      height: 100,
      fit: 'fill',
      effects: [],
      mask: { kind: 'none' },
      matte: { kind: 'none' },
      blendMode: 'normal',
    },
  },
];

/** The element with a title its instance gives. */
const ELEMENT_VALUE_SETUP: readonly Command[] = [
  ...ELEMENT_SETUP,
  {
    type: 'SetInstanceInput',
    instanceId: 'node-lower-third',
    input: { inputId: 'title', type: 'text', value: 'Grace Hopper' },
  },
];

/** The group converted to a definition, as the example of `ConvertToDefinition` does it (D76). */
const CONVERT_SETUP: readonly Command[] = [
  {
    type: 'ConvertToDefinition',
    fromNodeId: 'node-group',
    toNodeId: 'node-group',
    definitionId: 'definition-group',
    instanceId: 'node-group-instance',
    index: 0,
  },
];

/** A second scene, as the example of `AddScene` adds it. */
const OUTRO_SETUP: readonly Command[] = [
  {
    type: 'AddScene',
    index: 1,
    scene: {
      id: 'scene-outro',
      durationUs: 3_000_000,
      nodes: [
        {
          id: 'node-outro-background',
          type: 'background',
          startUs: 0,
          durationUs: 3_000_000,
          color: '#000000',
          animations: [],
        },
      ],
      clips: [],
      transitions: [],
      effects: [],
    },
  },
];

/** A transition between the reference scene and the second scene (D56). */
const TRANSITION_SETUP: readonly Command[] = [
  ...OUTRO_SETUP,
  {
    type: 'AddSceneTransition',
    index: 0,
    transition: {
      id: 'transition-outro',
      fromSceneId: 'scene-main',
      toSceneId: 'scene-outro',
      durationUs: 500_000,
      effect: { kind: 'crossfade' },
      easing: { kind: 'linear' },
    },
  },
];

/** A captions node of the examples (D57). */
const CAPTIONS_SETUP: readonly Command[] = [
  {
    type: 'AddNode',
    parentId: 'scene-main',
    index: 4,
    node: {
      id: 'node-captions',
      type: 'captions',
      startUs: 0,
      durationUs: 2_000_000,
      position: { x: 40, y: 1500 },
      scale: { x: 1, y: 1 },
      rotation: 0,
      origin: { x: 0, y: 0 },
      flip: { x: false, y: false },
      corners: {
        topLeft: { x: 0, y: 0 },
        topRight: { x: 0, y: 0 },
        bottomRight: { x: 0, y: 0 },
        bottomLeft: { x: 0, y: 0 },
      },
      opacity: 1,
      animations: [],
      fontAssetId: 'asset-font',
      width: 1000,
      height: 300,
      style: {
        fontSize: 64,
        lineHeight: 80,
        color: '#ffffff',
        highlight: {
          color: '#ffd400',
          scale: 1,
          tracks: [],
          underline: { kind: 'none' },
          box: { kind: 'none' },
          stroke: { kind: 'none' },
          shadow: { kind: 'none' },
        },
        align: 'center',
        verticalAlign: 'bottom',
        maxLineLength: 16,
        maxLines: 2,
        lineBreak: 'characters',
        stroke: { kind: 'none' },
        shadow: { kind: 'none' },
        box: { kind: 'none' },
        pageIn: { kind: 'none' },
        pageOut: { kind: 'none' },
      },
      words: [
        { text: 'Made', startUs: 0, durationUs: 300_000, pageStart: false },
        { text: 'with', startUs: 300_000, durationUs: 200_000, pageStart: false },
        { text: 'Kadrion', startUs: 500_000, durationUs: 400_000, pageStart: false },
      ],
      effects: [],
      mask: { kind: 'none' },
      matte: { kind: 'none' },
      blendMode: 'normal',
    },
  },
];

/** The text animation of the examples, on the title (D69). */
const TEXT_ANIMATION_SETUP: readonly Command[] = COMMAND_TOOL_METADATA.filter(
  ({ commandType }) => commandType === 'AddTextAnimation',
).map(({ commandType, example }) => ({ type: commandType, ...example }) as Command);

/** The effect of the examples, on the image (D71). */
const EFFECT_SETUP: readonly Command[] = COMMAND_TOOL_METADATA.filter(
  ({ commandType }) => commandType === 'AddEffect',
).map(({ commandType, example }) => ({ type: commandType, ...example }) as Command);

/** A second effect of the image, after the first. */
const TWO_EFFECTS_SETUP: readonly Command[] = [
  ...EFFECT_SETUP,
  {
    type: 'AddEffect',
    ownerId: 'node-image',
    index: 1,
    effect: { id: 'effect-image-grey', kind: 'grayscale', amount: 1, animations: [] },
  },
];

/** A shape of the examples (D73). */
const SHAPE_SETUP: readonly Command[] = [
  {
    type: 'AddNode',
    parentId: 'scene-main',
    index: 4,
    node: {
      id: 'node-shape',
      type: 'shape',
      startUs: 0,
      durationUs: 1_000_000,
      position: { x: 0, y: 0 },
      scale: { x: 1, y: 1 },
      rotation: 0,
      origin: { x: 0, y: 0 },
      flip: { x: false, y: false },
      corners: {
        topLeft: { x: 0, y: 0 },
        topRight: { x: 0, y: 0 },
        bottomRight: { x: 0, y: 0 },
        bottomLeft: { x: 0, y: 0 },
      },
      opacity: 1,
      animations: [],
      width: 200,
      height: 100,
      // An open path, so that the example of set_shape_stroke may carry a head (D96.3).
      geometry: {
        kind: 'path',
        fillRule: 'nonzero',
        commands: [
          { kind: 'move', x: 0, y: 100 },
          { kind: 'line', x: 100, y: 0 },
          { kind: 'line', x: 200, y: 100 },
        ],
      },
      fill: { kind: 'solid', color: '#f79009' },
      stroke: {
        color: '#000000',
        width: 0,
        dash: { unit: 'permille', lengths: [] },
        cap: 'butt',
        join: 'miter',
        heads: { start: { kind: 'none' }, end: { kind: 'none' } },
      },
      trim: { start: 0, end: 1000 },
      effects: [],
      mask: { kind: 'none' },
      matte: { kind: 'none' },
      blendMode: 'normal',
    },
  },
];

const SETUP: { readonly [T in Command['type']]: readonly Command[] } = {
  SetNodePosition: [],
  SetNodeOpacity: [],
  SetTextContent: [],
  AddNode: [],
  RemoveNode: [],
  DuplicateNode: [],
  ReorderNode: [],
  SetNodeScale: [],
  SetNodeSize: [],
  SetNodeColor: [],
  SetTextFontSize: [],
  SetTextFont: [
    {
      type: 'AddAsset',
      asset: { id: 'asset-font-bold', type: 'font', contentHash: HASH },
      index: 0,
    },
  ],
  SetImageAsset: [
    { type: 'AddAsset', asset: { id: 'asset-photo', type: 'image', contentHash: HASH }, index: 0 },
  ],
  AddAsset: [],
  RemoveAsset: [
    { type: 'AddAsset', asset: { id: 'asset-photo', type: 'image', contentHash: HASH }, index: 0 },
  ],
  AddAnimation: [],
  RemoveAnimation: [],
  SetOpacityKeyframe: [],
  SetPositionKeyframe: [],
  SetKeyframeTangents: [],
  SetPositionOrient: [],
  SetScaleKeyframe: [],
  AddKeyframe: [],
  RemoveKeyframe: [
    {
      type: 'SetOpacityKeyframe',
      animationId: 'anim-title-opacity',
      timeUs: 5_000_000,
      opacity: 0.5,
    },
  ],
  MoveKeyframe: [],
  SetKeyframeEasing: [],
  SetKeyframeValue: [
    {
      type: 'AddAnimation',
      nodeId: 'node-image',
      index: 0,
      animation: {
        id: 'anim-image-rotation',
        property: 'rotation',
        keyframes: [
          { timeUs: 0, value: 0, easing: { kind: 'linear' } },
          { timeUs: 1_000_000, value: 180, easing: { kind: 'linear' } },
        ],
      },
    },
  ],
  SetNodeLifetime: [],
  SetNodeFit: [],
  SetNodeFocus: [],
  SetNodeRotation: [],
  SetNodeOrigin: [],
  SetNodeFlip: [],
  SetNodeCorners: [],
  SetNodeCrop: [],
  SetNodeCornerRadius: [],
  SetVideoAsset: [
    ...VIDEO_SETUP,
    {
      type: 'AddAsset',
      asset: { id: 'asset-clip', type: 'video', contentHash: CLIP_HASH },
      index: 0,
    },
  ],
  SetVideoAlpha: [
    ...VIDEO_SETUP,
    {
      type: 'AddAsset',
      asset: { id: 'asset-clip-alpha', type: 'video', contentHash: CLIP_HASH },
      index: 0,
    },
  ],
  SetVideoSource: VIDEO_SETUP,
  SetVideoVolume: VIDEO_SETUP,
  AddAudioClip: [],
  RemoveAudioClip: [],
  SetClipVolume: [],
  SetClipFades: [],
  SetClipSource: [],
  AddScene: [],
  RemoveScene: OUTRO_SETUP,
  DuplicateScene: [],
  ReorderScene: OUTRO_SETUP,
  SetSceneDuration: [],
  MoveNodeToScene: OUTRO_SETUP,
  AddSceneAudioClip: [],
  MoveClip: [],
  TrimClipStart: [],
  TrimClipEnd: [],
  SplitClip: [],
  JoinClips: [
    { type: 'SplitClip', clipId: 'node-title', atUs: 5_000_000, newClipId: 'node-title-tail' },
  ],
  SetClipSpeed: [],
  SetClipReverse: [],
  AddSceneTransition: OUTRO_SETUP,
  AddClipTransition: [
    { type: 'TrimClipEnd', clipId: 'node-title', endUs: 5_000_000 },
    { type: 'TrimClipStart', clipId: 'node-custom-html', startUs: 4_500_000 },
  ],
  RemoveTransition: TRANSITION_SETUP,
  SetTransitionDuration: TRANSITION_SETUP,
  SetTransitionEffect: TRANSITION_SETUP,
  SetTransitionEasing: TRANSITION_SETUP,
  AddEffect: [],
  RemoveEffect: EFFECT_SETUP,
  ReorderEffect: TWO_EFFECTS_SETUP,
  SetEffect: EFFECT_SETUP,
  SetCaptionWords: CAPTIONS_SETUP,
  SetCaptionWord: CAPTIONS_SETUP,
  SetCaptionPageStarts: CAPTIONS_SETUP,
  SetCaptionStyle: CAPTIONS_SETUP,
  SetTextStyle: [],
  SetTextNumber: [],
  SetShapeGeometry: SHAPE_SETUP,
  SetShapeFill: SHAPE_SETUP,
  SetShapeStroke: SHAPE_SETUP,
  SetShapeTrim: SHAPE_SETUP,
  MoveShapePoint: SHAPE_SETUP,
  InsertShapePoint: SHAPE_SETUP,
  DeleteShapePoint: SHAPE_SETUP,
  SetShapeSegmentCurve: SHAPE_SETUP,
  SetBlendMode: [],
  SetNodeMask: [],
  SetNodeMatte: SHAPE_SETUP,
  AddTextAnimation: [],
  RemoveTextAnimation: TEXT_ANIMATION_SETUP,
  SetTextAnimation: TEXT_ANIMATION_SETUP,
  SetCaptionHighlight: CAPTIONS_SETUP,
  SetCaptionPageAnimation: CAPTIONS_SETUP,
  SetSafeArea: [],
  SetCompositionClear: [],
  AddTemplateInput: [],
  RemoveTemplateInput: INPUT_SETUP,
  SetTemplateInput: BINDING_SETUP,
  AddTemplateBinding: INPUT_SETUP,
  RemoveTemplateBinding: BINDING_SETUP,
  AddTemplateCondition: SWITCH_SETUP,
  RemoveTemplateCondition: CONDITION_SETUP,
  AddTemplateRepeat: LIST_SETUP,
  RemoveTemplateRepeat: REPEAT_SETUP,
  AddDefinition: [],
  RemoveDefinition: DEFINITION_SETUP,
  ConvertToDefinition: [],
  ExpandInstance: CONVERT_SETUP,
  SetInstanceInput: ELEMENT_SETUP,
  ClearInstanceInput: ELEMENT_VALUE_SETUP,
  ReplaceDefinition: DEFINITION_SETUP,
  SetCustomHtml: [],
};

function prepared(type: Command['type']): CommandBus {
  const bus = createCommandBus(referenceComposition, { mediaFacts });
  for (const command of SETUP[type]) bus.dispatch(command);
  return bus;
}

/** The capabilities `executeTool` is given and nothing else, on a frozen object (D31.5). */
function toolBus(bus: CommandBus): ToolBus {
  return Object.freeze({
    getDocument: () => bus.getDocument(),
    dispatch: (command: unknown) => bus.dispatch(command),
    dispatchTransaction: (commands: unknown) => bus.dispatchTransaction(commands),
  });
}

/** A bus that records which of its methods a call used. */
function recording(bus: CommandBus): { bus: ToolBus; calls: string[] } {
  const calls: string[] = [];
  return {
    calls,
    bus: Object.freeze({
      getDocument: () => {
        calls.push('getDocument');
        return bus.getDocument();
      },
      dispatch: (command: unknown) => {
        calls.push('dispatch');
        return bus.dispatch(command);
      },
      dispatchTransaction: (commands: unknown) => {
        calls.push('dispatchTransaction');
        return bus.dispatchTransaction(commands);
      },
    }),
  };
}

describe('every command tool equals its command (D46.4, D31.9)', () => {
  it.each(COMMAND_TOOL_METADATA.map((metadata) => [toolNameOf(metadata.commandType), metadata]))(
    '%s gives the document, inverse, and IDs of the command, byte for byte',
    (name, { commandType, example }) => {
      const viaTool = prepared(commandType);
      const viaCommand = prepared(commandType);
      const before = viaTool.getDocument();
      const tool = executeTool(toolBus(viaTool), name, structuredClone(example));
      const command = viaCommand.dispatch({ type: commandType, ...structuredClone(example) });
      if (tool.kind !== 'command') throw new Error(`${name} is not a command tool.`);
      // The example is an edit, not a no-op: the comparison below means something.
      expect(json(tool.result.document)).not.toBe(json(before));
      expect(json(tool.result.document)).toBe(json(command.document));
      expect(json(tool.result.inverse)).toBe(json(command.inverse));
      expect(tool.result.createdIds).toEqual(command.createdIds);
      expect(json(viaTool.getDocument())).toBe(json(viaCommand.getDocument()));
      // One shared history: undo after the tool restores the document before it.
      viaTool.undo();
      expect(json(viaTool.getDocument())).toBe(json(before));
    },
  );

  it('dispatches each command tool exactly once and reaches nothing else of the bus', () => {
    for (const { commandType, example } of COMMAND_TOOL_METADATA) {
      const { bus, calls } = recording(prepared(commandType));
      executeTool(bus, toolNameOf(commandType), example);
      expect(calls, commandType).toEqual(['dispatch']);
    }
  });

  it.each(COMMAND_TOOL_METADATA.map((metadata) => [toolNameOf(metadata.commandType), metadata]))(
    '%s refused leaves the document and both stacks untouched',
    (name, { commandType, example }) => {
      const bus = prepared(commandType);
      bus.dispatch({ type: 'SetNodeOpacity', nodeId: 'node-image', opacity: 0.25 });
      bus.undo();
      const before = stateOf(bus);
      const document = bus.getDocument();
      expect(before.redo).toBe(true);
      for (const args of [
        { ...example, extra: 1 },
        { type: commandType, ...example },
        null,
        [example],
      ]) {
        expect(codeOf(() => executeTool(toolBus(bus), name, args))).toBe('invalid-argument');
        expect(stateOf(bus)).toEqual(before);
        expect(bus.getDocument()).toBe(document);
      }
    },
  );

  it('refuses a name outside the catalogue as unknown-command, and a name that is no string', () => {
    const bus = createCommandBus(referenceComposition);
    expect(codeOf(() => executeTool(toolBus(bus), 'SetNodePosition', {}))).toBe('unknown-command');
    expect(codeOf(() => executeTool(toolBus(bus), 'undo', {}))).toBe('unknown-command');
    expect(codeOf(() => executeTool(toolBus(bus), 7, {}))).toBe('invalid-argument');
    expect(bus.canUndo()).toBe(false);
  });

  it('returns a frozen result and leaves the arguments as they were', () => {
    const bus = createCommandBus(referenceComposition);
    const args = { nodeId: 'node-title', position: { x: 12.5, y: -0 } };
    const copy = structuredClone(args);
    const result = executeTool(toolBus(bus), 'set_node_position', args);
    expect(Object.isFrozen(result)).toBe(true);
    expect(args).toEqual(copy);
  });
});

describe('add_clip_transition_at_cut is one dispatchTransaction, one history entry (D66)', () => {
  /** The clip transitions fixture with the first transition removed and its overlap undone: a cut at 800 000. */
  function atCut(): CommandBus {
    const bus = createCommandBus(clipTransitionsComposition);
    bus.dispatchTransaction([
      { type: 'RemoveTransition', transitionId: 'up-crossfade' },
      { type: 'TrimClipStart', clipId: 'up-clip-1', startUs: 800_000 },
    ]);
    return bus;
  }
  const args = {
    transition: {
      id: 'cut-crossfade',
      fromNodeId: 'up-clip-0',
      toNodeId: 'up-clip-1',
      durationUs: 200_000,
      effect: { kind: 'crossfade' },
      easing: { kind: 'linear' },
    },
    alignment: 'end',
  };

  it("gives the document of the helper's commands dispatched as one transaction", () => {
    const viaTool = atCut();
    const viaBus = atCut();
    const tool = executeTool(toolBus(viaTool), 'add_clip_transition_at_cut', args);
    const direct = viaBus.dispatchTransaction(clipTransitionAtCut(viaBus.getDocument(), args));
    if (tool.kind !== 'transaction') throw new Error('The tool is not a transaction.');
    expect(json(tool.result)).toBe(json(direct));
  });

  it('reads the document, then uses dispatchTransaction once, and is undone by one undo', () => {
    const inner = atCut();
    const before = json(inner.getDocument());
    const { bus, calls: used } = recording(inner);
    executeTool(bus, 'add_clip_transition_at_cut', args);
    expect(used).toEqual(['getDocument', 'dispatchTransaction']);
    inner.undo();
    expect(json(inner.getDocument())).toBe(before);
  });

  it('changes nothing when the clips do not meet at a cut', () => {
    const bus = createCommandBus(clipTransitionsComposition);
    const before = stateOf(bus);
    expect(codeOf(() => executeTool(toolBus(bus), 'add_clip_transition_at_cut', args))).toBe(
      'not-a-cut',
    );
    expect(stateOf(bus)).toEqual(before);
  });
});

describe('run_transaction is one dispatchTransaction, one history entry (D46.4, D38.4)', () => {
  const calls = [
    {
      name: 'add_node',
      arguments: COMMAND_TOOL_METADATA.find(({ commandType }) => commandType === 'AddNode')
        ?.example,
    },
    {
      name: 'set_node_position',
      arguments: { nodeId: 'node-subtitle', position: { x: 10, y: 20 } },
    },
    { name: 'set_text_content', arguments: { nodeId: 'node-subtitle', text: 'Second line' } },
  ];
  const commands: readonly unknown[] = [
    { type: 'AddNode', ...calls[0]?.arguments },
    { type: 'SetNodePosition', ...calls[1]?.arguments },
    { type: 'SetTextContent', ...calls[2]?.arguments },
  ];

  it('gives the document of the same transaction on the bus, byte for byte', () => {
    const viaTool = createCommandBus(referenceComposition);
    const viaBus = createCommandBus(referenceComposition);
    const tool = executeTool(toolBus(viaTool), 'run_transaction', { calls });
    const direct = viaBus.dispatchTransaction(commands);
    if (tool.kind !== 'transaction') throw new Error('run_transaction is not a transaction.');
    expect(json(tool.result)).toBe(json(direct));
    expect(tool.result.createdIds).toEqual(['node-subtitle']);
  });

  it('is undone by one undo', () => {
    const bus = createCommandBus(referenceComposition);
    const before = bus.getDocument();
    executeTool(toolBus(bus), 'run_transaction', { calls });
    bus.undo();
    expect(bus.getDocument()).toStrictEqual(before);
    expect(bus.canUndo()).toBe(false);
  });

  it('uses dispatchTransaction once and nothing else', () => {
    const { bus, calls: used } = recording(createCommandBus(referenceComposition));
    executeTool(bus, 'run_transaction', { calls });
    expect(used).toEqual(['dispatchTransaction']);
  });

  it('changes nothing when one call is refused, and names that call', () => {
    const bus = createCommandBus(referenceComposition);
    const before = stateOf(bus);
    const failing = [
      ...calls,
      { name: 'set_node_opacity', arguments: { nodeId: 'gone', opacity: 1 } },
    ];
    expect(codeOf(() => executeTool(toolBus(bus), 'run_transaction', { calls: failing }))).toBe(
      'unknown-node',
    );
    expect(() => executeTool(toolBus(bus), 'run_transaction', { calls: failing })).toThrow(
      /Command 3 of the transaction/,
    );
    expect(stateOf(bus)).toEqual(before);
  });

  it('refuses describe_document, run_transaction, and unknown names inside, before the bus', () => {
    for (const name of ['describe_document', 'run_transaction', 'undo', 'SetNodePosition', 7]) {
      const { bus, calls: used } = recording(createCommandBus(referenceComposition));
      const nested = { calls: [{ name, arguments: {} }] };
      expect(codeOf(() => executeTool(bus, 'run_transaction', nested))).toBe('invalid-argument');
      expect(used).toEqual([]);
    }
  });
});

describe('describe_document reads and never writes (D46.3)', () => {
  it('returns the description of the current document and uses getDocument alone', () => {
    const { bus, calls } = recording(createCommandBus(referenceComposition));
    const result = executeTool(bus, 'describe_document', {});
    if (result.kind !== 'description') throw new Error('describe_document described nothing.');
    expect(calls).toEqual(['getDocument']);
    expect(result.description).toEqual(describeDocument(bus.getDocument()));
    expect(isDeepFrozen(result)).toBe(true);
  });

  it('follows the edits of the bus', () => {
    const bus = createCommandBus(referenceComposition);
    executeTool(toolBus(bus), 'set_node_position', {
      nodeId: 'node-title',
      position: { x: 1, y: 2 },
    });
    const result = executeTool(toolBus(bus), 'describe_document', {});
    if (result.kind !== 'description') throw new Error('describe_document described nothing.');
    const title = result.description.scenes[0]?.nodes.find(({ id }) => id === 'node-title');
    expect(title?.fields['position']).toEqual({ x: 1, y: 2 });
  });
});

/** Whether the tool accepted the arguments, whatever the bus then made of the edit. */
function toolAccepts(name: string, args: unknown): boolean {
  const code = codeOf(() =>
    executeTool(toolBus(createCommandBus(referenceComposition)), name, args),
  );
  if (code.startsWith('threw')) throw new Error(`${name} threw a non-EditorError: ${code}`);
  return code !== 'invalid-argument' && code !== 'unknown-command';
}

const POOL: readonly unknown[] = ['', 'node-title', 0, -1, 7.5, true, null, [], {}, { x: 1, y: 2 }];

/** The example, each top-level property missing or replaced, an extra field, and non-objects. */
function corpus(example: unknown): unknown[] {
  if (typeof example !== 'object' || example === null) return [example];
  const keys = Object.keys(example);
  return [
    example,
    ...keys.map((key) => Object.fromEntries(Object.entries(example).filter(([k]) => k !== key))),
    ...keys.flatMap((key) => POOL.map((value) => ({ ...example, [key]: value }))),
    { ...example, extra: 1 },
    null,
    'text',
    7,
    [],
    [example],
  ];
}

function exampleOf(description: string): unknown {
  const marker = '\n\nExample arguments: ';
  return JSON.parse(description.slice(description.lastIndexOf(marker) + marker.length)) as unknown;
}

describe('each tool accepts exactly what its inputSchema accepts (D31.9, D46.4)', () => {
  it.each(TOOL_CATALOGUE.map((tool) => [tool.name, tool]))(
    '%s',
    (name, { description, inputSchema }) => {
      const accepts = new Ajv2020({ strict: true, strictNumbers: true }).compile(inputSchema);
      const rows = corpus(exampleOf(description));
      if (name === 'run_transaction') {
        rows.push(
          { calls: [] },
          { calls: [{ name: 'set_node_opacity' }] },
          { calls: [{ name: 'set_node_opacity', arguments: {}, extra: 1 }] },
          { calls: [{ name: 'set_node_opacity', arguments: 'x' }] },
          { calls: [{ name: 'describe_document', arguments: {} }] },
          { calls: [null] },
        );
      }
      expect(rows.filter((args) => accepts(args)).length).toBeGreaterThan(0);
      const disagreements = rows
        .filter((args) => accepts(args) !== toolAccepts(name, args))
        .map((args) => `${json(args)}: schema ${String(accepts(args))}`);
      expect(disagreements).toEqual([]);
    },
  );

  it('covers every command type', () => {
    expect(TOOL_CATALOGUE.slice(1, -5).map(({ name }) => name)).toEqual(
      COMMAND_TYPES.map(toolNameOf),
    );
  });
});

describe('check_custom_html reads the html and lends the render to the host (D78)', () => {
  it('reports what reading the html found when the host lends no render check', async () => {
    const bus = createCommandBus(referenceComposition);
    bus.dispatch({
      type: 'SetCustomHtml',
      nodeId: 'node-custom-html',
      html: '<script>setTimeout(function(){},10);fetch("x")</script>',
      fontAssetIds: [],
      assetIds: [],
      parameters: [],
    });
    const { bus: tools, calls } = recording(bus);
    const result = executeTool(tools, 'check_custom_html', { nodeId: 'node-custom-html' });
    if (result.kind !== 'check') throw new Error('check_custom_html checked nothing.');
    const report = await result.result;
    expect(calls).toEqual(['getDocument']);
    expect(report.nodeId).toBe('node-custom-html');
    expect(report.render).toBeNull();
    expect(report.ok).toBe(false);
    expect(report.findings.map(({ code }) => code)).toEqual(['timer', 'network']);
  });

  it('joins the render check of the host, given the document as it is now', async () => {
    const bus = createCommandBus(referenceComposition);
    const seen: string[] = [];
    const tools: ToolBus = Object.freeze({
      ...toolBus(bus),
      checkCustomHtml: (document: ReturnType<CommandBus['getDocument']>, nodeId: string) => {
        seen.push(nodeId);
        expect(document).toBe(bus.getDocument());
        return Promise.resolve({
          timesUs: [0, 9_966_666],
          problems: [{ code: 'frames-differ' as const, timeUs: 9_966_666, message: 'differs' }],
        });
      },
    });
    const result = executeTool(tools, 'check_custom_html', { nodeId: 'node-custom-html' });
    if (result.kind !== 'check') throw new Error('check_custom_html checked nothing.');
    const report = await result.result;
    expect(seen).toEqual(['node-custom-html']);
    expect(report.findings).toEqual([]);
    expect(report.render?.problems.map(({ code }) => code)).toEqual(['frames-differ']);
    expect(report.ok).toBe(false);
  });

  it('refuses a node that is no Custom HTML, and an unknown node', () => {
    const bus = createCommandBus(referenceComposition);
    expect(
      codeOf(() => executeTool(toolBus(bus), 'check_custom_html', { nodeId: 'node-title' })),
    ).toBe('unsupported-node');
    expect(codeOf(() => executeTool(toolBus(bus), 'check_custom_html', { nodeId: 'nope' }))).toBe(
      'unknown-node',
    );
  });
});
