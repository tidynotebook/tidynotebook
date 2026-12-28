import {
  attributeName,
  spacingScope,
  stylesheet,
  within,
} from './design-tree.mjs';
import { record } from '../workspace.mjs';

/**
 * The steps of the one spacing scale, as Tailwind multiples of 4 px.
 *
 * `0.5` is the 2 px hairline step. `10`, `16` and `20` (40, 64 and 80 px) are
 * the page steps of a document, such as the space above a heading of the
 * guide.
 */
export const spacingSteps = new Set([
  '0',
  '0.5',
  '1',
  '2',
  '3',
  '4',
  '6',
  '8',
  '10',
  '12',
  '16',
  '20',
]);
const steps = spacingSteps;
/** @param {string} token */
function baseCandidate(token) {
  let depth = 0,
    start = 0;
  for (let index = 0; index < token.length; index++) {
    const c = token[index];
    if (c === '[') depth++;
    if (c === ']') depth--;
    if (c === ':' && depth === 0) start = index + 1;
  }
  return token.slice(start);
}
/** @param {string} source
 * @param {(rule:string, match:string)=>void} add */
function spacingCss(source, add) {
  const tones = ['muted', 'accent', 'success', 'danger'];
  const context = (/** @type {string} */ surface) => {
    const hover = `--notes-${surface}-hover`;
    const active = `--notes-${surface}-selected`;
    return [
      `--notes-surface-hover: var(${hover})`,
      `--notes-surface-active: var(${active})`,
      ...tones.map(
        (tone) => `--notes-row-hover-${tone}: var(${hover}-text-${tone})`,
      ),
      ...tones.map(
        (tone) => `--notes-row-active-${tone}: var(${active}-text-${tone})`,
      ),
    ];
  };
  const rowText = (/** @type {string} */ state) =>
    tones.map(
      (tone) => `--notes-row-text-${tone}: var(--notes-row-${state}-${tone})`,
    );
  const utilities = {
    'state-overlay': context('overlay'),
    'state-raised': context('card-raised'),
    'row-hover-text': rowText('hover'),
    'row-active-text': rowText('active'),
    'focus-outline': [
      'outline: 1.5px solid var(--color-focus)',
      'outline-offset: 1px',
    ],
    'focus-outline-inset': [
      'outline: 1.5px solid var(--color-focus)',
      'outline-offset: -1.5px',
    ],
  };
  for (const match of source.matchAll(/@utility\s+([\w-]+)\s*\{([^}]*)\}/g)) {
    const name = match[1] ?? '';
    const values = Object.entries(utilities).find(([key]) => key === name)?.[1];
    const expected = values ? `${values.join('; ')};` : '';
    if (!expected || (match[2] ?? '').replace(/\s+/g, ' ').trim() !== expected)
      add('component-css', name);
  }
  for (const match of source.matchAll(/--(ui-[\w-]+)\s*:/g))
    add('role-alias', match[1] ?? '');
  for (const match of source.matchAll(/([^{};]+)\{/g)) {
    const selector = (match[1] ?? '').trim();
    if (/^\.[\w-]+.*\s[.\w[]/.test(selector)) add('screen-selector', selector);
    if (/(\.[\w-]+)\1/.test(selector)) add('specificity', selector);
    if (/^[.#]/.test(selector)) add('component-selector', selector);
  }
}
/** @param {string} token @param {boolean} app @param {Set<string>} named
 * @param {(rule:string, match:string)=>void} add */
function spacingStep(token, app, named, add) {
  const [, utility = '', step = ''] =
    /^-?(p[xytrblse]?|m[xytrblse]?|gap(?:-[xy])?)-(.*)$/.exec(token) ?? [];
  if (utility === '' || token === 'm-0') return;
  const margin = utility.startsWith('m');
  if (app) add(margin ? 'feature-margin' : 'feature-spacing', token);
  else if (
    !(margin && step === 'auto') &&
    !steps.has(step) &&
    !named.has(token)
  )
    add('spacing-scale', token);
}
/** @param {string} path @param {string} source
 * @param {Record<string,unknown>} node
 * @param {import('./design-tree.mjs').DesignTree} tree
 * @param {(rule:string, match:string)=>void} add */
function spacingNode(path, source, node, tree, add) {
  const app = within(tree.features, path);
  const named = new Set(
    Object.entries(tree.spacing).flatMap(([start, classes]) =>
      path.startsWith(start) ? classes : [],
    ),
  );
  if (
    (node.type === 'JSXAttribute' && record(node.name).name === 'style') ||
    (node.type === 'Property' && record(node.key).name === 'style')
  ) {
    const raw = source.slice(Number(node.start), Number(node.end));
    if (/\b(?:padding\w*|margin\w*|gap|rowGap|columnGap)\s*:/.test(raw))
      add('inline-spacing', raw);
  }
  const text =
    node.type === 'Literal' && typeof node.value === 'string'
      ? node.value
      : node.type === 'TemplateElement'
        ? record(node.value).raw
        : undefined;
  if (typeof text === 'string')
    for (let token of text.split(/\s+/).filter(Boolean)) {
      if (/\[[^\]]+\]:(?!not\()/.test(token) || /(?:^|:)\[--/.test(token))
        add('arbitrary-value', token);
      if (
        /(?:^|:)content-[\w-]+:/.test(token) &&
        !tree.contentVariants.includes(path)
      )
        add('content-boundary', token);
      const candidate = baseCandidate(token);
      token = candidate;
      spacingStep(token, app, named, add);
      if (/^space-[xy]-/.test(token)) add('child-spacing', token);
      if (
        /^min-h-/.test(token) &&
        (app ||
          ![
            'min-h-0',
            'min-h-full',
            'min-h-dvh',
            'min-h-64',
            'min-h-touch-target',
            'min-h-google-button',
            'min-h-bot-check',
          ].includes(token))
      )
        add('minimum-height', token);
      if (/^[\w-]+-\[[^\]]+\]$/.test(token)) add('arbitrary-value', token);
    }
}

/*
 * The spacing standard.
 *
 * The rules below read every scanned tree, the guide and the server pages
 * too, and they have no allow list: a value that cannot sit on the scale is a
 * named `--spacing-*` token with the reason in a comment above it.
 */

const spacingUtility =
  /^(-?)(p[xytrblse]?|m[xytrblse]?|gap(?:-[xy])?|space-[xy])-(.+)$/;
const marginUtility = /^-?m[xytrblse]?$/;
/** Elements that hold one group of actions, so their actions may touch. */
export const actionContainers = new Set([
  'ActionGroup',
  'DialogFooter',
  'Inline',
  'Toolbar',
  'Notice',
  'SettingsRowActions',
]);
const actionElements = new Set(['Button', 'LinkButton']);

/**
 * Whether a class applies to the descendants of Markdown output.
 *
 * Rendered Markdown is flow content with no wrapper of its own per block, so
 * a block takes its space from a margin on its type, as in the published page
 * and the guide. A `[&_x]:` or `content-*:` variant marks that use.
 *
 * @param {string} token
 */
function proseVariant(token) {
  const candidate = baseCandidate(token);
  const variants = token.slice(0, token.length - candidate.length);
  return /\[&|(?:^|:)content-/.test(variants);
}

/**
 * One spacing class against the scale.
 *
 * @param {string} token
 * @param {Set<string> | undefined} names The `--spacing-*` token names.
 * @returns {{ rule: string } | null}
 */
export function spacingClassProblem(token, names) {
  const base = baseCandidate(token).replace(/^!|!$/g, '');
  if (/\[/.test(base)) return null;
  const match = spacingUtility.exec(base);
  if (match === null) return null;
  const [, negative = '', utility = '', step = ''] = match;
  const margin = marginUtility.test(utility);
  if (step === 'auto' && margin) return null;
  if (/^\d/.test(step) || step === 'px') {
    if (step === 'px' || !spacingSteps.has(step))
      return { rule: 'spacing-scale' };
  } else if (names !== undefined && !names.has(step))
    return { rule: 'spacing-token' };
  if (
    margin &&
    negative === '' &&
    step !== '0' &&
    step !== 'auto' &&
    !proseVariant(token)
  )
    return { rule: 'outer-margin' };
  return null;
}

/**
 * The spacing lengths of one CSS value that sit off the scale.
 *
 * A length in `em` or `lh` follows the type and is not a layout distance, and
 * a percentage follows the box. A raw `px` or `rem` length, or a multiple of
 * the base step that is not a step, is off the scale.
 *
 * @param {string} value
 * @returns {string[]}
 */
export function offScaleLengths(value) {
  const found = [];
  for (const [length] of value.matchAll(/(?<![\w.-])-?\d*\.?\d+(?:px|rem)\b/g))
    if (!/^-?0*\.?0+(?:px|rem)$/.test(length)) found.push(length);
  for (const [whole, step] of value.matchAll(/--spacing\(\s*(-?[\d.]+)\s*\)/g))
    if (!spacingSteps.has(String(Math.abs(Number(step))))) found.push(whole);
  for (const [whole, a, b] of value.matchAll(
    /calc\(\s*(?:(-?[\d.]+)\s*\*\s*var\(--spacing\)|var\(--spacing\)\s*\*\s*(-?[\d.]+))\s*\)/g,
  ))
    if (!spacingSteps.has(String(Math.abs(Number(a ?? b))))) found.push(whole);
  return found;
}

const cssSpacingProperty =
  /(?:^|[;{\s])((?:padding|margin|gap|row-gap|column-gap|inset|scroll-padding|scroll-margin)(?:-[a-z-]+)?)\s*:\s*([^;{}]+)/g;

/**
 * The spacing declarations of one stylesheet, and its spacing tokens.
 *
 * @param {string} path
 * @param {string} source
 * @param {(rule:string, match:string)=>void} add
 */
export function spacingStandardCss(path, source, add) {
  const text = source.replace(/\/\*[\s\S]*?\*\//g, (c) =>
    c.replace(/[^\n]/g, ' '),
  );
  for (const match of text.matchAll(cssSpacingProperty))
    for (const length of offScaleLengths(match[2] ?? ''))
      add('spacing-scale', `${match[1]}: ${length}`);
  if (path !== stylesheet) return;
  const lines = source.split('\n');
  for (let index = 0; index < lines.length; index++) {
    const token = /^\s*--(spacing-[\w-]+)\s*:\s*(.*)$/.exec(lines[index] ?? '');
    if (token === null) continue;
    let value = token[2] ?? '';
    for (let next = index + 1; !value.includes(';'); next++)
      value += ` ${lines[next] ?? ';'}`;
    if (offScaleLengths(value).length === 0) continue;
    if (/\*\/\s*$/.test(lines[index - 1] ?? '')) continue;
    // A raw length on the 4 px grid, such as the 44 px touch target, is a
    // named size and needs no reason.
    const onGrid =
      !/calc|clamp|px\b/.test(value) &&
      [...value.matchAll(/(\d*\.?\d+)rem\b/g)].every(([, rem]) =>
        Number.isInteger(Number(rem) * 4),
      );
    if (!onGrid) add('spacing-token-reason', token[1] ?? '');
  }
}

/**
 * Reads one JSX element for the composition rules of the standard.
 *
 * @param {string} source
 * @param {Record<string, unknown>} node
 * @param {(rule:string, match:string)=>void} add
 */
function spacingStandardElement(source, node, add) {
  const opening = record(node.openingElement);
  const tag = attributeName(opening);
  const attributes = Array.isArray(opening.attributes)
    ? opening.attributes.map(record)
    : [];
  const classOf = (/** @type {Record<string, unknown>} */ element) => {
    const list = record(element.openingElement).attributes;
    const attr = (Array.isArray(list) ? list : [])
      .map(record)
      .find((a) => attributeName(a) === 'className');
    return attr === undefined
      ? ''
      : source.slice(Number(attr.start), Number(attr.end));
  };
  const children = (Array.isArray(node.children) ? node.children : [])
    .map(record)
    .filter(
      (child) =>
        !(child.type === 'JSXText' && String(child.value).trim() === ''),
    );
  const ownClass = classOf(node);
  const hasGap =
    /(?:^|[\s'"`:])gap(?:-[xy])?-(?!0\b)/.test(ownClass) ||
    attributes.some((a) => /^gap[XY]?$/.test(attributeName(a)));
  if (hasGap)
    for (const child of children) {
      if (child.type !== 'JSXElement') continue;
      for (const token of classOf(child).split(/[\s'"`{}]+/))
        if (
          /^-?m[xytrblse]?-(?!0$|auto$)/.test(baseCandidate(token)) &&
          !proseVariant(token)
        )
          add('gap-and-margin', `<${tag}> > ${token}`);
    }
  if (actionContainers.has(tag)) return;
  let run = 0;
  let previous = '';
  for (const child of children) {
    const childTag =
      child.type === 'JSXElement'
        ? attributeName(record(child.openingElement))
        : '';
    const action =
      actionElements.has(childTag) ||
      ((childTag === 'Link' || childTag === 'a') &&
        /buttonClassName\(/.test(classOf(child)));
    run = action ? run + 1 : 0;
    if (run === 2) add('action-group', `<${tag}>`);
    // The actions of a form belong to the last group inside the form.
    if (action && previous === 'Form') add('action-group', `<${tag}> > Form`);
    previous = childTag;
  }
}

/**
 * The spacing standard for one node of a source outside the scoped trees,
 * and the composition rules for every source.
 *
 * @param {string} source
 * @param {Record<string, unknown>} node
 * @param {boolean} scoped Whether the scoped rules above already read classes.
 * @param {boolean} feature Whether the file is in a feature directory.
 * @param {Set<string> | undefined} names
 * @param {(rule:string, match:string)=>void} add
 */
function spacingStandardNode(source, node, scoped, feature, names, add) {
  if (node.type === 'JSXElement') {
    spacingStandardElement(source, node, add);
    return;
  }
  if (node.type === 'Property') {
    const key = record(node.key);
    const name =
      typeof key.name === 'string'
        ? key.name
        : typeof key.value === 'string'
          ? key.value
          : '';
    const value = record(node.value);
    if (
      /^(?:padding|margin|gap|rowGap|columnGap|inset)\w*$/.test(name) &&
      typeof value.value === 'string'
    )
      for (const length of offScaleLengths(value.value))
        add('spacing-scale', `${name}: ${length}`);
    return;
  }
  const text =
    node.type === 'Literal' && typeof node.value === 'string'
      ? node.value
      : node.type === 'TemplateElement'
        ? String(record(node.value).raw)
        : undefined;
  if (text === undefined) return;
  for (const token of text.split(/[\s"'`]+/).filter(Boolean)) {
    const problem = spacingClassProblem(token, names);
    if (problem === null) continue;
    if (scoped && problem.rule !== 'outer-margin') continue;
    if (feature && problem.rule === 'outer-margin') continue;
    add(problem.rule, token);
  }
}

/**
 * Makes the reader of the spacing rules for one source file.
 *
 * @param {string} path
 * @param {string} source
 * @param {import('./design-tree.mjs').DesignTree} tree
 * @param {Set<string> | undefined} names
 * @param {(rule:string, match:string)=>void} add
 * @returns {(node: Record<string, unknown>) => void}
 */
export function spacingReader(path, source, tree, names, add) {
  const scoped = spacingScope(path, tree);
  const feature = within(tree.features, path);
  return (node) => {
    if (scoped) spacingNode(path, source, node, tree, add);
    spacingStandardNode(source, node, scoped, feature, names, add);
  };
}

/**
 * The spacing rules of one stylesheet.
 *
 * @param {string} path
 * @param {string} source
 * @param {import('./design-tree.mjs').DesignTree} tree
 * @param {(rule:string, match:string)=>void} add
 */
export function readSpacingCss(path, source, tree, add) {
  spacingStandardCss(path, source, add);
  if (spacingScope(path, tree)) spacingCss(source, add);
}
