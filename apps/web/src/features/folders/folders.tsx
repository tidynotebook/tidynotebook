import { deferredDialog } from '@tidynotebook/ui';
import { baseNameOf } from '../../lib/note-name.ts';

export const NewFolderDialog = deferredDialog(
  async () => ({
    default: (await import('./folder-dialogs.tsx')).NewFolderDialog,
  }),
  'New folder',
);
export const MoveItemsDialog = deferredDialog(async () => {
  const [dialogs] = await Promise.all([
    import('./folder-dialogs.tsx'),
    import('./folder-tree-code.ts').then((tree) => tree.loadFolderTree()),
  ]);
  return { default: dialogs.MoveItemsDialog };
}, 'Move to folder');
export const ReadOnlyFolderDialog = deferredDialog(
  async () => ({
    default: (await import('./read-only-folder-dialog.tsx'))
      .ReadOnlyFolderDialog,
  }),
  ({ folder }) => `AI app access to ${baseNameOf(folder)}`,
);
