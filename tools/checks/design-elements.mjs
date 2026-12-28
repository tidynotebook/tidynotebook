/** The design rules that read one element of the interface with its content. */
import { record } from '../workspace.mjs';
import { attributeName } from './design-tree.mjs';

/**
 * Words that say what a button does now or did, such as Saving or Copied. The
 * form with -ing leaves out Bring, Nothing and the nouns of a notebook.
 */
const changingWords =
  /^(?!(?:meeting|heading|setting|morning|evening|building|during)\b)[a-z]*[aeiouy][a-z]*(?<!th)ing\b|^(?:copied|saved|added|sent)\b/i;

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
 * If a condition can show a problem Notice.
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
  const branches =
    node.type === 'LogicalExpression'
      ? [node.right]
      : node.type === 'ConditionalExpression'
        ? [node.consequent, node.alternate]
        : [];
  return branches.some((branch) => isProblem(branch) || canShowProblem(branch));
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

/** @param {unknown} child */
function hasContent(child) {
  const node = record(child);
  return (
    record(node.expression).type !== 'JSXEmptyExpression' &&
    String(node.value).trim() !== ''
  );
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
  const parts = Array.isArray(node.children) ? node.children.map(record) : [];
  const body = parts.find((part) => elementName(part) === 'DialogBody');
  if (
    body !== undefined &&
    Array.isArray(body.children) &&
    parts.some((part) => elementName(part).endsWith('Footer')) &&
    canShowProblem(body.children.findLast(hasContent))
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
