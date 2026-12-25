/**
 * Changes an HTML page so that the converter to Markdown loses no words.
 *
 * The apps that people leave write HTML for the eye: a line with a checkbox is
 * no list, a mark can stand around paragraphs, and a style can say what an
 * element should.
 */
import type { Element, ElementContent, Root, RootContent } from 'hast';
import { visit } from 'unist-util-visit';
import { isLines, tidyList, withToDos } from './html-lists.ts';
import { tidyTables } from './html-tables.ts';
import {
  elementOf,
  hasClass,
  type HtmlParent,
  isBlank,
  isBlock,
  isElement,
  isList,
  markOf,
  plainWords,
  styleOf,
  textIn,
  trimmed,
} from './html-tree.ts';
import { MarkdownLimitError } from './limits.ts';

/** A page of a person has fewer. The next steps call themselves for each. */
export const maxHtmlDepth = 300;

function limitDepth(page: Root): void {
  let level: readonly RootContent[] = page.children;
  for (let depth = 1; level.length > 0; depth += 1) {
    if (depth > maxHtmlDepth)
      throw new MarkdownLimitError('nesting-depth', maxHtmlDepth, depth);
    level = level.flatMap((node) => (isElement(node) ? node.children : []));
  }
}

const checkbox = (checked: boolean): Element =>
  elementOf('input', [], { type: 'checkbox', checked });

/** Makes a block of code of Evernote, whose lines can be elements, a `pre`. */
function codeOf(element: Element): void {
  const apart = element.children.some((child) => isElement(child, /^div$/));
  const value = element.children
    .map((child) =>
      isElement(child, /^br$/) ? (apart ? '' : '\n') : textIn(child),
    )
    .join(apart ? '\n' : '')
    .replaceAll('\u00a0', ' ');
  const language =
    /-en-(?:codeblockL|syntaxL)anguage:\s*([\w+#-]+)\s*(?:;|$)/.exec(
      styleOf(element),
    )?.[1];
  element.tagName = 'pre';
  element.children = [
    elementOf(
      'code',
      [{ type: 'text', value }],
      language === undefined || language === 'plaintext'
        ? {}
        : { className: [`language-${language}`] },
    ),
  ];
}

const looks: readonly (readonly [RegExp, string])[] = [
  [/(?:^|;)\s*font-weight:\s*(?:bold|[6-9]00)/, 'strong'],
  [/(?:^|;)\s*font-style:\s*italic/, 'em'],
  [/(?:^|;)\s*text-decoration[^:;]*:[^;]*line-through/, 'del'],
  [/(?:^|;)\s*text-decoration[^:;]*:[^;]*underline/, 'u'],
  [/-en-highlight:|-evernote-highlight:\s*true/, 'mark'],
];

/** Gives words that only look bold, italic or marked their element. */
function nameLook(span: Element): void {
  for (const [style, tagName] of looks)
    if (style.test(styleOf(span)))
      span.children = [elementOf(tagName, span.children)];
}

/** Google Docs puts a whole text into a `b` that is not bold. */
function dropLook(bold: Element): void {
  if (/(?:^|;)\s*font-weight:\s*(?:normal|[1-5]00)/.test(styleOf(bold)))
    bold.tagName = 'span';
}

const isData = (address: Element['properties'][string]): boolean =>
  typeof address === 'string' && /^\s*data:/i.test(address);

const change: Readonly<Record<string, (element: Element) => void>> = {
  // The addresses of a page are the ones of the files beside it.
  base: (element) => {
    element.tagName = 'template';
  },
  b: dropLook,
  strong: dropLook,
  span: nameLook,
  div: (element) => {
    if (/-en-codeblock:\s*true/.test(styleOf(element))) codeOf(element);
    else if (hasClass(element, 'checkbox-on'))
      Object.assign(element, checkbox(true));
    else if (hasClass(element, 'checkbox-off'))
      Object.assign(element, checkbox(false));
  },
  li: (element) => {
    const checked = /-en-checked:\s*(true|false)/.exec(styleOf(element))?.[1];
    if (checked !== undefined)
      element.children.unshift(checkbox(checked === 'true'));
  },
  a: (element) => {
    const address = element.properties['href'];
    if (isData(address)) element.tagName = 'span';
    else if (address && element.children.every(isBlank))
      element.children = [{ type: 'text', value: String(address) }];
  },
  img: (element) => {
    const { src, alt } = element.properties;
    // An import takes the pictures that a note can hold out before.
    if (!isData(src)) return;
    element.tagName = 'span';
    element.children = [{ type: 'text', value: String(alt ?? '(image)') }];
  },
};

/** The elements with a block in them. */
function withBlocks(
  parent: HtmlParent,
  found: Set<RootContent>,
): Set<RootContent> {
  for (const child of parent.children) {
    if (!isElement(child)) continue;
    withBlocks(child, found);
    if (parent.type === 'element' && (isBlock(child) || found.has(child)))
      found.add(parent);
  }
  return found;
}

/** Puts a mark into each block, because it cannot stand around one. */
function markInside(
  nodes: readonly ElementContent[],
  tagName: string,
  holds: ReadonlySet<RootContent>,
): ElementContent[] {
  const marked: ElementContent[] = [];
  let words: ElementContent[] = [];
  const endWords = () => {
    if (words.every(isBlank)) marked.push(...words);
    else marked.push(elementOf(tagName, words));
    words = [];
  };
  for (const node of nodes) {
    if (!isElement(node) || !(isBlock(node) || holds.has(node))) {
      words.push(node);
      continue;
    }
    endWords();
    if (node.tagName !== 'pre')
      node.children = markInside(node.children, tagName, holds);
    marked.push(node);
  }
  endWords();
  return marked;
}

function moveMarks(page: Root): void {
  const holds = withBlocks(page, new Set());
  visit(page, 'element', (element) => {
    if (!holds.has(element)) return;
    const mark = markOf(element);
    if (mark === undefined && !plainWords.test(element.tagName)) return;
    if (mark !== undefined)
      element.children = markInside(element.children, mark, holds);
    element.tagName = 'div';
  });
}

/** A link has a line of its own, so its words need no other one. */
const isOnlyLinks = (nodes: readonly ElementContent[]): boolean =>
  nodes.every((node) => isBlank(node) || isElement(node, /^a$/));

/** What stands in the place of an element whose content is tidy. */
function placeOf(
  element: Element,
  within: ReadonlySet<string>,
): readonly ElementContent[] {
  const { tagName, children } = element;
  const mark = markOf(element);
  if (mark !== undefined || tagName === 'a')
    return isBlank(element) ||
      within.has(mark ?? '') ||
      (mark === 'u' && isOnlyLinks(children))
      ? children
      : trimmed(element);
  if (plainWords.test(tagName)) return children;
  if (isList(element)) tidyList(element);
  if (/^(?:div|p)$/.test(tagName)) {
    if (children.every(isBlank)) element.children = [];
    const words = children.filter((child) => !isBlank(child));
    if (words.length === 1 && isLines(words[0])) return words;
    if (children.some(isBlock)) element.tagName = 'div';
  }
  return [element];
}

/** Adds a node, and joins it to the words before it with the same mark. */
function add(nodes: RootContent[], node: RootContent): void {
  const before = nodes.at(-1);
  if (
    isElement(node) &&
    isElement(before) &&
    markOf(node) !== undefined &&
    markOf(node) === markOf(before)
  )
    before.children.push(...node.children);
  else nodes.push(node);
}

/** The first lines of an item stand in the item, so its checkbox is first. */
function openItem(item: Element): void {
  const at = item.children.findIndex((child) => !isBlank(child));
  const line = item.children[at];
  if (isElement(line, /^(?:div|p)$/))
    item.children = [...line.children, ...item.children.slice(at + 1)];
}

function hasBoxFirst(item: Element): boolean {
  let first = item.children.find((child) => !isBlank(child));
  while (isElement(first) && first.tagName !== 'input')
    first = first.children.find((child) => !isBlank(child));
  return isElement(first);
}

function settle(parent: HtmlParent, within: ReadonlySet<string>): void {
  const nodes: RootContent[] = [];
  for (const child of parent.children) {
    if (!isElement(child) || /^(?:pre|code|template)$/.test(child.tagName)) {
      add(nodes, child);
      continue;
    }
    if (child.tagName === 'li' && hasBoxFirst(child)) openItem(child);
    const mark = child.tagName === 'a' ? 'u' : markOf(child);
    settle(child, mark === undefined ? within : new Set(within).add(mark));
    for (const node of placeOf(child, within)) add(nodes, node);
  }
  const lines =
    parent.type === 'root' ||
    (isBlock(parent) && !/^(?:t[dhr]|h[1-6]|[ou]l)$/.test(parent.tagName));
  Object.assign(parent, { children: lines ? withToDos(nodes) : nodes });
}

export function tidyHtml(page: Root): void {
  limitDepth(page);
  visit(page, 'element', (element) => {
    if (Object.hasOwn(change, element.tagName))
      change[element.tagName]?.(element);
  });
  tidyTables(page);
  moveMarks(page);
  settle(page, new Set());
}
