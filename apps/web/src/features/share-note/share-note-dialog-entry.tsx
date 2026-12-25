import { deferredDialog } from '@tidynotebook/ui';

export const ShareNoteDialog = deferredDialog(
  async () => ({
    default: (await import('./share-note-dialog.tsx')).ShareNoteDialog,
  }),
  'Share note',
);
