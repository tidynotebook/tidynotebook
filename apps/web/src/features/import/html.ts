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
  /(["'])data:image\/([a-z]+)[^"',]*;base64,([a-z\d+/=\s]+)\1/gi;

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

export function bytesOfBase64(text: string): Uint8Array<ArrayBuffer> {
  return Uint8Array.from(atob(text.replace(/\s+/g, '')), (character) =>
    character.charCodeAt(0),
  );
}

/** A file whose bytes are here already. */
export function pictureOf(
  bytes: Uint8Array<ArrayBuffer>,
  facts: Pick<SourceFile, 'path' | 'name' | 'origin'>,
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
    const textOf = async () => decodeText(await file.read()).text;
    const pictures: SourceFile[] = [];
    const facts = (number: number, type: string) => {
      const ending = `/image ${String(number)}.${type.toLowerCase()}`;
      return {
        path: `${path}${ending}`,
        name: `${name.replace(page, '')}${ending}`,
        origin,
      };
    };
    for (const [, , type = '', data = ''] of (
      await textOf().catch(() => '')
    ).matchAll(imageInText))
      pictures.push(
        pictureOf(bytesOfBase64(data), facts(pictures.length + 1, type)),
      );
    converted.push(
      {
        path,
        name: name.replace(page, '.md'),
        origin,
        // The Markdown is smaller than the page, so its own size decides.
        size: Math.min(file.size, markdownLimits.maxInputBytes),
        read: async () => {
          let number = 0;
          const html = (await textOf()).replace(
            imageInText,
            (_, quote: string, type: string) => {
              number += 1;
              const address = portableRelativePath(
                path,
                facts(number, type).path,
              );
              return `${quote}${address}${quote}`;
            },
          );
          return new TextEncoder().encode(await markdownOfHtml(html));
        },
      },
      ...pictures,
    );
  }
  return converted;
}
