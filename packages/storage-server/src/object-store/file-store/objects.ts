import { createReadStream } from 'node:fs';
import { link, mkdir, open, readdir, rename, rm } from 'node:fs/promises';
import { dirname, join, relative, sep } from 'node:path';
import { exactLength } from '../exact-length.ts';
import { archiveImportPrefix } from '../keys.ts';
import type { ObjectStore, StoredObject } from '../port.ts';
import { detachAndRemoveArchive } from './archive-trash.ts';
import { isMissing, statOf, writeWhole } from './files.ts';
import type { FileLayout } from './layout.ts';

/** The whole objects of the directory. */
export function fileObjects(
  layout: FileLayout,
): Pick<
  ObjectStore,
  | 'write'
  | 'read'
  | 'openLocalArchive'
  | 'size'
  | 'copy'
  | 'promote'
  | 'remove'
  | 'removePrefix'
  | 'list'
> {
  return {
    async write(key, body, size) {
      await writeWhole(
        layout,
        layout.pathOf(key),
        exactLength(body, size),
        'make',
      );
    },

    async read(key) {
      const path = layout.pathOf(key);
      const found = await statOf(path);
      if (found === null || !found.isFile()) return null;
      return createReadStream(path);
    },

    async openLocalArchive(key, signal) {
      signal?.throwIfAborted();
      try {
        return await open(layout.pathOf(key), 'r');
      } catch (error) {
        if (isMissing(error)) return null;
        throw error;
      }
    },

    async size(key) {
      const found = await statOf(layout.pathOf(key));
      return found !== null && found.isFile() ? found.size : null;
    },

    async copy(from, to, signal) {
      const source = layout.pathOf(from);
      const target = layout.pathOf(to);
      await mkdir(dirname(target), { recursive: true });
      signal?.throwIfAborted();
      try {
        await link(source, target);
      } catch (error) {
        if (isMissing(error)) return { copied: false, settled: true };
        throw error;
      }
      return { copied: true, settled: true };
    },

    async promote(from, to) {
      const source = layout.pathOf(from);
      const target = layout.pathOf(to);
      if ((await statOf(target)) !== null) {
        await rm(source, { force: true });
        return true;
      }
      await mkdir(dirname(target), { recursive: true });
      try {
        await rename(source, target);
        return true;
      } catch (error) {
        if (isMissing(error)) return false;
        throw error;
      }
    },

    async remove(key, signal) {
      signal?.throwIfAborted();
      if (key.startsWith(archiveImportPrefix)) {
        await detachAndRemoveArchive(layout, layout.pathOf(key), signal);
        return;
      }
      await rm(layout.pathOf(key), { force: true });
    },

    async removePrefix(prefix) {
      await rm(layout.prefixFolder(prefix), {
        recursive: true,
        force: true,
      });
    },

    async *list(prefix, signal): AsyncGenerator<StoredObject> {
      signal?.throwIfAborted();
      const folder = layout.prefixFolder(prefix);
      if ((await statOf(folder)) === null) return;
      for (const entry of await readdir(folder, {
        recursive: true,
        withFileTypes: true,
      })) {
        signal?.throwIfAborted();
        if (!entry.isFile()) continue;
        const path = join(entry.parentPath, entry.name);
        const found = await statOf(path);
        if (found === null) continue;
        yield {
          key: relative(layout.root, path).split(sep).join('/'),
          size: found.size,
          modifiedAt: found.mtime,
        };
      }
    },
  };
}
