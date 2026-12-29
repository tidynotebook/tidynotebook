import { deferredDialog } from '@tidynotebook/ui';
export const NewWorkspaceDialog = deferredDialog(
  async () => ({
    default: (await import('./workspace-dialogs.tsx')).NewWorkspaceDialog,
  }),
  'New workspace',
);
export const EditWorkspaceDialog = deferredDialog(
  async () => ({
    default: (await import('./workspace-dialogs.tsx')).EditWorkspaceDialog,
  }),
  'Edit workspace',
);
export const DeleteWorkspaceDialog = deferredDialog(
  async () => ({
    default: (await import('./workspace-dialogs.tsx')).DeleteWorkspaceDialog,
  }),
  'Delete workspace permanently',
);

export const LeaveWorkspaceDialog = deferredDialog(
  async () => ({
    default: (await import('./workspace-dialogs.tsx')).LeaveWorkspaceDialog,
  }),
  'Leave workspace',
);
