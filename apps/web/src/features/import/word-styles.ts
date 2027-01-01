/** What the styles and the lists of a Word file mean for a note. */
import { childOf, elementsIn, type XmlElement } from './xml.ts';

export type RunMark = 'strong' | 'em' | 'del' | 'u' | 'mark' | 'code';

export type ParagraphKind =
  | { readonly heading: 1 | 2 | 3 | 4 | 5 | 6 }
  | 'quote'
  | 'code'
  | 'contents'
  | 'text';

export const valueOf = (
  element: XmlElement | undefined,
  name: string,
): string | undefined => childOf(element, name)?.attributes.get('w:val');

/** A property such as `<w:b/>`, which a value can also turn off. */
export function switched(
  properties: XmlElement | undefined,
  name: string,
): boolean | undefined {
  const found = childOf(properties, name);
  if (found === undefined) return undefined;
  return !/^(?:0|false|off|none)$/.test(found.attributes.get('w:val') ?? '');
}

/** Google Docs writes a highlight as a fill. A gray fill is only a look. */
function filled(properties: XmlElement | undefined): boolean | undefined {
  const fill = childOf(properties, 'w:shd')?.attributes.get('w:fill');
  const [, ...parts] =
    /^([\da-f]{2})([\da-f]{2})([\da-f]{2})$/i.exec(fill ?? '') ?? [];
  if (parts.length === 0) return undefined;
  const colors = parts.map((part) => parseInt(part, 16));
  return Math.max(...colors) - Math.min(...colors) > 32;
}

function marksIn(
  properties: XmlElement | undefined,
): ReadonlyMap<RunMark, boolean> {
  const highlight = valueOf(properties, 'w:highlight');
  const found: readonly (readonly [RunMark, boolean | undefined])[] = [
    ['strong', switched(properties, 'w:b')],
    ['em', switched(properties, 'w:i')],
    [
      'del',
      switched(properties, 'w:strike') ?? switched(properties, 'w:dstrike'),
    ],
    ['u', switched(properties, 'w:u')],
    [
      'mark',
      highlight === undefined
        ? filled(properties)
        : !/^(?:none|white)$/.test(highlight),
    ],
  ];
  return new Map(
    found.flatMap(([mark, on]) => (on === undefined ? [] : [[mark, on]])),
  );
}

/** A whole number that the file gives, inside its bounds. */
function numberOf(text: string | undefined, most: number, other: number) {
  const value = Number(text ?? NaN);
  return Number.isInteger(value) && value >= 0 && value <= most ? value : other;
}

const maxChain = 32;
const lastLevel = 8;
const largestNumber = 1_000_000;

type Style = {
  readonly name: string;
  readonly based: string | undefined;
  readonly paragraph: XmlElement | undefined;
  readonly run: XmlElement | undefined;
};

const codeName =
  /^(?:code|source (?:code|text)|verbatim|html (?:code|preformatted)|preformatted)\b/;

/** The meaning of a name that Word, LibreOffice, Pages or Google Docs gives. */
function kindOfName(name: string): ParagraphKind | undefined {
  if (/^toc [1-9]$/.test(name)) return 'contents';
  if (name === 'title' || name === 'heading') return { heading: 1 };
  if (name === 'subtitle') return 'text';
  const level = /^heading ([1-9])$/.exec(name)?.[1];
  if (level !== undefined) return { heading: levelOf(Number(level)) };
  if (/^(?:intense )?quot(?:e|ations)$|^block (?:text|quotation)$/.test(name))
    return 'quote';
  return codeName.test(name) ? 'code' : undefined;
}

function levelOf(level: number): 1 | 2 | 3 | 4 | 5 | 6 {
  return level === 1 || level === 2 || level === 3 || level === 4 || level === 5
    ? level
    : 6;
}

/** The level from 0 to 8 that a paragraph has in the outline. */
function outlineOf(
  properties: XmlElement | undefined,
): ParagraphKind | undefined {
  const level = Number(valueOf(properties, 'w:outlineLvl') ?? NaN);
  return level >= 0 && level <= 8 ? { heading: levelOf(level + 1) } : undefined;
}

export class WordStyles {
  private readonly styles = new Map<string, Style>();
  private readonly kinds = new Map<string, ParagraphKind>();
  private normal: string | undefined;

  constructor(root: XmlElement | undefined) {
    for (const style of elementsIn(root)) {
      const id = style.attributes.get('w:styleId');
      if (style.name !== 'w:style' || id === undefined) continue;
      this.styles.set(id, {
        name: (valueOf(style, 'w:name') ?? id).toLowerCase(),
        based: valueOf(style, 'w:basedOn'),
        paragraph: childOf(style, 'w:pPr'),
        run: childOf(style, 'w:rPr'),
      });
      if (
        style.attributes.get('w:type') === 'paragraph' &&
        /^(?:1|true|on)$/.test(style.attributes.get('w:default') ?? '')
      )
        this.normal = id;
    }
  }

  /** The style and the ones that it comes from. */
  private *chain(id: string | undefined): Generator<Style> {
    const seen = new Set<string>();
    let next = id;
    while (next !== undefined && !seen.has(next) && seen.size < maxChain) {
      seen.add(next);
      const style = this.styles.get(next);
      if (style === undefined) return;
      yield style;
      next = style.based;
    }
  }

  kindOf(properties: XmlElement | undefined): ParagraphKind {
    const own = outlineOf(properties);
    if (own !== undefined) return own;
    const id = valueOf(properties, 'w:pStyle') ?? this.normal ?? '';
    const known = this.kinds.get(id);
    if (known !== undefined) return known;
    let kind: ParagraphKind = 'text';
    for (const style of this.chain(id)) {
      const found = kindOfName(style.name) ?? outlineOf(style.paragraph);
      if (found === undefined) continue;
      kind = found;
      break;
    }
    this.kinds.set(id, kind);
    return kind;
  }

  /** Whether a paragraph has the style of the words above the contents. */
  isContentsTitle(properties: XmlElement | undefined): boolean {
    const id = valueOf(properties, 'w:pStyle') ?? '';
    return this.styles.get(id)?.name === 'toc heading';
  }

  /** The list of a paragraph, from its own properties or from its style. */
  listOf(properties: XmlElement | undefined): {
    readonly list: string | undefined;
    readonly level: number | undefined;
    readonly style: string | undefined;
  } {
    const style = valueOf(properties, 'w:pStyle') ?? this.normal;
    const places = [
      properties,
      ...Array.from(this.chain(style), ({ paragraph }) => paragraph),
    ].map((place) => childOf(place, 'w:numPr'));
    const first = (name: string) =>
      places.map((place) => valueOf(place, name)).find(Boolean);
    const level = first('w:ilvl');
    return {
      list: first('w:numId'),
      level: level === undefined ? undefined : numberOf(level, lastLevel, 0),
      style,
    };
  }

  marksOf(properties: XmlElement | undefined): ReadonlySet<RunMark> {
    const id = valueOf(properties, 'w:rStyle');
    const marks = new Set<RunMark>();
    const chain = [...this.chain(id)];
    if (chain.some(({ name }) => codeName.test(name))) marks.add('code');
    for (const place of [...chain.reverse().map(({ run }) => run), properties])
      for (const [mark, on] of marksIn(place))
        if (on) marks.add(mark);
        else marks.delete(mark);
    return marks;
  }
}

export type ListLevel = {
  readonly kind: 'ul' | 'ol';
  readonly start: number;
  /** The state of a list of to-dos, whose sign is a box. */
  readonly box: boolean | undefined;
  readonly style: string | undefined;
};

type WordList = {
  /** Lists with one form continue the numbers of each other. */
  readonly form: string;
  readonly levels: ReadonlyMap<number, ListLevel | null>;
  /** The levels that start again when the list starts. */
  readonly restarts: ReadonlyMap<number, number>;
};

function levelsIn(form: XmlElement | undefined): Map<number, ListLevel | null> {
  const levels = new Map<number, ListLevel | null>();
  for (const level of elementsIn(form)) {
    if (level.name !== 'w:lvl') continue;
    const format = valueOf(level, 'w:numFmt') ?? 'decimal';
    const sign = valueOf(level, 'w:lvlText') ?? '';
    levels.set(
      numberOf(level.attributes.get('w:ilvl'), lastLevel, 0),
      format === 'none'
        ? null
        : {
            kind: format === 'bullet' ? 'ul' : 'ol',
            start: numberOf(valueOf(level, 'w:start'), largestNumber, 1),
            box: boxOf(sign),
            style: valueOf(level, 'w:pStyle'),
          },
    );
  }
  return levels;
}

/** Whether a sign is an empty box or a box with a mark. */
export function boxOf(sign: string): boolean | undefined {
  if (sign === '\u2610') return false;
  return sign === '\u2611' || sign === '\u2612' ? true : undefined;
}

/** The lists of the file, by the number that a paragraph names. */
export function listsOf(
  root: XmlElement | undefined,
): ReadonlyMap<string, WordList> {
  type Form = { readonly id: string; readonly levels: WordList['levels'] };
  const forms = new Map<string, Form>();
  const byStyle = new Map<string, Form>();
  const styleOf = new Map<Form, string>();
  for (const element of elementsIn(root)) {
    if (element.name !== 'w:abstractNum') continue;
    const id = element.attributes.get('w:abstractNumId') ?? '';
    const form = { id, levels: levelsIn(element) };
    forms.set(id, form);
    const own = valueOf(element, 'w:styleLink');
    if (own !== undefined) byStyle.set(own, form);
    // Pages keeps the levels in another form and names its style here.
    const other = valueOf(element, 'w:numStyleLink');
    if (other !== undefined) styleOf.set(form, other);
  }
  const lists = new Map<string, WordList>();
  for (const list of elementsIn(root)) {
    if (list.name !== 'w:num') continue;
    const named = forms.get(valueOf(list, 'w:abstractNumId') ?? '');
    const style = named === undefined ? undefined : styleOf.get(named);
    const form = byStyle.get(style ?? '') ?? named;
    const levels = new Map(form?.levels);
    const restarts = new Map<number, number>();
    for (const change of elementsIn(list)) {
      if (change.name !== 'w:lvlOverride') continue;
      const at = numberOf(change.attributes.get('w:ilvl'), lastLevel, 0);
      for (const [level, next] of levelsIn(change)) levels.set(level, next);
      const start = valueOf(change, 'w:startOverride');
      if (start !== undefined)
        restarts.set(at, numberOf(start, largestNumber, 1));
    }
    lists.set(list.attributes.get('w:numId') ?? '', {
      form: form?.id ?? '',
      levels,
      restarts,
    });
  }
  return lists;
}

export type { WordList };
