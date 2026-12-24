/** Builds the archive of a planned import on this device. */
import {
  attachmentExtensions,
  attachmentMediaTypeOf,
} from '@tidynotebook/core';
import {
  convertWikiLinks,
  markdownLimits,
  rewriteRelativeReferences,
  utf8Bytes,
  wikiLinkResolver,
  withinParseLimits,
  type WikiResolver,
} from '@tidynotebook/markdown';
import { maxPicturePixels, pictureFacts } from './picture-facts.ts';
import type { ImportPlan, LeftFile, LeftReason, PlannedFile } from './plan.ts';
import { ZipRefusedError } from './zip-reader.ts';
import { packBytes, writeZip, type PackedFile } from './zip-writer.ts';

export type PreparedImport = {
  readonly archive: Blob;
  readonly notes: number;
  readonly pictures: number;
  readonly left: readonly LeftFile[];
};

/** The text of a file, which an older editor can keep in another encoding. */
export function decodeText(bytes: Uint8Array): {
  readonly text: string;
  /** Whether the bytes are already what the workspace stores. */
  readonly exact: boolean;
} {
  const [first, second] = bytes;
  if (first === 0xff && second === 0xfe)
    return { text: new TextDecoder('utf-16le').decode(bytes), exact: false };
  if (first === 0xfe && second === 0xff)
    return { text: new TextDecoder('utf-16be').decode(bytes), exact: false };
  try {
    const text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
    return { text, exact: first !== 0xef || second !== 0xbb };
  } catch {
    return {
      text: new TextDecoder('windows-1252').decode(bytes),
      exact: false,
    };
  }
}

const mayLink = /\[\[|\]\(\s*<?(?!https?:|#)|\]:|<(?:a|img)\s/i;

/** The text of a note with its links at the paths of the workspace. */
export function linkedText(
  text: string,
  path: string,
  moved: ReadonlyMap<string, string>,
  resolve: WikiResolver,
): string {
  if (!mayLink.test(text)) return text;
  try {
    const linked = rewriteRelativeReferences(
      convertWikiLinks(text, path, resolve).text,
      path,
      moved,
    ).text;
    return utf8Bytes(linked) <= markdownLimits.maxInputBytes ? linked : text;
  } catch {
    return text;
  }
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
): Promise<PreparedImport> {
  const left: LeftFile[] = [...plan.left];
  const packed: PackedFile[] = [];
  const moved = new Map(plan.moved);
  const names = new Set(plan.files.map((file) => file.to.toLowerCase()));
  let { unchanged } = plan;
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
    let path = file.to;
    if (attachmentMediaTypeOf(path) !== facts.type) {
      path = withExtensionOf(path, facts.type);
      if (names.has(path.toLowerCase())) return 'name';
      names.add(path.toLowerCase());
      moved.set(file.from, path);
      unchanged = false;
    }
    const { entry } = file.source;
    return entry === undefined
      ? packBytes(path, bytes, false)
      : { ...entry, path };
  });

  const resolve = wikiLinkResolver([
    ...plan.files.map((file) => file.from),
    ...plan.left.flatMap(({ path, reason }) =>
      reason === 'exists' ? [path] : [],
    ),
  ]);
  const notes = await each('note', async (file, bytes) => {
    const { text, exact } = decodeText(bytes);
    if (utf8Bytes(text) > markdownLimits.maxInputBytes) return 'size';
    if (!withinParseLimits(text)) return 'limits';
    const next = unchanged ? text : linkedText(text, file.from, moved, resolve);
    const { entry } = file.source;
    return entry !== undefined && exact && next === text
      ? { ...entry, path: file.to }
      : packBytes(file.to, new TextEncoder().encode(next), true);
  });
  return { archive: writeZip(packed), notes, pictures, left };
}
