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
  mapRelativeReferences,
  markdownLimits,
  portableRelativePath,
  utf8Bytes,
  wikiLinkResolver,
  withinParseLimits,
  type WikiResolver,
} from '@tidynotebook/markdown';
import { decodeText } from '../../lib/decode-text.ts';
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

/**
 * Whether the browser can draw a picture. The server refuses a whole import
 * for one picture that it cannot read.
 */
async function drawable(bytes: Uint8Array<ArrayBuffer>, type: string) {
  try {
    const drawn = await createImageBitmap(new Blob([bytes], { type }), {
      resizeWidth: 1,
      resizeHeight: 1,
    });
    drawn.close();
    return true;
  } catch {
    return false;
  }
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
  const freeName = namesFrom(new Set(plan.taken));
  let done = 0;
  let pause = performance.now();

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
          throw error;
        });
      if (typeof result === 'string')
        left.push({ path: file.from, reason: result });
      else packed.push(result);
      done += 1;
      onProgress(done, plan.files.length);
      if (performance.now() - pause > 50) {
        await new Promise((resolve) => setTimeout(resolve));
        pause = performance.now();
      }
    }
    return packed.length - before;
  }

  const pictures = await each('picture', async (file, bytes) => {
    const facts = pictureFacts(bytes);
    if (facts === null) return 'damaged';
    if (facts.pixels > maxPicturePixels) return 'pixels';
    if (!(await draws(bytes, facts.type))) return 'damaged';
    let path = file.to;
    if (attachmentMediaTypeOf(path) !== facts.type) {
      path = freeName(withExtensionOf(path, facts.type));
      const paths = links.get(file.source.origin);
      if (paths?.get(file.from) === file.to) paths.set(file.from, path);
    }
    const { entry } = file.source;
    return entry !== undefined && packedWell(entry.size, entry.packed)
      ? { ...entry, path }
      : packBytes(path, bytes, false);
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
    if (!withinParseLimits(text)) return 'limits';
    const { entry, origin } = file.source;
    const next = linkedText(
      text,
      file,
      links.get(origin) ?? new Map(),
      resolvers.get(origin) ?? (() => null),
    );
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
