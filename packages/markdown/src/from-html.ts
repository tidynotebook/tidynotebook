/**
 * Markdown from the HTML of another app or of a saved page.
 *
 * Only an import needs it, so the package loads it on demand and its libraries
 * stay out of every other download.
 */
import type { Element, ElementContent, Root as HastRoot } from 'hast';
import { raw } from 'hast-util-raw';
import { defaultHandlers, toMdast, type Handle } from 'hast-util-to-mdast';
import { gfmToMarkdown } from 'mdast-util-gfm';
import { toMarkdown } from 'mdast-util-to-markdown';
import { visit } from 'unist-util-visit';
import type { Highlight } from './highlight.ts';

/** The text of a block of code in which each line is an element. */
function linesOf(element: Element): string {
  const textOf = (node: ElementContent): string =>
    node.type === 'text'
      ? node.value
      : node.type === 'element' && node.tagName !== 'br'
        ? node.children.map(textOf).join('')
        : '';
  return element.children.map(textOf).join('\n');
}

const plain: Handle = (state, element) => state.all(element);

/** Emphasis for now, because the converter keeps only known words in a line. */
const mark: Handle = (state, element) => ({
  ...defaultHandlers.em(state, element),
  data: { hName: 'mark' },
});

const isElement = (node: ElementContent | undefined, name: string) =>
  node?.type === 'element' && node.tagName === name;

/** Changes what the converter would write as a gap or as joined words. */
function tidy(page: ReturnType<typeof raw>): void {
  visit(page, 'element', (element) => {
    const [first] = element.children;
    switch (element.tagName) {
      case 'div':
      case 'p':
        // Evernote marks a block of code in the style of a division.
        if (
          /--en-codeblock:\s*true/.test(String(element.properties['style']))
        ) {
          element.children = [{ type: 'text', value: linesOf(element) }];
          element.tagName = 'pre';
          break;
        }
        // An empty line of an editor.
        if (element.children.length === 1 && isElement(first, 'br'))
          element.children = [];
        break;
      case 'li':
        // A checkbox counts only at the start of the item.
        if (
          first?.type === 'element' &&
          first.tagName === 'div' &&
          isElement(first.children[0], 'input')
        )
          element.children.unshift(...first.children.splice(0, 1));
        break;
      case 'td':
      case 'th':
        // A cell is one line, so the lines in it need a space between them.
        visit(element, 'element', (inner) => {
          if (!/^(?:br|div|p|li|h[1-6])$/.test(inner.tagName)) return;
          inner.tagName = 'span';
          inner.children.push({ type: 'text', value: ' ' });
        });
        break;
      case 'table': {
        // Markdown has no table without a head.
        let head = false;
        const cells: Element[] = [];
        let rows = 0;
        visit(element, 'element', (inner) => {
          if (inner.tagName === 'tr') rows += 1;
          if (inner.tagName === 'th') head = true;
          if (inner.tagName === 'td' && rows === 1) cells.push(inner);
        });
        if (!head) for (const cell of cells) cell.tagName = 'th';
        break;
      }
    }
  });
}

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
          highlight: (node: Highlight, _, state, info) =>
            `==${state.containerPhrasing(node, { ...info, before: '=', after: '=' })}==`,
        },
      },
    ],
  });
}
