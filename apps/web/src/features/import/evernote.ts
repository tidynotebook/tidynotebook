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

/** A part of a text holds all of the text in memory, and a copy does not. */
const copied = (text: string) =>
  new TextDecoder().decode(new TextEncoder().encode(text));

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
  const opening = new RegExp(`<${name}(?:\\s[^<>]*)?>`, 'g');
  for (let open = opening.exec(xml); open !== null; open = opening.exec(xml)) {
    const end = xml.indexOf(`</${name}>`, opening.lastIndex);
    if (end < 0) break;
    found.push(xml.slice(opening.lastIndex, end));
    opening.lastIndex = end;
  }
  return found;
}

const textIn = (xml: string, name: string) =>
  copied(decoded(inside(xml, name)[0] ?? '').trim());

/** Each note of the file, and `null` when the file stops before its end. */
async function* notesOf(
  file: Blob,
  signal: AbortSignal | undefined,
): AsyncGenerator<string | null> {
  const reader = file.stream().pipeThrough(new TextDecoderStream()).getReader();
  let parts: string[] = [];
  let tail = '';
  for (;;) {
    signal?.throwIfAborted();
    const { done, value } = await reader.read();
    if (done) break;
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
  const rest = parts.join('') + tail;
  if (/<note[\s>]/.test(rest) || !/<\/en-export\s*>/.test(rest)) yield null;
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
  const opening = /<div\b[^<>]*>/g;
  let end = 0;
  for (let at = opening.exec(html); at !== null; at = opening.exec(html)) {
    if (!/--en-task-group:\s*true/.test(at[0])) continue;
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
  const mark = /<(\/?)div\b([^<>]*)>/g;
  mark.lastIndex = from;
  let open = 1;
  for (let at = mark.exec(html); at !== null; at = mark.exec(html)) {
    if (at[1] === '/') open -= 1;
    else if (at[2]?.endsWith('/') !== true) open += 1;
    if (open === 0) return mark.lastIndex;
  }
  return html.length;
}

/** Replaces each part from an opening to the next `close`. */
function replaceParts(
  html: string,
  opening: RegExp,
  close: string,
  write: (inner: string) => string,
): string {
  const parts: string[] = [];
  let end = 0;
  for (const { 0: open, index } of html.matchAll(opening)) {
    if (index < end) continue;
    const from = index + open.length;
    const to = html.indexOf(close, from);
    if (to < 0) break;
    parts.push(html.slice(end, index), write(html.slice(from, to)));
    end = to + close.length;
  }
  return parts.join('') + html.slice(end);
}

const mediaIn = /<en-media\b([^<>]*)>/g;
const hashIn = (facts: string) =>
  /\bhash\s*=\s*["']([\da-f]{32})["']/i.exec(facts)?.[1]?.toLowerCase() ?? '';

/** The HTML of a note, with plain elements for the ones of Evernote. */
function plainHtml(
  html: string,
  { byHash, tooLarge }: Elements,
  noteAt: (title: string) => string | null,
): string {
  const used = new Set(
    Array.from(html.matchAll(mediaIn), ([, facts = '']) => hashIn(facts)),
  );
  // A guess can show a wrong picture, so the files with no place go to the end.
  const others = [...used].every((hash) => byHash.has(hash))
    ? []
    : [...byHash].flatMap(([hash, { name }]) => (used.has(hash) ? [] : [name]));
  const text = replaceParts(
    html,
    /<en-crypt\b[^<>]*>/g,
    '</en-crypt>',
    () => '(encrypted text, which stays in Evernote)',
  )
    .replace(/<\/en-(?:todo|media)>/g, '')
    .replace(
      mediaIn,
      (_, facts: string) =>
        byHash.get(hashIn(facts))?.shown ??
        '(a file of this note that did not match)',
    )
    .replace(/<en-todo\b([^<>]*)>/g, (_, facts: string) =>
      checkbox(/checked\s*=\s*["']true/.test(facts)),
    );
  const linked = replaceParts(
    text,
    /<a\b[^<>]*href="evernote:[^<>]*>/g,
    '</a>',
    (words) => {
      const title = decoded(words.replace(/<[^<>]*>/g, '')).trim();
      const address = noteAt(title);
      return address === null
        ? words
        : `<a href="${escaped(address)}">${words}</a>`;
    },
  );
  return [
    linked,
    ...[...others, ...tooLarge].map((name) => `<div>${name}</div>`),
  ].join('');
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

/** The HTML that shows each file of a note. */
type Elements = {
  readonly byHash: ReadonlyMap<
    string,
    { readonly shown: string; readonly name: string }
  >;
  /** The names of the files that stay out, whose hash is not known. */
  readonly tooLarge: readonly string[];
};

/** The name of a file, with the ending of its type when it has none. */
function fileName(resource: string): string {
  const [, image = ''] =
    /^image\/([a-z]+)/.exec(textIn(resource, 'mime')) ?? [];
  const given = textIn(resource, 'file-name').replace(/[/\\?#]/g, '-');
  const ending = `.${image.replace('jpeg', 'jpg')}`;
  if (attachmentMediaTypeOf(given) !== null || image === '')
    return given || 'file';
  return attachmentMediaTypeOf(`a${ending}`) === null && given !== ''
    ? given
    : `${given || 'image'}${ending}`;
}

function resourcesOf(
  facts: string,
  note: string,
  { notebook, origin }: Place,
): { readonly files: readonly SourceFile[]; readonly elements: Elements } {
  const files: SourceFile[] = [];
  const byHash = new Map<string, { shown: string; name: string }>();
  const tooLarge: string[] = [];
  for (const [index, resource] of inside(facts, 'resource').entries()) {
    const [data = ''] = inside(resource, 'data');
    const file = fileName(resource);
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
      tooLarge.push(escaped(file));
      continue;
    }
    const bytes = bytesOfBase64(data);
    files.push(pictureOf(bytes, place));
    const address = escaped(portableRelativePath(note, place.path));
    const picture = attachmentMediaTypeOf(file) !== null;
    const name =
      picture || keepsText.test(file)
        ? `<a href="${address}">${escaped(file)}</a>`
        : `<span>${escaped(file)}</span>`;
    byHash.set(md5(bytes), {
      shown: picture ? `<img src="${address}" alt="">` : name,
      name,
    });
  }
  return { files, elements: { byHash, tooLarge } };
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
      .replace(/^[\s\S]*?<en-note\b[^<>]*>/, '')
      .replace(/<\/en-note>[\s\S]*$/, ''),
    facts: xml.slice(0, start) + xml.slice(end),
  };
}

/** The note, which reads its text from the disk of the browser. */
function noteFile(
  note: Pick<SourceFile, 'path' | 'origin'> & { readonly name: string },
  size: number,
  { html, tasks }: { readonly html: Blob; readonly tasks: Blob },
  { start, elements, titles }: NoteFacts,
): SourceFile {
  return {
    ...note,
    // The Markdown is smaller than the HTML, so its own size decides.
    size: Math.min(size, markdownLimits.maxInputBytes),
    read: async () => {
      const [text, facts] = await Promise.all([html.text(), tasks.text()]);
      const markdown = await markdownOfHtml(
        () =>
          start.heading +
          plainHtml(
            withTasks(withPictures(text, note), facts),
            elements,
            (wanted) => {
              const target = titles.get(wanted);
              return target == null
                ? null
                : portableRelativePath(note.path, target);
            },
          ),
      );
      return new TextEncoder().encode(start.properties + markdown);
    },
  };
}

type NoteFacts = {
  readonly start: { readonly properties: string; readonly heading: string };
  readonly elements: Elements;
  readonly titles: Titles;
};

/** One note, and its files. `number` keeps the paths of two notes apart. */
function filesOfNote(
  xml: string,
  place: Place,
  number: number,
): readonly SourceFile[] {
  const { html, facts } = partsOf(xml);
  const { notebook, origin, titles } = place;
  // A task has a title and days too.
  const end = facts.search(/<(?:resource|task)[\s>]/);
  const own = end < 0 ? facts : facts.slice(0, end);
  const title = textIn(own, 'title');
  const stored = storableName(title) ?? 'Untitled';
  const path = `${notebook}/${String(number)}/${stored}.md`;
  titles.set(title, titles.has(title) ? null : path);
  const note = { path, name: `${notebook}/${stored}.md`, origin };
  const { files, elements } = resourcesOf(facts, path, place);
  const properties = noteProperties({
    labels: inside(own, 'tag').map((tag) => copied(decoded(tag))),
    created: dayOf(own, 'created'),
    edited: dayOf(own, 'updated'),
    source: textIn(own, 'source-url'),
  });
  const heading =
    title === '' || title === stored ? '' : `<h1>${escaped(title)}</h1>`;
  const tasks = inside(facts, 'task').map((task) => `<task>${task}</task>`);
  return [
    noteFile(
      note,
      html.length,
      { html: new Blob([html]), tasks: new Blob(tasks) },
      { start: { properties, heading }, elements, titles },
    ),
    ...files,
    ...picturesIn(html, note),
  ];
}

/** The files with the notes and the images of each export of Evernote. */
export async function fromEvernote(
  files: readonly SourceFile[],
  signal?: AbortSignal,
): Promise<readonly SourceFile[]> {
  const converted: SourceFile[] = [];
  const titles: Titles = new Map();
  for (const file of files) {
    if (file.refused !== undefined || !/\.enex$/i.test(file.path)) {
      converted.push(file);
      continue;
    }
    const place = {
      notebook: file.path.replace(/\.enex$/i, ''),
      origin: file.origin,
      titles,
    };
    let number = 0;
    let whole = true;
    for await (const note of notesOf(
      file.file ?? new Blob([await file.read()]),
      signal,
    )) {
      number += 1;
      if (note === null) whole = false;
      else converted.push(...filesOfNote(note, place, number));
    }
    if (!whole) converted.push({ ...file, refused: 'damaged' });
    else if (number === 0) converted.push(file);
  }
  return converted;
}
