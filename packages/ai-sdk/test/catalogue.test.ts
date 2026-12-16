/**
 * The tool catalogue of D46: it covers the closed registry of `editor-sdk`
 * exactly, each command tool carries the command's own argument schema, and
 * the catalogue is deterministic data that validates as JSON Schema. The
 * committed snapshot makes every change of a tool's name, text, or schema a
 * reviewed change of the contract a model reads.
 */
import { Ajv2020 } from 'ajv/dist/2020.js';
import * as editorSdk from '@kadrion/editor-sdk';
import { COMMAND_TOOL_METADATA, COMMAND_TYPES, parseCommand } from '@kadrion/editor-sdk';
import { describe, expect, it, vi } from 'vitest';

import * as aiSdk from '../src/index.js';
import { TOOL_CATALOGUE, toolNameOf, type ToolDefinition } from '../src/index.js';

import { isDeepFrozen } from './support.js';

const COMMAND_TOOLS = TOOL_CATALOGUE.slice(1, -5);

function ajv(): Ajv2020 {
  return new Ajv2020({ strict: true, strictNumbers: true });
}

/** The example a description ends with, read back from its text. */
function exampleOf(tool: ToolDefinition): unknown {
  const marker = '\n\nExample arguments: ';
  const at = tool.description.lastIndexOf(marker);
  if (at < 0) throw new Error(`${tool.name} has no example.`);
  return JSON.parse(tool.description.slice(at + marker.length)) as unknown;
}

describe('the catalogue covers the command registry exactly (D46.2)', () => {
  it('offers describe_document, one tool per command in registry order, the transition at a cut, the freeze frame, the morph, the Custom HTML check, and run_transaction', () => {
    expect(TOOL_CATALOGUE.map(({ name }) => name)).toEqual([
      'describe_document',
      ...COMMAND_TYPES.map(toolNameOf),
      'add_clip_transition_at_cut',
      'freeze_frame',
      'morph_shape',
      'check_custom_html',
      'run_transaction',
    ]);
    expect(COMMAND_TOOLS).toHaveLength(110);
    expect(TOOL_CATALOGUE).toHaveLength(116);
  });

  it('offers speed, reverse, and the freeze frame, so a model can do each edit of D82 (D82.9)', () => {
    const names = TOOL_CATALOGUE.map(({ name }) => name);
    for (const name of ['set_clip_speed', 'set_clip_reverse', 'freeze_frame']) {
      expect(names).toContain(name);
    }
  });

  it('names every tool in snake_case, each name once', () => {
    const names = TOOL_CATALOGUE.map(({ name }) => name);
    expect(new Set(names).size).toBe(names.length);
    for (const name of names) expect(name).toMatch(/^[a-z]+(?:_[a-z]+)*$/);
    expect(toolNameOf('SetNodePosition')).toBe('set_node_position');
    expect(toolNameOf('SetTextFontSize')).toBe('set_text_font_size');
    expect(toolNameOf('AddAsset')).toBe('add_asset');
  });

  it('gives every command tool the very argument schema editor-sdk exports for its command', () => {
    const exported: Readonly<Record<string, unknown>> = editorSdk;
    COMMAND_TYPES.forEach((type, at) => {
      const schemaName = `${type.charAt(0).toLowerCase()}${type.slice(1)}ArgumentsSchema`;
      expect(exported[schemaName], schemaName).toBeDefined();
      expect(COMMAND_TOOLS[at]?.inputSchema, type).toBe(exported[schemaName]);
      expect(COMMAND_TOOL_METADATA[at]?.argumentsSchema, type).toBe(exported[schemaName]);
    });
  });

  it('gives the transition at a cut the very argument schema editor-sdk exports for it (D66)', () => {
    expect(TOOL_CATALOGUE.at(-5)?.inputSchema).toBe(editorSdk.clipTransitionAtCutArgumentsSchema);
  });

  it('gives the freeze frame the very argument schema editor-sdk exports for it (D82.9)', () => {
    expect(TOOL_CATALOGUE.at(-4)?.inputSchema).toBe(editorSdk.freezeFrameArgumentsSchema);
  });

  it('gives the morph the very argument schema editor-sdk exports for it (D94.2)', () => {
    expect(TOOL_CATALOGUE.at(-3)?.inputSchema).toBe(editorSdk.shapeMorphArgumentsSchema);
  });

  it('offers the edit tools, and no other, inside run_transaction', () => {
    const transaction = TOOL_CATALOGUE.at(-1)?.inputSchema;
    expect(transaction).toMatchObject({
      properties: {
        calls: { items: { properties: { name: { enum: COMMAND_TYPES.map(toolNameOf) } } } },
      },
    });
  });
});

describe('the catalogue is data a model API can take (D46.2)', () => {
  it('is deep-frozen, so a host cannot change what every other host sends', () => {
    expect(isDeepFrozen(TOOL_CATALOGUE)).toBe(true);
    expect(() => {
      (TOOL_CATALOGUE as ToolDefinition[]).pop();
    }).toThrow(TypeError);
  });

  it('validates as JSON Schema draft 2020-12, under strict mode', () => {
    for (const { name, inputSchema } of TOOL_CATALOGUE) {
      expect(() => ajv().compile(inputSchema), name).not.toThrow();
    }
  });

  it('describes every tool for a model, with refusals and an example its own schema accepts', () => {
    for (const tool of TOOL_CATALOGUE) {
      expect(tool.description.length, tool.name).toBeGreaterThan(80);
      expect(ajv().compile(tool.inputSchema)(exampleOf(tool)), tool.name).toBe(true);
    }
    for (const tool of [
      ...COMMAND_TOOLS,
      TOOL_CATALOGUE.at(-5),
      TOOL_CATALOGUE.at(-4),
      TOOL_CATALOGUE.at(-3),
      TOOL_CATALOGUE.at(-2),
    ]) {
      expect(tool?.description, tool?.name).toMatch(/Refused with /);
    }
  });

  it('states each command example as the command metadata of editor-sdk, which parses', () => {
    COMMAND_TOOL_METADATA.forEach((metadata, at) => {
      const tool = COMMAND_TOOLS[at];
      if (tool === undefined) throw new Error(`No tool for ${metadata.commandType}.`);
      expect(exampleOf(tool)).toEqual(metadata.example);
      expect(() => parseCommand({ type: metadata.commandType, ...metadata.example })).not.toThrow();
    });
  });

  it('is the same text in the same order on every load', async () => {
    vi.resetModules();
    const fresh = (await import('../src/index.js')).TOOL_CATALOGUE;
    expect(fresh).not.toBe(TOOL_CATALOGUE);
    expect(JSON.stringify(fresh)).toBe(JSON.stringify(TOOL_CATALOGUE));
  });

  it('matches the committed catalogue, so every change of the contract is reviewed', async () => {
    await expect(`${JSON.stringify(TOOL_CATALOGUE, null, 2)}\n`).toMatchFileSnapshot(
      './catalogue.snap',
    );
  });
});

/**
 * The catalogue of schema `0.24` (the committed snapshot of PR-62), measured as
 * D83.10 says: the sum, over every tool, of the length of the JSON of its entry.
 */
const CATALOGUE_LENGTH_OF_0_24 = 232_035;

/** What the frame, alignment, the width mode, and W5 may add to it (D83.10, question 14). */
const BUDGET_OF_W6 = 800;

/**
 * The catalogue of schema `0.25` (the committed snapshot of `main` before
 * PR-76), measured the same way: where the budget of W6 closed, and from where
 * D85.8 measures the growth of a video's fades and of volume curves.
 */
const CATALOGUE_LENGTH_OF_0_25 = 232_830;

/** What a video's fades and volume curves may add to it (D85.8, question 11). */
const BUDGET_OF_D85 = 700;

/**
 * The catalogue of schema `0.26` (the committed snapshot of `main` before
 * PR-89), measured the same way: where the budget of D85.8 closed, and from
 * where the flip of D89.3 is measured.
 */
const CATALOGUE_LENGTH_OF_0_26 = 233_348;

/**
 * The catalogue of schema `0.27` (the committed snapshot of `main` before
 * PR-90), measured the same way: from where the clear of D89.2 is measured.
 */
const CATALOGUE_LENGTH_OF_0_27 = 235_086;

/**
 * The catalogue of schema `0.29` (the committed snapshot of `main` before
 * PR-95), measured the same way: from where the corners of D91.1 are measured.
 */
const CATALOGUE_LENGTH_OF_0_29 = 236_443;

/**
 * The catalogue of schema `0.30` (the committed snapshot of `main` before
 * PR-96), measured the same way: from where the number of D91.2 is measured.
 */
const CATALOGUE_LENGTH_OF_0_30 = 242_215;

/**
 * The catalogue of schema `0.31` (the committed snapshot of `main` before
 * PR-103), measured the same way: from where the motion path of D94.1 is measured.
 */
const CATALOGUE_LENGTH_OF_0_31 = 245_898;

/**
 * The length of the catalogue of schema 0.32 (D94.1, PR-103), measured the
 * same way: from where the assets and the list of D94.3 and D94.4 are measured.
 */
const CATALOGUE_LENGTH_OF_0_32 = 250_890;

/** The length of the JSON of every tool's entry, all tools together (D83.10). */
function catalogueLength(catalogue: readonly ToolDefinition[]): number {
  return catalogue.reduce((sum, tool) => sum + JSON.stringify(tool).length, 0);
}

describe('the budget of W6 (D83.10)', () => {
  it('grew the catalogue by at most 800 characters from the snapshot of 0.24 to that of 0.25', () => {
    const growth = CATALOGUE_LENGTH_OF_0_25 - CATALOGUE_LENGTH_OF_0_24;
    expect(growth).toBeGreaterThan(0);
    expect(growth).toBeLessThanOrEqual(BUDGET_OF_W6);
  });
});

describe('the budget of D85.8', () => {
  it('grew the catalogue by at most 700 characters from the snapshot of 0.25 to that of 0.26', () => {
    const growth = CATALOGUE_LENGTH_OF_0_26 - CATALOGUE_LENGTH_OF_0_25;
    expect(growth).toBeGreaterThan(0);
    expect(growth).toBeLessThanOrEqual(BUDGET_OF_D85);
  });
});

describe('the flip of D89.3 in the catalogue (D46.5)', () => {
  it('grew the catalogue from the snapshot of 0.26 to that of 0.27 by set_node_flip, its name in run_transaction, and the flip of add_node alone', () => {
    const flip = TOOL_CATALOGUE.find(({ name }) => name === 'set_node_flip');
    if (flip === undefined) throw new Error('No set_node_flip.');
    // `"set_node_flip",` in the names run_transaction takes (16), and in
    // add_node `, flip` in its text and `"flip":{"x":false,"y":false},` in its
    // example, escaped as JSON (41).
    expect(CATALOGUE_LENGTH_OF_0_27 - JSON.stringify(flip).length - CATALOGUE_LENGTH_OF_0_26).toBe(
      16 + 41,
    );
  });
});

describe('the clear of D89.2 in the catalogue (D46.5)', () => {
  it('grew the catalogue from the snapshot of 0.27 to that of 0.29 by set_composition_clear, its name in run_transaction, and the clear in describe_document alone', () => {
    const clear = TOOL_CATALOGUE.find(({ name }) => name === 'set_composition_clear');
    if (clear === undefined) throw new Error('No set_composition_clear.');
    // `"set_composition_clear",` in the names run_transaction takes (24), and
    // ` and the clear (white or transparent)` in the text of describe_document (37).
    expect(CATALOGUE_LENGTH_OF_0_29 - JSON.stringify(clear).length - CATALOGUE_LENGTH_OF_0_27).toBe(
      24 + 37,
    );
  });
});

describe('the corners of D91.1 in the catalogue (D46.5)', () => {
  it('grew the catalogue from the snapshot of 0.29 to that of 0.30 by set_node_corners, its name in run_transaction, and the corners of add_node, add_animation, and set_keyframe_value alone', () => {
    const corners = TOOL_CATALOGUE.find(({ name }) => name === 'set_node_corners');
    if (corners === undefined) throw new Error('No set_node_corners.');
    const others = CATALOGUE_LENGTH_OF_0_30 - JSON.stringify(corners).length;
    // `"set_node_corners",` in the names run_transaction takes (19); in
    // add_node the corners in its text and four zero offsets in its example
    // (231); in add_animation the row in its text and the value of a corners
    // keyframe (234); in set_keyframe_value the row in its text and that value
    // in its text and in the schema of its value (459), escaped as JSON.
    expect(others - CATALOGUE_LENGTH_OF_0_29).toBe(19 + 231 + 234 + 459);
  });
});

describe('the number of D91.2 in the catalogue (D46.5)', () => {
  it('grew the catalogue from the snapshot of 0.30 to that of 0.31 by set_text_number, its name in run_transaction, and the number of add_node, add_animation, and set_keyframe_value alone', () => {
    const number = TOOL_CATALOGUE.find(({ name }) => name === 'set_text_number');
    if (number === undefined) throw new Error('No set_text_number.');
    const others = CATALOGUE_LENGTH_OF_0_31 - JSON.stringify(number).length;
    // `"set_text_number",` in the names run_transaction takes (18); in
    // add_node a text's number in its text and the number none in its
    // example (115); in add_animation the row in its text (154); in
    // set_keyframe_value the row in its text and the value of a number
    // keyframe in its text and in the schema of its value (240), escaped as JSON.
    expect(others - CATALOGUE_LENGTH_OF_0_30).toBe(18 + 115 + 154 + 240);
  });
});

describe('the motion path of D94.1 in the catalogue (D46.5)', () => {
  it('grew the catalogue from the snapshot of 0.31 to that of 0.32 by set_keyframe_tangents, set_position_orient, their names in run_transaction, and the path of add_animation and add_keyframe alone', () => {
    const added = ['set_keyframe_tangents', 'set_position_orient'].map((name) => {
      const tool = TOOL_CATALOGUE.find((candidate) => candidate.name === name);
      if (tool === undefined) throw new Error(`No ${name}.`);
      return JSON.stringify(tool).length;
    });
    // `"set_keyframe_tangents",` and `"set_position_orient",` in the names
    // run_transaction takes (24 + 22); in add_animation the turn and the
    // tangents of a position animation in its text (313); in add_keyframe the
    // tangents of a position keyframe in its text (130).
    expect(CATALOGUE_LENGTH_OF_0_32 - added.reduce((sum, length) => sum + length)).toBe(
      CATALOGUE_LENGTH_OF_0_31 + 24 + 22 + 313 + 130,
    );
  });
});

/**
 * D95: `check_custom_html` names the finding `nested-document` and the
 * problem `refused` (1574 → 1751); no other entry changes.
 */
const CHECK_CUSTOM_HTML_GROWTH_OF_D95 = 1751 - 1574;

/**
 * D96.1: `set_shape_stroke` states dashes with their unit, per mille or pixels,
 * in its text and its example, and the refusal of dashes in pixels that are all
 * 0 (1957 → 2488); no other entry changes.
 */
const SET_SHAPE_STROKE_GROWTH_OF_D96 = 2488 - 1957;

/**
 * D96.3: `set_shape_stroke` states the heads of a stroke, their kinds and
 * sizes, in its text and its example, and the refusal of a head on a closed
 * outline (2488 → 3331); no other entry changes.
 */
const SET_SHAPE_STROKE_GROWTH_OF_HEADS = 3331 - 2488;

/** The tools of the points of a shape, D96.5 (PR-110). */
const POINT_TOOLS = [
  'move_shape_point',
  'insert_shape_point',
  'delete_shape_point',
  'set_shape_segment_curve',
] as const;

/**
 * D96.5: the four tools of the points of a shape and their names in
 * run_transaction (`"move_shape_point",` and so on); no other entry changes.
 */
function pointToolsGrowth(): number {
  return POINT_TOOLS.reduce((sum, name) => {
    const tool = TOOL_CATALOGUE.find((candidate) => candidate.name === name);
    if (tool === undefined) throw new Error(`No ${name}.`);
    return sum + JSON.stringify(tool).length + `"${name}",`.length;
  }, 0);
}

/**
 * The catalogue of schema `0.35` (the committed snapshot after PR-109), from
 * where the tools of the points of D96.5 are measured.
 */
const CATALOGUE_LENGTH_OF_0_35 = 256_987;

/**
 * The catalogue of schema `0.36` before the alpha of a video node had a tool
 * (the committed snapshot after PR-117), from where the alpha of D99.8 is
 * measured.
 */
const CATALOGUE_LENGTH_OF_0_36 = 266_568;

/**
 * D99.8 in `add_node`: ` alpha {"kind":"none"} after its assetId, or
 * {"kind":"video", assetId} (set_video_alpha describes it), and` in the
 * sentence of a video, escaped as JSON.
 */
const ADD_NODE_GROWTH_OF_D99 = 114;

/**
 * D99.8: `set_video_alpha`, its name in run_transaction (`"set_video_alpha",`),
 * and the alpha of a video in `add_node`; no other entry changes.
 */
function alphaGrowth(): number {
  const tool = TOOL_CATALOGUE.find(({ name }) => name === 'set_video_alpha');
  if (tool === undefined) throw new Error('No set_video_alpha.');
  return JSON.stringify(tool).length + '"set_video_alpha",'.length + ADD_NODE_GROWTH_OF_D99;
}

/**
 * D100: `set_caption_highlight` says, in its text and in the text of its
 * highlight, that a word that grows moves the other words of its line apart,
 * where it said that a scaled word never pushes its neighbours (69 characters
 * in each); no other entry changes.
 */
const SET_CAPTION_HIGHLIGHT_GROWTH_OF_D100 = 2 * 69;

/**
 * D102: the tool set_caption_page_starts (2275), its name in run_transaction,
 * and pageStart in the words and the captions sentence of the other caption
 * tools and add_node.
 */
const CAPTION_PAGE_GROWTH_OF_D102 = 3569;

/**
 * The catalogue of schema `0.40` before the commands and tools of D104.6 (the
 * committed snapshot after PR-136), from where they are measured.
 */
const CATALOGUE_LENGTH_OF_0_40 = 272_350;

/**
 * D104.6: the growth of each tool whose text or schema changed, in characters
 * of the JSON of its entry. The six tools of D104.6 state the types `asset`
 * and `time`, the bindings `asset-id`, `cue`, and `parameter`, the time of the
 * holder, the bound of placements, and `definitionTimes`; the paragraph on
 * definitions that seven tools share loses `, and no video or Custom HTML`
 * (29) and `an element's inputs hold no assets, and ` (40), which `main` no
 * longer holds true, so four more tools change by that alone (−69), and
 * `convert_to_definition` names `placements-exceeded` where it named a video
 * or Custom HTML node as no node of a definition (92 → 104 characters).
 */
const D104_GROWTH = Object.freeze({
  describe_document: 107,
  add_node: 289,
  add_definition: 887,
  remove_definition: -69,
  convert_to_definition: -69 + 104 - 92,
  expand_instance: -69,
  set_instance_input: 684,
  clear_instance_input: -69,
  replace_definition: 968,
  set_custom_html: 369,
});

const MEDIA_GROWTH_OF_D104 = Object.values(D104_GROWTH).reduce((sum, growth) => sum + growth, 0);

describe('the assets and the list of D94.3 and D94.4 in the catalogue (D46.5)', () => {
  it('grows the catalogue over the snapshot of 0.32 by set_custom_html, check_custom_html, and the asset types of add_asset alone', () => {
    const length = (name: string): number => {
      const tool = TOOL_CATALOGUE.find((candidate) => candidate.name === name);
      if (tool === undefined) throw new Error(`No ${name}.`);
      return JSON.stringify(tool).length;
    };
    // set_custom_html: assetIds in its text, its schema, and its example, the
    // list parameter and what an element reads (3192 → 4224); check_custom_html:
    // an image of a data: URL and too-large (1474 → 1574); add_asset:
    // `,"data","script"` in the enum of its type (1927 → 1943).
    expect(length('set_custom_html') - D104_GROWTH['set_custom_html']).toBe(4224);
    expect(length('check_custom_html') - CHECK_CUSTOM_HTML_GROWTH_OF_D95).toBe(1574);
    expect(length('add_asset')).toBe(1943);
    const morph = length('morph_shape');
    expect(
      catalogueLength(TOOL_CATALOGUE) -
        CATALOGUE_LENGTH_OF_0_32 -
        morph -
        CHECK_CUSTOM_HTML_GROWTH_OF_D95 -
        SET_SHAPE_STROKE_GROWTH_OF_D96 -
        SET_SHAPE_STROKE_GROWTH_OF_HEADS -
        pointToolsGrowth() -
        alphaGrowth() -
        SET_CAPTION_HIGHLIGHT_GROWTH_OF_D100 -
        CAPTION_PAGE_GROWTH_OF_D102 -
        MEDIA_GROWTH_OF_D104,
    ).toBe(4224 - 3192 + (1574 - 1474) + (1943 - 1927));
  });
});

describe('the morph of D94.2 in the catalogue (D46.5)', () => {
  it('grows the catalogue over that of 0.33 by morph_shape alone', () => {
    const tool = TOOL_CATALOGUE.find(({ name }) => name === 'morph_shape');
    if (tool === undefined) throw new Error('No morph_shape.');
    const lengthOf033 = CATALOGUE_LENGTH_OF_0_32 + 4224 - 3192 + (1574 - 1474) + (1943 - 1927);
    expect(
      catalogueLength(TOOL_CATALOGUE) -
        lengthOf033 -
        CHECK_CUSTOM_HTML_GROWTH_OF_D95 -
        SET_SHAPE_STROKE_GROWTH_OF_D96 -
        SET_SHAPE_STROKE_GROWTH_OF_HEADS -
        pointToolsGrowth() -
        alphaGrowth() -
        SET_CAPTION_HIGHLIGHT_GROWTH_OF_D100 -
        CAPTION_PAGE_GROWTH_OF_D102 -
        MEDIA_GROWTH_OF_D104,
    ).toBe(JSON.stringify(tool).length);
  });
});

describe('the dashes in pixels of D96.1 in the catalogue (D46.5)', () => {
  it('grows set_shape_stroke alone, by the unit of its dashes', () => {
    const tool = TOOL_CATALOGUE.find(({ name }) => name === 'set_shape_stroke');
    expect(tool?.description).toContain('{unit: "px", lengths}');
    expect(tool?.description).toContain('{unit: "permille", lengths}');
    expect(tool?.description).toContain('"dash":{"unit":"px","lengths":[12,8]}');
    expect(JSON.stringify(tool).length - SET_SHAPE_STROKE_GROWTH_OF_HEADS).toBe(2488);
  });
});

describe('the heads of D96.3 in the catalogue (D46.5)', () => {
  it('grows set_shape_stroke alone, by the heads of a stroke', () => {
    const tool = TOOL_CATALOGUE.find(({ name }) => name === 'set_shape_stroke');
    expect(tool?.description).toContain('heads {start, end}');
    expect(tool?.description).toContain('for a head on a closed outline');
    expect(tool?.description).toContain(
      '"heads":{"start":{"kind":"none"},"end":{"kind":"arrow","size":{"unit":"px","value":18}}}',
    );
    expect(JSON.stringify(tool).length).toBe(3331);
  });
});

describe('the points of a shape of D96.5 in the catalogue (D46.5)', () => {
  it('grows the catalogue over the snapshot of 0.35 by the four tools of points and their names in run_transaction alone', () => {
    const names = TOOL_CATALOGUE.map(({ name }) => name);
    for (const name of POINT_TOOLS) expect(names).toContain(name);
    expect(
      catalogueLength(TOOL_CATALOGUE) -
        CATALOGUE_LENGTH_OF_0_35 -
        alphaGrowth() -
        SET_CAPTION_HIGHLIGHT_GROWTH_OF_D100 -
        CAPTION_PAGE_GROWTH_OF_D102 -
        MEDIA_GROWTH_OF_D104,
    ).toBe(pointToolsGrowth());
    expect(pointToolsGrowth()).toBe(2579 + 2313 + 1640 + 2962 + 19 + 21 + 21 + 26);
  });
});

describe('the alpha of a video node of D99.8 in the catalogue (D46.5)', () => {
  it('grows the catalogue over the snapshot of 0.36 by set_video_alpha, its name in run_transaction, and the alpha of add_node alone', () => {
    const tool = (name: string): ToolDefinition => {
      const found = TOOL_CATALOGUE.find((candidate) => candidate.name === name);
      if (found === undefined) throw new Error(`No ${name}.`);
      return found;
    };
    const names = TOOL_CATALOGUE.map(({ name }) => name);
    expect(names.indexOf('set_video_alpha')).toBe(names.indexOf('set_video_asset') + 1);
    expect(JSON.stringify(tool('run_transaction'))).toContain(
      '"set_video_asset","set_video_alpha","set_video_source"',
    );
    expect(tool('add_node').description).toContain(
      'A video stores alpha {"kind":"none"} after its assetId, or {"kind":"video", assetId} (set_video_alpha describes it), and its time map after sourceStartUs',
    );
    expect(JSON.stringify(tool('add_node')).length - D104_GROWTH['add_node']).toBe(
      4425 + ADD_NODE_GROWTH_OF_D99,
    );
    expect(JSON.stringify(tool('set_video_alpha')).length).toBe(1943);
    expect(
      catalogueLength(TOOL_CATALOGUE) -
        CATALOGUE_LENGTH_OF_0_36 -
        SET_CAPTION_HIGHLIGHT_GROWTH_OF_D100 -
        CAPTION_PAGE_GROWTH_OF_D102 -
        MEDIA_GROWTH_OF_D104,
    ).toBe(1943 + 18 + 114);
    expect(alphaGrowth()).toBe(1943 + 18 + 114);
  });
});

describe('the spaces beside a word that grows of D100 in the catalogue (D46.5)', () => {
  it('changes set_caption_highlight alone, by what a word that grows does to its neighbours', () => {
    const tool = TOOL_CATALOGUE.find(({ name }) => name === 'set_caption_highlight');
    if (tool === undefined) throw new Error('No set_caption_highlight.');
    const text = JSON.stringify(tool);
    expect(text).not.toContain('never pushes its neighbours');
    expect(text.split('a word that grows moves the other words of its line apart').length).toBe(3);
    expect(SET_CAPTION_HIGHLIGHT_GROWTH_OF_D100).toBe(
      2 *
        ('leaves the lines and pages as they are, and a word that grows moves the other words of its line apart, so that no space is covered'
          .length -
          'never pushes its neighbours: lines and pages stay as they are'.length),
    );
  });
});

describe('the page starts of captions of D102 in the catalogue (D46.5)', () => {
  it('grows the catalogue by set_caption_page_starts after set_caption_word, its name in run_transaction, and pageStart in the words', () => {
    const names = TOOL_CATALOGUE.map(({ name }) => name);
    expect(names.indexOf('set_caption_page_starts')).toBe(names.indexOf('set_caption_word') + 1);
    const tool = TOOL_CATALOGUE.find(({ name }) => name === 'set_caption_page_starts');
    expect(JSON.stringify(tool).length).toBe(2275);
    const transaction = TOOL_CATALOGUE.find(({ name }) => name === 'run_transaction');
    expect(JSON.stringify(transaction)).toContain('"set_caption_page_starts"');
    const words = TOOL_CATALOGUE.find(({ name }) => name === 'set_caption_words');
    expect(words?.description).toContain('pageStart true starts a new page at the word');
    expect(
      catalogueLength(TOOL_CATALOGUE) -
        CATALOGUE_LENGTH_OF_0_36 -
        alphaGrowth() -
        SET_CAPTION_HIGHLIGHT_GROWTH_OF_D100 -
        MEDIA_GROWTH_OF_D104,
    ).toBe(CAPTION_PAGE_GROWTH_OF_D102);
  });
});

describe("the host's media in elements of D104.6 in the catalogue (D46.5)", () => {
  it('adds no tool, and changes the six tools of D104.6 and the four that share their paragraph on definitions alone', () => {
    expect(TOOL_CATALOGUE).toHaveLength(116);
    expect(MEDIA_GROWTH_OF_D104).toBe(3040);
    expect(catalogueLength(TOOL_CATALOGUE) - CATALOGUE_LENGTH_OF_0_40).toBe(MEDIA_GROWTH_OF_D104);
  });

  it('states the new types, the bindings, the time of the holder, and the bound', () => {
    const text = (name: string): string => {
      const found = TOOL_CATALOGUE.find((candidate) => candidate.name === name);
      if (found === undefined) throw new Error(`No ${name}.`);
      return JSON.stringify(found);
    };
    expect(text('set_instance_input')).toContain("a time of the instance's holder");
    expect(text('set_instance_input')).toContain('placements-exceeded');
    for (const name of ['add_definition', 'replace_definition']) {
      expect(text(name)).toContain('kind: \\"asset-id\\"');
      expect(text(name)).toContain('kind: \\"cue\\"');
    }
    for (const name of ['add_node', 'add_definition', 'replace_definition']) {
      expect(text(name)).toContain('at most 16 videos and 32 Custom HTML elements');
    }
    expect(text('set_custom_html')).toContain('kadrion.data[kadrion.parameters.<key>]');
    expect(text('describe_document')).toContain('definitionTimes');
    for (const name of Object.keys(D104_GROWTH)) {
      expect(text(name)).not.toContain('no video or Custom HTML');
      expect(text(name)).not.toContain('inputs hold no assets');
    }
  });
});

describe('the refusals of D95 in the catalogue (D46.5)', () => {
  it('grows check_custom_html alone, by the finding nested-document and the problem refused', () => {
    const tool = TOOL_CATALOGUE.find(({ name }) => name === 'check_custom_html');
    expect(tool?.description).toContain('(nested-document)');
    expect(tool?.description).toContain('(refused)');
    expect(JSON.stringify(tool).length).toBe(1751);
  });
});

describe('the export surface (D46.4)', () => {
  it('exports the catalogue, its executor, and the D31 entry of set_node_position', () => {
    expect(Object.keys(aiSdk).sort()).toEqual([
      'TOOL_CATALOGUE',
      'executeSetNodePosition',
      'executeTool',
      'setNodePositionTool',
      'toolNameOf',
    ]);
  });

  it('keeps set_node_position as the catalogue entry itself', () => {
    expect(aiSdk.setNodePositionTool).toBe(COMMAND_TOOLS[0]);
  });
});
