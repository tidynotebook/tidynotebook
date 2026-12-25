import type { ReactNode } from 'react';
import { Toast, ToastStack } from '@tidynotebook/ui';
import type { StrandedWords } from '../lib/note-typing.ts';
import { StrandedWordsToast } from './stranded-words-toast.tsx';
import { WorkspaceJoinedToast } from './workspace-joined.tsx';
import { WorkspaceRecoveryToast } from './workspace-recovery-toast.tsx';

export function WorkspaceToastsView({
  workspaceId,
  stranded,
  dismissRoleChange,
}: {
  readonly workspaceId: string;
  readonly stranded: StrandedWords | null;
  readonly dismissRoleChange: (() => void) | undefined;
}): ReactNode {
  return (
    <ToastStack>
      {stranded === null ? null : (
        <StrandedWordsToast
          {...stranded}
          isHere={stranded.workspaceId === workspaceId}
        />
      )}
      <WorkspaceJoinedToast workspaceId={workspaceId} />
      {dismissRoleChange ? (
        <Toast
          message="Your role changed to Viewer. Editing is off."
          onDismiss={dismissRoleChange}
        />
      ) : null}
      <WorkspaceRecoveryToast />
    </ToastStack>
  );
}
