/**
 * The notes of Google Keep, from an export of Google Takeout.
 *
 * Takeout gives each note two times, as JSON and as HTML, beside its images.
 * The JSON holds everything, so the HTML goes away. The name of the folder is
 * in the language of the person, so the content of the JSON file tells that it
 * is a note.
 */
import { attachmentMediaTypeOf } from '@tidynotebook/core';
import { portableRelativePath } from '@tidynotebook/markdown';
import { decodeText } from '../../lib/decode-text.ts';
import { storableName } from '../../lib/shared-text.ts';
import { localDay, noteProperties } from './note-properties.ts';
import type { SourceFile } from './sources.ts';

/** No note of Keep is near this size. */
const maxNoteBytes = 1024 * 1024;

type Fields = Readonly<Record<string, unknown>>;

function isFields(value: unknown): value is Fields {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function textOf(fields: Fields, name: string): string {
  const value = fields[name];
  return typeof value === 'string' ? value : '';
}

function listOf(fields: Fields, name: string): readonly Fields[] {
  const value = fields[name];
  return Array.isArray(value) ? value.filter(isFields) : [];
}

async function readNote(file: SourceFile): Promise<Fields | null> {
  if (!file.path.endsWith('.json') || file.size > maxNoteBytes) return null;
  try {
    const value: unknown = JSON.parse(decodeText(await file.read()).text);
    return isFields(value) &&
      'userEditedTimestampUsec' in value &&
      'isTrashed' in value
      ? value
      : null;
  } catch {
    return null;
  }
}

const dayOf = (note: Fields, name: string) =>
  localDay(Number(note[name]) / 1000);

/** The text of Keep has no HTML, so a word such as `<b>` stays visible. */
const plain = (text: string) => text.replace(/<(?=[a-z!/?])/gi, '\\<');
const label = (text: string) =>
  plain(text.replace(/\s+/g, ' ').trim()).replace(/[[\]]/g, '\\$&');

/** The saved links that the text does not show in full. */
function linksOf(note: Fields, text: string): readonly string[] {
  const shown = new Set(
    Array.from(text.matchAll(/https?:\/\/[^\s<>"]+/g), ([url]) => url),
  );
  const links = listOf(note, 'annotations').flatMap((annotation) => {
    const url = textOf(annotation, 'url');
    const title = label(textOf(annotation, 'title'));
    const about = plain(textOf(annotation, 'description').trim());
    if (!/^https?:\/\/[^\s<>]+$/.test(url)) return [];
    if (title === '' && about === '') return shown.has(url) ? [] : [`<${url}>`];
    const link = title === '' ? `<${url}>` : `[${title}](<${url}>)`;
    return [about === '' ? link : `${link}\n\n${about}`];
  });
  return [...new Set(links)];
}

/** The text of one note. `fileAt` gives the path of an attachment. */
function markdownOf(
  note: Fields,
  path: string,
  heading: string,
  fileAt: (name: string) => string | undefined,
): string {
  const text = textOf(note, 'textContent').replace(/\r\n?/g, '\n').trim();
  const items = listOf(note, 'listContent').flatMap((item) => {
    const words = textOf(item, 'text').replace(/\s+/g, ' ').trim();
    return words === ''
      ? []
      : [`- [${item['isChecked'] === true ? 'x' : ' '}] ${plain(words)}`];
  });
  const attachments = attachmentsOf(note).map((name) => {
    const target = fileAt(name);
    return target === undefined || attachmentMediaTypeOf(target) === null
      ? label(name)
      : `![](${portableRelativePath(path, target)})`;
  });
  const blocks = [
    heading === '' ? '' : `# ${label(heading)}`,
    plain(text),
    items.join('\n'),
    ...linksOf(note, text),
    ...attachments,
  ].filter((block) => block !== '');
  const properties = noteProperties({
    labels: listOf(note, 'labels').map((own) => textOf(own, 'name')),
    created: dayOf(note, 'createdTimestampUsec'),
    edited: dayOf(note, 'userEditedTimestampUsec'),
    pinned: note['isPinned'] === true,
  });
  return `${properties}${blocks.join('\n\n')}\n`;
}

const attachmentsOf = (note: Fields) =>
  listOf(note, 'attachments')
    .map((attachment) => textOf(attachment, 'filePath'))
    .filter((name) => name !== '');

const folderOf = (path: string) => path.slice(0, path.lastIndexOf('/') + 1);
const withoutEnding = (path: string) => path.replace(/\.[^./]+$/, '');

/** The files of one archive, with one Markdown note for each note of Keep. */
export async function fromKeep(
  files: readonly SourceFile[],
): Promise<readonly SourceFile[]> {
  const notes = new Map<SourceFile, Fields>();
  for (const file of files) {
    const note = await readNote(file);
    if (note !== null) notes.set(file, note);
  }
  if (notes.size === 0) return files;

  const folders = new Set<string>();
  const pages = new Set<string>();
  for (const { path } of notes.keys()) {
    folders.add(folderOf(path));
    pages.add(`${withoutEnding(path)}.html`);
  }
  const attached = new Map<string, string>();
  for (const { path } of files) {
    if (!folders.has(folderOf(path))) continue;
    if (/\.(?:html|json|txt)$/.test(path)) continue;
    attached.set(path, path);
    // The JSON can say `.jpeg` for an image that Takeout named `.jpg`.
    attached.set(withoutEnding(path), path);
  }
  const fileOf = (path: string, name: string) => {
    const wanted = `${folderOf(path)}${name}`;
    return attached.get(wanted) ?? attached.get(withoutEnding(wanted));
  };
  const used = new Map<string, boolean>();
  for (const [{ path }, note] of notes)
    for (const name of attachmentsOf(note)) {
      const target = fileOf(path, name);
      if (target !== undefined)
        used.set(
          target,
          used.get(target) === true || note['isTrashed'] !== true,
        );
    }

  return files.flatMap((file): readonly SourceFile[] => {
    const { origin, path } = file;
    // The list of the files of the export.
    if (/(?:^|\/)archive_browser\.html$/.test(path)) return [];
    const folder = folderOf(path);
    if (!folders.has(folder)) return [file];
    if (pages.has(path) || path === `${folder}Labels.txt`) return [];
    // The folder `Takeout` around the notes says nothing to the person.
    const place = folder.replace(/^.*\/(?=[^/]+\/$)/, '');
    const name = `${place}${path.slice(folder.length)}`;
    const note = notes.get(file);
    if (note?.['isTrashed'] === true || used.get(path) === false)
      return [{ ...file, name, refused: 'trash' }];
    if (note === undefined) return [{ ...file, name }];

    const title = textOf(note, 'title').trim();
    const first =
      textOf(note, 'textContent')
        .split('\n')
        .find((line) => line.trim() !== '') ?? '';
    const own =
      storableName(title) ??
      storableName(first) ??
      `Note ${dayOf(note, 'createdTimestampUsec')}`.trim();
    const bytes = new TextEncoder().encode(
      markdownOf(note, path, title === own ? '' : title, (wanted) =>
        fileOf(path, wanted),
      ),
    );
    return [
      {
        path,
        name: `${place}${note['isArchived'] === true ? 'Archive/' : ''}${own}.md`,
        origin,
        size: bytes.length,
        read: () => Promise.resolve(bytes),
      },
    ];
  });
}
