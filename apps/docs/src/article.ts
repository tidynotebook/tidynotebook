/**
 * The design of the documentation site over the HTML of a page.
 *
 * `renderMarkdown` writes the HTML of plain Markdown, and a guide page stays
 * plain Markdown that also reads well on GitHub. This module gives the shapes
 * of that HTML the classes of `docs.css`:
 *
 * - An ordered list whose items each start with a line in bold is a list of
 *   numbered steps. A bullet list of the same shape is a box of choices.
 * - A bullet list whose items each are a link, a hyphen and a sentence is a
 *   list of rows that lead to other pages.
 * - A table whose first column holds only code, or that has more than three
 *   columns, is a list of entries. Any other table has rows, which stack on a
 *   narrow column.
 * - `<details>` is a question that opens and closes.
 * - A tip alert is the line that says that something is ready.
 *
 * Code and headings get break opportunities, and each line of a code block is
 * an element, so a long line wraps with an indent and no block scrolls
 * sideways. The text of a code block does not change, because the copy control
 * reads it.
 *
 * The input is the well formed output of the one sanitized renderer, so the
 * reader below handles that output and not HTML in general.
 */
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { CheckIcon, ChevronRightIcon } from '@tidynotebook/ui';

type Element = {
  readonly tag: string;
  attributes: string;
  children: Node[];
};
type Node = string | Element;

const voidTags = new Set(['br', 'hr', 'img', 'input', 'wbr', 'col']);
const token = /<(\/?)([a-zA-Z][a-zA-Z0-9-]*)((?:"[^"]*"|'[^']*'|[^>"'])*)>/g;

/** Reads well formed HTML into a tree. Text keeps its entities. */
function read(html: string): Element {
  const root: Element = { tag: '', attributes: '', children: [] };
  const open: Element[] = [root];
  let at = 0;
  for (const match of html.matchAll(token)) {
    const parent = open.at(-1) ?? root;
    if (match.index > at) parent.children.push(html.slice(at, match.index));
    at = match.index + match[0].length;
    const tag = match[2] ?? '';
    if (match[1] === '/') {
      if (open.length < 2 || parent.tag !== tag)
        throw new Error(`The HTML of a page closes <${tag}> out of order.`);
      open.pop();
      continue;
    }
    const attributes = (match[3] ?? '').replace(/\s*\/$/, '');
    const element: Element = { tag, attributes, children: [] };
    parent.children.push(element);
    if (!voidTags.has(tag)) open.push(element);
  }
  if (open.length !== 1)
    throw new Error(`The HTML of a page does not close <${open.at(-1)?.tag}>.`);
  if (at < html.length) root.children.push(html.slice(at));
  return root;
}

function write(node: Node): string {
  if (typeof node === 'string') return node;
  const inner = node.children.map(write).join('');
  if (node.tag === '') return inner;
  const start = `<${node.tag}${node.attributes}>`;
  return voidTags.has(node.tag) ? start : `${start}${inner}</${node.tag}>`;
}

function element(
  tag: string,
  className: string,
  children: Node[],
  attributes = '',
): Element {
  return { tag, attributes: ` class="${className}"${attributes}`, children };
}

/** The child elements, without the white space between them. */
function elements(node: Element): Element[] {
  return node.children.filter((child) => typeof child !== 'string');
}

/** The children with the white space at the two ends of the list removed. */
function content(node: Element): Node[] {
  return node.children.filter(
    (child) => typeof child !== 'string' || child.trim() !== '',
  );
}

function textOf(node: Node): string {
  return typeof node === 'string' ? node : node.children.map(textOf).join('');
}

function hasClass(node: Element, name: string): boolean {
  return new RegExp(`\\bclass="[^"]*\\b${name}\\b`).test(node.attributes);
}

/**
 * Break opportunities inside a long name, a path or an address.
 *
 * A break follows a separator, so a wrapped name reads as one name. An entity
 * and the start of an address stay whole, and so does a path that starts with
 * its separator.
 */
export function withBreaks(text: string): string {
  return text.replace(
    /(&[a-z0-9#]+;)|((?<=[\w.)>\]-])[/_](?=[^\s/_=,@:|])|[=,@|](?=[^\s=,@|])|:(?=[^\s:])(?!\/\/))/gi,
    (_match: string, entity?: string, separator?: string) =>
      entity ?? `${separator ?? ''}<wbr>`,
  );
}

/** The longest inline code that goes to the next line in one piece. */
const wholeCode = 24;

/** Break opportunities in each text of an element. */
function breakable(node: Element): void {
  node.children = node.children.map((child) => {
    if (typeof child === 'string') return withBreaks(child);
    breakable(child);
    return child;
  });
}

/** The label of a code block, by the language that its fence names. */
const codeLabels: Readonly<Record<string, string>> = {
  bash: 'Terminal',
  sh: 'Terminal',
  dotenv: '.env',
  text: 'Text',
};

/** Splits the content of a code block at its line ends, through its spans. */
function codeLines(nodes: readonly Node[]): Node[][] {
  const lines: Node[][] = [[]];
  const add = (node: Node): void => {
    lines.at(-1)?.push(node);
  };
  for (const node of nodes) {
    if (typeof node === 'string') {
      node.split('\n').forEach((part, at) => {
        if (at > 0) {
          add('\n');
          lines.push([]);
        }
        if (part !== '') add(part);
      });
      continue;
    }
    codeLines(node.children).forEach((line, at) => {
      if (at > 0) lines.push([]);
      const end = line.at(-1) === '\n' ? line.pop() : undefined;
      if (line.length > 0) add({ ...node, children: line });
      if (end !== undefined) add(end);
    });
  }
  return lines;
}

function codeBlock(figure: Element): Element {
  const parts = elements(figure);
  const pre = parts.find((part) => part.tag === 'pre');
  const code = pre === undefined ? undefined : elements(pre)[0];
  if (code === undefined) return figure;
  const language = /language-([\w-]+)/.exec(code.attributes)?.[1] ?? '';
  const written = parts.find((part) => part.tag === 'figcaption');
  const label =
    codeLabels[language] ?? (written === undefined ? '' : textOf(written));
  code.children = codeLines(code.children)
    .filter((line) => line.length > 0)
    .map((line) => element('span', 'docs-line', line));
  breakable(code);
  return element('figure', 'docs-code', [
    {
      tag: 'figcaption',
      attributes: ' data-pagefind-ignore',
      children: [`<span>${label}</span>`],
    },
    { tag: 'pre', attributes: '', children: [code] },
  ]);
}

/** The title of an item whose first line is one text in bold, or `null`. */
function boldTitle(item: Element): Element | null {
  const first = content(item)[0];
  if (first === undefined || typeof first === 'string' || first.tag !== 'p')
    return null;
  const [only, ...others] = content(first);
  return only !== undefined &&
    typeof only !== 'string' &&
    only.tag === 'strong' &&
    others.length === 0
    ? only
    : null;
}

function titledList(list: Element): Element | null {
  const items = elements(list);
  const titles = items.map(boldTitle);
  const steps = list.tag === 'ol';
  if (items.length === 0 || titles.includes(null)) return null;
  const level = steps ? 'h3' : 'h4';
  return {
    ...list,
    attributes: `${list.attributes} class="${steps ? 'docs-steps' : 'docs-choices'}"`,
    children: items.map((item, at) => ({
      ...item,
      children: [
        { tag: level, attributes: '', children: titles[at]?.children ?? [] },
        ...content(item).slice(1),
      ],
    })),
  };
}

function linkedList(list: Element): Element | null {
  const rows: Element[] = [];
  for (const item of elements(list)) {
    const parts = content(item);
    const [link, ...rest] =
      parts.length === 1 &&
      typeof parts[0] !== 'string' &&
      parts[0]?.tag === 'p'
        ? content(parts[0])
        : parts;
    if (link === undefined || typeof link === 'string' || link.tag !== 'a')
      return null;
    const [first, ...others] = rest;
    if (typeof first !== 'string' || !/^\s*-\s/.test(first)) return null;
    rows.push({
      ...item,
      children: [
        link,
        {
          tag: 'span',
          attributes: '',
          children: [first.replace(/^\s*-\s+/, ''), ...others],
        },
      ],
    });
  }
  return rows.length === 0 ? null : element('ul', 'docs-next', rows);
}

/** Every row of a table, the head row first. */
function rowsOf(table: Element): Element[] {
  return elements(table).flatMap((part) =>
    part.tag === 'tr' ? [part] : rowsOf(part),
  );
}

function onlyCode(cell: Element | undefined): boolean {
  const parts = cell === undefined ? [] : content(cell);
  return (
    parts.length === 1 &&
    typeof parts[0] !== 'string' &&
    parts[0]?.tag === 'code'
  );
}

/**
 * One table. The roles keep it a table for a screen reader, because a table
 * whose rows stack loses its meaning in some browsers.
 */
function tableBlock(table: Element): Element {
  const [head, ...body] = rowsOf(table);
  const names = head === undefined ? [] : elements(head).map(textOf);
  const entries =
    names.length > 3 ||
    (body.length > 0 && body.every((row) => onlyCode(elements(row)[0])));
  const labelled = names.length > 3 ? 0 : 1;
  const mark = (node: Element, role: string): void => {
    node.attributes += ` role="${role}"`;
  };
  mark(table, 'table');
  for (const part of elements(table)) mark(part, 'rowgroup');
  if (head !== undefined) {
    mark(head, 'row');
    for (const cell of elements(head)) mark(cell, 'columnheader');
  }
  for (const row of body) {
    mark(row, 'row');
    elements(row).forEach((cell, at) => {
      mark(cell, 'cell');
      const empty = content(cell).length === 0;
      if (empty) cell.attributes += ' data-empty';
      if (at <= labelled && names.length < 3) return;
      if (at === 0 || empty || (entries && at <= labelled)) return;
      cell.children = [
        element('span', 'docs-cell-name', [`${names[at] ?? ''}: `]),
        element('span', 'docs-cell', cell.children),
      ];
    });
  }
  return element(
    'div',
    entries ? 'docs-table docs-entries' : 'docs-table docs-rows',
    [table],
    ` data-columns="${String(names.length)}"`,
  );
}

const chevron = renderToStaticMarkup(
  createElement(ChevronRightIcon, { size: 16, className: 'docs-chevron' }),
);
const check = renderToStaticMarkup(
  createElement(CheckIcon, { size: 20, className: 'docs-check' }),
);

function question(details: Element): Element {
  const [summary, ...answer] = content(details);
  if (summary === undefined || typeof summary === 'string') return details;
  return {
    tag: 'details',
    attributes: `${details.attributes} class="docs-question"`,
    children: [
      {
        ...summary,
        children: [element('span', 'docs-ask', summary.children), chevron],
      },
      element('div', 'docs-answer', answer),
    ],
  };
}

function alert(quote: Element): Element {
  const tone = /data-alert="([a-z]+)"/.exec(quote.attributes)?.[1] ?? 'note';
  const parts = content(quote);
  if (tone !== 'tip')
    return element('div', 'docs-note', parts, ` data-alert="${tone}"`);
  return element('div', 'docs-ready', [
    check,
    {
      tag: 'div',
      attributes: '',
      children: parts.filter(
        (part) =>
          typeof part === 'string' || !hasClass(part, 'notes-alert-title'),
      ),
    },
  ]);
}

function design(node: Element): Element {
  if (node.tag === 'figure' && hasClass(node, 'notes-code'))
    return codeBlock(node);
  if (node.tag === 'code' || /^h[1-6]$/.test(node.tag)) {
    if (textOf(node).length > wholeCode) breakable(node);
    return node;
  }
  node.children = node.children.map((child) =>
    typeof child === 'string' ? child : design(child),
  );
  if (node.tag === 'ol') return titledList(node) ?? node;
  if (node.tag === 'ul') return titledList(node) ?? linkedList(node) ?? node;
  if (node.tag === 'details') return question(node);
  if (node.tag === 'blockquote' && hasClass(node, 'notes-alert'))
    return alert(node);
  if (node.tag === 'div' && hasClass(node, 'notes-table-scroll')) {
    const table = elements(node)[0];
    return table === undefined ? node : tableBlock(table);
  }
  return node;
}

/** The HTML of a page with the design of the site. */
export function designArticle(html: string): string {
  return write(design(read(html)));
}
