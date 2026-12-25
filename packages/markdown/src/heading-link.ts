/**
 * The fragment of a link to a heading, as the app copies it.
 *
 * It holds a hash of the words of the heading, so the link stays good when the
 * case, the spaces or the punctuation of the heading change.
 */
import type { Heading, Nodes, Root } from 'mdast';
import { toString } from 'mdast-util-to-string';
import { visit } from 'unist-util-visit';
import { headingSlug } from './heading-slug.ts';
import { readWikiLink } from './wiki-links.ts';

export type LinkedHeading = {
  /** One to six. */
  readonly level: number;
  /** The words of the heading without its Markdown marks. */
  readonly text: string;
};

type Point = NonNullable<Heading['position']>['start'];

const sourceNodes = new Set(['text', 'imageReference']);

/**
 * The words of a parsed heading, as the outline of the editor has them: a
 * character reference, an escape and the brackets of a reference link stay as
 * the note has them.
 */
function headingWords(source: string, heading: Heading): string {
  const slice = (from: Point | undefined, to: Point | undefined): string =>
    source.slice(from?.offset, to?.offset);
  const written = (node: Nodes): string => {
    const { start, end } = node.position ?? {};
    if (sourceNodes.has(node.type)) return slice(start, end);
    if (!('children' in node)) return toString(node);
    const words = node.children.map(written).join('');
    if (node.type !== 'linkReference') return words;
    const before = slice(start, node.children[0]?.position?.start);
    return before + words + slice(node.children.at(-1)?.position?.end, end);
  };
  return written(heading)
    .replace(/\[\[[^[\]\n]+\]\]/g, (label) => {
      const link = readWikiLink(label, 0);
      return link === null ? label : label.slice(link.labelFrom, link.labelTo);
    })
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Each heading of a parsed note that a link can name, with its position after
 * a leading BOM and the slug of the heading in the rendered note.
 */
export function linkedHeadings(source: string, root: Root) {
  const body = source.replace(/^\uFEFF/, '');
  const headings: (LinkedHeading & {
    readonly start: number;
    readonly slug: string;
  })[] = [];
  visit(root, 'heading', (heading) => {
    const text = headingWords(body, heading);
    const start = heading.position?.start.offset;
    if (text !== '' && start !== undefined)
      headings.push({
        level: heading.depth,
        text,
        start,
        slug: headingSlug(toString(heading)),
      });
  });
  return headings;
}

export const headingLinkPrefix = '#heading-';

/** A hash of 32 bits, to know a text again without its words. */
export function shortHash(text: string): string {
  let hash = 2166136261;
  for (let index = 0; index < text.length; index++)
    hash = Math.imul(hash ^ text.charCodeAt(index), 16777619);
  return (hash >>> 0).toString(36);
}

function headingKey(heading: LinkedHeading): string {
  const text = heading.text
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[\p{P}\p{Z}\s]+/gu, ' ')
    .trim();
  return String(heading.level) + '-' + shortHash(text);
}

/** The fragment of each heading of one note, in the order of the note. */
export function headingLinks<Linked extends LinkedHeading>(
  headings: readonly Linked[],
) {
  const occurrences = new Map<string, number>();
  return headings.map((heading) => {
    const key = headingKey(heading);
    const occurrence = (occurrences.get(key) ?? 0) + 1;
    occurrences.set(key, occurrence);
    return {
      heading,
      fragment: headingLinkPrefix + key + '-' + String(occurrence),
    };
  });
}
