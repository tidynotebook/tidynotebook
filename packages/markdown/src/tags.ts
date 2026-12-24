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
 *   tag. A `_` or `-` at its end belongs to the text around it;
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
import { parseMarkdown } from './parse.ts';

/** The longest tag. A longer word after `#` is text. */
export const tagMaxLength = 100;

const start = String.raw`\p{L}\p{N}\p{Extended_Pictographic}\p{Regional_Indicator}`;
const inner = String.raw`${start}\p{M}\p{Emoji_Modifier}\u200c\u200d_\-`;
const level = `[${start}][${inner}]*`;
const body = `${level}(?:/${level})*`;

const wholeTag = new RegExp(`^${body}$`, 'u');
const letter = /[\p{L}\p{Extended_Pictographic}\p{Regional_Indicator}]/u;

/** A character before `#` that lets a tag start. */
const opensTag =
  /^(?:\s|(?!\{)[\p{Ps}\p{Pi}]|["'*_~|>,\u3001\u3002\uff01\uff0c\uff1a\uff1b\uff1f])$/u;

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

/** The form of a tag name that decides whether two tags are one. */
export function tagKey(name: string): string {
  return name.normalize('NFC').toLowerCase().normalize('NFC');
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
 * Whether a word reads as a hex colour: 3, 4, 6 or 8 hex digits that hold a
 * number, or that repeat as a colour of letters does, such as `fff`, `ffccee`
 * and `fafafa`. Other words of these letters, such as `cafe`, are tags.
 */
function isHexColour(name: string): boolean {
  if (!/^(?:[\da-f]{3,4}|[\da-f]{6}|[\da-f]{8})$/i.test(name)) return false;
  return (
    /\d/.test(name) || /^(?:(.)\1+|(?:(.)\2){3,4}|(..)\3{2,3})$/i.test(name)
  );
}

function validName(name: string): boolean {
  return (
    name.length <= tagMaxLength && wholeTag.test(name) && letter.test(name)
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
  return validName(name) && !isHexColour(name) && !/[-_]$/.test(name)
    ? tagOf(name)
    : null;
}

/** A wiki link, which can hold a `#`, or the word after a `#`. */
const wikiLinkOrTag = new RegExp(
  String.raw`\[\[[^[\]\n]+\]\]|#(${body})`,
  'gu',
);

/**
 * The tags of one piece of text, in order.
 *
 * It knows no block of Markdown, so the caller leaves out a mark that stands
 * in code, in a link or in another literal part. A tag never crosses a line, so
 * the scan of one line gives the marks that the whole note has there.
 */
export function scanTags(text: string): readonly TagMark[] {
  const marks: TagMark[] = [];
  if (!text.includes('#')) return marks;
  for (const match of text.matchAll(wikiLinkOrTag)) {
    const word = match[1];
    if (word === undefined) continue;
    const from = match.index;
    if (from > 0 && !opensTag.test(text.charAt(from - 1))) continue;
    let end = word.length;
    while (end > 0 && '-_/'.includes(word.charAt(end - 1))) end -= 1;
    const name = word.slice(0, end);
    if (!validName(name) || isHexColour(name)) continue;
    marks.push({ ...tagOf(name), from, to: from + 1 + end });
  }
  return marks;
}

const openTag = new RegExp(`#((?:[${start}][${inner}/]*)?)$`, 'u');

/**
 * The tag that a person types at the end of `before`, the text of the line up
 * to the caret, or `null`. The query is empty directly after the `#`.
 */
export function tagBeingTyped(
  before: string,
): { readonly from: number; readonly query: string } | null {
  const cut = Math.max(0, before.length - tagMaxLength - 2);
  const match = openTag.exec(before.slice(cut));
  if (match === null) return null;
  const from = cut + match.index;
  if (from > 0 && !opensTag.test(before.charAt(from - 1))) return null;
  return { from, query: match[1] ?? '' };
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

/** The tags of a parsed tree of `source`, in source order. */
export function tagsOf(tree: Root, source: string): readonly NoteTag[] {
  // The parser removes a leading byte order mark before it counts offsets.
  const shift = source.startsWith('\uFEFF') ? 1 : 0;
  const tags: NoteTag[] = [];
  const first = tree.children[0];
  if (first?.type === 'yaml') {
    const range = nodeRange(first, shift);
    if (range !== null) tags.push(...frontMatterTags(source, range));
  }
  const marks = scanTags(source);
  if (marks.length === 0) return tags;
  const blocks: SourceRange[] = [];
  const literals: SourceRange[] = [];
  visit(tree, (node) => {
    const literal = literalNodes.has(node.type);
    if (!literal && !textBlocks.has(node.type)) return;
    const range = nodeRange(node, shift);
    if (range === null) return;
    if (!literal) {
      blocks.push(range);
      return;
    }
    literals.push(range);
    return 'skip';
  });
  // The three lists are in source order, so one pass reads them together.
  let block = 0;
  let literal = 0;
  for (const { from, to, name, key } of marks) {
    while ((blocks[block]?.to ?? Infinity) <= from) block += 1;
    while ((literals[literal]?.to ?? Infinity) <= from) literal += 1;
    const inBlock = (blocks[block]?.from ?? Infinity) <= from;
    const inLiteral = (literals[literal]?.from ?? Infinity) < to;
    if (inBlock && !inLiteral)
      tags.push({ name, key, range: { from: from + 1, to }, place: 'text' });
  }
  return tags;
}

/**
 * Every tag of a note, in source order, with each place that names it.
 *
 * A note that can hold no tag costs no parse, so a device reads the tags of
 * thousands of notes quickly.
 */
export function extractTags(source: string): readonly NoteTag[] {
  const properties = /^\uFEFF?---/.test(source) && tagsProperty.test(source);
  return properties || scanTags(source).length > 0
    ? tagsOf(parseMarkdown(source), source)
    : [];
}

/** Each tag one time, by its key, in the spelling that comes first. */
export function distinctTags(tags: readonly Tag[]): readonly Tag[] {
  const found = new Map<string, Tag>();
  for (const { name, key } of tags)
    if (!found.has(key)) found.set(key, { name, key });
  return [...found.values()];
}

/** The property `tags` at the first level of the front matter. */
const tagsProperty = /^(?:tags|"tags"|'tags')[ \t]*:(?=[ \t\r\n]|$)/im;

/** A comment of YAML, which starts after a space. */
const yamlComment = /(?:^|[ \t])#/;

/**
 * The tags that the front matter names, as a list on one or more lines or as
 * words with a comma or a space between them.
 *
 * It reads the plain and the quoted form of a word. A value that is no tag,
 * such as one with a space, is left out. As in all YAML, a `#` with no quotes
 * starts a comment.
 */
function frontMatterTags(
  source: string,
  range: SourceRange,
): readonly NoteTag[] {
  const text = source.slice(0, source.lastIndexOf('\n', range.to - 1) + 1);
  const open = text.slice(range.from);
  const property = tagsProperty.exec(open);
  if (property === null) return [];
  const tags: NoteTag[] = [];
  const add = (from: number, to: number): void => {
    const at = text.charAt(from) === '#' ? from + 1 : from;
    const name = text.slice(at, to);
    if (validName(name))
      tags.push({
        ...tagOf(name),
        range: { from: at, to },
        place: 'front-matter',
      });
  };
  /** Adds the one value between two offsets, without its quotes. */
  const addValue = (from: number, to: number): void => {
    const value = text.slice(from, to);
    const lead = value.length - value.trimStart().length;
    const word = value.trim();
    const quoted = /^(["'])(.*)\1$/s.exec(word)?.[2];
    const at = from + lead + (quoted === undefined ? 0 : 1);
    add(at, at + (quoted ?? word).length);
  };
  /** The end of the value that starts in `line`, before its comment. */
  const valueEnd = (line: string): number => {
    const quoted = /^[ \t]*(?:"[^"]*"|'[^']*')/.exec(line);
    if (quoted !== null) return quoted[0].length;
    const comment = yamlComment.exec(line);
    return comment === null ? line.length : comment.index;
  };

  const after = range.from + property.index + property[0].length;
  const list = /^\s*\[/.exec(text.slice(after));
  if (list !== null) {
    const part = /[ \t\r\n]*(?:"[^"]*"|'[^']*'|[^,\]\r\n]*)/y;
    let at = after + list[0].length;
    while (at < text.length) {
      const next = text.charAt(at);
      if (next === ']') break;
      if (next === ',' || /\s/.test(next)) {
        at += 1;
        continue;
      }
      if (next === '#') {
        const end = text.indexOf('\n', at);
        at = end === -1 ? text.length : end;
        continue;
      }
      part.lastIndex = at;
      const size = part.exec(text)?.[0].length ?? 0;
      addValue(at, at + valueEnd(text.slice(at, at + size)));
      at += Math.max(1, size);
    }
    return tags;
  }

  const lines = text.slice(after).split('\n');
  const line = lines[0] ?? '';
  const single = line.slice(0, valueEnd(line));
  if (single.trim() !== '') {
    for (const word of single.matchAll(/[^\s,"']+/g))
      add(after + word.index, after + word.index + word[0].length);
    return tags;
  }
  let at = after + line.length + 1;
  for (const item of lines.slice(1)) {
    const mark = /^[ \t]*-(?=\s)/.exec(item);
    if (mark !== null) {
      const from = at + mark[0].length;
      addValue(from, from + valueEnd(item.slice(mark[0].length)));
    } else if (!/^\s*(?:#|$)/.test(item)) break;
    at += item.length + 1;
  }
  return tags;
}

/**
 * The note with the tag `from` renamed to `to`, and with each tag below it
 * moved along: `area/topic` becomes `field/topic`. `count` is the number of
 * places that changed.
 */
export function renameTag(
  source: string,
  from: Tag,
  to: Tag,
): { readonly text: string; readonly count: number } {
  const depth = from.key.split('/').length;
  let text = '';
  let at = 0;
  let count = 0;
  for (const tag of extractTags(source)) {
    if (!tagWithin(tag.key, from.key)) continue;
    const { range } = tag;
    const name = [to.name, ...tag.name.split('/').slice(depth)].join('/');
    if (name === source.slice(range.from, range.to)) continue;
    text += source.slice(at, range.from) + name;
    at = range.to;
    count += 1;
  }
  return { text: text + source.slice(at), count };
}
