/**
 * Signs at the ends of marked words, which Markdown reads only sometimes.
 *
 * Two stars between a letter and a colon do not start bold words, so the writer
 * would write the letter as a number, and a search would not find the word.
 */
import type { Nodes, Parents, PhrasingContent } from 'mdast';
import { visit } from 'unist-util-visit';
import type { Highlight } from './highlight.ts';

type Marked = Extract<PhrasingContent, { children: unknown }> | Highlight;

const isMarked = (node: Nodes | undefined): node is Marked =>
  node !== undefined &&
  /^(?:emphasis|strong|delete|highlight)$/.test(node.type);

/** A caller writes a link or a formula in the place of a private sign. */
const isSign = (letter: string) => /[\s\p{P}\p{S}\ue000-\uf8ff]/u.test(letter);

/** Takes the signs from one end of marked words. */
function taken(marked: Marked, atStart: boolean): string {
  const at = atStart ? 0 : marked.children.length - 1;
  const child = marked.children[at];
  let signs = '';
  let isEmpty = false;
  if (child?.type === 'text') {
    const { value } = child;
    let count = 0;
    while (
      count < value.length &&
      isSign(value.charAt(atStart ? count : value.length - 1 - count))
    )
      count += 1;
    const cut = atStart ? count : value.length - count;
    const [start, end] = [value.slice(0, cut), value.slice(cut)];
    signs = atStart ? start : end;
    child.value = atStart ? end : start;
    isEmpty = child.value === '';
  } else if (isMarked(child)) {
    signs = taken(child, atStart);
    isEmpty = child.children.length === 0;
  }
  if (isEmpty) marked.children.splice(at, 1);
  return signs;
}

/** Whether marked words start or end with code, a link or an image. */
function hasPartAt(marked: Marked, atStart: boolean): boolean {
  const child = marked.children.at(atStart ? 0 : -1);
  return isMarked(child)
    ? hasPartAt(child, atStart)
    : child !== undefined && child.type !== 'text';
}

/**
 * Puts signs between a letter and marked words out of the mark. Code or a link
 * that touches a letter loses its mark, because it starts with a sign too.
 */
export function moveSigns(tree: Nodes): void {
  visit(tree, (parent) => {
    if (!('children' in parent) || !parent.children.some(isMarked)) return;
    const nodes: Nodes[] = [];
    let after = '';
    const add = (value: string) => {
      const last = nodes.at(-1);
      if (last?.type === 'text') last.value += value;
      else if (value !== '') nodes.push({ type: 'text', value });
    };
    for (const [index, node] of parent.children.entries()) {
      if (node.type === 'text') {
        add(after + node.value);
        after = '';
        continue;
      }
      if (!isMarked(node)) {
        nodes.push(node);
        continue;
      }
      const last = nodes.at(-1);
      const next = parent.children[index + 1];
      const [starts, ends] = [
        last?.type === 'text' && !isSign(last.value.slice(-1) || ' '),
        next?.type === 'text' && !isSign(next.value.charAt(0) || ' '),
      ];
      if (starts) add(taken(node, true));
      if (ends) after = taken(node, false);
      if ((starts && hasPartAt(node, true)) || (ends && hasPartAt(node, false)))
        nodes.push(...node.children);
      else if (node.children.length > 0) nodes.push(node);
    }
    Object.assign<Parents, Partial<{ children: Nodes[] }>>(parent, {
      children: nodes,
    });
  });
}
