import type { WorkspaceInviteRole } from '@tidynotebook/api-client';

export const roles: readonly WorkspaceInviteRole[] = [
  'admin',
  'editor',
  'viewer',
];
export const roleHelp = {
  admin: 'Admins can edit notes and manage members.',
  editor: 'Editors can read and edit notes. They cannot manage members.',
  viewer: 'Viewers can read notes and their history.',
};
