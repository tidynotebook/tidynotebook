import { useId, useState, type ReactNode } from 'react';
import {
  Button,
  Dialog,
  DialogBody,
  DialogFooter,
  Notice,
} from '@tidynotebook/ui';
import {
  forgetRefusedRemoval,
  useRefusedRemoval,
} from '../../app/refused-removal.ts';
import { useLocalStore } from '../../app/store.ts';
import { removeWorkAgain } from '../../pwa/sign-out.ts';

/**
 * Says on the sign-in page that the browser kept a part of the data of the
 * account that left, until the person closes it or a new try removes the data.
 */
export function RemovalRefused(): ReactNode {
  const accountId = useRefusedRemoval();
  const { store } = useLocalStore();
  const titleId = useId();
  /** Each refusal is a new message, so a screen reader reads it again. */
  const [refusals, setRefusals] = useState(0);
  if (accountId === null) return null;

  async function tryAgain(leftAccountId: string): Promise<void> {
    try {
      await removeWorkAgain(store, leftAccountId);
    } catch {
      setRefusals((count) => count + 1);
    }
  }

  return (
    <Dialog
      open
      onClose={forgetRefusedRemoval}
      returnFocus={() => document.getElementById('login-email')?.focus()}
      title="Signed out"
      titleId={titleId}
      width="small"
      align="center"
    >
      <DialogBody>
        <Notice
          key={refusals}
          tone="problem"
          message="You are signed out, but this browser did not remove all of your data. Try again. If you see this message again, clear the data of this site in the settings of your browser. This also deletes work of other accounts that is only in this browser."
        />
      </DialogBody>
      <DialogFooter fullSecondary>
        <Button variant="ghost" onClick={forgetRefusedRemoval}>
          Close
        </Button>
        <Button
          variant="secondary"
          tone="danger"
          onClick={() => void tryAgain(accountId)}
        >
          Try again
        </Button>
      </DialogFooter>
    </Dialog>
  );
}
