/**
 * Applying one command to one document (D30.4). The function is pure with
 * respect to the document (§9): it never mutates its input, and the same
 * document and command always give the same result.
 */
import {
  validateComposition,
  type ValidationError,
  type ValidatedComposition,
} from '@kadrion/schema';

import type { Command } from './commands.js';
import { fieldsOf, holdersOf, isObject, nodeAt, transitionAt } from './document.js';
import { EditorError } from './errors.js';
import { checkSourceRanges, checkVideoAlphas, type MediaFactsLookup } from './media.js';
import { bindingsAt, editDocument, parseCommand } from './registry.js';

export interface CommandResult {
  /** The edited document, accepted by the full `validateComposition` (D30.6). */
  readonly document: ValidatedComposition;
  /** The command that undoes this one, or `null` when nothing changed (D30.5, D30.9). */
  readonly inverse: Command | null;
  /**
   * The IDs the command created, in the order of D39.4: the node IDs in
   * preorder, then the animation IDs grouped by owner. Always present, and
   * empty for a command that creates nothing.
   */
  readonly createdIds: readonly string[];
}

/** A result with what the bus needs besides: the IDs the command removed (D39.4). */
export interface Execution extends CommandResult {
  readonly removedIds: readonly string[];
}

/**
 * Applies a command in the order D30.4 fixes: parse, edit the document through
 * the command's entry (D39.9), validate the result in full, and only then
 * return it with the inverse read from the concrete document. Any failure throws
 * an `EditorError` and leaves the input document exactly as it was; a candidate
 * and an inverse prepared for it are discarded (D39.5).
 */
export function executeCommand(
  document: ValidatedComposition,
  command: Command,
  mediaFacts: MediaFactsLookup | null = null,
): Execution {
  const parsed = parseCommand(command);
  const edit = editDocument(fieldsOf(document), parsed);
  // A command that changes no value leaves the document and writes no history (D30.9).
  if (edit === null) {
    return { document, inverse: null, createdIds: Object.freeze([]), removedIds: [] };
  }
  const result = validateComposition(edit.document);
  if (!result.ok) {
    // An entry may know what the errors mean for its command, such as the uses of
    // a removed asset (D40.4); a command that breaks a transition it does not edit
    // is told which (D56.7); every other failure is `invalid-result`.
    throw (
      edit.refine?.(result.errors) ??
      placementsExceeded(parsed, result.errors) ??
      transitionsInUse(parsed, edit.document, result.errors) ??
      mattesInUse(parsed, edit.document, result.errors) ??
      bindingsInUse(parsed, edit.document, result.errors) ??
      instanceInputsInUse(parsed, edit.document, result.errors) ??
      new EditorError(
        'invalid-result',
        `The command \`${parsed.type}\` would produce a document the schema rejects.`,
        result.errors.map(({ path, message }) => `${path}: ${message}`),
      )
    );
  }
  // The sampled source ranges the command changed, against the host's media facts (D49.6).
  checkSourceRanges(document, result.composition, mediaFacts);
  // The pairs of picture and alpha the command brought, against the same facts (D99.8).
  checkVideoAlphas(document, result.composition, mediaFacts);
  return {
    document: result.composition,
    inverse: edit.invert(),
    createdIds: Object.freeze([...edit.createdIds]),
    removedIds: edit.removedIds,
  };
}

/**
 * Applies one command to one document and returns the frozen result (D39.9).
 *
 * The argument is typed, but it is parsed all the same: the type is structural,
 * so a caller can write a literal, and parsing at every entry point is what
 * guarantees that the UI and the AI tool of D31 normalise their values
 * identically (D30.3).
 */
export interface ApplyOptions {
  /**
   * The media facts the host read from verified bytes, by content hash (D49.6).
   * Without them, a command that sets the sampled source range of a video node
   * is refused with `media-facts-missing`.
   */
  readonly mediaFacts?: MediaFactsLookup;
}

export function applyCommand(
  document: ValidatedComposition,
  command: Command,
  options: ApplyOptions = {},
): CommandResult {
  const {
    inverse,
    createdIds,
    document: edited,
  } = executeCommand(document, command, options.mediaFacts ?? null);
  return Object.freeze({ document: edited, inverse, createdIds });
}

/**
 * `placements-exceeded` when the edited document would place more videos or
 * Custom HTML elements through its definitions than their bounds allow
 * (D104.3, D104.4, D104.6), whatever command adds them — a new instance, a
 * value that shows another node, a node added to a definition — with the
 * counts and the maxima; `null` otherwise.
 */
function placementsExceeded(
  command: Command,
  errors: readonly ValidationError[],
): EditorError | null {
  const found = errors.filter(({ code }) => code === 'placements-exceeded');
  if (found.length === 0) return null;
  return new EditorError(
    'placements-exceeded',
    `The command \`${command.type}\` would make the definitions place more videos or Custom HTML elements than a document may hold (D104.3, D104.4).`,
    found.map(({ message }) => message),
  );
}

/** The commands that edit transitions themselves: their failures are theirs to report (D56.6). */
const TRANSITION_COMMANDS: readonly Command['type'][] = Object.freeze([
  'AddSceneTransition',
  'AddClipTransition',
  'RemoveTransition',
  'SetTransitionDuration',
  'SetTransitionEffect',
  'SetTransitionEasing',
]);

/** The validation codes that judge a transition against its sides (D56.3). */
const TRANSITION_CODES: readonly string[] = Object.freeze([
  'unresolved-scene-reference',
  'unresolved-node-reference',
  'transition-not-adjacent',
  'transition-not-siblings',
  'transition-node-type',
  'transition-overlap-mismatch',
  'transition-too-long',
  'duplicate-transition',
]);

/**
 * `transition-in-use` when a command other than a transition's own would
 * leave a transition that no longer fits its sides (D56.7), with the IDs of
 * those transitions, sorted; `null` otherwise. Nothing is removed in passing:
 * the host removes the transition first, in the same transaction.
 */
function transitionsInUse(
  command: Command,
  candidate: object,
  errors: readonly ValidationError[],
): EditorError | null {
  if (TRANSITION_COMMANDS.includes(command.type)) return null;
  const ids = new Set<string>();
  for (const error of errors) {
    if (!TRANSITION_CODES.includes(error.code)) continue;
    const transition = transitionAt(candidate, error.path);
    if (isObject(transition) && typeof transition['id'] === 'string') ids.add(transition['id']);
  }
  if (ids.size === 0) return null;
  return new EditorError(
    'transition-in-use',
    `The command \`${command.type}\` would break a transition; remove the transition first, in the same transaction (D56.7).`,
    [...ids].sort(),
  );
}

/** The validation codes that judge a matte against the node it names (D75). */
const MATTE_CODES: readonly string[] = Object.freeze([
  'matte-not-sibling',
  'matte-not-shape',
  'matte-not-plain',
  'matte-in-transition',
]);

/**
 * `matte-in-use` when a command other than `SetNodeMatte` would leave a node
 * whose matte no longer fits it (D75) — the matte removed or moved to another
 * parent, made no shape, given a mask, a matte, or a blend mode, or made a
 * side of a clip transition — with the IDs of the nodes it mattes, sorted;
 * `null` otherwise. Nothing is changed in passing: the host sets their mattes
 * to none first, in the same transaction.
 */
function mattesInUse(
  command: Command,
  candidate: object,
  errors: readonly ValidationError[],
): EditorError | null {
  if (command.type === 'SetNodeMatte') return null;
  const ids = new Set<string>();
  for (const error of errors) {
    if (!MATTE_CODES.includes(error.code)) continue;
    const node = nodeAt(candidate, error.path);
    if (isObject(node) && typeof node['id'] === 'string') ids.add(node['id']);
  }
  if (ids.size === 0) return null;
  return new EditorError(
    'matte-in-use',
    `The command \`${command.type}\` would break the matte of a node; set its matte to none first, in the same transaction (D75).`,
    [...ids].sort(),
  );
}

/** The commands that edit the template section itself: their failures are theirs to report (D58.6). */
const TEMPLATE_COMMANDS: readonly Command['type'][] = Object.freeze([
  'AddTemplateInput',
  'RemoveTemplateInput',
  'SetTemplateInput',
  'AddTemplateBinding',
  'RemoveTemplateBinding',
  'AddTemplateCondition',
  'RemoveTemplateCondition',
  'AddTemplateRepeat',
  'RemoveTemplateRepeat',
  'ReplaceDefinition',
]);

/** The validation codes that judge a binding against its target and input (D58.2, D58.3). */
const BINDING_CODES: readonly string[] = Object.freeze([
  'unresolved-node-reference',
  'unresolved-asset-reference',
  'unresolved-input-reference',
  'unresolved-parameter-reference',
  'binding-type-mismatch',
  'binding-value-mismatch',
  'duplicate-binding-target',
  'invalid-placeholder',
  'unresolved-target-reference',
  'item-outside-repeat',
  'nested-repeat',
  'repeat-in-transition',
]);

/**
 * `binding-in-use` when a command other than a template command would leave a
 * binding, a condition, or a repeat that no longer fits its target (D58.6,
 * D59.6) — a removed node, scene, or asset, a bound property or asset changed
 * away from its input's default, a bound text that is no pattern, an item
 * binding moved out of its repeat, a repeat nested or made a side of a clip
 * transition — with their IDs, sorted; `null` otherwise. The host changes the input's default with `SetTemplateInput`, or
 * removes the binding first, in the same transaction; inside a definition, it
 * replaces the definition with `ReplaceDefinition` (D77).
 */
function bindingsInUse(
  command: Command,
  candidate: object,
  errors: readonly ValidationError[],
): EditorError | null {
  if (TEMPLATE_COMMANDS.includes(command.type)) return null;
  const ids = bindingsAt(candidate, errors, BINDING_CODES);
  if (ids.length === 0) return null;
  return new EditorError(
    'binding-in-use',
    `The command \`${command.type}\` would break a binding, a condition, or a repeat of the template; set the input with SetTemplateInput, or remove them first, in the same transaction; inside a definition, replace it with ReplaceDefinition (D58.6, D59.6, D77).`,
    ids,
  );
}

/** The commands that edit the values of an instance themselves: their failures are theirs to report (D77). */
const INSTANCE_INPUT_COMMANDS: readonly Command['type'][] = Object.freeze([
  'SetInstanceInput',
  'ClearInstanceInput',
]);

/** The validation codes that judge the values of an instance against its definition (D77). */
const INSTANCE_INPUT_CODES: readonly string[] = Object.freeze([
  'unresolved-input-reference',
  'instance-input-invalid',
]);

/**
 * `instance-inputs-mismatch` when a command other than an instance's own
 * would leave an element instance whose values no longer fit its definition
 * (D77) — an input removed or retyped by `ReplaceDefinition`, or an
 * instantiation that is no valid definition — with the IDs of those instances,
 * sorted; `null` otherwise. The host sets or clears their values first, in the
 * same transaction. A budget of copies spent by all instances together names
 * every instance that gives a value.
 */
function instanceInputsInUse(
  command: Command,
  candidate: object,
  errors: readonly ValidationError[],
): EditorError | null {
  if (INSTANCE_INPUT_COMMANDS.includes(command.type)) return null;
  const ids = new Set<string>();
  for (const error of errors) {
    if (!INSTANCE_INPUT_CODES.includes(error.code)) continue;
    if (error.path === '/definitions') {
      for (const id of instancesWithValues(candidate)) ids.add(id);
      continue;
    }
    if (error.path.split('/')[5] !== 'inputs') continue;
    const node = nodeAt(candidate, error.path);
    if (isObject(node) && typeof node['id'] === 'string') ids.add(node['id']);
  }
  if (ids.size === 0) return null;
  return new EditorError(
    'instance-inputs-mismatch',
    `The command \`${command.type}\` would leave an instance whose values do not fit its definition; set or clear them with SetInstanceInput or ClearInstanceInput first, in the same transaction (D77).`,
    [...ids].sort(),
  );
}

/** The IDs of the instance nodes that give at least one value, in the scenes and the definitions. */
function instancesWithValues(document: object): readonly string[] {
  return (['scenes', 'definitions'] as const).flatMap((holder) =>
    holdersOf(document, holder).flatMap((value) => {
      const nodes: unknown = isObject(value) ? value['nodes'] : [];
      return (Array.isArray(nodes) ? (nodes as unknown[]) : []).flatMap((node) =>
        isObject(node) &&
        node['type'] === 'instance' &&
        typeof node['id'] === 'string' &&
        Array.isArray(node['inputs']) &&
        node['inputs'].length > 0
          ? [node['id']]
          : [],
      );
    }),
  );
}
