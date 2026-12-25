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
import { latexOf } from './word-math.ts';
import { signOf, wordsInFont } from './word-symbols.ts';
import {
  childOf,
  elementsIn,
  findIn,
  partsIn,
  textOf,
  type XmlElement,
  XmlSizeError,
} from './xml.ts';

/** What a file has that does not come into its note, in the order shown. */
export const wordExtras = [
  'comments',
  'headers',
  'footers',
  'text boxes',
  'hidden text',
  'parts from other files',
  'some equations',
  'some symbols',
] as const;

export type WordExtra = (typeof wordExtras)[number];

export type WordParts = {
  readonly styles: XmlElement | undefined;
  readonly lists: XmlElement | undefined;
  /** The address of a link, or `undefined` for one that a note cannot open. */
  readonly address: (id: string) => string | undefined;
  /** The HTML of the picture with this identifier. */
  readonly picture: (id: string, words: string) => string;
  /** The LaTeX of the equations so far. All parts of a file add to it. */
  readonly equations: string[];
  /** What the note does not have. All parts of a file add to it. */
  readonly extras: Set<WordExtra>;
};

export const escapedHtml = (text: string) =>
  text
    .replace(/[\ue000-\ue003]/g, '')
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
    /<(?:strong|em|del|mark|a|img)\b|[\ue000\ue002]/g,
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
  'w:rubyPr',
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

const plain = '0123456789+-−=()ni';
const raised = '⁰¹²³⁴⁵⁶⁷⁸⁹⁺⁻⁻⁼⁽⁾ⁿⁱ';
const lowered = '₀₁₂₃₄₅₆₇₈₉₊₋₋₌₍₎ₙᵢ';

/** Markdown has no small letters, and these signs have a small form. */
function small(text: string, place: string | undefined): string {
  const signs =
    place === 'superscript' ? raised : place === 'subscript' ? lowered : '';
  const places =
    signs === '' ? [-1] : Array.from(text, (letter) => plain.indexOf(letter));
  return places.includes(-1) ? text : places.map((at) => signs[at]).join('');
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

/** A field with no end has no result, so its words are the ones of the text. */
type Field = { code: string; shown: boolean; readonly ends: boolean };

/** Word puts a field in a field, but not many, and its code is short. */
const maxFields = 32;
const maxCode = 4096;

/** The starts of the fields that have an end. */
function endedFields(root: XmlElement): ReadonlySet<XmlElement> {
  const ended = new Set<XmlElement>();
  const open: XmlElement[] = [];
  const read = (element: XmlElement): void => {
    for (const child of partsIn(element)) {
      const type =
        child.name === 'w:fldChar'
          ? child.attributes.get('w:fldCharType')
          : undefined;
      if (type === 'begin') open.push(child);
      const start = type === 'end' ? open.pop() : undefined;
      if (start !== undefined) ended.add(start);
      if (!silent.has(child.name)) read(child);
    }
  };
  read(root);
  return ended;
}

const isOn = (value: string | undefined) =>
  !/^(?:0|false|off)$/.test(value ?? '');

/** Whether a header or a box has more than its frame. */
export function hasContent(element: XmlElement | undefined): boolean {
  return elementsIn(element).some((child) =>
    child.name === 'w:t'
      ? textOf(child).trim() !== ''
      : /^w:(?:drawing|pict|object|sym)$|^m:oMath$/.test(child.name) ||
        hasContent(child),
  );
}

/** A part of the HTML. The next part of one list goes on at once. */
export type HtmlPart = { readonly html: string; readonly goesOn: boolean };

export class WordHtml {
  private readonly styles: WordStyles;
  private readonly lists: ReadonlyMap<string, WordList>;
  private readonly parts: WordParts;
  /** The notes that the text names, in their order. */
  readonly notes: { readonly end: boolean; readonly id: string }[] = [];

  private readonly numbers = new Map<string, number>();
  private html: string[] = [];
  private length = 0;
  private size = Infinity;
  private parted: HtmlPart[] = [];
  /** Whether the next part is the rest of a list. */
  private goesOn = false;
  private readonly open: OpenList[] = [];
  /** Whether the open list can go on in a next part. */
  private divides = false;
  private group: 'quote' | 'code' | undefined;
  private readonly counts = new Map<string, number[]>();
  private readonly started = new Set<string>();
  /** A field can start in one paragraph and end in a later one. */
  private readonly fields: Field[] = [];
  private ended: ReadonlySet<XmlElement> = new Set();
  private runs: Run[] = [];
  private rule = false;
  /** The paragraph whose words wait for the next one. */
  private waiting: XmlElement | undefined;
  private inContents = false;
  /** The tables around the text that is read now. */
  private tables = 0;

  constructor(parts: WordParts) {
    this.parts = parts;
    this.styles = new WordStyles(parts.styles);
    this.lists = listsOf(parts.lists);
  }

  /**
   * The HTML of the blocks in an element, in parts of about `size` letters. A
   * quotation and a block of code are never in two parts.
   */
  *of(body: XmlElement, size = Infinity): Generator<HtmlPart> {
    this.size = size;
    this.ended = endedFields(body);
    for (const block of partsIn(body)) {
      this.block(block);
      if (
        this.length >= size &&
        this.open.length === 0 &&
        this.group === undefined
      )
        this.part(false);
      yield* this.parted.splice(0);
    }
    this.flush();
    this.closeGroups();
    this.part(false);
    yield* this.parted.splice(0);
  }

  private write(...html: readonly string[]): void {
    for (const part of html) this.length += part.length;
    this.html.push(...html);
  }

  private part(goesOn: boolean): void {
    this.parted.push({ html: this.html.join(''), goesOn: this.goesOn });
    this.goesOn = goesOn;
    this.html = [];
    this.length = 0;
  }

  private block(element: XmlElement): void {
    const { name } = element;
    if (name === 'w:p') this.paragraph(element);
    else if (name === 'w:tbl') this.table(element);
    else if (name === 'w:altChunk' || name === 'w:subDoc')
      this.parts.extras.add('parts from other files');
    else if (name === 'w:sdt') {
      const gallery = valueOf(
        childOf(childOf(element, 'w:sdtPr'), 'w:docPartObj'),
        'w:docPartGallery',
      );
      const before = this.inContents;
      this.inContents ||= gallery === 'Table of Contents';
      for (const child of partsIn(element)) this.block(child);
      this.inContents = before;
    } else if (/^m:oMath(?:Para)?$/.test(name)) {
      this.flush();
      this.equations(element, {});
      this.lines(undefined);
    } else if (!silent.has(name))
      for (const child of partsIn(element)) this.block(child);
  }

  private closeLists(above = -1): void {
    for (
      let last = this.open.at(-1);
      last !== undefined && last.level > above;
      last = this.open.at(-1)
    ) {
      this.write(`</li></${last.kind}>`);
      this.open.pop();
    }
  }

  private closeGroups(): void {
    this.closeLists();
    if (this.group !== undefined)
      this.write(this.group === 'quote' ? '</blockquote>' : '</pre>');
    this.group = undefined;
  }

  private startGroup(group: 'quote' | 'code'): void {
    if (this.group === group) return;
    this.closeGroups();
    this.write(group === 'quote' ? '<blockquote>' : '<pre>');
    this.group = group;
  }

  private paragraph(element: XmlElement): void {
    const properties = childOf(element, 'w:pPr');
    for (const child of partsIn(element)) this.inline(child);
    this.waiting = goesOn(properties) ? properties : undefined;
    if (this.waiting === undefined) this.lines(properties);
  }

  /** Writes the words that wait for a paragraph that does not come. */
  private flush(): void {
    const { waiting } = this;
    this.waiting = undefined;
    if (waiting !== undefined) this.lines(waiting);
  }

  /** Writes the words so far as a paragraph with these properties. */
  private lines(properties: XmlElement | undefined): void {
    const { runs, rule } = this;
    this.runs = [];
    this.rule = false;
    const kind = this.styles.kindOf(properties);
    if (
      kind === 'contents' ||
      (this.inContents && this.styles.isContentsTitle(properties))
    )
      return;
    const words = runs.some(({ html }) => html.trim() !== '');
    if (kind === 'code') {
      this.startGroup('code');
      const line = runs.map(({ html }) => html.replaceAll('<br>', '\n'));
      this.write(`${line.join('')}\n`);
    } else if (words && typeof kind === 'object') {
      this.closeGroups();
      const tag = `h${String(kind.heading)}`;
      const marks = markOrder.filter((mark) => mark !== 'strong');
      this.write(`<${tag}>${runsHtml(runs, marks)}</${tag}>`);
    } else if (words && !this.item(properties, runsHtml(runs))) {
      if (kind === 'quote') this.startGroup('quote');
      else this.closeGroups();
      this.write(`<p>${runsHtml(runs)}</p>`);
    }
    if (!rule) return;
    this.closeGroups();
    this.write('<hr>');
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
    const last = this.open.at(-1);
    const isNext =
      last?.level === at &&
      last.kind === level.kind &&
      (level.kind === 'ul' || last.next === number);
    const isLong =
      this.divides && this.open.length === 1 && this.length >= this.size;
    if (last !== undefined && isNext && !isLong) {
      last.next = number + 1;
      this.write('</li><li>');
    } else {
      if (last?.level === at) this.closeLists(at - 1);
      this.startList({ kind: level.kind, level: at, next: number + 1 }, isNext);
    }
    this.write(level.box === undefined ? '' : checkbox(level.box), html);
    return true;
  }

  /** Starts a list, or the rest of a long one in a next part. */
  private startList(list: OpenList, isRest: boolean): void {
    if (isRest) this.part(true);
    // Two lists that touch get different signs, which a new part loses.
    else if (this.open.length === 0)
      this.divides =
        this.tables === 0 && !/<\/[ou]l>$/.test(this.html.at(-1) ?? '');
    this.open.push(list);
    const first = list.next - 1;
    const start =
      list.kind === 'ol' && first !== 1 ? ` start="${String(first)}"` : '';
    this.write(`<${list.kind}${start}><li>`);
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
    this.flush();
    this.closeGroups();
    this.write('<table>');
    this.tables += 1;
    this.rows(element);
    this.tables -= 1;
    this.write('</table>');
  }

  private rows(element: XmlElement): void {
    for (const row of partsIn(element)) {
      if (row.name !== 'w:tr') {
        if (row.name !== 'w:tblPr') this.rows(row);
        continue;
      }
      this.write('<tr>');
      const empty = valueOf(childOf(row, 'w:trPr'), 'w:gridBefore') ?? '0';
      if (empty !== '0')
        this.write(`<td colspan="${escapedHtml(empty)}"></td>`);
      this.cells(row);
      this.write('</tr>');
    }
  }

  private cells(row: XmlElement): void {
    for (const cell of partsIn(row)) {
      if (cell.name !== 'w:tc') {
        if (cell.name !== 'w:trPr') this.cells(cell);
        continue;
      }
      const properties = childOf(cell, 'w:tcPr');
      const span = valueOf(properties, 'w:gridSpan') ?? '1';
      this.write(span === '1' ? '<td>' : `<td colspan="${escapedHtml(span)}">`);
      for (const child of partsIn(cell)) this.block(child);
      this.flush();
      this.closeGroups();
      this.write('</td>');
    }
  }

  private add(
    html: string,
    marks: ReadonlySet<RunMark>,
    link: string | undefined,
  ): void {
    const fields = this.fields.filter(({ ends }) => ends);
    if (fields.some(({ code }) => /^\s*TOC\b/.test(code))) return;
    const inField = fields.findLast(({ shown }) => shown)?.code ?? '';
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
    } else if (name === 'w:fldChar') this.field(element, place);
    else if (name === 'w:t') this.words(textOf(element), place);
    else if (name === 'w:sym') {
      const { 'w:font': font = '', 'w:char': code = '' } =
        Object.fromEntries(attributes);
      this.symbol(signOf(font, code), place);
    } else if (name === 'w:commentReference') this.parts.extras.add('comments');
    else if (/^m:oMath(?:Para)?$/.test(name)) this.equations(element, place);
    else if (/^w:(?:foot|end)noteReference$/.test(name)) {
      const id = attributes.get('w:id') ?? '';
      const number = this.numbers.get(`${name} ${id}`) ?? this.notes.length + 1;
      if (number > this.notes.length) {
        this.notes.push({ end: name === 'w:endnoteReference', id });
        this.numbers.set(`${name} ${id}`, number);
      }
      this.plain(`\ue000${String(number)}\ue001`, place);
    } else if (/^w:(?:drawing|pict|object|contentPart)$/.test(name))
      this.drawing(element, place);
    else if (name === 'w:ruby') this.ruby(element, place);
    else if (!silent.has(name)) this.within(element, place);
  }

  /** Reads what stands in a part, such as a run, a link or a control. */
  private within(element: XmlElement, place: Place): void {
    const { name, attributes } = element;
    const box = childOf(childOf(element, 'w:sdtPr'), 'w14:checkbox');
    if (box !== undefined) {
      const on = childOf(box, 'w14:checked')?.attributes.get('w14:val');
      this.plain(checkbox(on === '1' || on === 'true'), place);
      return;
    }
    if (name === 'w:fldSimple') {
      const code = (attributes.get('w:instr') ?? '').slice(0, maxCode);
      this.fields.push({ code, shown: true, ends: true });
      for (const child of partsIn(element)) this.inline(child, place);
      this.fields.pop();
      return;
    }
    let inside = place;
    if (name === 'w:r') {
      const run = childOf(element, 'w:rPr');
      if (switched(run, 'w:vanish') === true) {
        if (hasContent(element)) this.parts.extras.add('hidden text');
        // The start or the end of a field can stand in hidden text.
        for (const child of partsIn(element))
          if (/^w:(?:fldChar|instrText)$/.test(child.name))
            this.inline(child, place);
        return;
      }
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
    for (const child of partsIn(element)) this.inline(child, inside);
  }

  /** The word, then how to read it. The file has them the other way round. */
  private ruby(element: XmlElement, place: Place): void {
    const read = (part: string) => {
      for (const child of partsIn(childOf(element, part)))
        this.inline(child, place);
    };
    read('w:rubyBase');
    this.plain('(', place);
    read('w:rt');
    this.plain(')', place);
  }

  private words(words: string, place: Place): void {
    const fonts = childOf(place.run, 'w:rFonts')?.attributes;
    const font = fonts?.get('w:ascii') ?? fonts?.get('w:hAnsi') ?? '';
    for (const part of wordsInFont(words, font))
      if (part === null) this.symbol(null, place);
      else if (part !== '') this.text(part, place);
  }

  private symbol(sign: string | null, place: Place): void {
    if (sign !== null) this.text(sign, place);
    else {
      this.parts.extras.add('some symbols');
      this.plain(leftOut('Symbol'), place);
    }
  }

  private equations(element: XmlElement, place: Place): void {
    if (element.name === 'm:oMathPara') {
      const all = elementsIn(element).filter(({ name }) => name === 'm:oMath');
      for (const [index, one] of all.entries()) {
        if (index > 0) this.plain('<br>', place);
        this.equations(one, place);
      }
      return;
    }
    const latex = latexOf(element);
    if (latex === null) {
      this.parts.extras.add('some equations');
      this.plain(leftOut('Equation'), place);
    } else if (latex !== '')
      this.plain(
        `\ue002${String(this.parts.equations.push(latex))}\ue003`,
        place,
      );
  }

  private text(words: string, { run, link }: Place): void {
    const text = small(words, valueOf(run, 'w:vertAlign'));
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

  private field(element: XmlElement, place: Place): void {
    const type = element.attributes.get('w:fldCharType');
    const field = this.fields.at(-1);
    if (type === 'begin') {
      if (this.fields.length === maxFields) this.fields.shift();
      this.fields.push({
        code: '',
        shown: false,
        ends: this.ended.has(element),
      });
      this.form(childOf(element, 'w:ffData'), place);
    }
    if (type === 'end') this.fields.pop();
    else if (type === 'separate' && field !== undefined) field.shown = true;
  }

  /** A box or a choice of a form, whose state is not in the text. */
  private form(data: XmlElement | undefined, place: Place): void {
    const box = childOf(data, 'w:checkBox');
    if (box !== undefined) {
      const state = childOf(box, 'w:checked') ?? childOf(box, 'w:default');
      const on = state !== undefined && isOn(state.attributes.get('w:val'));
      this.plain(checkbox(on), place);
    }
    const list = childOf(data, 'w:ddList');
    const chosen =
      valueOf(list, 'w:result') ?? valueOf(list, 'w:default') ?? '0';
    const entry = elementsIn(list)
      .filter(({ name }) => name === 'w:listEntry')
      [Number(chosen)]?.attributes.get('w:val');
    if (entry !== undefined) this.text(entry, place);
  }

  private drawing(element: XmlElement, place: Place): void {
    const words =
      findIn(element, 'wp:docPr')?.attributes.get('descr')?.trim() ?? '';
    const pictures = picturesIn(element);
    for (const id of pictures) this.plain(this.parts.picture(id, words), place);
    const boxes = boxesIn(element);
    if (boxes.some(hasContent)) this.parts.extras.add('text boxes');
    if (pictures.length > 0 || boxes.length > 0) return;
    if (findIn(element, 'v:rect')?.attributes.get('o:hr') !== undefined) {
      this.rule = true;
      return;
    }
    const uri = findIn(element, 'a:graphicData')?.attributes.get('uri') ?? '';
    const [kind] = /chart|diagram/.exec(uri) ?? [];
    const what =
      kind === 'chart' ? 'Chart' : kind === 'diagram' ? 'Diagram' : 'Drawing';
    this.plain(leftOut(what, words), place);
  }
}

/** The words at the place of something that a note cannot show. */
export const leftOut = (what: string, name = '') =>
  `<em>${escapedHtml(what)} left out${name === '' ? '' : `: ${escapedHtml(name)}`}</em>`;

export const isWebAddress = (address: string | undefined): address is string =>
  /^(?:https?:\/\/|mailto:)/i.test(address ?? '');

/** The identifiers of the pictures in a drawing, without its text boxes. */
function picturesIn(element: XmlElement): readonly string[] {
  return partsIn(element).flatMap((child) => {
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

const boxesIn = (element: XmlElement): readonly XmlElement[] =>
  partsIn(element).flatMap((child) =>
    child.name === 'w:txbxContent' ? [child] : boxesIn(child),
  );
