import { Button, Dialog, DialogBody, DialogFooter } from '@tidynotebook/ui';
import type { ReactNode } from 'react';
import { useSession } from '../../app/session.ts';
import { endOtherSessionsText } from '../../lib/sessions.ts';

/** The question before every other device is signed out. */
export function EndOtherSessionsDialog({
  open,
  onClose,
  onConfirm,
}: {
  readonly open: boolean;
  readonly onClose: () => void;
  readonly onConfirm: () => void;
}): ReactNode {
  const appsConnect = useSession().account?.mcpAuthorization === true;
  return (
    <Dialog
      open={open}
      title="Sign out every other device?"
      titleId="end-devices-title"
      onClose={onClose}
    >
      <DialogBody>
        <p className="m-0 text-body text-strong">
          {endOtherSessionsText(appsConnect)}
        </p>
      </DialogBody>
      <DialogFooter>
        <Button variant="ghost" onClick={onClose}>
          Cancel
        </Button>
        <Button variant="danger" onClick={onConfirm}>
          Sign out
        </Button>
      </DialogFooter>
    </Dialog>
  );
}
