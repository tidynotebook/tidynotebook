/**
 * The widths that the text of a table needs.
 *
 * A column takes its width from every row of its table, and the rows outside
 * the screen have no element. So the widths come from a canvas, on the text
 * and the marks that the live preview draws for each cell. A bold word and a
 * code span are wider than the same letters in the font of the cell.
 */
import { RangeSet, type EditorState, type Text } from '@codemirror/state';
import type { Decoration, DecorationSet, EditorView } from '@codemirror/view';
import type { Tree } from '@lezer/common';
import { buildPreview } from './live-preview.ts';
import type { PreviewRange } from './live-preview/canvas.ts';
import { revealSpan, type RevealRange } from './reveal.ts';
import type { TableBox, TableCellBox, TableRowBox } from './table-grid.ts';

/** One mark on the text of a cell, between two offsets of that text. */
type DrawnMark = {
  readonly className: string;
  readonly from: number;
  to: number;
};

/** The text that a cell shows, and the marks on it. */
export type DrawnCell = {
  readonly text: string;
  readonly marks: readonly DrawnMark[];
};

function drawnCell(
  doc: Text,
  decorations: DecorationSet,
  cell: TableCellBox,
): DrawnCell {
  let text = '';
  const marks = new Map<Decoration, DrawnMark>();
  RangeSet.spans([decorations], cell.textFrom, cell.textTo, {
    span: (from, to, active) => {
      const start = text.length;
      text += doc.sliceString(from, to);
      for (const decoration of active) {
        const known = marks.get(decoration);
        const className: unknown = decoration.spec.class;
        if (known !== undefined) known.to = text.length;
        else if (typeof className === 'string')
          marks.set(decoration, { className, from: start, to: text.length });
      }
    },
    point: () => {},
  });
  return { text, marks: [...marks.values()] };
}

const noSelection: PreviewRange = { from: -1, to: -1 };

/**
 * The cells of some rows of one table, as the live preview draws them.
 *
 * `selection` shows the source of the constructs that it touches.
 */
export function drawnRows(
  state: EditorState,
  tree: Tree,
  rows: readonly TableRowBox[],
  selection: RevealRange = noSelection,
): readonly (readonly DrawnCell[])[] {
  const [first] = rows;
  const last = rows.at(-1);
  if (first === undefined || last === undefined) return [];
  const { decorations } = buildPreview(
    state,
    [{ from: first.lineFrom, to: last.to }],
    selection,
    tree,
  );
  return rows.map((row) =>
    row.cells.map((cell) => drawnCell(state.doc, decorations, cell)),
  );
}

/** What a text with a chain of marks takes beside the letters. */
type TextStyle = {
  readonly font: string;
  readonly letterSpacing: string;
  readonly start: number;
  readonly end: number;
};

/** The box of a cell around its text. */
type CellBounds = {
  readonly padding: number;
  readonly minimum: number;
  readonly maximum: number;
};

const words = new Intl.Segmenter(undefined, { granularity: 'word' });

/** Signs that a line can end beside, such as 東 and an emoji. */
const wideSign =
  /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\u3000-\u303f\uff00-\uffef\p{Emoji_Presentation}]|\p{Extended_Pictographic}\ufe0f/u;

/** Whether a line can end between two parts of a text with no space. */
function endsBetween(before: string, next: string, isWord: boolean): boolean {
  if (wideSign.test(before) || wideSign.test(next))
    return (
      !/[\p{Ps}\p{Pi}"']$/u.test(before) && !/^[\p{Pe}\p{Pf}\p{Po}]/u.test(next)
    );
  return (
    isWord &&
    (/[\p{L}\p{N}\u2012-\u2014]$/u.test(before) ||
      (before.endsWith('-') && !/^\d/.test(next)))
  );
}

/**
 * The parts of a text that a line keeps whole, as offsets.
 *
 * The signs beside a word stay with it, such as in `(Due date):` and in
 * `garden/tools`. A line can end after a hyphen, but not before a digit, as in
 * a date, after a dash, and between two words with nothing between them, as in
 * Japanese.
 */
export function wholeWords(text: string): readonly PreviewRange[] {
  const parts: { from: number; to: number }[] = [];
  let open: { from: number; to: number } | null = null;
  let hasWord = false;
  let before = '';
  for (const { index, segment, isWordLike = false } of words.segment(text)) {
    if (segment.trim() === '' || segment === '\u200b') {
      open = null;
      continue;
    }
    if (open === null || endsBetween(before, segment, isWordLike && hasWord)) {
      open = { from: index, to: index };
      parts.push(open);
      hasWord = false;
    }
    open.to = index + segment.length;
    hasWord ||= isWordLike;
    before = segment;
  }
  return parts;
}

/**
 * The width that the longest part of a text needs.
 *
 * A part that is wider than `room`, such as an address, would make the column
 * too wide for a phone. Only its words stay whole.
 */
export function leastWidth(
  text: string,
  room: number,
  width: (from: number, to: number) => number,
): number {
  const widths = wholeWords(text).flatMap(({ from, to }) => {
    const whole = width(from, to);
    if (whole <= room) return whole;
    return Array.from(
      words.segment(text.slice(from, to)),
      ({ index, segment }) =>
        width(from + index, from + index + segment.length),
    );
  });
  return Math.max(0, ...widths);
}

const pixels = (...values: readonly string[]): number =>
  values.reduce((sum, value) => sum + (parseFloat(value) || 0), 0);

/**
 * Reads the styles of the theme for one measurement.
 *
 * A hidden element of the editor carries the classes, so a class has the same
 * style here as in the note, also when no cell on the screen has it.
 */
class StyleProbe {
  readonly #host: HTMLElement;
  readonly #styles = new Map<string, TextStyle>();

  constructor(view: EditorView) {
    const content = getComputedStyle(view.contentDOM);
    this.#host = view.dom.ownerDocument.createElement('div');
    this.#host.setAttribute('aria-hidden', 'true');
    this.#host.className = 'cm-np-table-line';
    Object.assign(this.#host.style, {
      position: 'absolute',
      visibility: 'hidden',
      fontFamily: content.fontFamily,
      fontWeight: content.fontWeight,
      letterSpacing: content.letterSpacing,
    });
    // The size of the class is a part of the size of the text around it.
    const text = view.dom.ownerDocument.createElement('div');
    Object.assign(text.style, {
      position: 'absolute',
      fontSize: content.fontSize,
    });
    text.append(this.#host);
    view.dom.append(text);
  }

  remove(): void {
    this.#host.parentElement?.remove();
  }

  #computed<T>(
    classes: readonly string[],
    read: (style: CSSStyleDeclaration) => T,
  ): T {
    let inner = this.#host;
    for (const className of classes) {
      const child = inner.ownerDocument.createElement('span');
      child.className = className;
      inner.append(child);
      inner = child;
    }
    const result = read(getComputedStyle(inner));
    this.#host.replaceChildren();
    return result;
  }

  bounds(): CellBounds {
    return this.#computed(['cm-np-table-cell'], (style) => ({
      padding: pixels(
        style.paddingLeft,
        style.paddingRight,
        style.borderLeftWidth,
        style.borderRightWidth,
      ),
      minimum: parseFloat(style.minWidth),
      maximum: parseFloat(style.maxWidth),
    }));
  }

  /** Names the fonts of a table, which a theme or a zoom can change. */
  fonts(): string {
    return [
      this.style(false, []),
      this.style(true, []),
      this.style(false, ['cm-np-code']),
    ]
      .map((style) => style.font)
      .join();
  }

  style(header: boolean, classes: readonly string[]): TextStyle {
    const chain = [
      header ? 'cm-np-table-head' : 'cm-np-table-cell',
      ...classes,
    ];
    const key = chain.join('>');
    let style = this.#styles.get(key);
    if (style === undefined) {
      style = this.#computed(chain, (computed) => ({
        font: `${computed.fontStyle} ${computed.fontWeight} ${computed.fontSize} ${computed.fontFamily}`,
        letterSpacing:
          computed.letterSpacing === 'normal' ? '0px' : computed.letterSpacing,
        start: pixels(computed.paddingLeft, computed.borderLeftWidth),
        end: pixels(computed.paddingRight, computed.borderRightWidth),
      }));
      this.#styles.set(key, style);
    }
    return style;
  }
}

/** The widest text of a cell on one line, and its widest word. */
type CellWidth = { readonly natural: number; readonly minimum: number };

/** The widths of the rows of one table for one text of the note. */
type MeasuredTable = {
  readonly tree: Tree;
  readonly doc: Text;
  readonly fonts: string;
  readonly rows: readonly (readonly CellWidth[])[];
};

/** The widths of the tables of one view. */
export class TableMeasure {
  readonly #view: EditorView;
  readonly #context: CanvasRenderingContext2D | null;
  readonly #letters = new Map<string, number>();
  #tables = new Map<number, MeasuredTable>();

  constructor(view: EditorView) {
    this.#view = view;
    this.#context = view.dom.ownerDocument
      .createElement('canvas')
      .getContext('2d');
  }

  /** Forgets each width, because a font of the same name loaded. */
  clear(): void {
    this.#letters.clear();
    this.#tables.clear();
  }

  /**
   * The natural and the least width of each column of some tables, or null
   * when this browser cannot measure text.
   */
  columns(
    tables: readonly TableBox[],
    tree: Tree,
    selection: RevealRange,
  ): ReadonlyMap<
    TableBox,
    { readonly natural: number[]; readonly minimum: number[] }
  > | null {
    if (this.#context === null) return null;
    const probe = new StyleProbe(this.#view);
    try {
      const { padding, minimum, maximum } = probe.bounds();
      const fonts = probe.fonts();
      const kept = new Map<number, MeasuredTable>();
      const result = new Map<
        TableBox,
        { natural: number[]; minimum: number[] }
      >();
      for (const table of tables) {
        const { doc } = this.#view.state;
        let measured = this.#tables.get(table.from);
        if (
          measured?.doc !== doc ||
          measured.tree !== tree ||
          measured.fonts !== fonts
        )
          measured = {
            doc,
            tree,
            fonts,
            rows: this.#rows(probe, tree, table.rows, noSelection, maximum / 2),
          };
        kept.set(table.from, measured);
        // Only a row that the selection touches can show a source.
        const span = revealSpan(selection);
        const touched = table.rows.filter(
          (row) => span.from <= row.to && span.to >= row.lineFrom,
        );
        const widths = this.#rows(probe, tree, touched, selection, maximum / 2);
        const open = new Map(touched.map((row, index) => [row, widths[index]]));
        const columns =
          table.rows.find((row) => row.kind === 'delimiter')?.cells.length ?? 0;
        const natural = Array.from({ length: columns }, () => minimum);
        const least = Array.from({ length: columns }, () => minimum);
        measured.rows.forEach((row, index) => {
          const source = table.rows[index];
          if (source === undefined || source.kind === 'delimiter') return;
          (open.get(source) ?? row)
            .slice(0, columns)
            .forEach((cell, column) => {
              const fit = (width: number): number =>
                Math.min(Math.ceil(width) + padding, maximum);
              natural[column] = Math.max(
                natural[column] ?? 0,
                fit(cell.natural),
              );
              least[column] = Math.max(least[column] ?? 0, fit(cell.minimum));
            });
        });
        result.set(table, { natural, minimum: least });
      }
      this.#tables = kept;
      return result;
    } finally {
      probe.remove();
    }
  }

  #rows(
    probe: StyleProbe,
    tree: Tree,
    rows: readonly TableRowBox[],
    selection: RevealRange,
    wordRoom: number,
  ): readonly (readonly CellWidth[])[] {
    return drawnRows(this.#view.state, tree, rows, selection).map(
      (cells, index) =>
        cells.map((cell) => {
          const header = rows[index]?.kind === 'header';
          const width = (from: number, to: number): number =>
            this.#width(probe, cell, header, from, to);
          const minimum = leastWidth(cell.text, wordRoom, width);
          return { natural: width(0, cell.text.length), minimum };
        }),
    );
  }

  /** The width of the text of a cell between two offsets. */
  #width(
    probe: StyleProbe,
    { text, marks }: DrawnCell,
    header: boolean,
    from: number,
    to: number,
  ): number {
    const edges = new Set([from, to]);
    for (const mark of marks)
      for (const edge of [mark.from, mark.to])
        if (edge > from && edge < to) edges.add(edge);
    const stops = [...edges].sort((left, right) => left - right);
    let width = 0;
    stops.slice(1).forEach((end, index) => {
      const start = stops[index] ?? from;
      const around = marks.filter(
        (mark) => mark.from <= start && mark.to >= end,
      );
      const classes = around.map((mark) => mark.className);
      const style = probe.style(header, classes);
      width += this.#letterWidth(style, text.slice(start, end));
      around.forEach((mark, depth) => {
        if (mark.from !== start && mark.to !== end) return;
        const edge = probe.style(header, classes.slice(0, depth + 1));
        if (mark.from === start) width += edge.start;
        if (mark.to === end) width += edge.end;
      });
    });
    return width;
  }

  #letterWidth(style: TextStyle, text: string): number {
    if (this.#context === null || text === '') return 0;
    const key = `${style.font}:${style.letterSpacing}:${text}`;
    let width = this.#letters.get(key);
    if (width === undefined) {
      this.#context.font = style.font;
      this.#context.letterSpacing = style.letterSpacing;
      ({ width } = this.#context.measureText(text));
      if (this.#letters.size >= 50_000) this.#letters.clear();
      this.#letters.set(key, width);
    }
    return width;
  }
}
