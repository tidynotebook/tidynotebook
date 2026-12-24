/**
 * The notes of an export of Evernote, an `.enex` file.
 *
 * It is one XML file for a notebook, with the text of each note as HTML and
 * its files in base64, so it can be very large. It goes through one note at a
 * time. The form of the file is fixed, so no XML reader is necessary.
 */
import { markdownLimits, portableRelativePath } from '@tidynotebook/markdown';
import { storableName } from '../../lib/shared-text.ts';
import { bytesOfBase64, markdownOfHtml, pictureOf } from './html.ts';
import { md5 } from './md5.ts';
import { noteProperties } from './note-properties.ts';
import { maxPictureBytes } from './plan.ts';
import type { SourceFile } from './sources.ts';

const noteEnd = '</note>';
const entities: Readonly<Record<string, string>> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
};

function decoded(text: string): string {
  return text.replace(
    /&(?:#(\d{1,7})|#x([\da-f]{1,6})|(amp|lt|gt|quot|apos));/gi,
    (whole, decimal?: string, hex?: string, name?: string) => {
      if (name !== undefined) return entities[name.toLowerCase()] ?? whole;
      const code = decimal === undefined ? parseInt(hex ?? '', 16) : +decimal;
      return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : whole;
    },
  );
}

const escaped = (text: string) =>
  text
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('"', '&quot;');

/** What stands in each `name` element of a text, with no search inside it. */
function inside(xml: string, name: string): readonly string[] {
  const found: string[] = [];
  const opening = new RegExp(`<${name}(?:\\s[^>]*)?>`, 'g');
  for (let open = opening.exec(xml); open !== null; open = opening.exec(xml)) {
    const end = xml.indexOf(`</${name}>`, opening.lastIndex);
    if (end < 0) break;
    found.push(xml.slice(opening.lastIndex, end));
    opening.lastIndex = end;
  }
  return found;
}

const textIn = (xml: string, name: string) =>
  decoded(inside(xml, name)[0] ?? '').trim();

/** Each note of the file. */
async function* notesOf(file: Blob): AsyncGenerator<string> {
  const reader = file.stream().pipeThrough(new TextDecoderStream()).getReader();
  let parts: string[] = [];
  let tail = '';
  for (;;) {
    const { done, value } = await reader.read();
    if (done) return;
    let chunk = tail + value;
    for (let end = chunk.indexOf(noteEnd); end >= 0;) {
      parts.push(chunk.slice(0, end));
      yield parts.join('');
      parts = [];
      chunk = chunk.slice(end + noteEnd.length);
      end = chunk.indexOf(noteEnd);
    }
    // The end of a note can stand on two chunks.
    const keep = Math.min(chunk.length, noteEnd.length - 1);
    parts.push(chunk.slice(0, chunk.length - keep));
    tail = chunk.slice(chunk.length - keep);
  }
}

const checkbox = (done: boolean) =>
  `<input type="checkbox"${done ? ' checked' : ''}>`;

/** The HTML of a note, with plain elements for the ones of Evernote. */
function plainHtml(
  enml: string,
  fileOf: (hash: string) => string | null,
): string {
  return enml
    .replace(/^[\s\S]*?<en-note\b[^>]*>/, '')
    .replace(/<\/en-note>[\s\S]*$/, '')
    .replace(
      /<en-crypt\b[^>]*>[\s\S]*?<\/en-crypt>/g,
      '[encrypted text, which stays in Evernote]',
    )
    .replace(/<\/en-(?:todo|media)>/g, '')
    .replace(
      /<en-media\b([^>]*)>/g,
      (_, facts: string) =>
        fileOf(
          /\bhash="([\da-f]{32})"/i.exec(facts)?.[1]?.toLowerCase() ?? '',
        ) ?? '',
    )
    .replace(
      /<li\b[^>]*--en-checked:\s*(true|false)[^>]*>/g,
      (_, done: string) => `<li>${checkbox(done === 'true')}`,
    )
    .replace(
      /<div\b[^>]*>\s*<en-todo\b([^>]*)>((?:(?!<\/?(?:div|en-todo)\b)[\s\S])*)<\/div>/g,
      (_, facts: string, text: string) =>
        `<ul data-todo><li>${checkbox(facts.includes('"true"'))}${text}</li></ul>`,
    )
    .replace(/<\/ul>\s*<ul data-todo>/g, '')
    .replace(/<en-todo\b([^>]*)>/g, (_, facts: string) =>
      checkbox(facts.includes('"true"')),
    )
    .replace(/<a\b[^>]*href="evernote:[^>]*>([\s\S]*?)<\/a>/g, '$1');
}

function dayOf(note: string): string {
  const [, year, month, day] =
    /^(\d{4})(\d\d)(\d\d)T/.exec(textIn(note, 'created')) ?? [];
  return year === undefined ? '' : `${year}-${month ?? ''}-${day ?? ''}`;
}

type Place = { readonly notebook: string; readonly origin: number };

/** One note, and its files. `number` keeps the paths of two notes apart. */
function filesOfNote(
  xml: string,
  { notebook, origin }: Place,
  number: number,
): readonly SourceFile[] {
  const start = xml.indexOf('<content');
  const end = xml.indexOf('</content>');
  const content = start < 0 || end < 0 ? '' : xml.slice(start, end);
  const facts = content === '' ? xml : xml.slice(0, start) + xml.slice(end);
  const cdata = content.split('<![CDATA[').slice(1);
  const enml =
    cdata.length === 0
      ? decoded(content.replace(/^<content[^>]*>/, ''))
      : cdata.map((part) => part.slice(0, part.lastIndexOf(']]>'))).join('');
  const title = textIn(facts, 'title');
  const own = storableName(title) ?? 'Untitled';
  const folder = `${notebook}/${String(number)}`;
  const path = `${folder}/${own}.md`;

  const pictures: SourceFile[] = [];
  const elements = new Map<string, string>();
  for (const [index, resource] of inside(facts, 'resource').entries()) {
    const [data = ''] = inside(resource, 'data');
    const type = textIn(resource, 'mime');
    const ending = type.startsWith('image/')
      ? type.slice('image/'.length).replace('jpeg', 'jpg')
      : 'file';
    const given = textIn(resource, 'file-name').replace(/[/\\]/g, '-');
    const file = /\.[^.]+$/.test(given)
      ? given
      : `${given || 'image'}.${ending}`;
    const facts = {
      path: `${folder}/${String(index + 1)}/${file}`,
      name: `${notebook}/${file}`,
      origin,
    };
    // Base64 needs four letters for three bytes.
    if (data.length > maxPictureBytes * 1.5) {
      pictures.push({
        ...facts,
        size: Math.floor(data.length * 0.75),
        read: () => Promise.resolve(new Uint8Array()),
      });
      continue;
    }
    let bytes: Uint8Array<ArrayBuffer>;
    try {
      bytes = bytesOfBase64(data);
    } catch {
      bytes = new Uint8Array();
    }
    pictures.push(pictureOf(bytes, facts));
    elements.set(
      md5(bytes),
      type.startsWith('image/')
        ? `<img src="${escaped(portableRelativePath(path, facts.path))}" alt="">`
        : `<span>${escaped(file)}</span>`,
    );
  }

  const tasks = inside(facts, 'task')
    .map(
      (task) =>
        `<li>${checkbox(textIn(task, 'taskStatus') === 'completed')}${escaped(textIn(task, 'title'))}</li>`,
    )
    .join('');
  const properties = noteProperties(
    inside(facts, 'tag').map(decoded),
    dayOf(facts),
  );
  const heading =
    title === '' || title === own ? '' : `<h1>${escaped(title)}</h1>`;
  return [
    {
      path,
      name: `${notebook}/${own}.md`,
      origin,
      // The Markdown is smaller than the HTML, so its own size decides.
      size: Math.min(enml.length, markdownLimits.maxInputBytes),
      read: async () =>
        new TextEncoder().encode(
          properties +
            (await markdownOfHtml(
              `${heading}${plainHtml(enml, (hash) => elements.get(hash) ?? null)}${tasks === '' ? '' : `<ul>${tasks}</ul>`}`,
            )),
        ),
    },
    ...pictures,
  ];
}

/** The files with the notes and the images of each export of Evernote. */
export async function fromEvernote(
  files: readonly SourceFile[],
): Promise<readonly SourceFile[]> {
  const converted: SourceFile[] = [];
  for (const file of files) {
    if (!/\.enex$/i.test(file.path)) {
      converted.push(file);
      continue;
    }
    const place = {
      notebook: file.path.replace(/\.enex$/i, ''),
      origin: file.origin,
    };
    let number = 0;
    for await (const note of notesOf(
      file.file ?? new Blob([await file.read()]),
    )) {
      number += 1;
      converted.push(...filesOfNote(note, place, number));
    }
    if (number === 0) converted.push(file);
  }
  return converted;
}
