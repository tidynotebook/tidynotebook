/**
 * The notes of an export of Evernote, an `.enex` file.
 *
 * It is one XML file for a notebook, with the text of each note as HTML and
 * its files in base64, so it can be very large. It goes through one note at a
 * time. The form of the file is fixed, so no XML reader is necessary.
 */
import { attachmentMediaTypeOf } from '@tidynotebook/core';
import { markdownLimits, portableRelativePath } from '@tidynotebook/markdown';
import { storableName } from '../../lib/shared-text.ts';
import {
  bytesOfBase64,
  markdownOfHtml,
  pictureOf,
  picturesIn,
  withPictures,
} from './html.ts';
import { md5 } from './md5.ts';
import { localDay, noteProperties } from './note-properties.ts';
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

/** Puts each list of tasks at its place, and the others at the end. */
function withTasks(html: string, facts: string): string {
  const groups = Map.groupBy(inside(facts, 'task'), (task) =>
    textIn(task, 'taskGroupNoteLevelID'),
  );
  const listOf = (id: string): string => {
    const tasks = groups.get(id) ?? [];
    groups.delete(id);
    const items = tasks
      .map((task) => ({ task, weight: textIn(task, 'sortWeight') }))
      .sort((a, b) => (a.weight < b.weight ? -1 : a.weight > b.weight ? 1 : 0))
      .map(
        ({ task }) =>
          `<li>${checkbox(textIn(task, 'taskStatus') === 'completed')}${escaped(textIn(task, 'title'))}</li>`,
      );
    return items.length === 0 ? '' : `<ul>${items.join('')}</ul>`;
  };
  const parts: string[] = [];
  const opening = /<div\b[^>]*--en-task-group:\s*true[^>]*>/g;
  let end = 0;
  for (let at = opening.exec(html); at !== null; at = opening.exec(html)) {
    parts.push(
      html.slice(end, at.index),
      listOf(/--en-id:\s*([\w-]+)/.exec(at[0])?.[1] ?? ''),
    );
    end = endOfDivision(html, opening.lastIndex);
    opening.lastIndex = end;
  }
  parts.push(html.slice(end), ...[...groups.keys()].map(listOf));
  return parts.join('');
}

/** Where the division ends whose content starts at `from`. */
function endOfDivision(html: string, from: number): number {
  const mark = /<(\/?)div\b[^>]*?(\/?)>/g;
  mark.lastIndex = from;
  let open = 1;
  for (let at = mark.exec(html); at !== null; at = mark.exec(html)) {
    if (at[1] === '/') open -= 1;
    else if (at[2] !== '/') open += 1;
    if (open === 0) return mark.lastIndex;
  }
  return html.length;
}

/** The HTML of a note, with plain elements for the ones of Evernote. */
function plainHtml(
  html: string,
  fileOf: (hash: string) => string | null,
  noteAt: (title: string) => string | null,
): string {
  return html
    .replace(
      /<en-crypt\b[^>]*>[\s\S]*?<\/en-crypt>/g,
      '(encrypted text, which stays in Evernote)',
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
      /<li\b[^>]*-en-checked:\s*(true|false)[^>]*>/g,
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
    .replace(
      /<a\b[^>]*href="evernote:[^>]*>([\s\S]*?)<\/a>/g,
      (_, words: string) => {
        const title = decoded(words.replace(/<[^>]*>/g, '')).trim();
        const address = noteAt(title);
        return address === null
          ? words
          : `<a href="${escaped(address)}">${words}</a>`;
      },
    );
}

/** The day of a time such as `20230102T101112Z`. */
function dayOf(note: string, name: string): string {
  const time = textIn(note, name).replace(
    /^(\d{4})(\d\d)(\d\d)T(\d\d)(\d\d)(\d\d)Z$/,
    '$1-$2-$3T$4:$5:$6Z',
  );
  return localDay(Date.parse(time));
}

/** The name and the address of each title in all notebooks. */
type Titles = Map<string, string | null>;

type Place = {
  readonly notebook: string;
  readonly origin: number;
  readonly titles: Titles;
};

const keepsText = /\.(?:md|markdown|txt|html?)$/i;

/** The files of a note, with the element that shows each one by its hash. */
function resourcesOf(
  facts: string,
  note: string,
  { notebook, origin }: Place,
): {
  readonly files: readonly SourceFile[];
  readonly elements: ReadonlyMap<string, string>;
} {
  const files: SourceFile[] = [];
  const elements = new Map<string, string>();
  for (const [index, resource] of inside(facts, 'resource').entries()) {
    const [data = ''] = inside(resource, 'data');
    const [, image] = /^image\/([a-z]+)/.exec(textIn(resource, 'mime')) ?? [];
    const given = textIn(resource, 'file-name').replace(/[/\\?#]/g, '-');
    const file =
      image !== undefined && attachmentMediaTypeOf(given) === null
        ? `${given || 'image'}.${image.replace('jpeg', 'jpg')}`
        : given || 'file';
    const place = {
      path: `${folderOf(note)}${String(index + 1)}/${file}`,
      name: `${notebook}/${file}`,
      origin,
    };
    // Base64 needs four letters for three bytes.
    const size = Math.floor(data.length * 0.7);
    if (size > maxPictureBytes) {
      files.push({
        ...place,
        size,
        read: () => Promise.resolve(new Uint8Array()),
      });
      continue;
    }
    const bytes = bytesOfBase64(data);
    files.push(pictureOf(bytes, place));
    const address = escaped(portableRelativePath(note, place.path));
    elements.set(
      md5(bytes),
      image !== undefined
        ? `<img src="${address}" alt="">`
        : keepsText.test(file)
          ? `<a href="${address}">${escaped(file)}</a>`
          : `<span>${escaped(file)}</span>`,
    );
  }
  return { files, elements };
}

const folderOf = (path: string) => path.slice(0, path.lastIndexOf('/') + 1);

/** The text of a note, and the facts beside it. */
function partsOf(xml: string): {
  readonly html: string;
  readonly facts: string;
} {
  const start = xml.indexOf('<content');
  const end = xml.indexOf('</content>');
  if (start < 0 || end < 0) return { html: '', facts: xml };
  const content = xml.slice(start, end);
  const cdata = content.split('<![CDATA[').slice(1);
  const enml =
    cdata.length === 0
      ? decoded(content.replace(/^<content[^>]*>/, ''))
      : cdata.map((part) => part.slice(0, part.lastIndexOf(']]>'))).join('');
  return {
    html: enml
      .replace(/^[\s\S]*?<en-note\b[^>]*>/, '')
      .replace(/<\/en-note>[\s\S]*$/, ''),
    facts: xml.slice(0, start) + xml.slice(end),
  };
}

/** One note, and its files. `number` keeps the paths of two notes apart. */
function filesOfNote(
  xml: string,
  place: Place,
  number: number,
): readonly SourceFile[] {
  const { html, facts } = partsOf(xml);
  const { notebook, origin, titles } = place;
  const title = textIn(facts, 'title');
  const own = storableName(title) ?? 'Untitled';
  const path = `${notebook}/${String(number)}/${own}.md`;
  titles.set(title, titles.has(title) ? null : path);
  const note = { path, name: `${notebook}/${own}.md`, origin };
  const { files, elements } = resourcesOf(facts, path, place);
  const properties = noteProperties({
    labels: inside(facts, 'tag').map(decoded),
    created: dayOf(facts, 'created'),
    edited: dayOf(facts, 'updated'),
    source: textIn(facts, 'source-url'),
  });
  const heading =
    title === '' || title === own ? '' : `<h1>${escaped(title)}</h1>`;
  return [
    {
      ...note,
      // The Markdown is smaller than the HTML, so its own size decides.
      size: Math.min(html.length, markdownLimits.maxInputBytes),
      read: async () => {
        const plain = plainHtml(
          withTasks(withPictures(html, note), facts),
          (hash) => elements.get(hash) ?? null,
          (wanted) => {
            const target = titles.get(wanted);
            return target == null ? null : portableRelativePath(path, target);
          },
        );
        return new TextEncoder().encode(
          properties + (await markdownOfHtml(heading + plain)),
        );
      },
    },
    ...files,
    ...picturesIn(html, note),
  ];
}

/** The files with the notes and the images of each export of Evernote. */
export async function fromEvernote(
  files: readonly SourceFile[],
): Promise<readonly SourceFile[]> {
  const converted: SourceFile[] = [];
  const titles: Titles = new Map();
  for (const file of files) {
    if (!/\.enex$/i.test(file.path)) {
      converted.push(file);
      continue;
    }
    const place = {
      notebook: file.path.replace(/\.enex$/i, ''),
      origin: file.origin,
      titles,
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
