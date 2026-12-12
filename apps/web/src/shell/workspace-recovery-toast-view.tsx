import type { ReactNode } from 'react';
import { useNavigate } from 'react-router';
import { Button, Toast } from '@tidynotebook/ui';
import type { WorkspaceRecoveryNotice } from '../lib/workspace-recovery.ts';

export function RecoveryToastView({
  notice,
  dismiss,
}: {
  readonly notice: WorkspaceRecoveryNotice;
  readonly dismiss: () => void;
}): ReactNode {
  const navigate = useNavigate();
  const note = notice.note;
  return (
    <Toast message={notice.message} onDismiss={dismiss}>
      {note === undefined ? null : (
        <Button
          size="compact"
          variant="secondary"
          onClick={() => {
            dismiss();
            void navigate(`/w/${note.workspaceId}/notes/${note.fileId}`);
          }}
        >
          Open
        </Button>
      )}
    </Toast>
  );
}
