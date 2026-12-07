import type { ReactNode } from 'react';
import type { Workspace } from '@notesapp/api-client';
import { workspaceMark } from '@notesapp/core';
import { IdentityMark } from '@notesapp/ui';

/** The mark of one workspace: its custom letters and colour, or the default. */
export function WorkspaceMark({
  workspace,
  size = 'workspace',
}: {
  readonly workspace: Pick<Workspace, 'workspaceId' | 'name' | 'icon'>;
  readonly size?: 'workspace' | 'large';
}): ReactNode {
  const mark = workspaceMark(workspace);
  return (
    <IdentityMark tone={mark.color} size={size}>
      {mark.text}
    </IdentityMark>
  );
}
