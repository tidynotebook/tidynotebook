/** Pages in HTML, such as a saved page or the HTML export of an app. */
import {
  loadHtmlConverter,
  markdownLimits,
  portableRelativePath,
} from '@tidynotebook/markdown';
import { decodeText } from '../../lib/decode-text.ts';
import type { SourceFile } from './sources.ts';
import { ZipRefusedError } from './zip-reader.ts';

const page = /\.html?$/i;
const imageInText =
  /(["'])data:image\/([a-z]+)[^"',]*;base64,((?:[a-z\d+/=\s]|&#(?:xA|xD|10|13);)+)\1/gi;

/** A larger page has its images in its text, and goes through one time. */
const maxPageBytes = 64 * 1024 * 1024;

/** The Markdown of a page. The converter loads only for an import with HTML. */
export async function markdownOfHtml(html: string): Promise<string> {
  const { markdownFromHtml } = await loadHtmlConverter();
  try {
    return markdownFromHtml(html);
  } catch (error) {
    // The converter calls itself for each level of the page.
    if (error instanceof RangeError)
      throw new ZipRefusedError('This page has too many levels.');
    throw error;
  }
}

/** The bytes, or none when the text is damaged. */
export function bytesOfBase64(text: string): Uint8Array<ArrayBuffer> {
  try {
    return Uint8Array.from(atob(text.replace(/&#\w+;|\s+/g, '')), (character) =>
      character.charCodeAt(0),
    );
  } catch {
    return new Uint8Array();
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

/** The images that stand in the text of a note. */
export function picturesIn(html: string, note: Facts): readonly SourceFile[] {
  const place = placeOf(note);
  return Array.from(
    html.matchAll(imageInText),
    ([, , type = '', data = ''], index) =>
      pictureOf(bytesOfBase64(data), place(index + 1, type)),
  );
}

/** The text with the address of each image that `picturesIn` gives. */
export function withPictures(html: string, note: Facts): string {
  const place = placeOf(note);
  let number = 0;
  return html.replace(imageInText, (_, quote: string, type: string) => {
    number += 1;
    const { path } = place(number, type);
    return `${quote}${portableRelativePath(note.path, path)}${quote}`;
  });
}

/** The files with a Markdown note for each page, and its images beside it. */
export async function fromHtml(
  files: readonly SourceFile[],
): Promise<readonly SourceFile[]> {
  const converted: SourceFile[] = [];
  for (const file of files) {
    const { path, name = path, origin } = file;
    if (!page.test(path) || file.size > maxPageBytes) {
      converted.push(file);
      continue;
    }
    const note = { path, name: name.replace(page, '.md'), origin };
    const textOf = async () => decodeText(await file.read()).text;
    converted.push(
      {
        ...note,
        // The Markdown is smaller than the page, so its own size decides.
        size: Math.min(file.size, markdownLimits.maxInputBytes),
        read: async () =>
          new TextEncoder().encode(
            await markdownOfHtml(withPictures(await textOf(), note)),
          ),
      },
      // A page that does not open gives its reason when the import reads it.
      ...picturesIn(await textOf().catch(() => ''), note),
    );
  }
  return converted;
}
