/**
 * The notes from a backup of Bear, and from the TextBundle files of any app.
 *
 * A bundle is a folder with the text of one note, its files in `assets/` and
 * the facts about it in `info.json`. A backup of Bear is a ZIP file of bundles.
 */
import {
  mapRelativeReferences,
  portableRelativePath,
  readTag,
} from '@tidynotebook/markdown';
import { decodeText } from '../../lib/decode-text.ts';
import { codeReader } from './code-reader.ts';
import { localDay, noteProperties } from './note-properties.ts';
import type { SourceFile } from './sources.ts';

/** The folder of a bundle, and the file in it. */
const inBundle = /^(.+)\.textbundle\/(.+)$/i;
const textFile = /^text\.(?:md|markdown|txt)$/i;

/** The lists of the tags beside the notes of a backup. */
const ownLists = /(?:^|\/)(?:tags|backup)\.json$/;
const maxFactsBytes = 1024 * 1024;

type Facts = Readonly<Record<string, unknown>>;

const isFacts = (value: unknown): value is Facts =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/** What Bear says about a note, or `null` for a bundle of another app. */
async function factsOf(file: SourceFile | undefined): Promise<Facts | null> {
  if (file === undefined || file.size > maxFactsBytes) return null;
  try {
    const info: unknown = JSON.parse(decodeText(await file.read()).text);
    const facts = isFacts(info) ? info['net.shinyfrog.bear'] : undefined;
    return isFacts(facts) ? facts : null;
  } catch {
    return null;
  }
}

/** Bear writes 1 and 0, and `true` is the same in another version. */
const isOn = (facts: Facts | null, name: string) =>
  facts?.[name] === 1 || facts?.[name] === true;

function dayOf(facts: Facts, name: string): string {
  const value = facts[name];
  return typeof value === 'string' ? localDay(Date.parse(value)) : '';
}

const inlineCode = /(``.*?``|`[^`]*`)/;
const sizeOfImage = /(?<=\))<!--\s*\{[^{}]{0,200}\}\s*-->/g;
const underline = /(?<![~\\\w/])~(?![\s~])([^~\n]{1,1000}?)(?<!\s)~(?![~\w])/g;
const closedTag =
  /(?<!\S)#(?![\s#])([^#\n]{0,100}[^\s#\\])#(?![\p{L}\p{N}#])/gu;
const noteLink = /\[\[([^[\]|#]{1,500})(\|[^[\]]{1,500})?\]\]/g;

/** The signs of Bear that this app writes in a different way. */
function plainLine(line: string, titles: ReadonlySet<string>): string {
  return line
    .split(inlineCode)
    .map((part, index) =>
      index % 2 === 1
        ? part
        : part
            .replace(sizeOfImage, '')
            .replace(underline, '<u>$1</u>')
            .replace(closedTag, (whole, words: string) => {
              const tag = readTag(words.trim().replace(/\s+/g, '-'));
              return tag === null ? whole : `#${tag.name}`;
            })
            .replace(noteLink, (whole, target: string, alias = '') => {
              const slash = target.indexOf('/');
              const title = target.slice(0, slash).trim();
              return slash < 0 ||
                titles.has(target.trim()) ||
                !titles.has(title)
                ? whole
                : `[[${title}#${target.slice(slash + 1).trim()}${String(alias)}]]`;
            }),
    )
    .join('');
}

function plainText(text: string, titles: ReadonlySet<string>): string {
  const inCode = codeReader();
  return text
    .split('\n')
    .map((line) => (inCode(line) ? line : plainLine(line, titles)))
    .join('\n');
}

type Bundle = { text?: SourceFile; info?: SourceFile };

/** The folder of a backup, whose name is a date, gets the name of the app. */
const placeOf = (path: string) => path.replace(/^[^/]+\.bear2?bk\//i, 'Bear/');

const nameOf = (path: string) => path.slice(path.lastIndexOf('/') + 1);

/** The names of the notes, and the path of each file. */
type Known = {
  readonly titles: ReadonlySet<string>;
  readonly paths: ReadonlySet<string>;
};

function noteOf(
  text: SourceFile,
  bundle: string,
  facts: Facts | null,
  { titles, paths }: Known,
): SourceFile {
  const path = `${bundle}.md`;
  const place = placeOf(path);
  const name = nameOf(place);
  const folder = place.slice(0, place.length - name.length);
  const properties =
    facts === null
      ? ''
      : noteProperties({
          labels: [],
          created: dayOf(facts, 'creationDate'),
          edited: dayOf(facts, 'modificationDate'),
          pinned: isOn(facts, 'pinned'),
        });
  return {
    path,
    name: isOn(facts, 'archived') ? `${folder}Archive/${name}` : place,
    origin: text.origin,
    size: text.size,
    read: async () => {
      const source = decodeText(await text.read()).text.replace(/^\uFEFF/, '');
      const own = facts === null ? source : plainText(source, titles);
      const linked = own.includes('assets/')
        ? mapRelativeReferences(own, text.path, (target, fragment) =>
            paths.has(target)
              ? `${portableRelativePath(path, target)}${fragment}`
              : null,
          ).text
        : own;
      return new TextEncoder().encode(
        /^---\r?\n/.test(linked) ? linked : properties + linked,
      );
    },
  };
}

/** The files with one Markdown note for each bundle. */
export async function fromBear(
  files: readonly SourceFile[],
): Promise<readonly SourceFile[]> {
  const bundles = new Map<string, Bundle>();
  for (const file of files) {
    const [, folder = '', inner = ''] = inBundle.exec(file.path) ?? [];
    const bundle = bundles.get(folder) ?? {};
    if (textFile.test(inner)) bundle.text ??= file;
    else if (inner === 'info.json') bundle.info = file;
    else continue;
    bundles.set(folder, bundle);
  }
  const notes = new Map<string, { text: SourceFile; facts: Facts | null }>();
  for (const [folder, { text, info }] of bundles)
    if (text !== undefined)
      notes.set(folder, { text, facts: await factsOf(info) });
  if (notes.size === 0) return files;
  const backup = [...notes.values()].some(({ facts }) => facts !== null);
  const known = {
    titles: new Set([...notes.keys()].map(nameOf)),
    paths: new Set(files.map(({ path }) => path)),
  };

  return files.flatMap((file): readonly SourceFile[] => {
    const [, folder = '', inner = ''] = inBundle.exec(file.path) ?? [];
    const note = notes.get(folder);
    if (note === undefined)
      return backup && ownLists.test(file.path) ? [] : [file];
    const { text, facts } = note;
    if (inner === 'info.json') return [];
    const refused = isOn(facts, 'trashed')
      ? 'trash'
      : isOn(facts, 'encrypted')
        ? 'password'
        : undefined;
    const name = `${placeOf(folder)}/${inner.replace(/^assets\//, '')}`;
    if (refused !== undefined)
      return [
        {
          ...file,
          ...(file === text ? { path: `${folder}.md` } : {}),
          refused,
        },
      ];
    return [
      file === text ? noteOf(text, folder, facts, known) : { ...file, name },
    ];
  });
}
