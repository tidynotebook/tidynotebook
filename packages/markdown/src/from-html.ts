/**
 * Markdown from the HTML of another app or of a saved page.
 *
 * Only an import needs it, so the package loads it on demand and its libraries
 * stay out of every other download.
 */
import type {
  Element,
  ElementContent,
  RootContent,
  Root as HastRoot,
} from 'hast';
import { raw } from 'hast-util-raw';
import { defaultHandlers, toMdast, type Handle } from 'hast-util-to-mdast';
import { gfmToMarkdown } from 'mdast-util-gfm';
import { defaultHandlers as writers, toMarkdown } from 'mdast-util-to-markdown';
import { visit } from 'unist-util-visit';
import type { Highlight } from './highlight.ts';

const isElement = (
  node: ElementContent | undefined,
  name: RegExp,
): node is Element => node?.type === 'element' && name.test(node.tagName);

const styleOf = (element: Element) => String(element.properties['style'] ?? '');

const textIn = (node: ElementContent): string =>
  node.type === 'text'
    ? node.value
    : node.type === 'element'
      ? node.children.map(textIn).join('')
      : '';

const inLine = /^(?:a|b|strong|i|em|u|s|strike|del|mark|span|font)$/;

/** No words and no picture: only spaces and empty lines. */
const isBlank = (node: ElementContent): boolean =>
  node.type === 'element'
    ? node.tagName === 'br' ||
      (inLine.test(node.tagName) && node.children.every(isBlank))
    : node.type !== 'text' || node.value.trim() === '';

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
    {
      type: 'element',
      tagName: 'code',
      properties:
        language === undefined || language === 'plaintext'
          ? {}
          : { className: [`language-${language}`] },
      children: [{ type: 'text', value }],
    },
  ];
}

const isList = (node: ElementContent): boolean => isElement(node, /^[ou]l$/);

/** The lists of a child that is a list, or an item with only lists in it. */
function listsAlone(child: ElementContent): readonly ElementContent[] {
  if (isList(child)) return [child];
  return isElement(child, /^li$/) &&
    child.children.every((inner) => isList(inner) || isBlank(inner))
    ? child.children.filter(isList)
    : [];
}

/** Puts a list that has no item of its own into the item before it. */
function nestLists(list: Element): void {
  const items: ElementContent[] = [];
  for (const child of list.children) {
    const before = items.findLast((item) => isElement(item, /^li$/));
    const lists = listsAlone(child);
    if (lists.length > 0 && isElement(before, /^li$/))
      before.children.push(...lists);
    else items.push(child);
  }
  list.children = items;
}

const looks: readonly (readonly [RegExp, string])[] = [
  [/(?:^|;)\s*font-weight:\s*(?:bold|[6-9]00)/, 'strong'],
  [/(?:^|;)\s*font-style:\s*italic/, 'em'],
  [/(?:^|;)\s*text-decoration[^:;]*:[^;]*line-through/, 'del'],
  [/-en-highlight:|-evernote-highlight:\s*true/, 'mark'],
];

/** Gives words that only look bold, italic or marked their element. */
function nameLook(span: Element): void {
  for (const [style, tagName] of looks)
    if (style.test(styleOf(span)))
      span.children = [
        { type: 'element', tagName, properties: {}, children: span.children },
      ];
}

/** A cell is one line, so the lines in it need a space between them. */
function joinCell(cell: Element): void {
  visit(cell, 'element', (inner) => {
    if (!/^(?:br|div|p|li|h[1-6])$/.test(inner.tagName)) return;
    inner.tagName = 'span';
    inner.children.push({ type: 'text', value: ' ' });
  });
}

/** Makes the first row the head, because Markdown has no table without one. */
function headTable(table: Element): void {
  let head = false;
  let rows = 0;
  const cells: Element[] = [];
  visit(table, 'element', (inner) => {
    if (inner.tagName === 'tr') rows += 1;
    if (inner.tagName === 'th') head = true;
    if (inner.tagName === 'td' && rows === 1) cells.push(inner);
  });
  if (!head) for (const cell of cells) cell.tagName = 'th';
}

/** Moves the spaces at the ends of marked words out, as Markdown needs it. */
function trimMarked(element: Element, siblings: RootContent[]): void {
  const at = siblings.indexOf(element);
  if (isBlank(element)) {
    siblings.splice(at, 1, ...element.children);
    return;
  }
  const last = element.children.at(-1);
  if (last?.type === 'text' && /\s$/.test(last.value)) {
    last.value = last.value.trimEnd();
    siblings.splice(at + 1, 0, { type: 'text', value: ' ' });
  }
  const [first] = element.children;
  if (first?.type === 'text' && /^\s/.test(first.value)) {
    first.value = first.value.trimStart();
    siblings.splice(at, 0, { type: 'text', value: ' ' });
  }
}

const change: Readonly<Record<string, (element: Element) => void>> = {
  ul: nestLists,
  ol: nestLists,
  span: nameLook,
  td: joinCell,
  th: joinCell,
  table: headTable,
  div: (element) => {
    if (/-en-codeblock:\s*true/.test(styleOf(element))) codeOf(element);
  },
  li: (element) => {
    // A checkbox counts only at the start of the item.
    const [first] = element.children;
    if (isElement(first, /^div$/) && isElement(first.children[0], /^input$/))
      element.children.unshift(...first.children.splice(0, 1));
  },
  a: (element) => {
    const picture = element.children.some((child) => isElement(child, /^img$/));
    const address = String(element.properties['href'] ?? '');
    if (!picture && textIn(element).trim() === '' && address !== '')
      element.children = [{ type: 'text', value: address }];
  },
  img: (element) => {
    // The icons of a page. An import takes the pictures out before.
    if (String(element.properties['src'] ?? '').startsWith('data:'))
      element.tagName = 'template';
  },
};

/** Changes what the converter would lose or write as a gap. */
function tidy(page: ReturnType<typeof raw>): void {
  visit(page, 'element', (element) => {
    change[element.tagName]?.(element);
  });
  // The words inside go first, so a space goes out through each mark.
  const marked: (() => void)[] = [];
  visit(page, 'element', (element, _, parent) => {
    if (
      parent !== undefined &&
      /^(?:a|b|strong|i|em|s|strike|del|mark)$/.test(element.tagName)
    )
      marked.push(() => trimMarked(element, parent.children));
    if (/^(?:div|p)$/.test(element.tagName) && element.children.every(isBlank))
      element.children = [];
  });
  for (const trim of marked.reverse()) trim();
}

const plain: Handle = (state, element) => state.all(element);

/** Emphasis for now, because the converter keeps only known words in a line. */
const mark: Handle = (state, element) => ({
  ...defaultHandlers.em(state, element),
  data: { hName: 'mark' },
});

/** The Markdown of an HTML page or of a part of one. */
export function markdownFromHtml(html: string): string {
  const source: HastRoot = {
    type: 'root',
    children: [{ type: 'raw', value: html }],
  };
  const page = raw(source);
  tidy(page);
  const tree = toMdast(page, {
    document: true,
    handlers: { u: plain, mark },
  });
  visit(tree, 'emphasis', (node, index, parent) => {
    if (node.data?.hName !== 'mark' || parent === undefined) return;
    parent.children[index ?? 0] = {
      type: 'highlight',
      children: node.children,
    };
  });
  return toMarkdown(tree, {
    bullet: '-',
    rule: '-',
    listItemIndent: 'one',
    extensions: [
      gfmToMarkdown({ tablePipeAlign: false }),
      {
        handlers: {
          // Two spaces are not visible in the note, and a backslash is.
          break: (...facts: Parameters<typeof writers.break>) =>
            writers.break(...facts).replace('\\', '  '),
          highlight: (node: Highlight, _, state, info) =>
            `==${state.containerPhrasing(node, { ...info, before: '=', after: '=' })}==`,
        },
      },
    ],
  });
}
