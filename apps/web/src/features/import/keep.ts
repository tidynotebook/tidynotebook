/**
 * The notes of Google Keep, from an export of Google Takeout.
 *
 * Takeout gives each note two times, as JSON and as HTML, beside its images.
 * The JSON holds everything, so the HTML goes away. The name of the folder is
 * in the language of the person, so a note is known by its two files and its
 * content.
 */
import { portableRelativePath, readTag } from '@tidynotebook/markdown';
import { decodeText } from '../../lib/decode-text.ts';
import { storableName } from '../../lib/shared-text.ts';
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
  try {
    const value: unknown = JSON.parse(decodeText(await file.read()).text);
    return isFields(value) && 'userEditedTimestampUsec' in value ? value : null;
  } catch {
    return null;
  }
}

function dayOf(note: Fields): string {
  const microseconds = Number(
    note['createdTimestampUsec'] ?? note['userEditedTimestampUsec'],
  );
  const date = new Date(microseconds / 1000);
  return microseconds > 0 && !Number.isNaN(date.getTime())
    ? date.toISOString().slice(0, 10)
    : '';
}

function properties(note: Fields): string {
  const tags = listOf(note, 'labels')
    .map((label) => textOf(label, 'name').trim())
    .filter((label) => label !== '')
    .map(
      (label) =>
        readTag(label.replace(/\s+/g, '-'))?.name ?? JSON.stringify(label),
    );
  const day = dayOf(note);
  const lines = [
    ...(tags.length === 0 ? [] : ['tags:', ...tags.map((tag) => `  - ${tag}`)]),
    ...(day === '' ? [] : [`created: ${day}`]),
  ];
  return lines.length === 0 ? '' : `---\n${lines.join('\n')}\n---\n\n`;
}

/** The text of one note. `imageOf` gives the address of an image. */
function markdownOf(
  note: Fields,
  heading: string,
  imageOf: (name: string) => string | null,
): string {
  const text = textOf(note, 'textContent').replace(/\r\n?/g, '\n').trim();
  const items = listOf(note, 'listContent').map(
    (item) =>
      `- [${item['isChecked'] === true ? 'x' : ' '}] ${textOf(item, 'text').replace(/\s+/g, ' ').trim()}`,
  );
  const links = listOf(note, 'annotations')
    .map((annotation) => textOf(annotation, 'url'))
    .filter((url) => /^https?:\/\/\S+$/.test(url) && !text.includes(url));
  const images = listOf(note, 'attachments')
    .map((attachment) => imageOf(textOf(attachment, 'filePath')))
    .filter((address) => address !== null)
    .map((address) => `![](${address})`);
  const blocks = [
    heading === '' ? '' : `# ${heading}`,
    text,
    items.join('\n'),
    [...new Set(links)].map((url) => `<${url}>`).join('\n\n'),
    images.join('\n\n'),
  ].filter((block) => block !== '');
  return `${properties(note)}${blocks.join('\n\n')}\n`;
}

const keyOf = (origin: number, path: string) => `${String(origin)}:${path}`;
const folderOf = (path: string) => path.slice(0, path.lastIndexOf('/') + 1);
const withoutEnding = (path: string) => path.replace(/\.[^./]+$/, '');

/** The files with one Markdown note for each note of Keep. */
export async function fromKeep(
  files: readonly SourceFile[],
): Promise<readonly SourceFile[]> {
  const pages = new Set(
    files
      .filter(({ path }) => path.endsWith('.html'))
      .map(({ origin, path }) => keyOf(origin, withoutEnding(path))),
  );
  const notes = new Map<SourceFile, Fields>();
  for (const file of files) {
    if (
      !file.path.endsWith('.json') ||
      file.size > maxNoteBytes ||
      !pages.has(keyOf(file.origin, withoutEnding(file.path)))
    )
      continue;
    const note = await readNote(file);
    if (note !== null) notes.set(file, note);
  }
  if (notes.size === 0) return files;

  const folders = new Set<string>();
  const converted = new Set<string>();
  for (const { origin, path } of notes.keys()) {
    folders.add(keyOf(origin, folderOf(path)));
    converted.add(keyOf(origin, `${withoutEnding(path)}.html`));
  }
  const images = new Map<string, string>();
  for (const { origin, path } of files) {
    if (!folders.has(keyOf(origin, folderOf(path)))) continue;
    if (/\.(?:html|json|txt)$/.test(path)) continue;
    images.set(keyOf(origin, path), path);
    // The JSON can say `.jpeg` for an image that Takeout named `.jpg`.
    images.set(keyOf(origin, withoutEnding(path)), path);
  }

  return files.flatMap((file): readonly SourceFile[] => {
    const { origin, path } = file;
    const folder = folderOf(path);
    if (
      converted.has(keyOf(origin, path)) ||
      (folders.has(keyOf(origin, folder)) && path === `${folder}Labels.txt`)
    )
      return [];
    if (!folders.has(keyOf(origin, folder))) return [file];
    // The folder `Takeout` around the notes says nothing to the person.
    const place = folder.replace(/^.*\/(?=[^/]+\/$)/, '');
    const name = `${place}${path.slice(folder.length)}`;
    const note = notes.get(file);
    if (note === undefined) return [{ ...file, name }];
    if (note['isTrashed'] === true)
      return [{ ...file, name, refused: 'trash' }];

    const title = textOf(note, 'title').trim();
    const first =
      textOf(note, 'textContent')
        .split('\n')
        .find((line) => line.trim() !== '') ?? '';
    const own =
      storableName(title) ??
      storableName(first) ??
      `Note ${dayOf(note)}`.trim();
    const bytes = new TextEncoder().encode(
      markdownOf(note, title === own ? '' : title, (image) => {
        const target =
          images.get(keyOf(origin, `${folder}${image}`)) ??
          images.get(keyOf(origin, `${folder}${withoutEnding(image)}`));
        return target === undefined ? null : portableRelativePath(path, target);
      }),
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
