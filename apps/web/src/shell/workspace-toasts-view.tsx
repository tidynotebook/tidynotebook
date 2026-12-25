import type { ReactNode } from 'react';
import { Toast, ToastStack } from '@tidynotebook/ui';
import { SecondDayToast } from './second-day-toast.tsx';
import { WorkspaceJoinedToast } from './workspace-joined.tsx';
import { WorkspaceRecoveryToast } from './workspace-recovery-toast.tsx';

export function WorkspaceToastsView({
  workspaceId,
  dayNotes,
  dismissRoleChange,
}: {
  readonly workspaceId: string;
  /** The second notes of a day, as this device keeps them. */
  readonly dayNotes: string;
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
      {dayNotes === '' ? null : (
        <SecondDayToast workspaceId={workspaceId} stored={dayNotes} />
      )}
      <WorkspaceRecoveryToast />
    </ToastStack>
  );
}
