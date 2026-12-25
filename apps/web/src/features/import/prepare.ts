/** Builds the archive of a planned import on this device. */
import {
  archiveBytesAllowed,
  archiveEntriesAllowed,
  archiveExpansionAllowed,
  archiveNamesAllowed,
  attachmentExtensions,
  attachmentMediaTypeOf,
} from '@tidynotebook/core';
import {
  convertWikiLinks,
  lineLimits,
  mapRelativeReferences,
  MarkdownLimitError,
  markdownLimits,
  parseMarkdown,
  portableRelativePath,
  utf8Bytes,
  wikiLinkResolver,
  type WikiResolver,
} from '@tidynotebook/markdown';
import { decodeText } from '../../lib/decode-text.ts';
import { partsOf } from './markdown-parts.ts';
import { maxPicturePixels, pictureFacts } from './picture-facts.ts';
import {
  namesFrom,
  type ImportPlan,
  type LeftFile,
  type LeftReason,
  type PlannedFile,
} from './plan.ts';
import { ZipRefusedError } from './zip-reader.ts';
import {
  packBytes,
  packedWell,
  writeZip,
  type PackedFile,
} from './zip-writer.ts';

export type PreparedImport = {
  readonly archive: Blob;
  readonly notes: number;
  readonly pictures: number;
  readonly left: readonly LeftFile[];
};

const mayLink = /\[\[|\]\(\s*<?(?!https?:|#)|\]:|<(?:a|img)\s/i;

/**
 * The text of a note with its links at the paths of the workspace.
 *
 * `links` has each file that a link of the note can open. A link to anything
 * else stays as the person wrote it, because no path is known for it.
 */
export function linkedText(
  text: string,
  { from, to }: Pick<PlannedFile, 'from' | 'to'>,
  links: ReadonlyMap<string, string>,
  resolve: WikiResolver,
): string {
  if (!mayLink.test(text)) return text;
  try {
    const linked = mapRelativeReferences(
      convertWikiLinks(text, from, resolve).text,
      from,
      (path, fragment) => {
        const target = links.get(path);
        if (target === undefined) return null;
        const next = portableRelativePath(to, target);
        return next === portableRelativePath(from, path)
          ? null
          : `${next}${fragment}`;
      },
    ).text;
    return utf8Bytes(linked) <= markdownLimits.maxInputBytes ? linked : text;
  } catch {
    return text;
  }
}

const maxDrawMs = 10_000;

/**
 * Whether the browser can draw a picture. The server refuses a whole import
 * for one picture that it cannot read.
 *
 * A small file can need minutes of work, and nothing can stop a drawing. So a
 * slow one counts as damaged, and a stop of the import does not wait for it.
 */
export async function drawable(
  picture: Blob,
  signal: AbortSignal,
): Promise<boolean> {
  const drawing = createImageBitmap(picture, {
    resizeWidth: 1,
    resizeHeight: 1,
  }).then(
    (drawn) => {
      drawn.close();
      return true;
    },
    () => false,
  );
  const settled = new AbortController();
  const ended = new Promise<boolean>((resolve) => {
    const timer = setTimeout(() => resolve(false), maxDrawMs);
    const stop = () => resolve(false);
    signal.addEventListener('abort', stop, { signal: settled.signal });
    if (signal.aborted) stop();
    settled.signal.addEventListener('abort', () => clearTimeout(timer));
  });
  try {
    return await Promise.race([drawing, ended]);
  } finally {
    settled.abort();
  }
}

/** Whether the server can parse a note. */
function parses(text: string): boolean {
  try {
    parseMarkdown(text);
    return true;
  } catch (error) {
    if (error instanceof MarkdownLimitError) return false;
    throw error;
  }
}

/** The parts of a note that its source divided. */
function* partsAt(text: string, breaks: readonly number[]) {
  for (const [index, from] of [0, ...breaks].entries())
    yield { text: text.slice(from, breaks[index]), isRead: false };
}

/** The names of the pictures whose ending changes. */
function changedNames({
  files,
  links,
  taken,
  skips,
}: ImportPlan): (path: string) => string | null {
  if (skips.size === 0) return namesFrom(new Set(taken));
  // The names of the workspace stay free here, so that a picture of an earlier
  // import finds its name again and stays out.
  const own = [
    ...files.map((file) => file.to),
    ...[...links.values()].flatMap((paths) => [...paths.values()]),
  ];
  return namesFrom(new Set(own.map((path) => path.toLowerCase())));
}

export const tooLarge =
  'These files are too large for one import. Import one folder at a time.';

/** Whether an archive is inside the bounds of the server. */
function serverTakes(archive: Blob, files: readonly PackedFile[]): boolean {
  let bytes = 0;
  let names = 0;
  for (const { path, size } of files) {
    bytes += size;
    names += utf8Bytes(path);
  }
  return (
    archiveEntriesAllowed(files.length) &&
    archiveBytesAllowed(archive.size) &&
    archiveExpansionAllowed(bytes, archive.size) &&
    archiveNamesAllowed(names)
  );
}

function withExtensionOf(path: string, type: string): string {
  const extension = Object.entries(attachmentExtensions).find(
    ([, candidate]) => candidate === type,
  )?.[0];
  return `${path.slice(0, path.lastIndexOf('.'))}.${extension ?? ''}`;
}

export async function prepareImport(
  plan: ImportPlan,
  signal: AbortSignal,
  onProgress: (done: number, total: number) => void,
  draws: typeof drawable = drawable,
): Promise<PreparedImport> {
  const left: LeftFile[] = [...plan.left];
  const packed: PackedFile[] = [];
  const links = new Map(
    [...plan.links].map(([origin, paths]) => [origin, new Map(paths)]),
  );
  const nameFor = changedNames(plan);
  let done = 0;
  let pause = performance.now();
  const breathe = async (): Promise<void> => {
    if (performance.now() - pause <= 50) return;
    await new Promise((resolve) => setTimeout(resolve));
    signal.throwIfAborted();
    pause = performance.now();
  };

  async function each(
    kind: PlannedFile['kind'],
    pack: (
      file: PlannedFile,
      bytes: Uint8Array<ArrayBuffer>,
    ) => Promise<PackedFile | LeftReason>,
  ): Promise<number> {
    const before = packed.length;
    for (const file of plan.files) {
      if (file.kind !== kind) continue;
      signal.throwIfAborted();
      const result = await file.source
        .read()
        .then((bytes) => pack(file, bytes))
        .catch((error: unknown): LeftReason => {
          // A file that the archive or the disk cannot give stays out alone.
          if (error instanceof ZipRefusedError || error instanceof DOMException)
            return 'damaged';
          if (error instanceof MarkdownLimitError) return 'limits';
          throw error;
        });
      if (typeof result === 'string')
        left.push({ path: file.from, reason: result });
      else packed.push(result);
      done += 1;
      onProgress(done, plan.files.length);
      await breathe();
    }
    return packed.length - before;
  }

  const pictures = await each('picture', async (file, bytes) => {
    const facts = pictureFacts(bytes);
    if (facts === null) return 'damaged';
    if (facts.pixels > maxPicturePixels) return 'pixels';
    const { entry, origin, file: onDisk } = file.source;
    const picture = onDisk ?? new Blob([bytes], { type: facts.type });
    if (!(await draws(picture, signal))) return 'damaged';
    let path = file.to;
    if (attachmentMediaTypeOf(path) !== facts.type) {
      const name = nameFor(withExtensionOf(path, facts.type));
      if (name === null) return 'name';
      const existing = plan.skips.get(name.toLowerCase());
      path = existing ?? name;
      const paths = links.get(origin);
      if (paths?.get(file.from) === file.to) paths.set(file.from, path);
      if (existing !== undefined) return 'exists';
    }
    return entry !== undefined && packedWell(entry.size, entry.packed)
      ? { ...entry, path }
      : packBytes(path, bytes, false, picture);
  });

  const resolvers = new Map(
    [...links].map(([origin, paths]) => [
      origin,
      wikiLinkResolver([...paths.keys()]),
    ]),
  );
  const notes = await each('note', async (file, bytes) => {
    const { text, exact } = decodeText(bytes);
    if (utf8Bytes(text) > markdownLimits.maxInputBytes) return 'size';
    if (text.includes('\0')) return 'damaged';
    const { entry, origin, breaks } = file.source;
    const parts: string[] = [];
    for await (const { text: part, isRead } of breaks === undefined
      ? partsOf(text, breathe)
      : partsAt(text, breaks)) {
      const linked = linkedText(
        part,
        file,
        links.get(origin) ?? new Map(),
        resolvers.get(origin) ?? (() => null),
      );
      if (!(isRead && linked === part) && !parses(linked)) return 'limits';
      parts.push(linked);
      await breathe();
    }
    const next = parts.join('');
    if (utf8Bytes(next) > markdownLimits.maxInputBytes) return 'size';
    if (parts.length > 1 && lineLimits(next.split('\n')) === 'outside')
      return 'limits';
    return entry !== undefined &&
      exact &&
      next === text &&
      packedWell(entry.size, entry.packed)
      ? { ...entry, path: file.to }
      : packBytes(file.to, new TextEncoder().encode(next), true);
  });
  const archive = writeZip(packed);
  if (!serverTakes(archive, packed)) throw new Error(tooLarge);
  return { archive, notes, pictures, left };
}
