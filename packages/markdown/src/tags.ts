/**
 * The tags of a note: `#tag` and `#area/topic` in its text, and the list
 * `tags` in its YAML front matter.
 *
 * The device, the server and the editor all read a tag by the one rule of
 * this module, so a note has the same tags everywhere. The marks are the ones
 * that Obsidian and other Markdown tools read, and a note stays plain text.
 *
 * A tag in the text:
 *
 * - starts after a space, an opening bracket or a quote, the start of the line,
 *   a mark of emphasis or a comma. So `C#sharp`, `page#part`, `\#tag` and the
 *   identifier `{#id}` of a heading hold no tag;
 * - holds letters of any language, digits, emoji, `_` and `-`, and one `/`
 *   between two levels. It holds one letter or emoji at least, so `#12` is no
 *   tag. A `_` or `-` at its end belongs to the text around it. A word with an
 *   escape in it, such as `#read\_later`, is no tag;
 * - is no part of an address: `#sam@a.example`, `#www.a.example` and a word
 *   that `@`, a dot with a letter, or `:/` follows hold no tag;
 * - is no hex colour, see `isHexColour`. A front matter list can still name
 *   such a word, because a colour has no place there;
 * - stands in a paragraph, a heading or a cell. Code, math, HTML, a link with
 *   its label, a wiki link, an address and a definition hold no tag.
 *
 * Two tags are one when their keys are equal: the case and the Unicode form
 * of a letter do not count. A tag holds the tags below it, so `area` finds
 * `area/topic` too.
 */
import type { Nodes, Root } from 'mdast';
import { visit } from 'unist-util-visit';
import type { SourceRange } from './links.ts';
import { MarkdownLimitError } from './limits.ts';
import { parseMarkdown } from './parse.ts';
import { namesTagProperty, tagProperty } from './tag-property.ts';

/** The longest tag. A longer word after `#` is text. */
export const tagMaxLength = 100;

const start = String.raw`\p{L}\p{N}\p{Extended_Pictographic}\p{Regional_Indicator}`;
// The marks inside a word: the joiners, the middle dots of Catalan and
// Japanese, the two Hebrew marks, and the letters of a flag such as Scotland.
const inner = String.raw`${start}\p{M}\p{Emoji_Modifier}\u200c\u200d_\-\xb7\u30fb\u05f3\u05f4\u{e0020}-\u{e007f}`;
const level = `[${start}][${inner}]*`;
const body = `${level}(?:/${level})*`;

const wholeTag = new RegExp(`^${body}$`, 'u');
const letter = /[\p{L}\p{Extended_Pictographic}\p{Regional_Indicator}]/u;

/** A character before `#` that lets a tag start. */
const opensTag =
  /^(?:\s|(?!\{)[\p{Ps}\p{Pi}]|["'*_~|>,\xb7\u05f4\u30fb\u3001\u3002\uff01\uff0c\uff1a\uff1b\uff1f])$/u;

/** The characters that a tag can hold and not end with. */
const endsNoTag = /[-_/\xb7\u05f4\u30fb]$/;

/** One tag of a text, with the key that compares it. */
export type Tag = {
  /** The tag as its author wrote it, without `#`. */
  readonly name: string;
  readonly key: string;
};

/** One tag in a text; the range starts at its `#`. */
export type TagMark = Tag & SourceRange;

/** One tag of a note. The range holds its name and never its `#`. */
export type NoteTag = Tag & {
  readonly range: SourceRange;
  readonly place: 'text' | 'front-matter';
};

/**
 * The form of a tag name that decides whether two tags are one. An emoji has
 * two spellings, with and without a variation selector.
 */
export function tagKey(name: string): string {
  return name
    .replace(/[\ufe0e\ufe0f]/g, '')
    .normalize('NFC')
    .toLowerCase()
    .normalize('NFC');
}

/** Whether a tag is `within` or stands below it, by their keys. */
export function tagWithin(key: string, within: string): boolean {
  return key === within || key.startsWith(`${within}/`);
}

/** A tag and each tag above it, from the top: `a`, `a/b`, `a/b/c`. */
export function tagLevels(name: string): readonly string[] {
  const parts = name.split('/');
  return parts.map((_, index) => parts.slice(0, index + 1).join('/'));
}

/**
 * Whether a word reads as a hex colour: 6 or 8 hex digits that hold a number,
 * or 3, 4, 6 or 8 that repeat, such as `fff`, `ffcc` and `fafafa`. A shorter
 * word with a number, such as `b2b`, and a word such as `cafe` are tags.
 */
function isHexColour(name: string): boolean {
  if (!/^(?:[\da-f]{3,4}|[\da-f]{6}|[\da-f]{8})$/i.test(name)) return false;
  return (
    (name.length > 4 && /\d/.test(name)) ||
    /^(?:(.)\1+|(?:(.)\2){2,4}|(..)\3{2,3})$/i.test(name)
  );
}

function validName(name: string): boolean {
  return (
    name.normalize('NFC').length <= tagMaxLength &&
    wholeTag.test(name) &&
    letter.test(name)
  );
}

function tagOf(name: string): Tag {
  return { name: name.normalize('NFC'), key: tagKey(name) };
}

/**
 * The tag that a person typed in a field, with or without its `#`, or `null`
 * when `#` and this name would not read as that tag in a note.
 */
export function readTag(input: string): Tag | null {
  const name = input.trim().replace(/^#/, '').normalize('NFC');
  return validName(name) && !isHexColour(name) && !endsNoTag.test(name)
    ? tagOf(name)
    : null;
}

/** The start of the attributes `{#id}`, `{: #id }` or `{.name #id}`. */
const attributes = String.raw`\{:?[ \t]*(?:\.[\w-]+[ \t]+)*`;

/**
 * A wiki link, an address after its scheme, the start of an identifier, or the
 * word after a `#`. The backslash finds a word that goes on after an escape.
 */
const candidate = new RegExp(
  String.raw`(\[\[(?:[^[\]\n]|\[(?!\[)|\](?!\]))+\]\])|:\/\/[^\s<>()[\]"|]*|${attributes}#|#(${body})(\\[-_/])?`,
  'gu',
);

/** The text after a word that makes it a part of an address. */
const addressTail = /[-+.\w\\]*@|\\?\.\p{L}|\\?:\\?\//uy;

/** One mark, with the wiki link around it when there is one. */
type Candidate = TagMark & { readonly link: SourceRange | null };

function candidates(text: string): readonly Candidate[] {
  const marks: Candidate[] = [];
  if (!text.includes('#')) return marks;
  let link: SourceRange | null = null;
  candidate.lastIndex = 0;
  for (
    let match = candidate.exec(text);
    match !== null;
    match = candidate.exec(text)
  ) {
    const from = match.index;
    if (match[1] !== undefined) {
      link = { from, to: candidate.lastIndex };
      candidate.lastIndex = from + 2;
      continue;
    }
    let name = match[2];
    if (name === undefined || match[3] !== undefined) continue;
    if (from > 0 && !opensTag.test(text.charAt(from - 1))) continue;
    addressTail.lastIndex = candidate.lastIndex;
    if (addressTail.test(text)) continue;
    while (endsNoTag.test(name)) name = name.slice(0, -1);
    if (!validName(name) || isHexColour(name)) continue;
    marks.push({
      ...tagOf(name),
      from,
      to: from + 1 + name.length,
      link: link !== null && from < link.to ? link : null,
    });
  }
  return marks;
}

/**
 * The tags of one piece of text, in order.
 *
 * It knows no block of Markdown, so the caller leaves out a mark that stands
 * in code, in a link or in another literal part. A tag never crosses a line, so
 * the scan of one line gives the marks that the whole note has there.
 */
export function scanTags(text: string): readonly TagMark[] {
  return candidates(text).flatMap(({ link, ...mark }) =>
    link === null ? [mark] : [],
  );
}

const openTag = new RegExp(`#((?:[${start}][${inner}/]*)?)$`, 'u');
const openAttributes = new RegExp(`${attributes}$`, 'u');

/** The most characters that one character of a composed name can have. */
const longestSpelling = 4;

/**
 * The tag that a person types at the end of `before`, the text of the line up
 * to the caret, or `null`. The query is empty directly after the `#`. A wiki
 * link, an address and an identifier hold no tag.
 */
export function tagBeingTyped(
  before: string,
): { readonly from: number; readonly query: string } | null {
  const cut = Math.max(0, before.length - tagMaxLength * longestSpelling - 1);
  const match = openTag.exec(before.slice(cut));
  if (match === null) return null;
  const from = cut + match.index;
  const query = match[1] ?? '';
  if (query.normalize('NFC').length > tagMaxLength) return null;
  const lead = before.slice(0, from);
  if (lead !== '' && !opensTag.test(lead.slice(-1))) return null;
  if (lead.endsWith('](') || openAttributes.test(lead)) return null;
  return lead.lastIndexOf('[[') > lead.lastIndexOf(']]')
    ? null
    : { from, query };
}

const tagRest = new RegExp(`^[${inner}/]*`, 'u');

/**
 * The rest of a tag at the start of `after`, the text that follows the caret.
 * A mark that cannot end a tag stays out of it.
 */
export function restOfTag(after: string): string {
  let rest = tagRest.exec(after)?.[0] ?? '';
  while (endsNoTag.test(rest)) rest = rest.slice(0, -1);
  return rest;
}

/** The nodes whose words can hold a tag. */
const textBlocks = new Set<string>(['paragraph', 'heading', 'tableCell']);

/** The nodes inside such a block that hold no tag. */
const literalNodes = new Set<string>([
  'inlineCode',
  'inlineMath',
  'html',
  'link',
  'linkReference',
  'image',
  'imageReference',
  'footnoteReference',
]);

function nodeRange(node: Nodes, shift: number): SourceRange | null {
  const from = node.position?.start.offset;
  const to = node.position?.end.offset;
  return from === undefined || to === undefined
    ? null
    : { from: from + shift, to: to + shift };
}

/** An address in the text, up to the space that ends each address. */
const address = /(?:https?:\/\/|www\.)\S*/gi;

/** Whether one of the ranges, which are in source order, meets the given one. */
function inRanges(
  ranges: readonly SourceRange[],
  from: number,
  to = from + 1,
): boolean {
  let low = 0;
  let high = ranges.length;
  while (low < high) {
    const middle = (low + high) >> 1;
    if ((ranges[middle]?.to ?? 0) <= from) low = middle + 1;
    else high = middle;
  }
  return (ranges[low]?.from ?? Infinity) < to;
}

/** Joins ranges that meet, so that they are in source order. */
function joined(ranges: SourceRange[]): readonly SourceRange[] {
  const result: SourceRange[] = [];
  for (const range of ranges.sort((a, b) => a.from - b.from)) {
    const last = result.at(-1);
    if (last !== undefined && range.from < last.to)
      result[result.length - 1] = {
        from: last.from,
        to: Math.max(last.to, range.to),
      };
    else result.push(range);
  }
  return result;
}

/** The tags among the values of the property, each range without a `#`. */
function namedTags(
  source: string,
  values: readonly SourceRange[],
): readonly TagMark[] {
  return values.flatMap(({ from, to }) => {
    const at = source.charAt(from) === '#' ? from + 1 : from;
    const name = source.slice(at, to);
    return validName(name) ? [{ ...tagOf(name), from: at, to }] : [];
  });
}

/**
 * The tags of the property `tags` in `front`, the front matter of a note from
 * its first line up to its closing line. A range holds no `#`.
 */
export function frontMatterTags(front: string): readonly TagMark[] {
  return namesTagProperty(front)
    ? namedTags(front, tagProperty(front, 0).values)
    : [];
}

/**
 * The place of a tag at `position` in the property `tags` of `front`, or
 * `null`. The range is the word that stands there and can be empty.
 */
export function frontMatterTagAt(
  front: string,
  position: number,
): SourceRange | null {
  // A letter at the place shows whether a word there is a value of the list.
  const filled = `${front.slice(0, position)}x${front.slice(position)}`;
  if (!namesTagProperty(filled)) return null;
  const value = tagProperty(filled, 0).values.find(
    ({ from, to }) => from <= position && position < to,
  );
  if (value === undefined) return null;
  const from = front.charAt(value.from) === '#' ? value.from + 1 : value.from;
  return from > position ? null : { from, to: value.to - 1 };
}

type NoteTags = {
  readonly tags: readonly NoteTag[];
  /** The values of the front matter that this module does not read. */
  readonly unread: readonly SourceRange[];
  /** The addresses of a note with marks. A rename must keep each of them. */
  readonly addresses: readonly string[];
};

const noTags: NoteTags = { tags: [], unread: [], addresses: [] };

function readTree(tree: Root, source: string): NoteTags {
  // The parser removes a leading byte order mark before it counts offsets.
  const shift = source.startsWith('\uFEFF') ? 1 : 0;
  const tags: NoteTag[] = [];
  const first = tree.children[0];
  const front = first?.type === 'yaml' ? nodeRange(first, shift) : null;
  const property =
    front === null
      ? null
      : tagProperty(
          source.slice(0, source.lastIndexOf('\n', front.to - 1) + 1),
          front.from,
        );
  for (const { from, to, name, key } of namedTags(
    source,
    property?.values ?? [],
  ))
    tags.push({ name, key, range: { from, to }, place: 'front-matter' });
  const unread = joined([...(property?.unread ?? [])]);
  const marks = candidates(source);
  if (marks.length === 0) return { tags, unread, addresses: [] };
  const blocks: SourceRange[] = [];
  const found: SourceRange[] = [];
  const unplaced = new Set<SourceRange>();
  const addresses: string[] = [];
  visit(tree, (node) => {
    if ('url' in node) addresses.push(node.url);
    const literal = literalNodes.has(node.type);
    if (!literal && !textBlocks.has(node.type)) return;
    const range = nodeRange(node, shift);
    if (!literal) {
      if (range !== null) blocks.push(range);
      return;
    }
    // The parser gives some addresses no position, for example after an open
    // bracket. Then each address of the block is literal.
    const block = blocks.at(-1);
    if (range !== null) found.push(range);
    else if (block !== undefined) unplaced.add(block);
    return 'skip';
  });
  for (const block of unplaced)
    for (const match of source.slice(block.from, block.to).matchAll(address)) {
      const from = block.from + match.index;
      found.push({ from, to: from + match[0].length });
    }
  const literals = joined(found);
  for (const { from, to, name, key, link } of marks) {
    if (!inRanges(blocks, from) || inRanges(literals, from, to)) continue;
    // Two brackets in code open no wiki link, and two in code close none.
    if (
      link !== null &&
      !inRanges(literals, link.from) &&
      !inRanges(literals, link.to - 1)
    )
      continue;
    tags.push({ name, key, range: { from: from + 1, to }, place: 'text' });
  }
  return { tags, unread, addresses };
}

function readTags(source: string): NoteTags {
  return namesTagProperty(source) || candidates(source).length > 0
    ? readTree(parseMarkdown(source), source)
    : noTags;
}

/** The tags of a note, or `null` when it is over the limits of the parser. */
function readInLimits(source: string): NoteTags | null {
  try {
    return readTags(source);
  } catch (error) {
    if (error instanceof MarkdownLimitError) return null;
    throw error;
  }
}

/** The tags of a parsed tree of `source`, in source order. */
export function tagsOf(tree: Root, source: string): readonly NoteTag[] {
  return readTree(tree, source).tags;
}

/**
 * Every tag of a note, in source order, with each place that names it.
 *
 * A note that can hold no tag costs no parse, so a device reads the tags of
 * thousands of notes quickly. Such a note never throws `MarkdownLimitError`.
 */
export function extractTags(source: string): readonly NoteTag[] {
  return readTags(source).tags;
}

/** Each tag one time, by its key, in the spelling that comes first. */
export function distinctTags(tags: readonly Tag[]): readonly Tag[] {
  const found = new Map<string, Tag>();
  for (const { name, key } of tags)
    if (!found.has(key)) found.set(key, { name, key });
  return [...found.values()];
}

export type TagRename = {
  readonly text: string;
  /** The number of places that changed. */
  readonly count: number;
  /** The places that changed, as ranges of the source in their order. */
  readonly edits: readonly {
    readonly offset: number;
    readonly length: number;
    readonly text: string;
  }[];
  /**
   * Why the note stays as it is: a tag below the renamed one gets too long, or
   * the new text would not read as the new tags or an address would change. A
   * note over the limits of the parser, before or after, is `unclear` too. A
   * tag of one character in the front matter is `front-matter`: an edit cannot
   * keep it apart from text that another device adds beside it, and the same
   * is true for a new name of one character and its undo.
   */
  readonly problem: 'too-long' | 'unclear' | 'front-matter' | null;
  /**
   * The front matter values that can name the tag in a form that this module
   * does not read. They stay as they are.
   */
  readonly unread: readonly SourceRange[];
};

const isOneCharacter = (text: string): boolean => /^.$/u.test(text);

/**
 * The note with the tag `from` renamed to `to`, and with each tag below it
 * moved along: `area/topic` becomes `field/topic`. A note changes in all its
 * places or not at all, and no other text changes.
 */
export function renameTag(source: string, from: Tag, to: Tag): TagRename {
  const read = readInLimits(source);
  if (read === null)
    return {
      text: source,
      count: 0,
      edits: [],
      problem: 'unclear',
      unread: [],
    };
  const { tags, unread: values, addresses } = read;
  // An escape or an alias can name each tag.
  const unread = values.filter((range) => {
    const value = source.slice(range.from, range.to);
    return /[\\*]/.test(value) || tagKey(value).includes(from.key);
  });
  const stays = (problem: TagRename['problem']): TagRename => ({
    text: source,
    count: 0,
    edits: [],
    problem,
    unread,
  });
  const depth = from.key.split('/').length;
  const keys: string[] = [];
  let text = '';
  let at = 0;
  const edits: { offset: number; length: number; text: string }[] = [];
  for (const tag of tags) {
    const { range } = tag;
    const name = tagWithin(tag.key, from.key)
      ? [to.name, ...tag.name.split('/').slice(depth)].join('/')
      : tag.name;
    keys.push(tagKey(name));
    if (name === tag.name) continue;
    if (name.normalize('NFC').length > tagMaxLength) return stays('too-long');
    if (
      tag.place === 'front-matter' &&
      (isOneCharacter(source.slice(range.from, range.to)) ||
        isOneCharacter(name))
    )
      return stays('front-matter');
    text += source.slice(at, range.from) + name;
    at = range.to;
    // With the `#`, the range of the shortest tag has two characters, and an
    // edit needs a place inside its range to stay apart from other work.
    const mark = tag.place === 'text' ? '#' : '';
    edits.push({
      offset: range.from - mark.length,
      length: range.to - range.from + mark.length,
      text: mark + name,
    });
  }
  if (edits.length === 0) return stays(null);
  text += source.slice(at);
  const now = readInLimits(text);
  return now?.tags.length === keys.length &&
    now.tags.every((tag, index) => tag.key === keys[index]) &&
    now.addresses.length === addresses.length &&
    now.addresses.every((address, index) => address === addresses[index])
    ? { text, count: edits.length, edits, problem: null, unread }
    : stays('unclear');
}
