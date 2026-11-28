/**
 * The commands of a motion path (D94.1) through `applyCommand` and the bus:
 * `SetKeyframeTangents` bends a position animation at a keyframe and
 * `SetPositionOrient` turns its node with it; each refuses an animation of
 * another property, the same value is no edit, and the inverse gives the bytes
 * back. A position animation or keyframe given without its path fields gets
 * zero tangents and no turn, so it moves as before schema 0.32.
 */
import { describe, expect, it } from 'vitest';

import { applyCommand, createCommandBus, parseCommand, type Command } from '../src/index.js';

import { codeOf, json, nodeOf, reference } from './support.js';

const POSITION = 'anim-group-position';
const OPACITY = 'anim-title-opacity';
const ZERO = '{"x":0,"y":0}';

function tangents(
  timeUs: number,
  inTangent: { x: number; y: number },
  outTangent: { x: number; y: number },
  animationId = POSITION,
): Command {
  return { type: 'SetKeyframeTangents', animationId, timeUs, inTangent, outTangent };
}

function orient(orientToPath: boolean, animationId = POSITION): Command {
  return { type: 'SetPositionOrient', animationId, orientToPath };
}

type Row = Record<string, unknown> & { keyframes: Record<string, unknown>[] };

function rowOf(document: unknown, nodeId: string, animationId: string): Row {
  const animations = nodeOf(document, nodeId).animations as Row[];
  const row = animations.find(({ id }) => id === animationId);
  if (row === undefined) throw new Error(`No animation ${animationId}.`);
  return row;
}

describe('SetKeyframeTangents (D94.1)', () => {
  it('sets both tangents of the keyframe in their places, and its inverse restores them', () => {
    const before = reference();
    const result = applyCommand(before, tangents(0, { x: 0, y: 0 }, { x: 120, y: -80 }));
    expect(json(rowOf(result.document, 'node-group', POSITION).keyframes[0])).toBe(
      `{"timeUs":0,"value":{"x":16,"y":8},"easing":{"kind":"linear"},"inTangent":${ZERO},"outTangent":{"x":120,"y":-80}}`,
    );
    expect(result.inverse).toEqual(tangents(0, { x: 0, y: 0 }, { x: 0, y: 0 }));
    expect(json(applyCommand(result.document, result.inverse as Command).document)).toBe(
      json(before),
    );
  });

  it('rounds each coordinate to a whole pixel, as a position is', () => {
    const parsed = parseCommand(tangents(7_500_000, { x: -0.4, y: 2.5 }, { x: 0, y: 0 }));
    expect(parsed).toEqual(tangents(7_500_000, { x: 0, y: 3 }, { x: 0, y: 0 }));
  });

  it('is no edit for the tangents the keyframe has (D38.9)', () => {
    const bus = createCommandBus(reference());
    const result = bus.dispatch(tangents(0, { x: 0, y: 0 }, { x: 0, y: 0 }));
    expect(result.inverse).toBeNull();
    expect(bus.canUndo()).toBe(false);
  });

  it('undoes and redoes byte for byte on the bus', () => {
    const bus = createCommandBus(reference());
    const before = json(bus.getDocument());
    bus.dispatch(tangents(7_500_000, { x: -50, y: 40 }, { x: 0, y: 0 }));
    const after = json(bus.getDocument());
    bus.undo();
    expect(json(bus.getDocument())).toBe(before);
    bus.redo();
    expect(json(bus.getDocument())).toBe(after);
  });

  it('refuses another property, an unknown animation, a time without a keyframe, and a tangent beyond a coordinate', () => {
    expect(codeOf(() => applyCommand(reference(), tangents(0, ZERO_V, ZERO_V, OPACITY)))).toBe(
      'animation-property-mismatch',
    );
    expect(codeOf(() => applyCommand(reference(), tangents(0, ZERO_V, ZERO_V, 'anim-none')))).toBe(
      'unknown-animation',
    );
    expect(codeOf(() => applyCommand(reference(), tangents(1, ZERO_V, { x: 1, y: 0 })))).toBe(
      'unknown-keyframe',
    );
    expect(
      codeOf(() => applyCommand(reference(), tangents(0, ZERO_V, { x: 1_000_001, y: 0 }))),
    ).toBe('invalid-result');
  });
});

const ZERO_V = { x: 0, y: 0 };

describe('SetPositionOrient (D94.1)', () => {
  it('turns the node with its path, and its inverse stops it', () => {
    const before = reference();
    const result = applyCommand(before, orient(true));
    const row = rowOf(result.document, 'node-group', POSITION);
    expect(Object.keys(row)).toEqual(['id', 'property', 'orientToPath', 'keyframes']);
    expect(row['orientToPath']).toBe(true);
    expect(result.inverse).toEqual(orient(false));
    expect(json(applyCommand(result.document, result.inverse as Command).document)).toBe(
      json(before),
    );
  });

  it('is no edit for the value the animation has, and refuses another property', () => {
    const bus = createCommandBus(reference());
    expect(bus.dispatch(orient(false)).inverse).toBeNull();
    expect(codeOf(() => applyCommand(reference(), orient(true, OPACITY)))).toBe(
      'animation-property-mismatch',
    );
    expect(codeOf(() => parseCommand({ ...orient(true), orientToPath: 1 }))).toBe(
      'invalid-argument',
    );
  });
});

describe('a position animation given as before 0.32 (D94.1)', () => {
  it('gets orientToPath false after its property and zero tangents after each easing in AddAnimation', () => {
    const result = applyCommand(reference(), {
      type: 'AddAnimation',
      nodeId: 'node-title',
      index: 0,
      animation: {
        id: 'anim-title-position',
        property: 'position',
        keyframes: [
          { timeUs: 0, value: { x: 0, y: 0 }, easing: { kind: 'linear' } },
          { value: { x: 5, y: 5 }, easing: { kind: 'hold' }, timeUs: 1_000 },
        ],
      },
    });
    expect(json(rowOf(result.document, 'node-title', 'anim-title-position'))).toBe(
      '{"id":"anim-title-position","property":"position","orientToPath":false,"keyframes":[' +
        `{"timeUs":0,"value":{"x":0,"y":0},"easing":{"kind":"linear"},"inTangent":${ZERO},"outTangent":${ZERO}},` +
        `{"value":{"x":5,"y":5},"easing":{"kind":"hold"},"inTangent":${ZERO},"outTangent":${ZERO},"timeUs":1000}]}`,
    );
  });

  it('keeps the path fields an animation states, in their places', () => {
    const animation = {
      id: 'anim-title-position',
      property: 'position',
      orientToPath: true,
      keyframes: [
        {
          timeUs: 0,
          value: { x: 0, y: 0 },
          easing: { kind: 'linear' },
          inTangent: { x: 0, y: 0 },
          outTangent: { x: 30, y: 0 },
        },
        {
          timeUs: 1_000,
          value: { x: 5, y: 5 },
          easing: { kind: 'linear' },
          inTangent: { x: 0, y: -30 },
          outTangent: { x: 0, y: 0 },
        },
      ],
    };
    const result = applyCommand(reference(), {
      type: 'AddAnimation',
      nodeId: 'node-title',
      index: 0,
      animation,
    });
    expect(json(rowOf(result.document, 'node-title', 'anim-title-position'))).toBe(json(animation));
  });

  it('gets zero tangents on a keyframe of AddKeyframe and of SetPositionKeyframe, and an opacity keyframe none', () => {
    const added = applyCommand(reference(), {
      type: 'AddKeyframe',
      animationId: POSITION,
      keyframe: { timeUs: 1_000_000, value: { x: 1, y: 2 }, easing: { kind: 'linear' } },
    });
    expect(json(rowOf(added.document, 'node-group', POSITION).keyframes[1])).toBe(
      `{"timeUs":1000000,"value":{"x":1,"y":2},"easing":{"kind":"linear"},"inTangent":${ZERO},"outTangent":${ZERO}}`,
    );
    const set = applyCommand(reference(), {
      type: 'SetPositionKeyframe',
      animationId: POSITION,
      timeUs: 2_000_000,
      offset: { x: 3, y: 4 },
    });
    expect(json(rowOf(set.document, 'node-group', POSITION).keyframes[1])).toBe(
      `{"timeUs":2000000,"value":{"x":3,"y":4},"easing":{"kind":"linear"},"inTangent":${ZERO},"outTangent":${ZERO}}`,
    );
    const opacity = applyCommand(reference(), {
      type: 'AddKeyframe',
      animationId: OPACITY,
      keyframe: { timeUs: 2_000_000, value: 0.5, easing: { kind: 'linear' } },
    });
    expect(json(rowOf(opacity.document, 'node-title', OPACITY).keyframes[1])).toBe(
      '{"timeUs":2000000,"value":0.5,"easing":{"kind":"linear"}}',
    );
  });
});
