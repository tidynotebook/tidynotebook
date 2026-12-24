import { deferredDialog } from '@tidynotebook/ui';
export const ImportDialog = deferredDialog(
  async () => ({
    default: (await import('./import-dialog.tsx')).ImportDialog,
  }),
  'Import notes',
);
