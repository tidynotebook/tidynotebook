import type { Role } from '@tidynotebook/api-client';

export function roleName(role: Role): string {
  return role === 'owner'
    ? 'Owner'
    : role === 'admin'
      ? 'Admin'
      : role === 'editor'
        ? 'Editor'
        : 'Viewer';
}
