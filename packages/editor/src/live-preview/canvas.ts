import type { EditorState, Range, Text } from '@codemirror/state';
import { Decoration } from '@codemirror/view';
import type { SyntaxNodeRef } from '@lezer/common';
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

/** What one build draws on: the state it reads and the marks it collects. */
export class PreviewCanvas {
  readonly state: EditorState;
  readonly doc: Text;
  /** Decides which constructs show their source. */
  readonly selection: PreviewRange;
  readonly items: Range<Decoration>[] = [];
  /** The cells of the lines, which the view draws outside every mark. */
  readonly cells: Range<Decoration>[] = [];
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

  constructor(state: EditorState, selection: PreviewRange) {
    this.state = state;
    this.doc = state.doc;
    this.selection = selection;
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

  /** Whether the selection touches a range, edges included. */
  touches(from: number, to: number): boolean {
    return this.selection.from <= to && this.selection.to >= from;
  }

  /** Whether the selection touches the lines a range covers. */
  touchesLines(from: number, to: number): boolean {
    return this.touches(this.doc.lineAt(from).from, this.doc.lineAt(to).to);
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

  mark(from: number, to: number, className: string): void {
    if (to > from)
      this.add(Decoration.mark({ class: className }).range(from, to));
  }

  dim(from: number, to: number): void {
    this.mark(from, to, 'cm-np-marker');
  }

  /** Dims a marker while its source shows, and hides it otherwise. */
  marker(from: number, to: number, showsSource: boolean): void {
    if (showsSource) this.dim(from, to);
    else this.hide(from, to);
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
