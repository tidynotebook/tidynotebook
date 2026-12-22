/**
 * Handlers of mdast-util-to-hast whose work grows with the note.
 *
 * The default list item reads every item of its list, and the default
 * footnote reference searches every footnote before it. Each costs the square
 * of a long note (record 0185). These give the default handlers an answer
 * that is already known.
 */
import type { List, ListItem, Parents } from 'mdast';
import { defaultHandlers, type Options } from 'remark-rehype';

type Handlers = NonNullable<Options['handlers']>;

/** For each list, an empty list that is loose when that list is loose. */
const looseness = new WeakMap<List, List>();

function loosenessOf(list: List): List {
  let known = looseness.get(list);
  if (known === undefined) {
    const spread =
      list.spread === true ||
      list.children.some((item) => item.spread ?? item.children.length > 1);
    known = { type: 'list', spread, children: [] };
    looseness.set(list, known);
  }
  return known;
}

/** The identifiers of the footnotes in order, with the place of each one. */
class FootnoteOrder extends Array<string> {
  readonly #places = new Map<string, number>();

  override push(id: string): number {
    this.#places.set(id, this.length);
    return super.push(id);
  }

  override indexOf(id: string): number {
    return this.#places.get(id) ?? -1;
  }
}

export const linearHandlers: Handlers = {
  listItem: (state, node: ListItem, parent: Parents | undefined) =>
    defaultHandlers.listItem(
      state,
      node,
      parent?.type === 'list' ? loosenessOf(parent) : parent,
    ),
  footnoteReference: (state, node) => {
    if (!(state.footnoteOrder instanceof FootnoteOrder))
      state.footnoteOrder = new FootnoteOrder();
    return defaultHandlers.footnoteReference(state, node);
  },
};
