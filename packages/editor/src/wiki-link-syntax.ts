import type { MarkdownConfig } from '@lezer/markdown';
import { readWikiLink } from '@tidynotebook/markdown';

export const wikiLinkNode = 'WikiLink';

export const wikiLinkMarkdownExtension: MarkdownConfig = {
  defineNodes: [wikiLinkNode],
  parseInline: [
    {
      name: wikiLinkNode,
      before: 'Link',
      parse(context, code, position) {
        if (
          code !== 91 ||
          context.char(position + 1) !== 91 ||
          context.hasOpenLink
        )
          return -1;
        const link = readWikiLink(context.text, position - context.offset);
        if (!link) return -1;
        const to = link.to + context.offset;
        if (context.char(to) === 40 || context.char(to) === 91) return -1;
        return context.addElement(context.elt(wikiLinkNode, position, to));
      },
    },
  ],
};
