import type { ReactNode } from 'react';
import { Toast, ToastStack } from '@tidynotebook/ui';
import type { LostWords } from '../lib/note-typing.ts';
import { LostWordsToast } from './lost-words-toast.tsx';
import { WorkspaceJoinedToast } from './workspace-joined.tsx';
import { WorkspaceRecoveryToast } from './workspace-recovery-toast.tsx';

export function WorkspaceToastsView({
  workspaceId,
  lost,
  dismissRoleChange,
}: {
  readonly workspaceId: string;
  readonly lost: LostWords | null;
  readonly dismissRoleChange: (() => void) | undefined;
}): ReactNode {
  return (
    <ToastStack>
      {lost === null ? null : (
        <LostWordsToast lost={lost} isHere={lost.workspaceId === workspaceId} />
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
