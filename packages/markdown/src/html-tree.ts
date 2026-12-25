/** Questions about the tree of an HTML page, for `from-html.ts`. */
import type { Element, ElementContent, Root, RootContent } from 'hast';

export type HtmlParent = Root | Element;

export const isElement = (
  node: RootContent | undefined,
  name?: RegExp,
): node is Element =>
  node?.type === 'element' && (name === undefined || name.test(node.tagName));

export const styleOf = (element: Element): string =>
  String(element.properties['style'] ?? '');

const classesOf = (element: Element): readonly string[] => {
  const { className } = element.properties;
  return Array.isArray(className) ? className.map(String) : [];
};

export const hasClass = (element: Element, name: string): boolean =>
  classesOf(element).includes(name);

export function elementOf(
  tagName: string,
  children: readonly ElementContent[],
  properties: Element['properties'] = {},
): Element {
  return { type: 'element', tagName, properties, children: [...children] };
}

export const textIn = (node: ElementContent): string =>
  node.type === 'text'
    ? node.value
    : node.type === 'element'
      ? node.children.map(textIn).join('')
      : '';

/** The elements that only change how words look, by the name to write. */
const markNames: Readonly<Record<string, string>> = {
  b: 'strong',
  strong: 'strong',
  i: 'em',
  em: 'em',
  s: 'del',
  strike: 'del',
  del: 'del',
  mark: 'mark',
};

export const markOf = (element: Element): string | undefined =>
  Object.hasOwn(markNames, element.tagName)
    ? markNames[element.tagName]
    : undefined;

export const plainWords = /^(?:span|font|u)$/;

const blocks =
  /^(?:html|body|address|article|aside|blockquote|caption|center|dd|details|dialog|div|dl|dt|fieldset|figcaption|figure|footer|form|h[1-6]|header|hr|li|main|nav|ol|p|pre|section|summary|table|tbody|td|tfoot|th|thead|tr|ul)$/;

export const isBlock = (node: RootContent | undefined): node is Element =>
  isElement(node, blocks);

export const isList = (node: RootContent | undefined): node is Element =>
  isElement(node, /^[ou]l$/);

export const isItem = (node: RootContent | undefined): node is Element =>
  isElement(node, /^li$/);

/** No words and no picture: only spaces and empty lines. */
export const isBlank = (node: RootContent): boolean =>
  node.type === 'element'
    ? node.tagName === 'br' ||
      ((node.tagName === 'a' ||
        plainWords.test(node.tagName) ||
        markOf(node) !== undefined) &&
        node.children.every(isBlank))
    : node.type !== 'text' || node.value.trim() === '';

const space = (): ElementContent => ({ type: 'text', value: ' ' });

/** The spaces at the ends of marked words go out, as Markdown needs it. */
export function trimmed(element: Element): readonly ElementContent[] {
  const placed: ElementContent[] = [element];
  const last = element.children.at(-1);
  if (last?.type === 'text' && /\s$/.test(last.value)) {
    last.value = last.value.trimEnd();
    placed.push(space());
  }
  const [first] = element.children;
  if (first?.type === 'text' && /^\s/.test(first.value)) {
    first.value = first.value.trimStart();
    placed.unshift(space());
  }
  return placed;
}
