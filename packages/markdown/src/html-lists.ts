/** Makes lists and to-dos of the lists and the checkboxes of an HTML page. */
import type { Element, ElementContent, RootContent } from 'hast';
import {
  elementOf,
  hasClass,
  isBlank,
  isBlock,
  isElement,
  isItem,
  isList,
  trimmed,
} from './html-tree.ts';

/** The class of a list that this file makes from lines with a checkbox. */
const linesClass = 'to-do-lines';

const isBox = (node: Element): boolean =>
  node.tagName === 'input' && node.properties['type'] === 'checkbox';

const holdsBox = (node: RootContent): boolean =>
  isElement(node) && (isBox(node) || node.children.some(holdsBox));

export const isLines = (node: RootContent | undefined): node is Element =>
  isList(node) && hasClass(node, linesClass);

/** The words after one checkbox, or the ones before the first. */
type Piece = { readonly box: Element | null; readonly words: ElementContent[] };

const isWords = (node: RootContent): node is ElementContent =>
  node.type !== 'doctype' && node.type !== 'raw';

function piecesOf(line: readonly RootContent[]): readonly Piece[] {
  let last: Piece = { box: null, words: [] };
  const pieces = [last];
  const next = (box: Element | null, words: ElementContent[]) => {
    last = { box, words };
    pieces.push(last);
  };
  for (const node of line.filter(isWords)) {
    if (!isElement(node)) last.words.push(node);
    else if (isBox(node)) next(node, []);
    else if (node.tagName === 'br' && last.box !== null) next(null, []);
    else if (holdsBox(node)) {
      // The look of the words goes on after each checkbox in them.
      const [before, ...others] = piecesOf(node.children);
      const alike = (words: readonly ElementContent[]): ElementContent[] =>
        words.every(isBlank)
          ? [...words]
          : [...trimmed({ ...node, children: [...words] })];
      last.words.push(...alike(before?.words ?? []));
      for (const { box, words } of others) next(box, alike(words));
    } else last.words.push(node);
  }
  return pieces;
}

function itemOf(box: Element, words: readonly ElementContent[]): Element {
  const [first, ...rest] = words;
  return elementOf(
    'li',
    first?.type === 'text'
      ? [box, { ...first, value: first.value.trimStart() }, ...rest]
      : [box, ...words],
  );
}

const sameList = (a: Element, b: Element): boolean => {
  const name = String(a.properties['className'] ?? '');
  return (
    name !== '' &&
    a.tagName === b.tagName &&
    name === String(b.properties['className'] ?? '')
  );
};

/** Joins lists that follow each other and are one list for the person. */
function joinLists(nodes: readonly RootContent[]): RootContent[] {
  const joined: RootContent[] = [];
  let open: Element | null = null;
  let gap: RootContent[] = [];
  for (const node of nodes) {
    if (open !== null && isBlank(node) && !isElement(node)) {
      gap.push(node);
      continue;
    }
    if (open !== null && isList(node) && sameList(open, node)) {
      for (const item of node.children) open.children.push(item);
      gap = [];
      continue;
    }
    joined.push(...gap, node);
    gap = [];
    open = isList(node) ? node : null;
  }
  return [...joined, ...gap];
}

type Line = {
  readonly nodes: readonly RootContent[];
  /** The item of a checkbox whose words come in the next block. */
  readonly open: Element | null;
};

/** One line, with a list for each checkbox in it. */
function lineOf(line: readonly RootContent[]): Line {
  if (!line.some(holdsBox)) return { nodes: line, open: null };
  const nodes: RootContent[] = [];
  let open: Element | null = null;
  for (const { box, words } of piecesOf(line)) {
    const empty = words.every(isBlank);
    if (box !== null) {
      const item = itemOf(box, words);
      open = empty ? item : null;
      nodes.push(elementOf('ul', [item], { className: [linesClass] }));
    } else if (!empty) {
      open = null;
      nodes.push(elementOf('div', words));
    }
  }
  return { nodes, open };
}

/** The blocks with a list in the place of each line that has a checkbox. */
export function withToDos(nodes: readonly RootContent[]): RootContent[] {
  const found: RootContent[] = [];
  let line: RootContent[] = [];
  const endLine = (): Element | null => {
    const { nodes: ended, open } = lineOf(line);
    for (const node of ended) found.push(node);
    line = [];
    return open;
  };
  for (const node of nodes)
    if (isBlock(node)) {
      const open = endLine();
      if (open === null || isList(node)) found.push(node);
      else open.children.push(node);
    } else line.push(node);
  endLine();
  return joinLists(found);
}

/** Two checkboxes in one item are two items. */
function itemsOf(item: Element): readonly Element[] {
  const at = item.children.findIndex((node) => !isBlank(node));
  const lines = item.children[at];
  if (!isLines(lines)) return [item];
  const items = lines.children.filter(isItem);
  items.at(-1)?.children.push(...item.children.slice(at + 1));
  return items;
}

/** The lists of a child that is a list, or an item with only lists in it. */
function listsAlone(child: ElementContent): readonly ElementContent[] {
  if (!isElement(child)) return [];
  if (/^[ou]l$/.test(child.tagName)) return [child];
  return child.tagName === 'li' &&
    child.children.every((inner) => isList(inner) || isBlank(inner))
    ? child.children.filter(isList)
    : [];
}

/** Puts a list that has no item of its own into the item before it. */
export function tidyList(list: Element): void {
  const items: ElementContent[] = [];
  let before: Element | undefined;
  for (const part of list.children)
    for (const child of isItem(part) ? itemsOf(part) : [part]) {
      const lists = listsAlone(child);
      if (lists.length > 0 && before !== undefined)
        before.children.push(...lists);
      else {
        items.push(child);
        if (isItem(child)) before = child;
      }
    }
  list.children = items;
}
