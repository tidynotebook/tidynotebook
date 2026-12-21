import { createHash } from 'node:crypto';
import { basename, join } from 'node:path';
import { isObjectKey, isObjectPrefix } from '../keys.ts';

/** Where each object and each upload lives under the root of the store. */
export type FileLayout = {
  readonly root: string;
  readonly scratch: string;
  readonly uploads: string;
  readonly completedUploads: string;
  readonly archiveTrash: string;
  readonly pathOf: (key: string) => string;
  readonly prefixFolder: (prefix: string) => string;
  readonly uploadFolder: (key: string) => string;
  readonly completedFolder: (folder: string) => string;
};

function checkedKey(key: string): string {
  if (!isObjectKey(key))
    throw new Error(
      'Tidy Notebook: the object key has a shape that no key has.',
    );
  return key;
}

export function fileLayout(root: string): FileLayout {
  const uploads = join(root, 'uploads');
  const completedUploads = join(root, 'completed-uploads');
  return {
    root,
    scratch: join(root, 'tmp'),
    uploads,
    completedUploads,
    archiveTrash: join(root, 'archive-trash'),
    pathOf: (key) => join(root, ...checkedKey(key).split('/')),
    prefixFolder(prefix) {
      if (!isObjectPrefix(prefix))
        throw new Error(
          'Tidy Notebook: the object prefix has no shape of a key.',
        );
      return join(root, ...prefix.slice(0, -1).split('/'));
    },
    uploadFolder: (key) =>
      join(uploads, createHash('sha256').update(checkedKey(key)).digest('hex')),
    completedFolder: (folder) => join(completedUploads, basename(folder)),
  };
}
