/**
 * The HTML of the text of a Word file, a part at a time.
 *
 * The HTML import then makes the Markdown, so one place decides how a list, a
 * table or marked words look in a note.
 */
import { markdownLimits } from '@tidynotebook/markdown';
import {
  boxOf,
  listsOf,
  switched,
  valueOf,
  WordStyles,
  type RunMark,
  type WordList,
} from './word-styles.ts';
import {
  childOf,
  elementsIn,
  findIn,
  textOf,
  type XmlElement,
  XmlSizeError,
} from './xml.ts';

/** A place for a footnote, which HTML cannot say to the Markdown writer. */
export const noteSign = /\ue000(\d+)\ue001/g;

export type WordParts = {
  readonly styles: XmlElement | undefined;
  readonly lists: XmlElement | undefined;
  /** The address of a link, or `undefined` for one that a note cannot open. */
  readonly address: (id: string) => string | undefined;
  /** The HTML of the picture with this identifier. */
  readonly picture: (id: string, words: string) => string;
};

export const escapedHtml = (text: string) =>
  text
    .replace(/[\ue000\ue001]/g, '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('"', '&quot;');

type Run = {
  readonly html: string;
  readonly marks: ReadonlySet<RunMark>;
  readonly link: string | undefined;
};

const markOrder: readonly RunMark[] = ['strong', 'em', 'del', 'mark', 'code'];

/** Runs that stand together and have one look become one element. */
function grouped<T>(
  runs: readonly Run[],
  look: (run: Run) => T,
  write: (runs: readonly Run[], look: T) => string,
): string {
  let html = '';
  let from = 0;
  for (let at = 1; at <= runs.length; at += 1) {
    const [first, next] = [runs[from], runs[at]];
    if (first === undefined) break;
    if (next !== undefined && look(next) === look(first)) continue;
    html += write(runs.slice(from, at), look(first));
    from = at;
  }
  return html;
}

function markedHtml(
  runs: readonly Run[],
  [mark, ...rest]: readonly RunMark[],
): string {
  if (mark === undefined) return runs.map(({ html }) => html).join('');
  return grouped(
    runs,
    (run) => run.marks.has(mark),
    (part, on) =>
      on
        ? `<${mark}>${markedHtml(part, rest)}</${mark}>`
        : markedHtml(part, rest),
  );
}

const plainRunsHtml = (runs: readonly Run[], marks: readonly RunMark[]) =>
  grouped(
    runs,
    (run) => run.link,
    (part, link) =>
      link === undefined
        ? markedHtml(part, marks)
        : `<a href="${escapedHtml(link)}">${markedHtml(part, marks)}</a>`,
  );

/** The signs that the Markdown of an element needs, or fewer. */
function signsIn(html: string): number {
  let signs = 0;
  for (const [found] of html.matchAll(
    /<(?:strong|em|del|mark|a|img)\b|\ue000/g,
  ))
    signs += found === '<strong' || found === '<del' ? 4 : 2;
  return signs;
}

/** The time to write a paragraph grows with the square of these signs. */
const maxEscapes = 20_000;

/** A paragraph with more signs than a note can hold keeps only its words. */
function runsHtml(runs: readonly Run[], marks = markOrder): string {
  const html = plainRunsHtml(runs, marks);
  if ((html.match(/[*_~[\]$`|\\=]/g)?.length ?? 0) > maxEscapes)
    throw new XmlSizeError('A paragraph has too many signs.');
  return signsIn(html) > markdownLimits.maxBlockMarks
    ? plainRunsHtml(runs, ['code'])
    : html;
}

/** Parts of a paragraph whose words do not come into a note. */
const silent = new Set([
  'w:pPr',
  'w:rPr',
  'w:sdtPr',
  'w:del',
  'w:moveFrom',
  'w:delText',
  'w:txbxContent',
  'w:rt',
]);

/**
 * Whether the next paragraph has the rest of the words. A large first letter
 * stands alone, and so does a line whose end was deleted.
 */
const goesOn = (properties: XmlElement | undefined) =>
  childOf(childOf(properties, 'w:rPr'), 'w:del') !== undefined ||
  /^(?:drop|margin)$/.test(
    childOf(properties, 'w:framePr')?.attributes.get('w:dropCap') ?? '',
  );

const raised = '⁰¹²³⁴⁵⁶⁷⁸⁹';
const lowered = '₀₁₂₃₄₅₆₇₈₉';

/** Markdown has no small digits, and letters do. */
function smallDigits(text: string, place: string | undefined): string {
  const digits =
    place === 'superscript' ? raised : place === 'subscript' ? lowered : '';
  return digits === '' || !/^\d+$/.test(text)
    ? text
    : text.replace(/\d/g, (digit) => digits[Number(digit)] ?? digit);
}

const checkbox = (done: boolean) =>
  `<input type="checkbox"${done ? ' checked' : ''}>`;

type OpenList = {
  readonly kind: 'ul' | 'ol';
  readonly level: number;
  next: number;
};

/** The run and the link that a part of a paragraph stands in. */
type Place = {
  readonly run?: XmlElement | undefined;
  readonly link?: string | undefined;
};

/** The HTML of the parts that always look the same. */
const signs: Readonly<Record<string, string>> = {
  'w:tab': '\t',
  'w:noBreakHyphen': '-',
  'w:cr': '<br>',
};

type Field = { code: string; shown: boolean };

/** Word puts a field in a field, but not many, and its code is short. */
const maxFields = 32;
const maxCode = 4096;

export class WordHtml {
  private readonly styles: WordStyles;
  private readonly lists: ReadonlyMap<string, WordList>;
  private readonly parts: WordParts;
  /** The notes that the text names, in their order. */
  readonly notes: { readonly end: boolean; readonly id: string }[] = [];

  private readonly numbers = new Map<string, number>();
  private html: string[] = [];
  private readonly open: OpenList[] = [];
  private group: 'quote' | 'code' | undefined;
  private readonly counts = new Map<string, number[]>();
  private readonly started = new Set<string>();
  /** A field can start in one paragraph and end in a later one. */
  private readonly fields: Field[] = [];
  private runs: Run[] = [];
  private rule = false;

  constructor(parts: WordParts) {
    this.parts = parts;
    this.styles = new WordStyles(parts.styles);
    this.lists = listsOf(parts.lists);
  }

  /**
   * The HTML of the blocks in an element, in parts of about `size` letters. A
   * list, a quotation and a block of code are never in two parts.
   */
  *of(body: XmlElement, size = Infinity): Generator<string> {
    let length = 0;
    for (const block of elementsIn(body)) {
      const before = this.html.length;
      this.block(block);
      for (const part of this.html.slice(before)) length += part.length;
      if (length < size || this.open.length > 0 || this.group !== undefined)
        continue;
      yield this.taken();
      length = 0;
    }
    this.closeGroups();
    yield this.taken();
  }

  private taken(): string {
    const html = this.html.join('');
    this.html = [];
    return html;
  }

  private block(element: XmlElement): void {
    if (element.name === 'w:p') this.paragraph(element);
    else if (element.name === 'w:tbl') this.table(element);
    else if (!silent.has(element.name))
      for (const child of elementsIn(element)) this.block(child);
  }

  private closeLists(above = -1): void {
    for (
      let last = this.open.at(-1);
      last !== undefined && last.level > above;
      last = this.open.at(-1)
    ) {
      this.html.push(`</li></${last.kind}>`);
      this.open.pop();
    }
  }

  private closeGroups(): void {
    this.closeLists();
    if (this.group !== undefined)
      this.html.push(this.group === 'quote' ? '</blockquote>' : '</pre>');
    this.group = undefined;
  }

  private startGroup(group: 'quote' | 'code'): void {
    if (this.group === group) return;
    this.closeGroups();
    this.html.push(group === 'quote' ? '<blockquote>' : '<pre>');
    this.group = group;
  }

  private paragraph(element: XmlElement): void {
    const properties = childOf(element, 'w:pPr');
    const kind = this.styles.kindOf(properties);
    for (const child of elementsIn(element)) this.inline(child);
    if (goesOn(properties)) return;
    const { runs, rule } = this;
    this.runs = [];
    this.rule = false;
    if (kind === 'contents') return;
    const words = runs.some(({ html }) => html.trim() !== '');
    if (kind === 'code') {
      this.startGroup('code');
      const line = runs.map(({ html }) => html.replaceAll('<br>', '\n'));
      this.html.push(`${line.join('')}\n`);
    } else if (words && typeof kind === 'object') {
      this.closeGroups();
      const tag = `h${String(kind.heading)}`;
      const marks = markOrder.filter((mark) => mark !== 'strong');
      this.html.push(`<${tag}>${runsHtml(runs, marks)}</${tag}>`);
    } else if (words && !this.item(properties, runsHtml(runs))) {
      if (kind === 'quote') this.startGroup('quote');
      else this.closeGroups();
      this.html.push(`<p>${runsHtml(runs)}</p>`);
    }
    if (!rule) return;
    this.closeGroups();
    this.html.push('<hr>');
  }

  /** Writes an item of a list. Answers whether the paragraph is one. */
  private item(properties: XmlElement | undefined, html: string): boolean {
    const { list: id = '', level: own, style } = this.styles.listOf(properties);
    const list = this.lists.get(id);
    if (list === undefined) return false;
    const ofStyle = [...list.levels].find(
      ([, level]) => level?.style !== undefined && level.style === style,
    )?.[0];
    const at = own ?? ofStyle ?? 0;
    const level = list.levels.get(at);
    if (level == null) return false;
    if (this.group !== undefined) this.closeGroups();
    const number = this.count(id, list, at, level.start);
    this.closeLists(at);
    let last = this.open.at(-1);
    const goesOn =
      last?.level === at &&
      last.kind === level.kind &&
      (level.kind === 'ul' || last.next === number);
    if (last !== undefined && goesOn) {
      last.next = number + 1;
      this.html.push('</li><li>');
    } else {
      if (last?.level === at) this.closeLists(at - 1);
      last = { kind: level.kind, level: at, next: number + 1 };
      this.open.push(last);
      const start =
        level.kind === 'ol' && number !== 1 ? ` start="${String(number)}"` : '';
      this.html.push(`<${level.kind}${start}><li>`);
    }
    this.html.push(level.box === undefined ? '' : checkbox(level.box), html);
    return true;
  }

  /** The number of the next item, as Word counts it. */
  private count(id: string, list: WordList, at: number, start: number): number {
    const counts = this.counts.get(list.form) ?? [];
    this.counts.set(list.form, counts);
    if (!this.started.has(id)) {
      this.started.add(id);
      for (const [level, first] of list.restarts) counts[level] = first - 1;
    }
    const number = (counts[at] ?? start - 1) + 1;
    counts[at] = number;
    counts.length = at + 1;
    return number;
  }

  private table(element: XmlElement): void {
    this.closeGroups();
    this.html.push('<table>');
    this.rows(element);
    this.html.push('</table>');
  }

  private rows(element: XmlElement): void {
    for (const row of elementsIn(element)) {
      if (row.name !== 'w:tr') {
        if (row.name !== 'w:tblPr') this.rows(row);
        continue;
      }
      this.html.push('<tr>');
      const empty = valueOf(childOf(row, 'w:trPr'), 'w:gridBefore') ?? '0';
      if (empty !== '0')
        this.html.push(`<td colspan="${escapedHtml(empty)}"></td>`);
      this.cells(row);
      this.html.push('</tr>');
    }
  }

  private cells(row: XmlElement): void {
    for (const cell of elementsIn(row)) {
      if (cell.name !== 'w:tc') {
        if (cell.name !== 'w:trPr') this.cells(cell);
        continue;
      }
      const properties = childOf(cell, 'w:tcPr');
      const span = valueOf(properties, 'w:gridSpan') ?? '1';
      this.html.push(
        span === '1' ? '<td>' : `<td colspan="${escapedHtml(span)}">`,
      );
      for (const child of elementsIn(cell)) this.block(child);
      this.runs = [];
      this.closeGroups();
      this.html.push('</td>');
    }
  }

  private add(
    html: string,
    marks: ReadonlySet<RunMark>,
    link: string | undefined,
  ): void {
    if (this.fields.some(({ code }) => /^\s*TOC\b/.test(code))) return;
    const inField = this.fields.findLast(({ shown }) => shown)?.code ?? '';
    const [, address] = /^\s*HYPERLINK\s+"([^"]+)"/.exec(inField) ?? [];
    const target = link ?? (isWebAddress(address) ? address : undefined);
    this.runs.push({ html, marks, link: target });
  }

  /** Reads one part of a paragraph, with the properties of its run. */
  private inline(element: XmlElement, place: Place = {}): void {
    const { name, attributes } = element;
    const html = signs[name];
    const line =
      name === 'w:br' &&
      !/^(?:page|column)$/.test(attributes.get('w:type') ?? '');
    if (html !== undefined || line) this.plain(html ?? '<br>', place);
    else if (name === 'w:instrText') {
      const field = this.fields.at(-1);
      if (field !== undefined && field.code.length < maxCode)
        field.code += textOf(element).slice(0, maxCode);
    } else if (name === 'w:fldChar')
      this.field(attributes.get('w:fldCharType'));
    else if (name === 'w:t' || name === 'm:t') this.text(element, place);
    else if (/^w:(?:foot|end)noteReference$/.test(name)) {
      const id = attributes.get('w:id') ?? '';
      const number = this.numbers.get(`${name} ${id}`) ?? this.notes.length + 1;
      if (number > this.notes.length) {
        this.notes.push({ end: name === 'w:endnoteReference', id });
        this.numbers.set(`${name} ${id}`, number);
      }
      this.plain(`\ue000${String(number)}\ue001`, place);
    } else if (/^w:(?:drawing|pict|object)$/.test(name))
      this.drawing(element, place);
    else if (!silent.has(name)) this.within(element, place);
  }

  /** Reads what stands in a part, such as a run, a link or a control. */
  private within(element: XmlElement, place: Place): void {
    const { name, attributes } = element;
    if (name === 'mc:AlternateContent') {
      const chosen =
        childOf(element, 'mc:Choice') ?? childOf(element, 'mc:Fallback');
      for (const child of elementsIn(chosen)) this.inline(child, place);
      return;
    }
    const box = childOf(childOf(element, 'w:sdtPr'), 'w14:checkbox');
    if (box !== undefined) {
      const on = childOf(box, 'w14:checked')?.attributes.get('w14:val');
      this.plain(checkbox(on === '1' || on === 'true'), place);
      return;
    }
    let inside = place;
    if (name === 'w:r') {
      const run = childOf(element, 'w:rPr');
      if (switched(run, 'w:vanish') === true) return;
      inside = { ...place, run };
    } else if (name === 'w:hyperlink') {
      const link = this.parts.address(attributes.get('r:id') ?? '');
      const anchor = attributes.get('w:anchor') ?? '';
      if (link !== undefined)
        inside = {
          ...place,
          link:
            anchor === '' || link.includes('#') ? link : `${link}#${anchor}`,
        };
    }
    for (const child of elementsIn(element)) this.inline(child, inside);
  }

  private text(element: XmlElement, { run, link }: Place): void {
    const text = smallDigits(textOf(element), valueOf(run, 'w:vertAlign'));
    const done = this.runs.length === 0 ? boxOf(text.charAt(0)) : undefined;
    if (done !== undefined) this.plain(checkbox(done), { link });
    this.add(
      escapedHtml(done === undefined ? text : text.slice(1)),
      this.styles.marksOf(run),
      link,
    );
  }

  private plain(html: string, { link }: Place): void {
    this.add(html, new Set(), link);
  }

  private field(type: string | undefined): void {
    const field = this.fields.at(-1);
    if (type === 'begin') {
      if (this.fields.length === maxFields) this.fields.shift();
      this.fields.push({ code: '', shown: false });
    }
    if (type === 'end') this.fields.pop();
    else if (type === 'separate' && field !== undefined) field.shown = true;
  }

  private drawing(element: XmlElement, place: Place): void {
    const words =
      findIn(element, 'wp:docPr')?.attributes.get('descr')?.trim() ?? '';
    const pictures = picturesIn(element);
    for (const id of pictures) this.plain(this.parts.picture(id, words), place);
    if (pictures.length > 0) return;
    if (findIn(element, 'v:rect')?.attributes.get('o:hr') !== undefined)
      this.rule = true;
    const uri = findIn(element, 'a:graphicData')?.attributes.get('uri') ?? '';
    const [kind] = /chart|diagram/.exec(uri) ?? [];
    if (kind !== undefined)
      this.plain(leftOut(kind === 'chart' ? 'Chart' : 'Diagram'), place);
  }
}

/** The words at the place of something that a note cannot show. */
export const leftOut = (what: string, name = '') =>
  `<em>${escapedHtml(what)} left out${name === '' ? '' : `: ${escapedHtml(name)}`}</em>`;

export const isWebAddress = (address: string | undefined): address is string =>
  /^(?:https?:\/\/|mailto:)/i.test(address ?? '');

/** The identifiers of the pictures in a drawing, without its text boxes. */
function picturesIn(element: XmlElement): readonly string[] {
  return elementsIn(element).flatMap((child) => {
    if (silent.has(child.name)) return [];
    const id =
      child.name === 'a:blip'
        ? (child.attributes.get('r:embed') ?? child.attributes.get('r:link'))
        : child.name === 'v:imagedata'
          ? child.attributes.get('r:id')
          : undefined;
    return id === undefined ? picturesIn(child) : [id];
  });
}
