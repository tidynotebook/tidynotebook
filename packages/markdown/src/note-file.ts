/**
 * One note for a person outside the application: the body of an HTML page that
 * needs nothing else, or the words of a message.
 *
 * Only a share or an export needs it, so the package loads it on demand. Both
 * read the output of `renderMarkdown`, so the note keeps the look and the
 * safety of the published page.
 */
import type { Element, ElementContent, Root } from 'hast';
import { raw } from 'hast-util-raw';
import rehypeStringify from 'rehype-stringify';
import { unified } from 'unified';
import { SKIP, visit } from 'unist-util-visit';
import { codeLabelClass } from './code-tokens.ts';
import {
  classesOf,
  elementOf,
  hasClass,
  isElement,
  type HtmlParent,
  isBlock,
  textIn,
} from './html-tree.ts';
import { renderMarkdown } from './render.ts';
import { convertWikiLinks } from './wiki-links.ts';
import type { WikiResolver } from './wiki-links.ts';

export type NoteFileOptions = {
  /** The stored path of the note. */
  readonly path: string;
  /** Finds the file of a link in double brackets. */
  readonly resolve: WikiResolver;
  readonly application: {
    /** Where the application is, such as `https://a.example`. */
    readonly origin: string;
    /** The start of the paths that each person can open, such as `/published/`. */
    readonly publicPath: string;
  };
};

const hostOf = ({ host }: URL): string => host.replace(/\.(?=:|$)/, '');

/**
 * Whether an address can leave the application. An address of the application
 * holds the names of the server, the workspace and the note, so only a
 * published page can.
 */
function canLeave(
  address: string,
  { origin, publicPath }: NoteFileOptions['application'],
): boolean {
  if (/^#|^(?:mailto|tel):/i.test(address)) return true;
  if (!/^https?:/i.test(address) || !URL.canParse(address)) return false;
  const url = new URL(address);
  return (
    hostOf(url) !== hostOf(new URL(origin)) ||
    url.pathname.startsWith(publicPath)
  );
}

const words = (value: string): ElementContent => ({ type: 'text', value });

/** A page of the renderer that names no file and no note of the workspace. */
async function pageOf(
  source: string,
  { path, resolve, application }: NoteFileOptions,
  math: 'mathml' | 'source',
): Promise<{
  readonly page: Root;
  readonly pictures: ReadonlyMap<string, string>;
}> {
  const pictures = new Map<string, string>();
  const { text } = convertWikiLinks(source, path, resolve, true);
  const html = await renderMarkdown(text, {
    sourcePath: path,
    math,
    attachmentHref: (key) => {
      const address = `/note-file/${String(pictures.size)}`;
      pictures.set(address, key);
      return address;
    },
    noteHref: () => null,
  });
  const tree = raw({ type: 'root', children: [{ type: 'raw', value: html }] });
  const page: Root =
    tree.type === 'root' ? tree : { type: 'root', children: [] };
  visit(page, 'element', (node, index, parent) => {
    if (parent === undefined || index === undefined) return;
    // The properties of a note are not part of its text.
    if (node.properties['dataFrontmatter'] !== undefined) {
      parent.children.splice(index, 1);
      return [SKIP, index];
    }
    delete node.properties['dataBlocked'];
    const { href, src, alt } = node.properties;
    if (
      node.tagName === 'a' &&
      (typeof href !== 'string' || !canLeave(href, application))
    ) {
      node.tagName = 'span';
      node.properties = {};
    }
    if (
      node.tagName === 'img' &&
      !pictures.has(String(src)) &&
      !canLeave(String(src), application)
    ) {
      parent.children[index] = words(String(alt ?? ''));
      return SKIP;
    }
  });
  return { page, pictures };
}

const stringifier = unified().use(rehypeStringify).freeze();

/** A link that opens on a click, because a picture asks its server at once. */
function linkedPicture(
  image: Element,
  isInLink: boolean,
  look: ElementLook,
): ElementContent {
  const address = String(image.properties['src']);
  const label = String(image.properties['alt'] ?? '') || address;
  return isInLink
    ? words(label)
    : elementOf('a', [words(label)], {
        href: address,
        className: look('a', [], '').split(' ').filter(Boolean),
        rel: ['noopener', 'noreferrer'],
      });
}

/** The keys of the pictures that a note shows, each one time. */
export type NoteFile = {
  readonly pictures: readonly string[];
  /** The HTML with each picture as data, or as its words when it has none. */
  readonly body: (dataOf: (key: string) => string | undefined) => string;
};

/**
 * The classes of an element, by its tag, its names and its parent. The names
 * are its classes, `align-right` for a cell that is on the right, and
 * `with-label` for a block of code below the name of its language.
 */
export type ElementLook = (
  tag: string,
  names: readonly string[],
  parent: string,
) => string;

export async function noteFile(
  source: string,
  options: NoteFileOptions,
  look: ElementLook = () => '',
): Promise<NoteFile> {
  const { page, pictures } = await pageOf(source, options, 'mathml');
  const shown: {
    readonly image: Element;
    readonly parent: HtmlParent;
    readonly key: string;
  }[] = [];
  const links = new Set<unknown>();
  visit(page, 'element', (node, index, parent) => {
    const names = classesOf(node);
    const { align } = node.properties;
    const hasLabel =
      node.tagName === 'pre' &&
      parent?.children.some(
        (child) => isElement(child) && hasClass(child, codeLabelClass),
      );
    const added = look(
      node.tagName,
      [
        ...names,
        ...(typeof align === 'string' ? [`align-${align}`] : []),
        ...(hasLabel ? ['with-label'] : []),
      ],
      parent?.type === 'element' ? parent.tagName : '',
    );
    if (added !== '')
      node.properties['className'] = [...names, ...added.split(' ')];
    if (node.tagName === 'a')
      visit(node, 'element', (inside) => void links.add(inside));
    if (node.tagName !== 'img' || parent === undefined || index === undefined)
      return;
    const key = pictures.get(String(node.properties['src']));
    if (key === undefined) {
      parent.children[index] = linkedPicture(node, links.has(node), look);
      return SKIP;
    }
    if (parent.type === 'root' || parent.type === 'element')
      shown.push({ image: node, parent, key });
  });
  return {
    pictures: [...new Set(shown.map(({ key }) => key))],
    body: (dataOf) => {
      for (const { image, parent, key } of shown) {
        const data = dataOf(key);
        if (data === undefined)
          parent.children[parent.children.indexOf(image)] = words(
            String(image.properties['alt'] ?? ''),
          );
        else image.properties['src'] = data;
      }
      return stringifier.stringify(page);
    },
  };
}

const oneLine = (text: string): string => text.replace(/\s+/g, ' ');

/** The words of the parts of one line. */
function lineOf(nodes: readonly ElementContent[]): string {
  return nodes
    .map((node): string => {
      if (node.type === 'text') return oneLine(node.value);
      if (node.type !== 'element' || hasClass(node, 'data-footnote-backref'))
        return '';
      const inside = lineOf(node.children);
      if (node.tagName === 'br') return '\n';
      if (node.tagName === 'img') return String(node.properties['alt'] ?? '');
      if (node.tagName === 'input' || node.tagName === 'svg') return '';
      if (node.properties['dataFootnoteRef'] !== undefined)
        return `[${inside}]`;
      const { href } = node.properties;
      if (node.tagName !== 'a' || typeof href !== 'string') return inside;
      const address = href.replace(/^(?:mailto|tel):/i, '');
      return href.startsWith('#') || address === inside
        ? inside
        : inside === ''
          ? address
          : `${inside} (${address})`;
    })
    .join('');
}

const tidyLine = (text: string): string => text.replace(/ *\n */g, '\n').trim();

const indent = (text: string, by: string): string =>
  text.replace(/\n(?=[^\n])/g, `\n${by}`);

function itemOf(item: Element, sign: string): string {
  const box = [
    ...item.children,
    ...item.children.flatMap((child) =>
      isElement(child, /^p$/) ? child.children : [],
    ),
  ].find((child): child is Element => isElement(child, /^input$/));
  const start =
    box === undefined ? sign : box.properties['checked'] === true ? '☑ ' : '☐ ';
  const isLoose = item.children.some((child) => isElement(child, /^p$/));
  const text = blocksOf(item).join(isLoose ? '\n\n' : '\n');
  return `${start}${indent(text, ' '.repeat(start.length))}`;
}

function listOf(list: Element): string {
  const first = Number(list.properties['start'] ?? 1);
  return list.children
    .filter((child): child is Element => isElement(child, /^li$/))
    .map((item, index) =>
      itemOf(item, list.tagName === 'ol' ? `${String(first + index)}. ` : '- '),
    )
    .join('\n');
}

function rowsOf(table: Element): string {
  const rows: string[] = [];
  visit(table, 'element', (node) => {
    if (node.tagName !== 'tr') return;
    rows.push(
      node.children
        .filter((cell): cell is Element => isElement(cell, /^t[hd]$/))
        .map((cell) => oneLine(blocksOf(cell).join(' ')))
        .join(' | '),
    );
    return SKIP;
  });
  return rows.join('\n');
}

function blockOf(node: Element): readonly string[] {
  if (hasClass(node, 'notes-code-label')) return [];
  const { tagName } = node;
  if (tagName === 'pre') return [textIn(node).replace(/\n+$/, '')];
  if (tagName === 'ul' || tagName === 'ol') return [listOf(node)];
  if (tagName === 'table') return [rowsOf(node)];
  if (tagName === 'hr') return ['---'];
  const inside = blocksOf(node);
  return tagName === 'blockquote' && inside.length > 0
    ? [
        `> ${inside.join('\n\n').replaceAll('\n', '\n> ')}`.replaceAll(
          /> $/gm,
          '>',
        ),
      ]
    : inside;
}

/** The blocks of text in a part of a page. Words between them are a block. */
function blocksOf(parent: HtmlParent): string[] {
  const blocks: string[] = [];
  let line: ElementContent[] = [];
  const endLine = (): void => {
    const text = tidyLine(lineOf(line));
    if (text !== '') blocks.push(text);
    line = [];
  };
  for (const child of parent.children) {
    if (child.type !== 'element') {
      if (child.type === 'text') line.push(child);
      continue;
    }
    const isOwnBlock: boolean = isBlock(child);
    if (isOwnBlock) {
      endLine();
      blocks.push(...blockOf(child));
    } else line.push(child);
  }
  endLine();
  return blocks;
}

/** The words of a note as a person types them in a message. */
export async function noteMessage(
  source: string,
  options: NoteFileOptions,
): Promise<string> {
  const { page } = await pageOf(source, options, 'source');
  return blocksOf(page)
    .filter((block) => block !== '')
    .join('\n\n');
}
