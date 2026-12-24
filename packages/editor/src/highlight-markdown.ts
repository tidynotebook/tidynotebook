/**
 * The highlight `==text==` for the Lezer Markdown parser.
 *
 * The rule is `highlightRun` of `@tidynotebook/markdown`, which the published
 * page reads too.
 */
import { tags } from '@lezer/highlight';
import type { DelimiterType, MarkdownConfig } from '@lezer/markdown';
import { highlightRun } from '@tidynotebook/markdown';

const equals = 61;
const backslash = 92;

const highlightDelimiter: DelimiterType = {
  resolve: 'Highlight',
  mark: 'HighlightMark',
};

export const highlightMarkdownExtension: MarkdownConfig = {
  defineNodes: [
    { name: 'Highlight' },
    { name: 'HighlightMark', style: tags.processingInstruction },
  ],
  parseInline: [
    {
      name: 'Highlight',
      after: 'Emphasis',
      parse(cx, next, pos) {
        if (
          next !== equals ||
          cx.char(pos + 1) !== equals ||
          cx.char(pos + 2) === equals
        )
          return -1;
        if (cx.char(pos - 1) === equals) {
          let slashes = 0;
          while (cx.char(pos - 2 - slashes) === backslash) slashes += 1;
          if (slashes % 2 === 0) return -1;
        }
        const run = highlightRun(
          cx.slice(pos - 1, pos),
          cx.slice(pos + 2, pos + 3),
        );
        return cx.addDelimiter(
          highlightDelimiter,
          pos,
          pos + 2,
          run.open,
          run.close,
        );
      },
    },
  ],
};
