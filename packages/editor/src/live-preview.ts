/**
 * The live preview, built from the Markdown syntax tree.
 *
 * The document is always Markdown source. This module reads the Lezer
 * Markdown tree that `./language.ts` installs and turns it into CodeMirror
 * decorations: markers are hidden, content is styled, and the source stays
 * editable at every position. There is no second Markdown scanner here. The
 * tree already knows escapes, flanking rules, setext headings, thematic
 * breaks, fence state at any offset, table ranges, and autolinks, so this
 * module only decides how each node looks.
 *
 * The reveal rule follows Obsidian Live Preview and is per construct, never
 * per marker:
 *
 * - A block construct shows its source at a caret on the line of its marker,
 *   and while a range starts or ends inside that line. The source hangs beside
 *   the text. A fenced block always shows its fences.
 * - An inline construct shows its source at a caret in it, so a cursor inside
 *   a bold word shows both `**` runs. A range opens none (`./reveal.ts`).
 * - A bullet and a task box are drawn at every caret, and while a range covers
 *   them. Their source shows only while a range starts or ends inside the
 *   marker, and no caret rests in them. See `./list-marker.ts`.
 * - An ordered marker keeps its rendered label at a caret in the item text and
 *   while a range covers it. Its numeric source shows only at a caret in the
 *   marker, or while a range starts or ends inside it.
 *
 * Cost. Only the visible ranges are walked, and only the tree is read: no
 * `doc.toString()` and no regular expression over the document. The walk
 * reports how many tree nodes it entered so a test can bound it.
 *
 * Block level decorations are not here. A decoration that replaces a line
 * break or a whole line must come from a state field, which is what
 * `./widgets.ts` provides.
 */
import { syntaxTree } from '@codemirror/language';
import { EditorState, Prec, type Extension } from '@codemirror/state';
import {
  Decoration,
  EditorView,
  ViewPlugin,
  type DecorationSet,
  type ViewUpdate,
} from '@codemirror/view';
import { yRemoteCaretPosition } from 'y-codemirror.next';
import { footnoteDefinitionNode } from './footnote-syntax.ts';
import { noteMarkdown, parsedWhole } from './language.ts';
import {
  PreviewCanvas,
  type DrawNode,
  type PreviewRange,
} from './live-preview/canvas.ts';
import { isDirected } from './live-preview/cells.ts';
import { codeNodes } from './live-preview/code.ts';
import { emphasisNodes } from './live-preview/emphasis.ts';
import { footnoteNodes } from './live-preview/footnotes.ts';
import { headingNodes, typedLine } from './live-preview/headings.ts';
import { rowDeletion } from './live-preview/row-deletion.ts';
import { hiddenSteps } from './live-preview/hidden-steps.ts';
import { htmlNodes } from './live-preview/html.ts';
import { linkNodes } from './live-preview/links.ts';
import { listNodes } from './live-preview/lists.ts';
import { quoteNodes } from './live-preview/quotes.ts';
import type { PreviewNode } from './live-preview/structure.ts';
import { tableNodes } from './live-preview/tables.ts';
import { hangingSourceInput } from './hanging-source.ts';
import {
  revealHold,
  revealMoved,
  revealSelection,
  type RevealRange,
} from './reveal.ts';

/** The result of one preview build. */
export type PreviewBuild = {
  /** The decorations that give the text its look. */
  readonly decorations: DecorationSet;
  /**
   * The cells of the lines, as marks of a class of `layoutClasses`.
   * The view draws them outside every other mark, so no mark splits one.
   */
  readonly layout: DecorationSet;
  /** The cells of `layout` that state the direction of their own text. */
  readonly directed: DecorationSet;
  /** The hidden marks (`./live-preview/hidden-steps.ts`). */
  readonly hidden: DecorationSet;
  /**
   * The structure the decorations describe, in document order.
   *
   * Every entry is produced at the same place as the decoration for that
   * construct, so a construct that stops being decorated also disappears
   * here. The equivalence test compares this list with the reference
   * renderer output.
   */
  readonly structure: readonly PreviewNode[];
  /** How many tree nodes the walk entered. Used to bound the cost. */
  readonly visited: number;
};

/** How each node looks. A node with no entry draws nothing of its own. */
const nodeDrawers = (draw: PreviewCanvas): ReadonlyMap<string, DrawNode> =>
  new Map(
    Object.entries({
      ...headingNodes(draw),
      ...emphasisNodes(draw),
      ...codeNodes(draw),
      ...quoteNodes(draw),
      ...listNodes(draw),
      ...tableNodes(draw),
      ...linkNodes(draw),
      ...htmlNodes(draw),
      ...footnoteNodes(draw),
    }),
  );

/** Merges overlapping ranges so a line is decorated once. */
function mergeRanges(ranges: readonly PreviewRange[]): PreviewRange[] {
  const sorted = [...ranges].sort((left, right) => left.from - right.from);
  const merged: PreviewRange[] = [];
  for (const range of sorted) {
    const last = merged[merged.length - 1];
    if (last !== undefined && range.from <= last.to) {
      merged[merged.length - 1] = {
        from: last.from,
        to: Math.max(last.to, range.to),
      };
      continue;
    }
    merged.push(range);
  }
  return merged;
}

/**
 * Builds the preview decorations of one state over the given ranges.
 *
 * `ranges` are document ranges, normally the visible ranges of a view. They
 * are expanded to whole lines and merged. `selection` decides which
 * constructs show their source, and `selected` which task boxes take the
 * colour of a selection. `tree` can reach further than the tree of the state.
 */
export function buildPreview(
  state: EditorState,
  ranges: readonly PreviewRange[],
  selection: RevealRange,
  tree = syntaxTree(state),
  selected: PreviewRange = selection,
): PreviewBuild {
  const { doc } = state;
  const draw = new PreviewCanvas(state, selection, selected);
  const drawers = nodeDrawers(draw);
  for (const range of mergeRanges(
    ranges.map((item) => ({
      from: doc.lineAt(item.from).from,
      to: doc.lineAt(Math.min(item.to, doc.length)).to,
    })),
  )) {
    draw.walked = range;
    tree.iterate({
      from: range.from,
      to: range.to,
      // The tree walk calls `leave` only for a node whose `enter` returned
      // true, so the node opens at the one place that returns.
      enter: (node) => {
        draw.visited += 1;
        const descend = drawers.get(node.name)?.(node, draw.parent) ?? true;
        if (descend) draw.open(node.name);
        return descend;
      },
      leave: (node) => {
        draw.close();
        if (node.name === footnoteDefinitionNode) draw.endNested();
      },
    });
  }
  return {
    decorations: Decoration.set(draw.items, true),
    layout: Decoration.set(draw.cells, true),
    directed: Decoration.set(
      draw.cells.filter(({ value }) => isDirected(value)),
      true,
    ),
    // The marks after the text of a link stand side by side and are one step.
    hidden: Decoration.set(
      mergeRanges(draw.hidden).map(({ from, to }) =>
        Decoration.replace({}).range(from, to),
      ),
    ),
    structure: draw.structure,
    visited: draw.visited,
  };
}

/**
 * The structure the preview would decorate for one Markdown document.
 *
 * This is the offline entry point of the preview: it builds a state with
 * the note language, parses the whole document, and returns the structure
 * the decoration builder reported. The equivalence gate compares the result
 * with the reference renderer, so both readers of a note must agree.
 *
 * `parsedWhole` refuses a partial parse rather than handing one back. A
 * document this function reported on is therefore always the whole
 * document: a caller that saw a mismatch here is looking at a real
 * disagreement between the two readers of a note, never at a parser that
 * ran out of time.
 */
export function previewStructureOf(doc: string): readonly PreviewNode[] {
  const state = parsedWhole(
    EditorState.create({ doc, extensions: [noteMarkdown({ headless: true })] }),
  );
  // A selection outside the document reveals nothing, so every construct is
  // reported in its rendered form.
  return buildPreview(state, [{ from: 0, to: state.doc.length }], {
    from: -1,
    to: -1,
  }).structure;
}

/** What one view update tells the preview about the need to rebuild. */
export type PreviewRebuildSignal = {
  readonly docChanged: boolean;
  readonly selectionSet: boolean;
  readonly viewportChanged: boolean;
  /** The parser produced more tree than the previous state held. */
  readonly treeChanged: boolean;
};

/**
 * Whether the decorations must be built again after one view update.
 *
 * The parser works in slices, so a long note reaches the view with a tree
 * that stops before the end of the document. The rest of the tree arrives
 * in a transaction that changes neither the document, the selection, nor
 * the viewport. Without the tree signal the preview would keep the
 * decorations of the partial tree until the next keystroke, which is what
 * makes a wrong construct look like it repairs itself later.
 */
export function previewNeedsRebuild(signal: PreviewRebuildSignal): boolean {
  return (
    signal.docChanged ||
    signal.selectionSet ||
    signal.viewportChanged ||
    signal.treeChanged
  );
}

/**
 * The live preview extension.
 *
 * Decorations are rebuilt when the document, the selection, the viewport, or
 * the syntax tree changes, and only for the visible ranges. Nothing here
 * dispatches a document change, so undo history, IME composition, and the
 * selection survive every rebuild.
 *
 * The two sets of a build take two places in the order of the view, where a
 * mark of a lower place wraps the marks of a higher one:
 *
 * - The cells of `layoutClasses` are outer decorations, which wrap
 *   every other mark. CodeMirror splits a nested mark at the edges of a
 *   partial overlap. An outer cell stays one element across a find match,
 *   remote selection, or spell-check mark.
 * - The look of the text has the lowest precedence of the plain decorations.
 *   A mark that only tints text, such as a find match, then sits inside a
 *   code span or a key, and the span keeps one box with one padding.
 */
export function livePreview(): Extension {
  return ViewPlugin.fromClass(
    class {
      decorations: DecorationSet;
      layout: DecorationSet;
      directed: DecorationSet;
      hidden: DecorationSet;

      constructor(view: EditorView) {
        const build = buildPreview(
          view.state,
          view.visibleRanges,
          revealSelection(view.state),
          syntaxTree(view.state),
          view.state.selection.main,
        );
        this.decorations = build.decorations;
        this.layout = build.layout;
        this.directed = build.directed;
        this.hidden = build.hidden;
      }

      update(update: ViewUpdate): void {
        const rebuild = previewNeedsRebuild({
          docChanged: update.docChanged,
          selectionSet: update.selectionSet || revealMoved(update),
          viewportChanged: update.viewportChanged,
          treeChanged:
            syntaxTree(update.startState) !== syntaxTree(update.state),
        });
        if (!rebuild && update.startState.readOnly === update.state.readOnly)
          return;
        const build = buildPreview(
          update.view.state,
          update.view.visibleRanges,
          revealSelection(update.view.state),
          syntaxTree(update.view.state),
          update.view.state.selection.main,
        );
        this.decorations = build.decorations;
        this.layout = build.layout;
        this.directed = build.directed;
        this.hidden = build.hidden;
      }
    },
    {
      provide: (self) => [
        typedLine,
        revealHold,
        hangingSourceInput,
        rowDeletion,
        Prec.lowest(
          EditorView.decorations.of(
            (view) => view.plugin(self)?.decorations ?? Decoration.none,
          ),
        ),
        yRemoteCaretPosition.of((view, position) => {
          let edge = position;
          view
            .plugin(self)
            ?.decorations.between(
              position,
              position,
              (from, to, decoration) => {
                if (decoration.point && from < position && position < to)
                  edge = position - from < to - position ? from : to;
              },
            );
          return edge;
        }),
        EditorView.outerDecorations.of(
          (view) => view.plugin(self)?.layout ?? Decoration.none,
        ),
        hiddenSteps((view) => view.plugin(self)?.hidden ?? Decoration.none),
        // CodeMirror isolates the text of every mark in this set, so it has
        // only the cells of a row with text from right to left.
        EditorView.bidiIsolatedRanges.of(
          (view) => view.plugin(self)?.directed ?? Decoration.none,
        ),
      ],
    },
  );
}
