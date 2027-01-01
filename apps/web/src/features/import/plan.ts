/**
 * Where each file of an import goes, before anything is written.
 *
 * The plan is pure: the paths and the sizes of the files, the names that the
 * workspace has, and the choices of the person. The preview shows it and
 * `prepare.ts` follows it.
 */
import {
  attachmentMediaTypeOf,
  maxPathBytes,
  normalizePath,
} from '@tidynotebook/core';
import {
  attachmentsFolder,
  markdownLimits,
  skippedKind,
  missingPicturesPath,
  toolEntry,
} from '@tidynotebook/markdown';
import { counted } from '../../lib/import-result.ts';
import type { SourceFile } from './sources.ts';

/** The largest picture that the workspace takes. */
export const maxPictureBytes = 20 * 1024 * 1024;

export type LeftReason =
  | 'settings'
  | 'kind'
  | 'tasks'
  | 'size'
  | 'name'
  | 'exists'
  | 'damaged'
  | 'pixels'
  | 'limits'
  | 'zip'
  | 'trash'
  | 'word'
  | 'password'
  | 'large'
  | 'no-text';

export type LeftFile = { readonly path: string; readonly reason: LeftReason };

export type PlannedFile = {
  readonly source: SourceFile;
  readonly kind: 'note' | 'picture';
  /** The path in the source, which the links of its notes use. */
  readonly from: string;
  /** The path in the workspace. */
  readonly to: string;
};

/** The files, with the reason of each one that could not come in. */
export function withReasons(
  files: readonly SourceFile[],
  left: readonly LeftFile[],
): readonly SourceFile[] {
  const reasons = new Map(left.map(({ path, reason }) => [path, reason]));
  return files.map((file) => {
    const reason = reasons.get(file.path.normalize('NFC'));
    return file.refused !== undefined ||
      reason === undefined ||
      reason === 'settings' ||
      reason === 'kind' ||
      reason === 'name' ||
      reason === 'exists'
      ? file
      : { ...file, refused: reason };
  });
}

export type ImportChoices = {
  /** The folder that receives everything, or an empty text for none. */
  readonly folder: string;
  /** Whether `folder` is new, and so takes the place of a single top folder. */
  readonly newFolder: boolean;
  readonly sameName: 'keep-both' | 'skip';
};

export type ImportPlan = {
  readonly files: readonly PlannedFile[];
  readonly left: readonly LeftFile[];
  /** The notes and pictures whose name the workspace has already. */
  readonly sameNames: number;
  /**
   * The path in the workspace of each file that a link can open, from its path
   * in the source, for each origin. The files that stay out because their name
   * exists are here too.
   */
  readonly links: ReadonlyMap<number, ReadonlyMap<string, string>>;
  /** Each name in use after the import, in lower case. */
  readonly taken: ReadonlySet<string>;
  /**
   * The paths that make a file stay out, from their lower case. It is empty
   * when the person keeps both files.
   */
  readonly skips: ReadonlyMap<string, string>;
  readonly bytes: number;
};

const manifestPath = '.tidynotebook/manifest.json';
const textEnding = /\.(?:md|markdown|txt)$/i;
const maxSegmentBytes = 200;

/** No path of an archive that the server reads is longer. */
const maxPathLength = 3 * maxPathBytes;

function shortened(name: string): string {
  const { read } = new TextEncoder().encodeInto(
    name,
    new Uint8Array(maxSegmentBytes),
  );
  return name.slice(0, read).trimEnd();
}

/** A path that the workspace can store, or `null` when none is near it. */
export function storablePath(
  path: string,
  kind: 'note' | 'attachment',
): string | null {
  if (path.length > maxPathLength) return null;
  const segments = path.split('/').filter((name) => name !== '');
  if (segments.some((name) => name === '.' || name === '..')) return null;
  const last = segments.length - 1;
  const clean = segments
    .map((segment, index) => {
      const ending =
        index === last ? (/\.[^.]+$/.exec(segment)?.[0] ?? '') : '';
      const name = segment
        .slice(0, segment.length - ending.length)
        .toWellFormed()
        .normalize('NFC')
        .replace(/[\p{Cc}\p{Cf}\u2028\u2029]/gu, '')
        .trim();
      return `${shortened(name) || 'Untitled'}${ending.trim()}`;
    })
    .join('/');
  const stored = normalizePath(clean, kind);
  // The server takes a name such as `.git` as the settings of a tool.
  return stored.ok && !toolEntry(stored.value) ? stored.value : null;
}

/** The folder that a person typed, or `null` when no name is near it. */
export function storableFolder(name: string): string | null {
  const note = storablePath(`${name.trim()}/note.md`, 'note');
  return name.trim() === '' || note === null
    ? null
    : note.slice(0, note.lastIndexOf('/'));
}

/**
 * Gives each path when it is free, or one with a number before its extension,
 * and adds it to the names in use. It gives `null` when the workspace cannot
 * store the new path, because a number makes a path longer.
 */
export function namesFrom(taken: Set<string>): (path: string) => string | null {
  const numbers = new Map<string, number>();
  return (path) => {
    const key = path.toLowerCase();
    const dot = path.lastIndexOf('.');
    let free = path;
    let number = numbers.get(key) ?? 2;
    for (; taken.has(free.toLowerCase()); number += 1)
      free = `${path.slice(0, dot)} ${String(number)}${path.slice(dot)}`;
    numbers.set(key, number);
    const kind = free.endsWith('.md') ? 'note' : 'attachment';
    if (!normalizePath(free, kind).ok) return null;
    taken.add(free.toLowerCase());
    return free;
  };
}

/** The one folder that holds each file, with its slash, or an empty text. */
function topFolder(sources: readonly SourceFile[]): string {
  let top: string | null = null;
  for (const { path: from, name: path = from } of sources) {
    if (toolEntry(path)) continue;
    const own = path.slice(0, path.indexOf('/') + 1);
    if (own === '' || (top !== null && own !== top)) return '';
    top = own;
  }
  return top ?? '';
}

const placeOf = ({ origin, path }: SourceFile) => `${String(origin)}/${path}`;

/** Where an export of this app can name its missing pictures. */
function missingPicturesNotices(
  sources: readonly SourceFile[],
): ReadonlySet<string> {
  return new Set(
    sources.flatMap((source) => {
      const manifest = placeOf(source);
      return manifest.endsWith(`/${manifestPath}`)
        ? [manifest.slice(0, -manifestPath.length) + missingPicturesPath]
        : [];
    }),
  );
}

type Wanted = Omit<PlannedFile, 'to'> & { readonly wanted: string };

/** What one file becomes, or why it stays out. `null` needs no words. */
function wantedOf(
  source: SourceFile,
  folder: string,
  top: string,
  isNotice: boolean,
): Wanted | LeftFile | null {
  const from = source.path.normalize('NFC');
  const left = (reason: LeftReason): LeftFile => ({ path: from, reason });
  if (source.refused !== undefined) return left(source.refused);
  if (from === manifestPath) return null;
  if (toolEntry(from)) return left('settings');
  if (isNotice) return null;
  const named = (source.name ?? source.path).normalize('NFC');
  const inner = named.slice(top.length);
  const inFolder = (path: string) =>
    folder === '' ? path : `${folder}/${path}`;
  if (textEnding.test(named)) {
    if (source.size > markdownLimits.maxInputBytes) return left('size');
    const path = storablePath(
      inFolder(inner.replace(textEnding, '.md')),
      'note',
    );
    return path === null
      ? left('name')
      : { source, kind: 'note', from, wanted: path };
  }
  if (attachmentMediaTypeOf(named) === null) return left('kind');
  if (source.size > maxPictureBytes) return left('size');
  const below = inner.startsWith(attachmentsFolder)
    ? inner.slice(attachmentsFolder.length)
    : inner;
  const path = storablePath(
    `${attachmentsFolder}${inFolder(below)}`,
    'attachment',
  );
  return path === null
    ? left('name')
    : { source, kind: 'picture', from, wanted: path };
}

export function planImport(
  sources: readonly SourceFile[],
  heldPaths: readonly string[],
  { folder, newFolder, sameName }: ImportChoices,
): ImportPlan {
  const held = new Map(heldPaths.map((path) => [path.toLowerCase(), path]));
  const taken = new Set(held.keys());
  const freeName = namesFrom(taken);
  const left: LeftFile[] = [];
  const wanted: Wanted[] = [];
  const top = newFolder ? topFolder(sources).normalize('NFC') : '';
  const notices = missingPicturesNotices(sources);
  for (const source of sources) {
    const next = wantedOf(source, folder, top, notices.has(placeOf(source)));
    if (next === null) continue;
    if ('reason' in next) left.push(next);
    else wanted.push(next);
  }
  const files: PlannedFile[] = [];
  const links = new Map<number, Map<string, string>>();
  let sameNames = 0;
  let bytes = 0;
  // A picture that is in `attachments/` already keeps its name before one that
  // moves there.
  const inPlace = ({ from, wanted: path }: Wanted) => (from === path ? 0 : 1);
  for (const file of wanted.sort((a, b) => inPlace(a) - inPlace(b))) {
    const { wanted: path, ...planned } = file;
    const existing = held.get(path.toLowerCase());
    if (existing !== undefined) sameNames += 1;
    const skipped = existing !== undefined && sameName === 'skip';
    const to = skipped ? existing : freeName(path);
    if (to === null) {
      left.push({ path: file.from, reason: 'name' });
      continue;
    }
    const { origin } = file.source;
    const ofOrigin = links.get(origin) ?? new Map<string, string>();
    links.set(origin, ofOrigin);
    // Two files of one path: a link opens the first one.
    if (!ofOrigin.has(file.from)) ofOrigin.set(file.from, to);
    if (skipped) left.push({ path: file.from, reason: 'exists' });
    else {
      files.push({ ...planned, to });
      bytes += file.source.size;
    }
  }
  const skips = sameName === 'skip' ? held : new Map<string, string>();
  return { files, left, sameNames, links, taken, skips, bytes };
}

const reasonWords: Readonly<Record<LeftReason, string>> = {
  settings: 'settings of an app',
  kind: 'files that a note cannot hold',
  tasks: 'the tasks of an export, which did not open',
  size: 'larger than 1 MB for a note or 20 MB for an image',
  name: 'names that the workspace cannot keep',
  exists: 'names that the workspace has already',
  damaged: 'files that are damaged or not complete',
  pixels: 'images with more than 40 million pixels',
  zip: 'ZIP files that did not open, because they are damaged, have a password or are too large',
  limits:
    'notes with a structure that is too deep or a table that is too large',
  trash: 'notes in the trash of the other app',
  word: 'files in the old format of Word. Save each one as .docx, then import it',
  password:
    'files with a password. Remove the password in the other app, then import again',
  large: 'Word files that are too large to open',
  'no-text':
    'files with no text, or with text only in parts such as the text boxes or comments of Word',
};

/** What stays out of the notes that come in, or an empty text. */
export function extrasLine(files: readonly PlannedFile[]): string {
  const sources = files.map(({ source }) => source);
  const extras = [...new Set(sources.flatMap(({ extras = [] }) => extras))];
  const words = new Intl.ListFormat('en-GB').format(extras);
  return words === ''
    ? ''
    : `${words.charAt(0).toUpperCase()}${words.slice(1)} of Word files do not come in.`;
}

/** The files that stay out, one line for each reason. */
export function leftLines(
  left: readonly LeftFile[],
): readonly { readonly text: string; readonly paths: readonly string[] }[] {
  const groups = Map.groupBy(left, (file) => file.reason);
  return [...groups].map(([reason, files]) => {
    const kinds =
      reason === 'kind'
        ? ` (${[...new Set(files.map((file) => `.${skippedKind(file.path)}`))].sort().slice(0, 12).join(', ')})`
        : '';
    return {
      text: `${counted(files.length, 'file', 'files')}: ${reasonWords[reason]}${kinds}`,
      paths: files.map((file) => file.path),
    };
  });
}
