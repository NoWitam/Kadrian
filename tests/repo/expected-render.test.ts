/**
 * The hand-derived expected DOM tree (`reference.expected-render.json`) must
 * stay in step with the reference composition, with the hand-derived expected
 * state, and with the rules of D22 and D23 (the Custom HTML element and its
 * messages). These checks read the three files as data and
 * involve no renderer, so the fixture is guarded on its own. The mapping below is
 * written out independently of `@kadrion/renderer-dom`.
 */
import { describe, expect, it } from 'vitest';

import { agentsText, readJson } from './repo.js';

interface Vec2 {
  x: number;
  y: number;
}

interface DocumentNode {
  id: string;
  type: string;
  startUs?: number;
  color?: string;
  width?: number;
  height?: number;
  assetId?: string;
  fontAssetId?: string;
  fontSize?: number;
  text?: string;
  html?: string;
  children?: DocumentNode[];
}

interface StateNode {
  id: string;
  type: string;
  position?: Vec2;
  scale?: Vec2;
  rotation?: number;
  origin?: Vec2;
  opacity?: number;
  color?: string;
  size?: { width: number; height: number };
  crop?: { fromTop: number; fromRight: number; fromBottom: number; fromLeft: number };
  cornerRadius?: number;
  children?: StateNode[];
}

interface ExpectedText {
  text: string;
}

interface ExpectedElement {
  tag: string;
  attributes: Record<string, string>;
  style: Record<string, string>;
  children: (ExpectedElement | ExpectedText)[];
}

interface Message {
  type: string;
  version: number;
  instanceId: string;
  requestId: number;
  timeUs: number;
}

interface ExpectedRender {
  rule: string[];
  assetUrls: Record<string, string>;
  golden: {
    timeUs: number;
    derivation: string[];
    tree: ExpectedElement;
    customHtml: { nodeId: string; post: Message; acknowledgement: Message }[];
  }[];
}

const COMPOSITIONS = ['packages', 'test-fixtures', 'src', 'compositions'] as const;
const reference = readJson(...COMPOSITIONS, 'reference.json') as {
  width: number;
  height: number;
  assets: { id: string; type: string }[];
  scenes: { id: string; nodes: DocumentNode[] }[];
};
const states = readJson(...COMPOSITIONS, 'reference.expected-state.json') as {
  golden: { timeUs: number; state: { scenes: { id: string; nodes: StateNode[] }[] } }[];
};
const expected = readJson(...COMPOSITIONS, 'reference.expected-render.json') as ExpectedRender;

const goldenTimes = [
  ...(/Golden timestamps: (.*?) microseconds/.exec(agentsText)?.[1] ?? '').matchAll(/`([\d_]+)`/g),
].map((match) => Number((match[1] ?? '').replaceAll('_', '')));

const px = (value: number): string => `${String(value)}px`;

/** `#rrggbb` as the CSS Object Model serialises it (D22.3). */
function rgb(hex: string): string {
  const channels = [1, 3, 5].map((start) => Number.parseInt(hex.slice(start, start + 2), 16));
  return `rgb(${channels.join(', ')})`;
}

/** D23.2 and D78: the policy of the element, one directive per entry. */
const POLICY = [
  "default-src 'none'",
  "script-src 'unsafe-inline'",
  "style-src 'unsafe-inline'",
  'font-src data:',
  "base-uri 'none'",
  "form-action 'none'",
];

/** D23.2: the start of the shell, the policy and the instance of D23.3. */
const shellStart = (nodeId: string): string =>
  [
    '<!doctype html><html><head><meta charset="utf-8">',
    `<meta http-equiv="Content-Security-Policy" content="${POLICY.join('; ')}">`,
    `<meta name="kadrion-instance" content="${nodeId}">`,
  ].join('');

/** Every srcdoc of the golden trees, in their order. */
function srcdocs(): string[] {
  const found: string[] = [];
  const visit = (value: unknown): void => {
    if (Array.isArray(value)) value.forEach(visit);
    else if (typeof value === 'object' && value !== null) {
      for (const [key, child] of Object.entries(value)) {
        if (key === 'srcdoc' && typeof child === 'string') found.push(child);
        else visit(child);
      }
    }
  };
  visit(expected.golden.map((golden) => golden.tree));
  return found;
}

/**
 * D78, D94.3: the managed clock of an element without fonts, assets, and
 * parameters, one script element. Its program is stated by the ADR, not derived here: it is
 * read from the fixture, and only its frame is checked by hand.
 */
function clock(nodeId: string, startUs: number): string {
  const start = shellStart(nodeId);
  const first = srcdocs().find((srcdoc) => srcdoc.startsWith(start)) ?? '';
  const script = first.slice(start.length, first.indexOf('</head>'));
  expect(
    script.startsWith(
      `<script>(function(){"use strict";var INSTANCE="${nodeId}",START=${String(startUs)},PARAMETERS={},FONTS=[],ASSETS={},DATA={};`,
    ),
  ).toBe(true);
  expect(script.endsWith('})();</script>')).toBe(true);
  expect(script.slice('<script>'.length, -'</script>'.length)).not.toMatch(/<\/script|<!--/i);
  return script;
}

/** D23.2 and D78: the shell that precedes the document's html in srcdoc. */
const shell = (nodeId: string, startUs: number): string =>
  `${shellStart(nodeId)}${clock(nodeId, startUs)}</head>`;

/** The request ID the fixture assumes: the frame index of a golden timestamp (§3.3). */
const FRAME_OF: Readonly<Record<number, number>> = {
  0: 0,
  2_500_000: 75,
  5_000_000: 150,
  7_500_000: 225,
  9_900_000: 297,
};

/** D23.1: the one child of a Custom HTML placeholder. */
function sandbox(node: DocumentNode): ExpectedElement {
  const none = 'none';
  return {
    tag: 'iframe',
    attributes: {
      sandbox: 'allow-scripts',
      srcdoc: `${shell(node.id, node.startUs ?? 0)}${node.html ?? ''}`,
    },
    style: {
      display: 'block',
      width: px(node.width ?? 0),
      height: px(node.height ?? 0),
      'border-top-style': none,
      'border-right-style': none,
      'border-bottom-style': none,
      'border-left-style': none,
    },
    children: [],
  };
}

const PLACED = { position: 'absolute', left: '0px', top: '0px' };
const ORIGIN = { ...PLACED, 'transform-origin': '0px 0px' };

/** Per mille of a side as a CSS percentage (D68). */
const percent = (permille: number): string => `${String(permille / 10)}%`;

/**
 * D22.2 and D68: the evaluated values of one node as CSS text. The pivot is
 * written only for an origin other than (0, 0), the rotation only when it is
 * not 0.
 */
function dynamic(state: StateNode): Record<string, string> {
  const { position, scale, rotation, origin, opacity } = state;
  if (
    position === undefined ||
    scale === undefined ||
    rotation === undefined ||
    origin === undefined ||
    opacity === undefined
  ) {
    return {};
  }
  const pivot = origin.x !== 0 || origin.y !== 0;
  const parts = [
    `translate(${px(position.x)}, ${px(position.y)})`,
    ...(pivot ? [`translate(${percent(origin.x)}, ${percent(origin.y)})`] : []),
    ...(rotation === 0 ? [] : [`rotate(${String(rotation)}deg)`]),
    `scale(${String(scale.x)}, ${String(scale.y)})`,
    ...(pivot ? [`translate(${percent(-origin.x)}, ${percent(-origin.y)})`] : []),
  ];
  return { transform: parts.join(' '), opacity: String(opacity) };
}

/**
 * D22.9: the element of every node but the background carries
 * `will-change: opacity` from the mount on; the reference composition has no
 * transitions and no text animations, so no other element does.
 */
function varying(node: DocumentNode): Record<string, string> {
  return node.type === 'background' ? {} : { 'will-change': 'opacity' };
}

/** D68: the size, the crop, and the corner radius of an image as CSS text. */
function picture(state: StateNode): Record<string, string> {
  const { size, crop, cornerRadius } = state;
  if (size === undefined || crop === undefined || cornerRadius === undefined) return {};
  const insets = [crop.fromTop, crop.fromRight, crop.fromBottom, crop.fromLeft].map(percent);
  // The shortest form of CSS: the last inset goes while it equals the one it
  // stands in for (left for right, bottom for top, right for top).
  const standsFor = [0, 0, 0, 1];
  while (insets.length > 1 && insets.at(-1) === insets[standsFor[insets.length - 1] ?? 0]) {
    insets.pop();
  }
  return {
    width: px(size.width),
    height: px(size.height),
    'object-view-box': `inset(${insets.join(' ')})`,
    'border-radius': px(cornerRadius),
  };
}

/** D22.3 for one node, from the document and the expected state only. */
function element(node: DocumentNode, state: StateNode): ExpectedElement {
  const attributes = { 'data-kadrion-node': node.id };
  const canvas = { width: px(reference.width), height: px(reference.height) };
  switch (node.type) {
    case 'background':
      return {
        tag: 'div',
        attributes,
        style: { ...PLACED, ...canvas, 'background-color': rgb(state.color ?? '') },
        children: [],
      };
    case 'group':
      return {
        tag: 'div',
        attributes,
        style: { ...ORIGIN, ...canvas, ...varying(node), ...dynamic(state) },
        children: (node.children ?? []).map((child, index) =>
          element(child, state.children?.[index] ?? { id: '', type: '' }),
        ),
      };
    case 'image':
      return {
        tag: 'img',
        attributes: { ...attributes, src: expected.assetUrls[node.assetId ?? ''] ?? '', alt: '' },
        style: {
          ...ORIGIN,
          display: 'block',
          'object-fit': 'fill',
          'object-position': '50% 50%',
          ...varying(node),
          ...picture(state),
          ...dynamic(state),
        },
        children: [],
      };
    case 'text':
      return {
        tag: 'div',
        attributes,
        style: {
          ...ORIGIN,
          'white-space': 'pre',
          'font-family': `kadrion-font-${node.fontAssetId ?? ''}`,
          'font-size': px(node.fontSize ?? 0),
          'line-height': '1.25',
          'font-weight': '400',
          'font-style': 'normal',
          ...varying(node),
          color: rgb(state.color ?? ''),
          ...dynamic(state),
        },
        children: [{ text: node.text ?? '' }],
      };
    case 'custom-html':
      return {
        tag: 'div',
        attributes,
        style: {
          ...ORIGIN,
          width: px(node.width ?? 0),
          height: px(node.height ?? 0),
          ...varying(node),
          ...dynamic(state),
        },
        children: [sandbox(node)],
      };
    default:
      throw new Error(`The reference composition has no node type ${node.type}.`);
  }
}

function everyElement(tree: ExpectedElement): ExpectedElement[] {
  return [tree, ...tree.children.flatMap((child) => ('tag' in child ? everyElement(child) : []))];
}

describe('expected DOM tree of the reference composition', () => {
  it('covers exactly the golden timestamps of AGENTS.md, in order', () => {
    expect(goldenTimes).toHaveLength(5);
    expect(expected.golden.map((golden) => golden.timeUs)).toEqual(goldenTimes);
    expect(states.golden.map((golden) => golden.timeUs)).toEqual(goldenTimes);
  });

  it('states its rule for numbers', () => {
    expect(expected.rule.join(' ')).toContain('String(n)');
  });

  it('states the shell of the Custom HTML element exactly as the trees use it (D23.2)', () => {
    expect(expected.rule.join(' ')).toContain(
      `srcdoc is the shell ${shellStart('<nodeId>')} followed by the managed clock of D78`,
    );
  });

  it('passes a URL for exactly the image and font assets that visual nodes use', () => {
    const used = reference.assets
      .filter((asset) => asset.type !== 'audio')
      .map((asset) => asset.id);
    expect(Object.keys(expected.assetUrls).sort()).toEqual(used.sort());
    for (const url of Object.values(expected.assetUrls)) expect(url).not.toBe('');
  });

  // The value that makes rounding visible: a renderer that fixes digits writes 1.7125.
  it('carries a value whose shortest decimal needs 17 digits', () => {
    const text = JSON.stringify(expected.golden.at(-1)?.tree);
    expect(text).toContain('scale(2.175, 1.7125000000000001)');
  });
});

const customHtmlNodes = reference.scenes
  .flatMap((scene) => scene.nodes)
  .flatMap((node) => [node, ...(node.children ?? [])])
  .filter((node) => node.type === 'custom-html');

describe('Custom HTML element of the reference composition (D23)', () => {
  it('is exactly one element, whose html sits in srcdoc after the shell', () => {
    expect(customHtmlNodes.map((node) => node.id)).toEqual(['node-custom-html']);
    const trees = JSON.stringify(expected.golden.map((golden) => golden.tree));
    const html = customHtmlNodes[0]?.html ?? '';
    expect(html).not.toBe('');
    // The html appears once per golden tree, always right after the shell.
    expect(trees.split(JSON.stringify(html).slice(1, -1))).toHaveLength(expected.golden.length + 1);
    expect(
      trees.split(JSON.stringify(shell('node-custom-html', 0) + html).slice(1, -1)),
    ).toHaveLength(expected.golden.length + 1);
  });

  // The fixture element must be a conforming element of D23.3. It is data of
  // schema 0.2, so the text itself is pinned, not a paraphrase; what it does is
  // run in packages/renderer-dom/test/custom-html-element.test.ts.
  it('accepts kadrion:time from its parent only, strictly, and answers its parent only', () => {
    const html = customHtmlNodes[0]?.html ?? '';
    expect(html).toContain('if(event.source!==window.parent)return;');
    expect(html).toContain("var KEYS='instanceId,requestId,timeUs,type,version';");
    expect(html).toContain("Object.keys(data).sort().join(',')!==KEYS");
    expect(html).toContain(
      "data.type!=='kadrion:time'||data.version!==1||instanceId===null||data.instanceId!==instanceId",
    );
    expect(html).toContain("document.querySelector('meta[name=kadrion-instance]')");
    expect(html).toContain(
      "window.parent.postMessage({type:'kadrion:time-ack',version:1,instanceId:instanceId,requestId:data.requestId,timeUs:data.timeUs},'*')",
    );
    expect(html.match(/postMessage/g)).toHaveLength(1);
  });
});

describe.each(expected.golden)(
  'expected DOM tree at $timeUs',
  ({ timeUs, derivation, tree, customHtml }) => {
    it('posts the golden time to every Custom HTML element and accepts only its echo', () => {
      expect(customHtml).toStrictEqual(
        customHtmlNodes.map((node) => {
          const correlation = {
            version: 1,
            instanceId: node.id,
            requestId: FRAME_OF[timeUs],
            timeUs,
          };
          return {
            nodeId: node.id,
            post: { type: 'kadrion:time', ...correlation },
            acknowledgement: { type: 'kadrion:time-ack', ...correlation },
          };
        }),
      );
      for (const { nodeId } of customHtml) {
        expect(
          derivation.filter((line) => line.startsWith(`${nodeId}: the host posts`)),
        ).toHaveLength(1);
      }
    });

    const state = states.golden.find((golden) => golden.timeUs === timeUs)?.state;

    it('is D22 applied to the document and to the expected state at the same time', () => {
      expect(state).toBeDefined();
      const canvas = { width: px(reference.width), height: px(reference.height) };
      expect(tree).toStrictEqual({
        tag: 'div',
        attributes: { 'data-kadrion-composition': '' },
        style: { position: 'relative', ...canvas, overflow: 'hidden' },
        children: reference.scenes.map((scene, sceneIndex) => {
          const sceneState = state?.scenes[sceneIndex];
          expect(sceneState?.id).toBe(scene.id);
          return {
            tag: 'div',
            attributes: { 'data-kadrion-scene': scene.id },
            style: { ...PLACED, ...canvas },
            children: scene.nodes.map((node, index) =>
              element(node, sceneState?.nodes[index] ?? { id: '', type: '' }),
            ),
          };
        }),
      });
    });

    it('sets no z-index and no position through left or top other than 0px', () => {
      for (const item of everyElement(tree)) {
        expect(Object.keys(item.style)).not.toContain('z-index');
        for (const side of ['left', 'top'] as const) {
          if (side in item.style) expect(item.style[side]).toBe('0px');
        }
      }
    });

    it('derives the CSS text of every transformed node', () => {
      const ids = everyElement(tree)
        .filter((item) => 'transform' in item.style)
        .map((item) => item.attributes['data-kadrion-node'] ?? '');
      expect(ids).toEqual([
        'node-group',
        'node-image',
        'node-caption',
        'node-title',
        'node-custom-html',
      ]);
      for (const id of ids)
        expect(derivation.some((line) => line.startsWith(`${id}: `))).toBe(true);
    });
  },
);
