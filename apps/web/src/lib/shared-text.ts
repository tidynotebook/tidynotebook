/** What an item of another app becomes: a name and the text of a note. */
import { displayNoteName, noteBaseNameProblem } from './note-name.ts';

const maxNameLength = 60;
const webAddress = /^https?:\/\/\S+$/i;

export type SharedWords = {
  readonly title: string;
  readonly text: string;
  readonly url: string;
};

/** One link, with the characters that would end its label or address escaped. */
function link(title: string, url: string): string {
  if (title === '' || title === url) return url;
  const address = url.replace(/[<>\s]/g, encodeURIComponent);
  return `[${title.replace(/([\\[\]])/g, '\\$1')}](${/[()\\]/.test(address) ? `<${address}>` : address})`;
}

/**
 * The Markdown of a share.
 *
 * Many apps of Android put the address of a page into the text and leave the
 * address field empty, so a text that is one address counts as the address.
 */
export function sharedMarkdown({ title, text, url }: SharedWords): string {
  const words = text.replace(/\r\n?/g, '\n').trim();
  const bare = webAddress.test(words) ? words : '';
  const address = url === '' ? bare : url;
  const body = words === bare ? '' : words;
  if (address === '' || body.includes(address)) return body;
  return body === ''
    ? link(title, address)
    : `${body}\n\n${link(title, address)}`;
}

function shortened(line: string): string {
  const characters = Array.from(line);
  if (characters.length <= maxNameLength) return line;
  const cut = characters.slice(0, maxNameLength).join('');
  const space = cut.lastIndexOf(' ');
  return (space > maxNameLength / 2 ? cut.slice(0, space) : cut).trim();
}

/** A note name that the workspace can store, or `null` for no name. */
export function storableName(wanted: string): string | null {
  const name = displayNoteName(
    shortened(
      wanted
        .replace(/[\p{Cc}\p{Cf}\u2028\u2029]/gu, ' ')
        .replace(/[/\\]/g, '-')
        .replace(/\s+/g, ' ')
        .trim(),
    ),
  ).trim();
  return noteBaseNameProblem(name) === null ? name : null;
}

/** The name that a share gives: its title, its first line, or its site. */
export function sharedName({ title, text, url }: SharedWords): string {
  const first = text.split('\n').find((line) => line.trim() !== '') ?? '';
  const words = first.trim().replace(/^#{1,6}\s+/, '');
  const site = /^https?:\/\/(?:www\.)?([^/?#]+)/i.exec(
    webAddress.test(words) || words === '' ? url || words : '',
  )?.[1];
  return storableName(title) ?? storableName(site ?? words) ?? 'Shared note';
}

/** The text of a file, which an older editor can keep in another encoding. */
export function decodeTextFile(bytes: ArrayBuffer): string {
  let text: string;
  try {
    text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    text = new TextDecoder(
      new Uint8Array(bytes, 0, Math.min(2, bytes.byteLength)).join() ===
        '255,254'
        ? 'utf-16le'
        : 'windows-1252',
    ).decode(bytes);
  }
  return text.replace(/\r\n?/g, '\n');
}

/** The name of a note from the name of its file. */
export function nameOfFile(fileName: string): string {
  return (
    storableName(fileName.replace(/\.(?:md|markdown|txt)$/i, '')) ??
    'Shared note'
  );
}
