/**
 * The values of the property `tags` in the YAML front matter of a note.
 *
 * This is no YAML parser. It reads the forms that people and other Markdown
 * tools write: one word or some words, a list in brackets and a list with one
 * item on each line, each with plain or quoted words and with comments. Any
 * other form, such as an escape in quotes, an alias or a list in a list, is
 * `unread`: it gives no value, so a rename never writes in it and can report
 * its place. When two properties have this name, such as `Tags` and `tags`, the
 * first gives the values and each word of the other is `unread`.
 */
import type { SourceRange } from './links.ts';

export type TagProperty = {
  /** The words that can be a tag, without their quotes, in source order. */
  readonly values: readonly SourceRange[];
  /** The other places, in no order. Some can overlap. */
  readonly unread: readonly SourceRange[];
};

/** The property `tags` at the first level of the front matter. */
const property = /^(?:tags|"tags"|'tags')[ \t]*:(?=[ \t\r\n]|$)/gim;

/** Front matter in braces, or with a space before its first property. */
const otherRoot =
  /^\uFEFF?---[ \t]*\r?\n(?:[ \t]*(?:#[^\n]*|[&!]\S*[ \t]*)?\r?\n)*(?=[ \t]*\{|[ \t]+[^\s#])/;
/** A property with a mark before its name, such as `? tags`. */
const markedName = /^[?&!][^\n]*\btags\b/im;

/** The offset of front matter that can name the property in another form. */
function otherProperty(front: string): number {
  const root = otherRoot.exec(front)?.[0].length;
  return root !== undefined && /\btags\b/i.test(front.slice(root))
    ? root
    : front.search(markedName);
}

/** Whether a text can hold the property. */
export function namesTagProperty(source: string): boolean {
  return (
    /^\uFEFF?---/.test(source) &&
    (source.search(property) !== -1 || otherProperty(source) !== -1)
  );
}

/** Where the lines of the properties of a note stand. */
export type FrontMatterLines = {
  /** The start of the first line `---`, after a byte order mark. */
  readonly from: number;
  /** The start of the line after it. */
  readonly inside: number;
  /** The start of the closing line `---`. */
  readonly close: number;
};

const frontMatter =
  /^(\uFEFF?)(---[ \t]*\r?\n)((?:[^\n]*\n)*?)---[ \t]*(?=\r?\n|$)/;

/**
 * The front matter of a note as the parser of this package accepts it, or
 * `null`. It reads the text alone, so it also answers for a note with no tree.
 */
export function frontMatterLines(source: string): FrontMatterLines | null {
  const [, mark = '', open = '', lines = ''] = frontMatter.exec(source) ?? [];
  const inside = mark.length + open.length;
  return open === ''
    ? null
    : { from: mark.length, inside, close: inside + lines.length };
}

type Token = SourceRange & { readonly kind: 'mark' | 'word' | 'quoted' };

/** A word that gives a value another form than plain text. */
const otherForm = /^[&*!|>%@`"'[\]{}]|^[-?:]$/;
const nothing = /^(?:null|Null|NULL|~)$/;

/** Whether a name with no quotes around it is a tag of the property. */
export function isPlainTagValue(name: string): boolean {
  return !otherForm.test(name) && !nothing.test(name);
}

const space = /(?:\s+|#[^\n]*)*/y;
const listWord = /[^\s,[\]{}]+/y;
const lineWord = /\S+/y;

/** The offset after the closing quote, or `-1` when the quote stays open. */
function quoteEnd(text: string, from: number, to: number): number {
  const quote = text.charAt(from);
  for (let at = from + 1; at < to; at += 1) {
    const next = text.charAt(at);
    if (next === '\\' && quote === '"') at += 1;
    else if (next === quote) {
      if (quote === '"' || text.charAt(at + 1) !== quote) return at + 1;
      at += 1;
    }
  }
  return -1;
}

/** The next token before `to`. A comment is space, as in all YAML. */
function tokenAt(
  text: string,
  at: number,
  to: number,
  inList: boolean,
): Token | null {
  space.lastIndex = at;
  const from = at + (space.exec(text)?.[0].length ?? 0);
  if (from >= to) return null;
  const first = text.charAt(from);
  if (first === '"' || first === "'") {
    const end = quoteEnd(text, from, to);
    if (end !== -1) return { kind: 'quoted', from, to: end };
  }
  if (inList && ',[]{}'.includes(first))
    return { kind: 'mark', from, to: from + 1 };
  const word = inList ? listWord : lineWord;
  word.lastIndex = from;
  const size = word.exec(text)?.[0].length ?? 1;
  return { kind: 'word', from, to: Math.min(from + size, to) };
}

/** The property of the front matter, which starts at `start`. */
export function tagProperty(front: string, start: number): TagProperty {
  const [first, ...others] = Array.from(
    front.slice(start).matchAll(property),
    (found) => readValue(front, start + found.index + found[0].length),
  );
  const other =
    first === undefined ? otherProperty(front) : front.search(markedName);
  return {
    values: first?.values ?? [],
    unread: [
      ...(first?.unread ?? []),
      ...others.flatMap(({ values, unread }) => [...values, ...unread]),
      ...(other === -1 ? [] : [{ from: other, to: front.length }]),
    ],
  };
}

/** The value after the colon of the property. */
function readValue(front: string, after: number): TagProperty {
  const values: SourceRange[] = [];
  const unread: SourceRange[] = [];
  const textOf = ({ from, to }: SourceRange): string => front.slice(from, to);

  /** Whether some tokens of one value have a form that this module reads. */
  const plain = (tokens: readonly Token[]): boolean =>
    tokens.every((token) =>
      token.kind === 'quoted'
        ? tokens.length === 1 &&
          !(front.charAt(token.from) === '"' && textOf(token).includes('\\'))
        : !otherForm.test(textOf(token)),
    );
  /** One item of a list. Two words are one value with a space, so no tag. */
  const addItem = (tokens: readonly Token[]): void => {
    const [first] = tokens;
    const last = tokens.at(-1);
    if (first === undefined || last === undefined) return;
    if (!plain(tokens)) unread.push({ from: first.from, to: last.to });
    else if (first.kind === 'quoted')
      values.push({ from: first.from + 1, to: first.to - 1 });
    else if (first === last && !nothing.test(textOf(first)))
      values.push({ from: first.from, to: first.to });
  };

  /** The end of the lines that belong to the value. */
  const valueEnd = (from: number): number => {
    const next = /\n(?=[^\s#-]|-\S)/.exec(front.slice(from));
    return next === null ? front.length : from + next.index;
  };

  const readBrackets = (open: number): void => {
    let at = open + 1;
    let item: Token[] = [];
    for (;;) {
      const token = tokenAt(front, at, front.length, true);
      if (token === null) {
        // The list has no end, so nothing tells where its items stop.
        values.length = 0;
        unread.splice(0, unread.length, { from: open, to: front.length });
        return;
      }
      const mark = token.kind === 'mark' ? front.charAt(token.from) : '';
      if ((mark !== '' && !',]'.includes(mark)) || opensQuote(token)) {
        unread.push({ from: item[0]?.from ?? token.from, to: front.length });
        return;
      }
      at = token.to;
      if (mark === '') {
        item.push(token);
        continue;
      }
      addItem(item);
      item = [];
      if (mark === ']') return;
    }
  };
  /** Whether the word starts a quoted value that has no end. */
  const opensQuote = (token: Token): boolean =>
    token.kind === 'word' && /["']/.test(front.charAt(token.from));

  const readLines = (first: number): void => {
    let item: Token[] = [];
    let depth = -1;
    let at = front.lastIndexOf('\n', first) + 1;
    while (at < front.length) {
      const next = front.indexOf('\n', at);
      const end = next === -1 ? front.length : next;
      const line = front.slice(at, end);
      const indent = line.length - line.trimStart().length;
      const words = line.slice(indent);
      let from = at + indent;
      at = end + 1;
      if (words === '' || words.startsWith('#')) continue;
      if (/^-(?:\s|$)/.test(words) && (depth === -1 || indent === depth)) {
        addItem(item);
        item = [];
        depth = indent;
        from += 1;
      } else if (indent <= depth) {
        if (words.startsWith('-')) unread.push({ from, to: valueEnd(from) });
        break;
      }
      for (;;) {
        const token = tokenAt(front, from, end, false);
        if (token === null) break;
        item.push(token);
        from = token.to;
      }
    }
    addItem(item);
  };

  /** One value that holds the tags, with a comma or a space between them. */
  const readWords = (first: number): void => {
    const end = valueEnd(first);
    const tokens: Token[] = [];
    for (let at = first; ;) {
      const token = tokenAt(front, at, end, false);
      if (token === null) break;
      tokens.push(token);
      at = token.to;
    }
    const [only] = tokens;
    if (only === undefined) return;
    const pair = tokens.some(
      (token) => token.kind === 'word' && textOf(token).endsWith(':'),
    );
    if (pair || !plain(tokens)) {
      // A `#` in a block of text starts no comment, so the range has it all.
      unread.push({ from: only.from, to: end });
      return;
    }
    if (tokens.length === 1 && nothing.test(textOf(only))) return;
    for (const token of tokens) {
      const inset = token.kind === 'quoted' ? 1 : 0;
      const from = token.from + inset;
      for (const word of front
        .slice(from, token.to - inset)
        .matchAll(/[^\s,]+/g))
        values.push({
          from: from + word.index,
          to: from + word.index + word[0].length,
        });
    }
  };

  const first = tokenAt(front, after, front.length, false)?.from;
  if (first === undefined) return { values, unread };
  const lineStart = front.lastIndexOf('\n', first) + 1;
  const ownLine =
    lineStart > after && front.slice(lineStart, first).trim() === '';
  if (ownLine && /^-(?:\s|$)/.test(front.slice(first, first + 2)))
    readLines(first);
  else if (ownLine && lineStart === first) return { values, unread };
  else if (front.charAt(first) === '[') readBrackets(first);
  else readWords(first);
  return { values, unread };
}
