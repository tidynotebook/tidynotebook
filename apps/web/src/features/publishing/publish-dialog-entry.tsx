import { deferredDialog } from '@tidynotebook/ui';
export const PublishDialog = deferredDialog(
  async () => ({
    default: (await import('./publish-dialog.tsx')).PublishDialog,
  }),
  ({ scope }) => `Publish this ${scope.kind}`,
);
