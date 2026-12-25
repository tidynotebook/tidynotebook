import type { ReactNode } from 'react';
import { Toast, ToastStack } from '@tidynotebook/ui';
import type { LostWords } from '../lib/note-typing.ts';
import { LostWordsToast } from './lost-words-toast.tsx';
import { returnedNotesMessage } from '../lib/returned-notes.ts';
import { WorkspaceJoinedToast } from './workspace-joined.tsx';
import { WorkspaceRecoveryToast } from './workspace-recovery-toast.tsx';

export function WorkspaceToastsView({
  workspaceId,
  lost,
  dismissRoleChange,
  returned,
}: {
  readonly workspaceId: string;
  readonly lost: LostWords | null;
  readonly dismissRoleChange: (() => void) | undefined;
  readonly returned: {
    readonly count: number;
    readonly dismiss: () => void;
  };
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
      {returned.count === 0 ? null : (
        <Toast
          message={returnedNotesMessage(returned.count)}
          onDismiss={returned.dismiss}
        />
      )}
      <WorkspaceRecoveryToast />
    </ToastStack>
  );
}
