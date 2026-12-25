import type { ReactNode } from 'react';
import { Toast, ToastStack } from '@tidynotebook/ui';
import type { SecondDayNote } from './second-day-note.ts';
import { WorkspaceJoinedToast } from './workspace-joined.tsx';
import { RecoveryToastView } from './workspace-recovery-toast-view.tsx';
import { WorkspaceRecoveryToast } from './workspace-recovery-toast.tsx';

export function WorkspaceToastsView({
  workspaceId,
  dayNote,
  dismissRoleChange,
}: {
  readonly workspaceId: string;
  readonly dayNote: SecondDayNote | null;
  readonly dismissRoleChange: (() => void) | undefined;
}): ReactNode {
  return (
    <ToastStack>
      <WorkspaceJoinedToast workspaceId={workspaceId} />
      {dismissRoleChange ? (
        <Toast
          message="Your role changed to Viewer. Editing is off."
          onDismiss={dismissRoleChange}
        />
      ) : null}
      {dayNote === null ? null : (
        <RecoveryToastView notice={dayNote.notice} dismiss={dayNote.dismiss} />
      )}
      <WorkspaceRecoveryToast />
    </ToastStack>
  );
}
