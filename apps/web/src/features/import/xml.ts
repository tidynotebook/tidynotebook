/**
 * A small reader for the XML of an office file.
 *
 * The file comes from another person, so the reader knows only the elements,
 * the text and the five names of XML. A document type ends the reading: it can
 * define names that grow without end or that point to another file.
 */
export type XmlElement = {
  readonly name: string;
  readonly attributes: ReadonlyMap<string, string>;
  readonly children: (XmlElement | string)[];
};

/** Text that is not the XML of an office file. */
export class XmlError extends Error {}

/** A text with more elements than the memory of a phone can take. */
export class XmlSizeError extends Error {}

const maxDepth = 256;
const maxElements = 1_000_000;
const maxTagLength = 256 * 1024;
const noAttributes: ReadonlyMap<string, string> = new Map();

const entities: Readonly<Record<string, string>> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
};

export function decodedXml(text: string): string {
  return text.replace(
    /&(?:#(\d{1,7})|#x([\da-f]{1,6})|(amp|lt|gt|quot|apos));/gi,
    (whole, decimal?: string, hex?: string, name?: string) => {
      if (name !== undefined) return entities[name.toLowerCase()] ?? whole;
      const code = decimal === undefined ? parseInt(hex ?? '', 16) : +decimal;
      return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : whole;
    },
  );
}

const attribute = /([^\s=<>"'/]{1,128})\s*=\s*(?:"([^"]*)"|'([^']*)')/g;

function elementOf(tag: string): XmlElement {
  if (tag.length > maxTagLength) throw new XmlSizeError('A tag is too long.');
  const [name = ''] = /^[^\s/]+/.exec(tag) ?? [];
  if (!tag.includes('='))
    return { name, attributes: noAttributes, children: [] };
  const attributes = new Map<string, string>();
  for (const [, key = '', double, single = ''] of tag
    .slice(name.length)
    .matchAll(attribute))
    attributes.set(key, decodedXml(double ?? single));
  return { name, attributes, children: [] };
}

/** Where a tag ends. A value in quotes can hold a bracket. */
function endOfTag(xml: string, from: number): number {
  const end = /[>"']/g;
  end.lastIndex = from;
  for (let found = end.exec(xml); found !== null; found = end.exec(xml)) {
    if (found[0] === '>') return found.index;
    const close = xml.indexOf(found[0], end.lastIndex);
    if (close < 0) break;
    end.lastIndex = close + 1;
  }
  throw new XmlError('A tag has no end.');
}

function after(xml: string, end: string, from: number): number {
  const at = xml.indexOf(end, from);
  if (at < 0) throw new XmlError(`"${end}" is missing.`);
  return at + end.length;
}

/** The root element. `breathe` lets the page answer during a long text. */
export async function readXml(
  xml: string,
  breathe: () => Promise<void> = () => Promise.resolve(),
): Promise<XmlElement> {
  const top: XmlElement = { name: '', attributes: new Map(), children: [] };
  const open = [top];
  let at = 0;
  let elements = 0;
  for (let step = 1; at < xml.length; step += 1) {
    if (step % 4096 === 0) await breathe();
    const parent = open.at(-1) ?? top;
    const start = xml.indexOf('<', at);
    const text = xml.slice(at, start < 0 ? xml.length : start);
    if (text !== '') parent.children.push(decodedXml(text));
    if (start < 0) break;
    if (xml.startsWith('<?', start)) at = after(xml, '?>', start);
    else if (xml.startsWith('<!--', start)) at = after(xml, '-->', start);
    else if (xml.startsWith('<![CDATA[', start)) {
      at = after(xml, ']]>', start);
      parent.children.push(xml.slice(start + 9, at - 3));
    } else if (xml.startsWith('<!', start))
      throw new XmlError('A document type is not allowed.');
    else if (xml.startsWith('</', start)) {
      at = after(xml, '>', start);
      const closed = open.pop();
      if (
        open.length === 0 ||
        closed?.name !== xml.slice(start + 2, at - 1).trim()
      )
        throw new XmlError('A tag closes in the wrong place.');
    } else {
      const end = endOfTag(xml, start);
      at = end + 1;
      const alone = xml[end - 1] === '/';
      const element = elementOf(xml.slice(start + 1, alone ? end - 1 : end));
      parent.children.push(element);
      elements += 1;
      if (elements > maxElements) throw new XmlSizeError('Too many elements.');
      if (!alone) open.push(element);
      if (open.length > maxDepth) throw new XmlError('Too many levels.');
    }
  }
  const root = top.children.find((child) => typeof child !== 'string');
  if (open.length !== 1 || root === undefined)
    throw new XmlError('The text is not complete.');
  return root;
}

export const elementsIn = (
  element: XmlElement | undefined,
): readonly XmlElement[] =>
  element?.children.filter((child) => typeof child !== 'string') ?? [];

/** The first element with this name in an element, not deeper. */
export const childOf = (
  element: XmlElement | undefined,
  name: string,
): XmlElement | undefined =>
  elementsIn(element).find((child) => child.name === name);

/** The first element with this name at any depth. */
export function findIn(
  element: XmlElement,
  name: string,
): XmlElement | undefined {
  for (const child of elementsIn(element)) {
    const found = child.name === name ? child : findIn(child, name);
    if (found !== undefined) return found;
  }
  return undefined;
}

export const textOf = (element: XmlElement | undefined): string =>
  element?.children
    .map((child) => (typeof child === 'string' ? child : textOf(child)))
    .join('') ?? '';
