import { lazy, Suspense, type ReactNode } from 'react';
import { useWorkspace } from '../app/workspace.ts';

const RecoveryToastView = lazy(async () => ({
  default: (await import('./workspace-recovery-toast-view.tsx'))
    .RecoveryToastView,
}));

export function WorkspaceRecoveryToast(): ReactNode {
  const { recoveryNotice, showRecoveryNotice } = useWorkspace();
  if (recoveryNotice == null || showRecoveryNotice === undefined) return null;
  return (
    <Suspense>
      <RecoveryToastView
        notice={recoveryNotice}
        dismiss={() => showRecoveryNotice(null)}
      />
    </Suspense>
  );
}
