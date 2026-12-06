/**
 * The file that holds one workspace archive during import or export.
 *
 * An archive of the largest export does not fit in memory, so the import
 * keeps its archive in a file while it reads it (issue 243). The file lives
 * in the scratch folder of `scratch.ts`, on the data volume, and leaves the
 * folder as soon as it is open. The open handle keeps
 * its bytes until it closes, so no archive outlives its request, even when the
 * process stops.
 *
 * The file is written through the handle alone. A stream of a file handle
 * holds a reference that only its own close gives back, so a handle that one
 * stream wrote never closed.
 */
import { Buffer } from 'node:buffer';
import { randomUUID } from 'node:crypto';
import { mkdir, open, unlink, type FileHandle } from 'node:fs/promises';
import { join } from 'node:path';

/** Free space to leave on the volume shared with attachments and PostgreSQL. */
export const archiveDiskReserveBytes = 512 * 1024 * 1024;

/** Opens an empty archive file in `scratch` that no folder names. */
export async function openArchiveFile(
  scratch: string,
  kind: 'import' | 'export',
): Promise<FileHandle> {
  const path = join(scratch, `${kind}-${randomUUID()}`);
  await mkdir(scratch, { recursive: true });
  const handle = await open(path, 'w+', 0o600);
  try {
    await unlink(path);
  } catch (error) {
    await handle.close().catch(() => undefined);
    throw error;
  }
  return handle;
}

/** Writes every chunk in order from the start of the file, and its size. */
export async function writeArchiveFile(
  handle: FileHandle,
  chunks: AsyncIterable<unknown>,
  signal?: AbortSignal,
): Promise<number> {
  let size = 0;
  for await (const chunk of chunks) {
    signal?.throwIfAborted();
    const bytes = Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk));
    let done = 0;
    while (done < bytes.length) {
      const { bytesWritten } = await handle.write(
        bytes,
        done,
        bytes.length - done,
        size + done,
      );
      done += bytesWritten;
    }
    size += bytes.length;
  }
  return size;
}
