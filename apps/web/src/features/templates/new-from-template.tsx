import { deferredDialog } from '@notesapp/ui';
export const NewFromTemplateDialog = deferredDialog(
  async () => ({
    default: (await import('./new-from-template-dialog.tsx'))
      .NewFromTemplateDialog,
  }),
  'New note from template',
  'template',
);

export type { Chosen } from './new-from-template-dialog.tsx';
