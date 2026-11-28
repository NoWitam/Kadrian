/**
 * A model morphs a shape through `executeTool` alone (D94.2): the example of
 * `morph_shape` runs on the shapes fixture as one step and one undo, and gives
 * the document `shapeMorph` gives; a refused morph leaves the document and
 * the history as they were.
 */
import { createCommandBus, shapeMorph, type CommandBus } from '@kadrion/editor-sdk';
import { shapesComposition } from '@kadrion/test-fixtures';
import { describe, expect, it } from 'vitest';

import { executeTool, TOOL_CATALOGUE, type ToolBus } from '../src/index.js';

import { codeOf, json, stateOf } from './support.js';

function toolBus(bus: CommandBus): ToolBus {
  return Object.freeze({
    getDocument: () => bus.getDocument(),
    dispatch: (command: unknown) => bus.dispatch(command),
    dispatchTransaction: (commands: unknown) => bus.dispatchTransaction(commands),
  });
}

function example(): unknown {
  const tool = TOOL_CATALOGUE.find(({ name }) => name === 'morph_shape');
  if (tool === undefined) throw new Error('No morph_shape.');
  const marker = '\n\nExample arguments: ';
  return JSON.parse(tool.description.slice(tool.description.lastIndexOf(marker) + marker.length));
}

describe('morph_shape (D94.2)', () => {
  it('runs its example as one step and one undo, as shapeMorph builds it', () => {
    const bus = createCommandBus(shapesComposition);
    const before = json(bus.getDocument());
    const expected = createCommandBus(shapesComposition);
    expected.dispatchTransaction(shapeMorph(expected.getDocument(), example()));
    const result = executeTool(toolBus(bus), 'morph_shape', example());
    expect(result.kind).toBe('transaction');
    expect(json(bus.getDocument())).toBe(json(expected.getDocument()));
    expect(json(bus.getDocument())).not.toBe(before);
    bus.undo();
    expect(json(bus.getDocument())).toBe(before);
    expect(bus.canUndo()).toBe(false);
  });

  it('refuses a shape that already morphs, and leaves the document as it was', () => {
    const bus = createCommandBus(shapesComposition);
    const before = stateOf(bus);
    const args = { ...(example() as Record<string, unknown>), nodeId: 'shape-morph' };
    expect(codeOf(() => executeTool(toolBus(bus), 'morph_shape', args))).toBe(
      'duplicate-animation-target',
    );
    expect(stateOf(bus)).toEqual(before);
  });
});
