/** The design rules that read one element of the interface with its content. */
import { record } from '../workspace.mjs';
import { attributeName } from './design-tree.mjs';

/**
 * Words that say what a button does now or did, such as Saving or Copied. The
 * form with -ing leaves out Bring, Nothing and the nouns of a notebook.
 */
const changingWords =
  /^(?!(?:meeting|billing|heading|setting|morning|evening|building|during)\b)[a-z]*[aeiouy][a-z]*(?<!th)ing\b|^copied(?:\W*$|\s+(?:to|the)\b)|^(?:saved|added|sent)\W*$/i;

/**
 * If a condition in the content of a button gives such words.
 *
 * @param {unknown} value
 * @returns {boolean}
 */
function hasChangingWords(value) {
  const node = record(value);
  if (node.type === 'Literal')
    return typeof node.value === 'string' && changingWords.test(node.value);
  if (node.type === 'ParenthesizedExpression')
    return hasChangingWords(node.expression);
  return (
    node.type === 'ConditionalExpression' &&
    (hasChangingWords(node.consequent) || hasChangingWords(node.alternate))
  );
}

/**
 * If a condition can show a problem Notice beside the content. A load that
 * failed shows its Notice in place of the content, so that one is right.
 *
 * @param {unknown} value
 * @returns {boolean}
 */
function canShowProblem(value) {
  const node = record(value);
  if (node.type === 'JSXExpressionContainer')
    return canShowProblem(node.expression);
  if (node.type === 'ParenthesizedExpression')
    return canShowProblem(node.expression);
  if (isContainer(node)) return childrenOf(node).some(canShowProblem);
  if (node.type === 'LogicalExpression')
    return holdsProblem(node.right) || canShowProblem(node.right);
  if (node.type !== 'ConditionalExpression') return false;
  const branches = [node.consequent, node.alternate];
  return (
    branches.some(canShowProblem) ||
    (branches.some(holdsProblem) && branches.some(isNothing))
  );
}

/** @param {unknown} value */
function isNothing(value) {
  const node = record(value);
  return (
    (node.type === 'Literal' && !node.value) ||
    (node.type === 'Identifier' && node.name === 'undefined')
  );
}

/** @param {Record<string, unknown>} node @returns {unknown[]} */
const childrenOf = (node) =>
  Array.isArray(node.children) ? node.children : [];

/** @param {Record<string, unknown>} node */
const isContainer = (node) =>
  node.type === 'JSXFragment' ||
  (node.type === 'JSXElement' && elementName(node) === 'Stack');

/**
 * If an element is a problem Notice or a group with one in it.
 *
 * @param {unknown} value
 * @returns {boolean}
 */
function holdsProblem(value) {
  const node = record(value);
  if (node.type === 'ParenthesizedExpression')
    return holdsProblem(node.expression);
  return (
    isProblem(node) ||
    (isContainer(node) && childrenOf(node).some(holdsProblem))
  );
}

/** @param {Record<string, unknown>} node */
const elementName = (node) => attributeName(record(node.openingElement));

/** @param {unknown} value */
function attributeText(value) {
  const node = record(value);
  return node.type === 'JSXExpressionContainer'
    ? record(node.expression).value
    : node.value;
}

/** @param {unknown} value @returns {boolean} */
function isProblem(value) {
  const node = record(value);
  if (node.type === 'ParenthesizedExpression')
    return isProblem(node.expression);
  const opening = record(node.openingElement);
  return (
    attributeName(opening) === 'Notice' &&
    Array.isArray(opening.attributes) &&
    opening.attributes.some(
      (attr) =>
        attributeName(record(attr)) === 'tone' &&
        attributeText(record(attr).value) === 'problem',
    )
  );
}

/**
 * The rules that read one element with its content.
 *
 * @param {string} path
 * @param {Record<string, unknown>} node
 * @param {boolean} inDialog
 * @param {(rule: string, message: string, offset: unknown) => void} report
 */
export function readElement(path, node, inDialog, report) {
  if (!/^JSX(?:Element|Fragment)$/.test(String(node.type))) return;
  const opening = record(node.openingElement);
  if (
    attributeName(opening) === 'Button' &&
    Array.isArray(node.children) &&
    node.children.some((child) => hasChangingWords(record(child).expression))
  )
    report(
      'changing-button',
      'The words of a Button do not change. Name the work in busyText and the result in doneText, which keep its width.',
      node.start,
    );
  const parts = childrenOf(node).map(record);
  const start = parts.findIndex((part) => elementName(part) === 'DialogBody');
  const end = parts.findIndex((part) => elementName(part).endsWith('Footer'));
  const body = parts[start];
  if (
    body !== undefined &&
    end > start &&
    (childrenOf(body).some(canShowProblem) ||
      parts
        .slice(start + 1, end)
        .some((part) => holdsProblem(part) || canShowProblem(part)))
  )
    report(
      'dialog-problem',
      'Give a FormProblem to problem of DialogFooter, so that the buttons keep their place.',
      body.start,
    );
  if (!inDialog || path === 'packages/ui/src/dialog.tsx') return;
  const attributes = Array.isArray(opening.attributes)
    ? opening.attributes.map(record)
    : [];
  const footer =
    attributeName(opening) === 'footer' ||
    attributes.some(
      (attr) =>
        attributeName(attr) === 'as' && record(attr.value).value === 'footer',
    );
  if (footer)
    report('dialog-footer', 'Use DialogFooter for dialog actions.', node.start);
}
