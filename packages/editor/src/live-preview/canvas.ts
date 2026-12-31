import type { EditorState, Range, Text } from '@codemirror/state';
import { Decoration, WidgetType } from '@codemirror/view';
import type { SyntaxNode, SyntaxNodeRef } from '@lezer/common';
import { showsSource, type RevealRange } from '../reveal.ts';
import { nodeShowsMarks } from './marks.ts';
import type { PreviewNode } from './structure.ts';

/** One half-open document range. */
export type PreviewRange = { readonly from: number; readonly to: number };

/**
 * Decides how one tree node looks.
 *
 * Returns true to walk into the children of the node, false to stop. Every
 * decoration and every structure entry of one construct is produced here,
 * so the two cannot describe different documents.
 */
export type DrawNode = (node: SyntaxNodeRef, parent: string) => boolean;

/** The nodes that one kind of construct draws, by the name of the node. */
export type NodeDrawers = Readonly<Record<string, DrawNode>>;

/**
 * The place where the text begins after a hanging source. The browser puts the
 * text that a person composes into the text beside the caret, which would be
 * the source in the margin. An element between them keeps it out.
 */
class TextStart extends WidgetType {
  toDOM(): HTMLElement {
    return document.createElement('span');
  }

  override eq(): boolean {
    return true;
  }
}

const textStart = Decoration.widget({ widget: new TextStart(), side: -1 });

/** What one build draws on: the state it reads and the marks it collects. */
export class PreviewCanvas {
  readonly state: EditorState;
  readonly doc: Text;
  /** Decides which constructs show their source. */
  readonly selection: RevealRange;
  /** The selection that the person sees now, also during a drag. */
  readonly selected: PreviewRange;
  readonly items: Range<Decoration>[] = [];
  /** The cells of the lines, which the view draws outside every mark. */
  readonly cells: Range<Decoration>[] = [];
  /** The hidden marks that a key steps over in one press. */
  readonly hidden: Range<Decoration>[] = [];
  readonly structure: PreviewNode[] = [];
  /** How many tree nodes the walk entered. */
  visited = 0;
  /** The range that the walk reads now, one visible range at a time. */
  walked: PreviewRange = { from: 0, to: 0 };
  /** The names of the nodes around the node that is drawn now. */
  readonly #open: string[] = [];
  /** Where the next structure entry goes: the note, or a definition in it. */
  readonly #targets: PreviewNode[][] = [this.structure];
  readonly #lineClasses = new Set<string>();

  constructor(
    state: EditorState,
    selection: RevealRange,
    selected: PreviewRange = selection,
  ) {
    this.state = state;
    this.doc = state.doc;
    this.selection = selection;
    this.selected = selected;
  }

  get parent(): string {
    return this.#open.at(-1) ?? '';
  }

  open(name: string): void {
    this.#open.push(name);
  }

  close(): void {
    this.#open.pop();
  }

  /** The nesting depth of the given container kind around the node. */
  depthOf(...names: readonly string[]): number {
    return this.#open.reduce(
      (count, name) => (names.includes(name) ? count + 1 : count),
      0,
    );
  }

  report(entry: PreviewNode): void {
    (this.#targets.at(-1) ?? this.structure).push(entry);
  }

  /** Sends the next structure entries to `target`, until `endNested`. */
  startNested(target: PreviewNode[]): void {
    this.#targets.push(target);
  }

  endNested(): void {
    this.#targets.pop();
  }

  /** Whether the selection shows the source of a construct (`../reveal.ts`). */
  showsSource(from: number, to: number): boolean {
    return showsSource(this.selection, from, to);
  }

  /** Whether the selection shows the marks of an inline node. */
  showsMarks(node: SyntaxNode): boolean {
    return nodeShowsMarks(this.doc, node, this.selection);
  }

  /** Whether the selection shows the source of the lines a range covers. */
  showsLines(from: number, to: number): boolean {
    return this.showsSource(this.doc.lineAt(from).from, this.doc.lineAt(to).to);
  }

  /** Whether a caret, and not a range, stands in a range, edges included. */
  holdsCaret(from: number, to: number): boolean {
    return (
      this.selection.from === this.selection.to && this.showsSource(from, to)
    );
  }

  add(item: Range<Decoration>): void {
    this.items.push(item);
  }

  addCell(cell: Range<Decoration>): void {
    this.cells.push(cell);
  }

  hide(from: number, to: number): void {
    if (to > from) this.add(Decoration.replace({}).range(from, to));
  }

  /**
   * Hides the mark of an inline construct. A range opens no such construct, so
   * a key that extends the range would seem to do nothing inside the mark.
   */
  hideMark(from: number, to: number): void {
    this.hide(from, to);
    if (to > from) this.hidden.push(Decoration.replace({}).range(from, to));
  }

  mark(from: number, to: number, className: string): void {
    if (to > from)
      this.add(Decoration.mark({ class: className }).range(from, to));
  }

  dim(from: number, to: number): void {
    this.mark(from, to, 'cm-np-marker');
  }

  /**
   * Shows the source of a marker beside its place and not in it, so the text
   * after it stays where it is. `className` states the box that the drawn
   * marker has, and `label` the drawn text that gives this box its width.
   */
  hang(
    from: number,
    to: number,
    className: string,
    attributes: Record<string, string> = {},
  ): void {
    if (to <= from) return;
    this.add(
      Decoration.mark({
        class: `cm-np-hang ${className}`,
        attributes,
        // Two marks of one range open in the order of their sides, and this
        // one holds the other.
        inclusiveStart: true,
      }).range(from, to),
    );
    this.mark(from, to, 'cm-np-hang-source');
    this.add(textStart.range(to));
  }

  /** Dims a marker while its source shows, and hides it otherwise. */
  marker(from: number, to: number, showsSource: boolean): void {
    if (showsSource) this.dim(from, to);
    else this.hideMark(from, to);
  }

  lineClass(from: number, to: number, className: string): void {
    let pos = from;
    for (;;) {
      const line = this.doc.lineAt(pos);
      const key = `${String(line.from)}:${className}`;
      if (!this.#lineClasses.has(key)) {
        this.#lineClasses.add(key);
        this.add(Decoration.line({ class: className }).range(line.from));
      }
      if (line.to >= to || line.number >= this.doc.lines) break;
      pos = line.to + 1;
    }
  }
}
