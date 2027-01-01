/**
 * Markdown from the HTML of another app or of a saved page.
 *
 * Only an import needs it, so the package loads it on demand and its libraries
 * stay out of every other download.
 */
import type { Root } from 'hast';
import { raw } from 'hast-util-raw';
import { defaultHandlers, toMdast, type Handle } from 'hast-util-to-mdast';
import { gfmToMarkdown } from 'mdast-util-gfm';
import { defaultHandlers as writers, toMarkdown } from 'mdast-util-to-markdown';
import type { Nodes as MarkdownRoot, Text } from 'mdast';
import { visit } from 'unist-util-visit';
import type { Highlight } from './highlight.ts';
import { inlineMarks, markdownLimits, MarkdownLimitError } from './limits.ts';
import { moveSigns } from './mark-edges.ts';
import { maxHtmlDepth, tidyHtml } from './tidy-html.ts';

type TextFacts =
  Parameters<typeof writers.text> extends [unknown, ...infer Rest]
    ? Rest
    : never;

/** Emphasis for now, because the converter keeps only known words in a line. */
const named: Handle = (state, element) => ({
  ...defaultHandlers.em(state, element),
  data: { hName: element.tagName },
});

function pageOf(html: string): Root {
  const page = raw({ type: 'root', children: [{ type: 'raw', value: html }] });
  return page.type === 'root' ? page : { type: 'root', children: [] };
}

/**
 * The Markdown of an HTML page or of a part of one. It throws a
 * `MarkdownLimitError` for a page that no note can hold.
 */
export function markdownFromHtml(html: string): string {
  try {
    return converted(html);
  } catch (error) {
    // The parser calls itself for each level of the page.
    if (error instanceof RangeError)
      throw new MarkdownLimitError(
        'nesting-depth',
        maxHtmlDepth,
        maxHtmlDepth + 1,
      );
    throw error;
  }
}

function converted(html: string): string {
  const page = pageOf(html);
  tidyHtml(page);
  const tree = toMdast(page, {
    document: true,
    handlers: { mark: named, u: named },
    nodeHandlers: { comment: () => undefined },
  });
  visit(tree, 'emphasis', (node, index, parent) => {
    const name = node.data?.hName;
    if (name === undefined || parent === undefined) return;
    const at = index ?? 0;
    if (name === 'mark')
      parent.children[at] = { type: 'highlight', children: node.children };
    else
      // Markdown has no sign for an underline.
      parent.children.splice(
        at,
        1,
        { type: 'html', value: '<u>' },
        ...node.children,
        { type: 'html', value: '</u>' },
      );
    return at;
  });
  moveSigns(tree);
  const text = written(tree, false);
  // One dollar makes no formula, so one price keeps its look.
  return text.indexOf('$') === text.lastIndexOf('$')
    ? text
    : written(tree, true);
}

/** Stands for an underscore after a letter, which can never start a mark. */
const underscore = '\ufdd0';

/**
 * Such an underscore needs no backslash, but it counts as a mark. A block with
 * too many marks keeps the backslashes, and so does one with a private sign,
 * for which the caller writes other text later.
 */
const withUnderscores = (markdown: string) =>
  markdown
    // The writer can put a number in the place of a sign beside a mark.
    .replaceAll('&#xFDD0;', underscore)
    .split('\n\n')
    .map((block) => {
      if (!block.includes(underscore)) return block;
      const plain = block.replaceAll(underscore, '_');
      return inlineMarks(plain) > markdownLimits.maxBlockMarks ||
        /[\ue000-\uf8ff]|&#xE0/.test(plain)
        ? block.replaceAll(underscore, '\\_')
        : plain;
    })
    .join('\n\n');

function written(tree: MarkdownRoot, dollars: boolean): string {
  const markdown = toMarkdown(tree, {
    bullet: '-',
    // Three hyphens at the start of a note open its properties.
    rule: '*',
    listItemIndent: 'one',
    extensions: [
      gfmToMarkdown({ tablePipeAlign: false }),
      {
        // The parser of a note reads a formula and a highlight too.
        unsafe: [
          ...(dollars
            ? [{ character: '$', inConstruct: 'phrasing' as const }]
            : []),
          { character: '=', after: '=', inConstruct: 'phrasing' },
          { character: '=', before: '=', inConstruct: 'phrasing' },
        ],
        handlers: {
          // The writer leaves some signs of a run without a backslash.
          text: ({ value }: Text, ...facts: TextFacts) =>
            writers
              .text(
                { type: 'text', value: value.replaceAll(underscore, '') },
                ...facts,
              )
              .replace(/(?:\\?=){2,}/g, (run) =>
                '\\='.repeat(run.split('=').length - 1),
              )
              // The writer puts a backslash only before some of them.
              .replace(/(?<=[\p{L}\p{N}])(?:\\?_)+/gu, (run) =>
                underscore.repeat(run.split('_').length - 1),
              ),
          // Two spaces are not visible in the note, and a backslash is.
          break: (...facts: Parameters<typeof writers.break>) =>
            writers.break(...facts).replace('\\', '  '),
          highlight: (node: Highlight, _, state, info) =>
            `==${state.containerPhrasing(node, { ...info, before: '=', after: '=' })}==`,
        },
      },
    ],
  });
  return withUnderscores(markdown);
}
