/**
 * The tool catalogue (D46): one tool per command of the closed registry of
 * `@kadrion/editor-sdk`, derived from the command's AI metadata, plus two tools
 * for a model that cannot see the canvas — `describe_document`, which reads,
 * and `run_transaction`, which applies several command tools as one history
 * entry, since 0.11 `add_clip_transition_at_cut`, a transaction of its
 * own (D66), since 0.23 `check_custom_html`, which reads (D78), and since
 * 0.24 `freeze_frame`, a transaction of its own (D82.9), and since 0.15.0
 * `morph_shape`, a transaction of its own (D94.2). The catalogue is data: deep-frozen, built once by a call, in a fixed
 * order with a fixed text, so the same build always offers the same tools.
 */
import {
  clipTransitionAtCutArgumentsSchema,
  COMMAND_TOOL_METADATA,
  freezeFrameArgumentsSchema,
  shapeMorphArgumentsSchema,
  type AnyCommandToolMetadata,
  type ClipTransitionAtCutArgumentsSchema,
  type FreezeFrameArgumentsSchema,
  type ShapeMorphArgumentsSchema,
  type ClosedObjectSchema,
  type Command,
  type CommandArgumentsSchema,
} from '@kadrion/editor-sdk';

/** The input schema of `run_transaction` (D46.4). */
export interface RunTransactionInputSchema {
  readonly type: 'object';
  readonly description: string;
  readonly properties: {
    readonly calls: {
      readonly type: 'array';
      readonly description: string;
      readonly minItems: 1;
      readonly items: {
        readonly type: 'object';
        readonly description: string;
        readonly properties: {
          readonly name: {
            readonly type: 'string';
            readonly description: string;
            readonly enum: readonly string[];
          };
          readonly arguments: { readonly type: 'object'; readonly description: string };
        };
        readonly required: readonly ['name', 'arguments'];
        readonly additionalProperties: false;
      };
    };
  };
  readonly required: readonly ['calls'];
  readonly additionalProperties: false;
}

/** The JSON Schema (draft 2020-12) of a tool's arguments. */
export type ToolInputSchema =
  | CommandArgumentsSchema
  | ClosedObjectSchema<never>
  | ClosedObjectSchema<'nodeId'>
  | RunTransactionInputSchema
  | ClipTransitionAtCutArgumentsSchema
  | FreezeFrameArgumentsSchema
  | ShapeMorphArgumentsSchema;

/** What a host hands to a model API; `inputSchema` is the name MCP uses (D31.1). */
export interface ToolDefinition {
  readonly name: string;
  readonly description: string;
  readonly inputSchema: ToolInputSchema;
}

export const DESCRIBE_DOCUMENT = 'describe_document';
export const RUN_TRANSACTION = 'run_transaction';
export const ADD_CLIP_TRANSITION_AT_CUT = 'add_clip_transition_at_cut';
export const CHECK_CUSTOM_HTML = 'check_custom_html';
export const FREEZE_FRAME = 'freeze_frame';
export const MORPH_SHAPE = 'morph_shape';

/**
 * The tool name of a command: its type in `snake_case`, so `SetNodePosition`
 * is `set_node_position` (D46.2).
 */
export function toolNameOf(commandType: Command['type']): string {
  return commandType.replace(
    /[A-Z]/g,
    (letter, at: number) => (at === 0 ? '' : '_') + letter.toLowerCase(),
  );
}

/** Freezes a JSON value and everything in it; a frozen part stays as it is. */
function deepFreeze<T>(value: T): T {
  if (typeof value === 'object' && value !== null && !Object.isFrozen(value)) {
    for (const item of Object.values(value)) deepFreeze(item);
    Object.freeze(value);
  }
  return value;
}

const BUS_NOTE =
  "The edit goes through the host's command bus, as the same edit in the editor does: the result is validated in full, a refused call changes nothing, and the host can undo it. Returns the edited document and the IDs the call created.";

/** The tool of one command (D46.2): its metadata, the bus note, and its example. */
function commandTool(metadata: AnyCommandToolMetadata): ToolDefinition {
  return Object.freeze({
    name: toolNameOf(metadata.commandType),
    description: `${metadata.description} ${BUS_NOTE}\n\nExample arguments: ${JSON.stringify(metadata.example)}`,
    // The very object editor-sdk exports, frozen there (D31.2).
    inputSchema: metadata.argumentsSchema,
  });
}

function describeDocumentTool(): ToolDefinition {
  return deepFreeze({
    name: DESCRIBE_DOCUMENT,
    description:
      "Describes the current document and changes nothing. Returns the canvas size in composition pixels, fps, and durationUs; every scene in the order they play, with its ID, its startUs in the composition (derived: the sum of the durations before it, less the scene transitions between them), its durationUs, its audio clips in scene time, and its nodes from the bottom layer to the top, each with its ID, type, parentId, layer (0 is the bottom), startUs and durationUs in integer microseconds of the time of its scene, its stored fields (position, scale, opacity, animations with their keyframes, text, colour, the html, fonts, and parameters of a Custom HTML element, and so on), a group's children, an instance's inputs as stored and, for each time value, definitionTimes, the definition time it lands on, and the clip transitions and effects of the scene; the transitions between scenes; the definitions that instance nodes place, with their nodes and templates; the template section; the safe area and the clear (white or transparent); and the declared assets and the composition's clips, in composition time, where a video or audio asset also states its sourceDurationUs, the length of its source in integer microseconds, when the host knows it, and a video its soundDurationUs, the length of its sound, or null when it has none. Call it before editing to learn the IDs that other tools take.\n\nExample arguments: {}",
    inputSchema: {
      type: 'object',
      description: 'No arguments.',
      properties: {},
      required: [],
      additionalProperties: false,
    },
  });
}

/**
 * The tool of a transition at a cut (D66): not a command of its own, but the
 * transaction `clipTransitionAtCut` of `@kadrion/editor-sdk` builds, so that a
 * model joins two clips that meet end to end in one step and one undo.
 */
function clipTransitionAtCutTool(): ToolDefinition {
  return Object.freeze({
    name: ADD_CLIP_TRANSITION_AT_CUT,
    description: `Adds a transition between two clips of one layer that meet end to end — the outgoing clip ends exactly where the incoming one starts — and makes their overlap in the same step. The transition is complete, as add_clip_transition takes it: its ID, fromNodeId, toNodeId, durationUs, effect, and easing. alignment start lets the outgoing clip last durationUs longer, end lets the incoming clip start durationUs earlier, and center does half of each (the incoming clip starts half of durationUs earlier, rounded down). A video or audio then shows more of its source; no keyframe moves. It is one step: all or nothing, and one undo reverts it. Refused with invalid-argument, unknown-node, not-a-cut when the clips do not meet in one scene, no-room-at-cut when the incoming clip would start before its scene, source-range-exceeded and media-facts-missing when a video lacks source at the cut, and whatever add_clip_transition, trim_clip_start, or trim_clip_end refuse; the error of a refused step names the index of its call. Returns the edited document and the IDs it created.\n\nExample arguments: {"transition":{"id":"transition-cut","fromNodeId":"node-title","toNodeId":"node-custom-html","durationUs":500000,"effect":{"kind":"push","direction":"left"},"easing":{"kind":"linear"}},"alignment":"center"}`,
    // The very object editor-sdk exports, frozen there (D31.2).
    inputSchema: clipTransitionAtCutArgumentsSchema,
  });
}

/**
 * The tool of a freeze frame (D82.9): not a command of its own, but the
 * transaction `freezeFrame` of `@kadrion/editor-sdk` builds, so that a model
 * holds a frame in one step and one undo, in either mode.
 */
function freezeFrameTool(): ToolDefinition {
  return Object.freeze({
    name: FREEZE_FRAME,
    description: `Holds the frame a video node shows at atUs for holdUs, as a freeze frame: a video clip at speed "x0" that shows that one frame of its source, silent. mode overwrite puts the freeze frame in the place of the part of the clip from atUs to atUs + holdUs, cutting the clip at both times; nothing moves, and atUs + holdUs is at most the clip's end. mode insert cuts the clip at atUs, puts the freeze frame between the two halves, and moves the second half holdUs later, so the clip ends holdUs later; no other clip moves, and the second half may then overlap what follows it on its layer. newClipIds are two different IDs unused in the document: the first names the freeze frame, the second the part of the clip after it (not made when an overwrite reaches the clip's end). The freeze frame keeps the clip's position, size, fit, crop, effects, and animations, copied and renamed as split_clip copies them; set_clip_speed with a multiplier such as "x1" or "x0.5" plays it again. It is one step: all or nothing, and one undo reverts it. A video that is heard (volume above 0) is cut only at a multiple of 125 microseconds from its start. Times are integer microseconds of the time of the clip's scene (1 second is 1000000). Refused with invalid-argument, unknown-clip, unsupported-node for anything but a video node, time-outside-clip when atUs is not strictly inside the clip or an overwrite would reach past its end, split-not-exact, id-in-use, and whatever split_clip, move_clip, add_node, set_clip_reverse, set_clip_speed, and set_video_source refuse; the error of a refused step names the index of its call. Returns the edited document and the IDs it created.\n\nExample arguments: {"clipId":"node-video","atUs":3000000,"holdUs":2000000,"mode":"insert","newClipIds":["node-video-freeze","node-video-after"]}`,
    // The very object editor-sdk exports, frozen there (D31.2).
    inputSchema: freezeFrameArgumentsSchema,
  });
}

/**
 * The tool of a morph (D94.2): not a command of its own, but the transaction
 * `shapeMorph` of `@kadrion/editor-sdk` builds, so that a model morphs a shape
 * between geometries of any kinds in one step and one undo.
 */
function morphShapeTool(): ToolDefinition {
  return Object.freeze({
    name: MORPH_SHAPE,
    description: `Morphs a shape node through two or more geometries of any kinds — a rect, an ellipse, a polygon, or a path — over time, in one step. Every geometry, the shape's own first, is matched to one path of moves, cubic curves, and closes that draws what it drew (a rect and an ellipse in the shape's box of width and height), with as many curves in each, the start of every closed outline turned to the nearest point of the shape's own; the shape's geometry becomes its matched path, and the shape gets a geometry animation with animationId through the matched keyframes, each with its timeUs and its easing as any keyframe. A shape that already has a geometry animation is refused with duplicate-animation-target: remove_animation first. Use set_shape_geometry and add_animation instead when the geometries already share one structure. The fill rule is that of the shape's own geometry (nonzero for a rect, an ellipse, or a polygon). It is one step: all or nothing, and one undo reverts it. Times are integer microseconds of the time of the shape's scene (1 second is 1000000). Refused with invalid-argument (fewer than two keyframes, a geometry it cannot read, more than 1000 commands matched), unknown-node, unsupported-node for anything but a shape, duplicate-animation-target, id-in-use, and whatever set_shape_geometry and add_animation refuse; the error of a refused step names the index of its call. Returns the edited document and the IDs it created.\n\nExample arguments: {"nodeId":"shape-ellipse","animationId":"anim-ellipse-morph","keyframes":[{"timeUs":0,"geometry":{"kind":"ellipse"},"easing":{"kind":"ease-in-out"}},{"timeUs":1000000,"geometry":{"kind":"polygon","points":[{"x":70,"y":0},{"x":140,"y":100},{"x":0,"y":100}]},"easing":{"kind":"linear"}}]}`,
    // The very object editor-sdk exports, frozen there (D31.2).
    inputSchema: shapeMorphArgumentsSchema,
  });
}

/**
 * The check of a Custom HTML element (D78): it reads the document and changes
 * nothing. The static part reads the element's html; the render part is the
 * host's, which lends it where a browser can render (`ToolBus.checkCustomHtml`).
 */
function checkCustomHtmlTool(): ToolDefinition {
  return deepFreeze({
    name: CHECK_CUSTOM_HTML,
    description: `Checks one Custom HTML element of the current document and changes nothing. It reads its html for what the sandbox refuses or the managed clock does not drive — network requests and loaded resources, an image whose source is no data: URL among them (network), setTimeout and setInterval (timer), the document timeline and event time stamps (wall-clock), storage and cookies (storage), navigation, links, and forms (navigation), and a frame, an object, an embed, a declared shadow root, or a parser that writes a document, which the sandbox refuses (nested-document) — each with the offset and the text it matched; and where the host can render, it renders the element alone at sampled times of its lifetime twice, the second time in the reverse order, and reports a time it did not answer (no-acknowledgement), a document it navigated to (navigated), an element the sandbox refused (refused), assets over the limits of an element (too-large), a frame that differs between the two renders (frames-differ, the mark of state kept from frame to frame or read from a clock it does not drive), and any other failure (render-failed). Returns the findings, and the render report or null when the host renders nothing. Call it after set_custom_html, and fix every finding before relying on the element. Refused with unknown-node when the document has no node of that ID, and with unsupported-node when the node is no Custom HTML.\n\nExample arguments: {"nodeId":"node-custom-html"}`,
    inputSchema: {
      type: 'object',
      description: 'The element to check.',
      properties: {
        nodeId: {
          type: 'string',
          description: 'The stable ID of a Custom HTML node.',
          minLength: 1,
        },
      },
      required: ['nodeId'],
      additionalProperties: false,
    },
  });
}

function runTransactionTool(commandNames: readonly string[]): ToolDefinition {
  return deepFreeze({
    name: RUN_TRANSACTION,
    description: `Applies several edit tools in order as one step: all of them or none, and one undo reverts them all. Each call names an edit tool of this catalogue (not ${DESCRIBE_DOCUMENT} or ${RUN_TRANSACTION}) and passes that tool's arguments; a later call sees the document the earlier ones produced. When one call is refused, nothing changes, and the error names the index of that call. Returns the edited document and the IDs the calls created.\n\nExample arguments: {"calls":[{"name":"set_node_position","arguments":{"nodeId":"node-title","position":{"x":120,"y":240}}},{"name":"set_node_opacity","arguments":{"nodeId":"node-title","opacity":0.5}}]}`,
    inputSchema: {
      type: 'object',
      description: 'The edit tool calls to apply as one step.',
      properties: {
        calls: {
          type: 'array',
          description: 'The calls, in the order they are applied; at least one.',
          minItems: 1,
          items: {
            type: 'object',
            description: 'One call of an edit tool.',
            properties: {
              name: {
                type: 'string',
                description: 'The name of an edit tool of this catalogue.',
                enum: [...commandNames],
              },
              arguments: {
                type: 'object',
                description: 'The arguments of that tool, exactly as its own input schema states.',
              },
            },
            required: ['name', 'arguments'],
            additionalProperties: false,
          },
        },
      },
      required: ['calls'],
      additionalProperties: false,
    },
  });
}

/**
 * Builds the catalogue: `describe_document`, then one tool per command in the
 * order of `COMMAND_TYPES`, then `add_clip_transition_at_cut` (D66), then
 * `freeze_frame` (D82.9), then `morph_shape` (D94.2), then `check_custom_html` (D78), then
 * `run_transaction` (D46.2).
 */
function catalogue(): readonly ToolDefinition[] {
  const commandTools = COMMAND_TOOL_METADATA.map(commandTool);
  return Object.freeze([
    describeDocumentTool(),
    ...commandTools,
    clipTransitionAtCutTool(),
    freezeFrameTool(),
    morphShapeTool(),
    checkCustomHtmlTool(),
    runTransactionTool(commandTools.map(({ name }) => name)),
  ]);
}

/** Every tool a model is offered, deep-frozen, in a fixed order (D46.2). */
export const TOOL_CATALOGUE: readonly ToolDefinition[] = catalogue();

/** The command type behind a command tool's name, or `null` for any other name. */
export function commandTypeOf(name: string): Command['type'] | null {
  return (
    COMMAND_TOOL_METADATA.find(({ commandType }) => toolNameOf(commandType) === name)
      ?.commandType ?? null
  );
}
