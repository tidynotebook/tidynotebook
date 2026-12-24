/**
 * Where each file of an import goes, before anything is written.
 *
 * The plan is pure: the paths and the sizes of the files, the names that the
 * workspace has, and the choices of the person. The preview shows it and
 * `prepare.ts` follows it.
 */
import { attachmentMediaTypeOf, normalizePath } from '@tidynotebook/core';
import {
  attachmentsFolder,
  markdownLimits,
  skippedKind,
  toolEntry,
} from '@tidynotebook/markdown';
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
  | 'limits';

export type LeftFile = { readonly path: string; readonly reason: LeftReason };

export type PlannedFile = {
  readonly source: SourceFile;
  readonly kind: 'note' | 'picture';
  /** The path in the source, which the links of its notes use. */
  readonly from: string;
  /** The path in the workspace. */
  readonly to: string;
};

export type ImportChoices = {
  /** The folder that receives everything, or an empty text for none. */
  readonly folder: string;
  readonly sameName: 'keep-both' | 'skip';
};

export type ImportPlan = {
  readonly files: readonly PlannedFile[];
  readonly left: readonly LeftFile[];
  /** The notes and pictures whose name the workspace has already. */
  readonly sameNames: number;
  /** Each path of the source that has another path in the workspace. */
  readonly moved: ReadonlyMap<string, string>;
  /** Whether the archive of the person can go on with its own paths. */
  readonly unchanged: boolean;
};

const tasksPath = '.tidynotebook/tasks.json';
const manifestPath = '.tidynotebook/manifest.json';
const textEnding = /\.(?:md|markdown|txt)$/i;
const maxSegmentBytes = 200;

function shortened(name: string): string {
  let short = name;
  while (new TextEncoder().encode(short).length > maxSegmentBytes)
    short = Array.from(short).slice(0, -1).join('');
  return short;
}

/** A path that the workspace can store, or `null` when none is near it. */
export function storablePath(
  path: string,
  kind: 'note' | 'attachment',
): string | null {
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
  return stored.ok ? stored.value : null;
}

/** The first free path, with a number before its extension. */
function freePath(path: string, taken: ReadonlySet<string>): string {
  const dot = path.lastIndexOf('.');
  for (let number = 2; ; number += 1) {
    const next = `${path.slice(0, dot)} ${String(number)}${path.slice(dot)}`;
    if (!taken.has(next.toLowerCase())) return next;
  }
}

type Wanted = Omit<PlannedFile, 'to'> & { readonly wanted: string };

/** What one file becomes, or why it stays out. `null` needs no words. */
function wantedOf(
  source: SourceFile,
  folder: string,
): Wanted | LeftFile | null {
  const from = source.path.normalize('NFC');
  const left = (reason: LeftReason): LeftFile => ({ path: from, reason });
  if (from === manifestPath) return null;
  if (from === tasksPath) return left('tasks');
  if (toolEntry(from)) return left('settings');
  const inFolder = (path: string) =>
    folder === '' ? path : `${folder}/${path}`;
  if (textEnding.test(from)) {
    if (source.size > markdownLimits.maxInputBytes) return left('size');
    const path = storablePath(from.replace(textEnding, '.md'), 'note');
    return path === null
      ? left('name')
      : { source, kind: 'note', from, wanted: inFolder(path) };
  }
  if (attachmentMediaTypeOf(from) === null) return left('kind');
  if (source.size > maxPictureBytes) return left('size');
  const path = storablePath(from, 'attachment');
  if (path === null) return left('name');
  const below = path.startsWith(attachmentsFolder)
    ? path.slice(attachmentsFolder.length)
    : path;
  return {
    source,
    kind: 'picture',
    from,
    wanted: `${attachmentsFolder}${inFolder(below)}`,
  };
}

export function planImport(
  sources: readonly SourceFile[],
  heldPaths: readonly string[],
  { folder, sameName }: ImportChoices,
): ImportPlan {
  const held = new Set(heldPaths.map((path) => path.toLowerCase()));
  const taken = new Set(held);
  const left: LeftFile[] = [];
  const wanted: Wanted[] = [];
  for (const source of sources) {
    const next = wantedOf(source, folder);
    if (next === null) continue;
    if ('reason' in next) left.push(next);
    else wanted.push(next);
  }
  const files: PlannedFile[] = [];
  const moved = new Map<string, string>();
  let sameNames = 0;
  let unchanged = folder === '';
  // A picture that is in `attachments/` already keeps its name before one that
  // moves there.
  const inPlace = ({ from, wanted: path }: Wanted) => (from === path ? 0 : 1);
  for (const file of wanted.sort((a, b) => inPlace(a) - inPlace(b))) {
    const { wanted: path, ...planned } = file;
    const exists = held.has(path.toLowerCase());
    if (exists) sameNames += 1;
    const skipped = exists && sameName === 'skip';
    const to =
      skipped || !taken.has(path.toLowerCase()) ? path : freePath(path, taken);
    taken.add(to.toLowerCase());
    if (to !== file.from) moved.set(file.from, to);
    // The server moves a picture to `attachments/` by the same rule.
    if (
      skipped ||
      (to !== file.from &&
        !(file.kind === 'picture' && to === `${attachmentsFolder}${file.from}`))
    )
      unchanged = false;
    if (skipped) left.push({ path: file.from, reason: 'exists' });
    else files.push({ ...planned, to });
  }
  return { files, left, sameNames, moved, unchanged };
}

const reasonWords: Readonly<Record<LeftReason, string>> = {
  settings: 'settings of an app',
  kind: 'files that a note cannot hold',
  tasks: 'the to-dos of an export',
  size: 'too large: a note can have 1 MB and an image 20 MB',
  name: 'names that the workspace cannot keep',
  exists: 'names that the workspace has already',
  damaged: 'damaged files',
  pixels: 'images with more than 40 million pixels',
  limits: 'notes with a structure that is too deep',
};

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
      text: `${String(files.length)} · ${reasonWords[reason]}${kinds}`,
      paths: files.map((file) => file.path),
    };
  });
}
