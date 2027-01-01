import { deferredDialog } from '@tidynotebook/ui';
export const ExportFolderDialog = deferredDialog(
  async () => ({
    default: (await import('./export-folder-dialog.tsx')).ExportFolderDialog,
  }),
  'Export folder',
);
