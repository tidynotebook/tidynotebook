/** Pages in HTML, such as a saved page or the HTML export of an app. */
import {
  loadHtmlConverter,
  MarkdownLimitError,
  markdownLimits,
  portableRelativePath,
} from '@tidynotebook/markdown';
import { decodeText } from '../../lib/decode-text.ts';
import type { SourceFile } from './sources.ts';
import { ZipRefusedError } from './zip-reader.ts';

const page = /\.html?$/i;
const imageInText =
  /<img\b[^<>]*?[\s"']src\s*=\s*(["']?)data:image\/([a-z]+)[^"',\s>]*;base64,/gi;

/** A larger page has its images in its text, and goes through one time. */
const maxPageBytes = 64 * 1024 * 1024;

/**
 * The Markdown of a page. A page that does not go through stays out alone. The
 * converter loads only for an import with HTML.
 */
export async function markdownOfHtml(html: () => string): Promise<string> {
  const { markdownFromHtml } = await loadHtmlConverter();
  try {
    return markdownFromHtml(html());
  } catch (error) {
    if (error instanceof MarkdownLimitError) throw error;
    throw new ZipRefusedError('This page did not become a note.');
  }
}

const letters =
  'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
const noLetter = 255;
const values = new Uint8Array(128).fill(noLetter);
for (let value = 0; value < letters.length; value += 1)
  values[letters.charCodeAt(value)] = value;

/** For a browser with no `Uint8Array.fromBase64`. `atob` needs much memory. */
export function base64Loop(text: string): Uint8Array<ArrayBuffer> {
  const bytes = new Uint8Array(Math.ceil(text.length / 4) * 3);
  let length = 0;
  let bits = 0;
  let held = 0;
  for (let at = 0; at < text.length; at += 1) {
    const code = text.charCodeAt(at);
    if (code === 32 || (code >= 9 && code <= 13)) continue;
    // An equals sign ends the data.
    if (code === 61) break;
    const value = values[code] ?? noLetter;
    if (value === noLetter) return new Uint8Array();
    bits = ((bits << 6) | value) & 0xffffff;
    held += 6;
    if (held < 8) continue;
    held -= 8;
    bytes[length] = (bits >> held) & 255;
    length += 1;
  }
  return bytes.slice(0, length);
}

/** What the types of this TypeScript library do not name yet. */
type WithBase64 = Uint8ArrayConstructor & {
  readonly fromBase64?: (text: string) => Uint8Array<ArrayBuffer>;
};

/** The bytes, or none when the text is damaged. */
export function bytesOfBase64(text: string): Uint8Array<ArrayBuffer> {
  const plain = text.includes('&') ? text.replace(/&#\w+;/g, '') : text;
  const typed: WithBase64 = Uint8Array;
  try {
    return typed.fromBase64?.(plain) ?? base64Loop(plain);
  } catch {
    return new Uint8Array();
  }
}

/** The text of a page, in the encoding that the page names. */
export function textOfPage(bytes: Uint8Array): string {
  const start = new TextDecoder('windows-1252').decode(bytes.subarray(0, 1024));
  const name =
    /<(?:meta|\?xml)\b[^<>]*?(?:charset|encoding)\s*=\s*["']?\s*([\w:-]+)/i.exec(
      start,
    )?.[1];
  const { text, exact } = decodeText(bytes);
  const [first, second, third] = bytes;
  const marked = first === 0xef && second === 0xbb && third === 0xbf;
  // A page that is correct UTF-8 is not in the other encoding that it names.
  const known = marked || (exact && /[\u0080-\uffff]/.test(text));
  if (name === undefined || known || /^utf/i.test(name)) return text;
  try {
    return new TextDecoder(name).decode(bytes);
  } catch {
    return text;
  }
}

type Facts = Pick<SourceFile, 'path' | 'name' | 'origin'>;

/** A file whose bytes are here already. */
export function pictureOf(
  bytes: Uint8Array<ArrayBuffer>,
  facts: Facts,
): SourceFile {
  // The browser can keep a Blob on the disk.
  const file = new Blob([bytes]);
  return {
    ...facts,
    size: file.size,
    file,
    read: async () => new Uint8Array(await file.arrayBuffer()),
  };
}

/** Where the images in the text of a note go. */
function placeOf({ path, name = path, origin }: Facts) {
  return (number: number, type: string) => {
    const ending = `/image ${String(number)}.${type.toLowerCase()}`;
    return {
      path: `${path}${ending}`,
      name: `${name.replace(/\.[^./]+$/, '')}${ending}`,
      origin,
    };
  };
}

type ImageInText = {
  readonly type: string;
  /** Where the address starts and ends, and where its data starts. */
  readonly from: number;
  readonly data: number;
  readonly to: number;
};

/**
 * The images in a text. A regular expression that reads the data of a large
 * image fills the stack, so this looks for the end of the data.
 */
function* imagesIn(html: string): Generator<ImageInText> {
  let to = 0;
  for (const { 0: start, 1: quote = '', 2: type = '', index } of html.matchAll(
    imageInText,
  )) {
    if (index < to) continue;
    const data = index + start.length;
    to = quote === '' ? endOfWord(html, data) : html.indexOf(quote, data);
    if (to < 0) return;
    const from = index + start.toLowerCase().lastIndexOf('data:image/');
    yield { type, from, data, to };
  }
}

/** Where an address with no quotes ends. */
function endOfWord(html: string, from: number): number {
  const end = /[\s>]/g;
  end.lastIndex = from;
  return end.exec(html)?.index ?? -1;
}

/** The images that stand in the text of a note. */
export function picturesIn(html: string, note: Facts): readonly SourceFile[] {
  const place = placeOf(note);
  return Array.from(imagesIn(html), ({ type, data, to }, index) =>
    pictureOf(bytesOfBase64(html.slice(data, to)), place(index + 1, type)),
  );
}

/** The text with the address of each image that `picturesIn` gives. */
export function withPictures(html: string, note: Facts): string {
  const place = placeOf(note);
  const parts: string[] = [];
  let number = 0;
  let end = 0;
  for (const { type, from, to } of imagesIn(html)) {
    number += 1;
    const { path } = place(number, type);
    parts.push(html.slice(end, from), portableRelativePath(note.path, path));
    end = to;
  }
  return parts.join('') + html.slice(end);
}

/** The files with a Markdown note for each page, and its images beside it. */
export async function fromHtml(
  files: readonly SourceFile[],
  signal?: AbortSignal,
): Promise<readonly SourceFile[]> {
  const converted: SourceFile[] = [];
  for (const file of files) {
    signal?.throwIfAborted();
    const { path, name = path, origin } = file;
    if (file.refused !== undefined || !page.test(path)) {
      converted.push(file);
      continue;
    }
    if (file.size > maxPageBytes) {
      converted.push({ ...file, refused: 'size' });
      continue;
    }
    const note = { path, name: name.replace(page, '.md'), origin };
    const textOf = async () => textOfPage(await file.read());
    converted.push({
      ...note,
      // The Markdown is smaller than the page, so its own size decides.
      size: Math.min(file.size, markdownLimits.maxInputBytes),
      read: async () => {
        const html = await textOf();
        return new TextEncoder().encode(
          await markdownOfHtml(() => withPictures(html, note)),
        );
      },
    });
    // A page that does not open gives its reason when the import reads it.
    converted.push(...picturesIn(await textOf().catch(() => ''), note));
  }
  return converted;
}
