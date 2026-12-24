import {
  Form,
  Inset,
  Button,
  DialogBody,
  DialogFooter,
  TextField,
  useValidationFocus,
} from '@tidynotebook/ui';

import { SettingsDialog } from './settings-dialog.tsx';
/**
 * The dialog that removes the account of the person, which Settings and the
 * consent page both open. It is a module of its own, so the consent page loads
 * it without the Settings page.
 */
import { useState, type ReactNode } from 'react';

import { removeOwnAccount } from '@tidynotebook/api-client';
import type { LocalStore } from '@tidynotebook/sync';

import { problemMessage } from '../../app/problem-message.ts';
import { forgetFavourites } from '../../lib/forget-favourites.ts';
import { problemCode } from '../../lib/problem-text.ts';
import { clearAccount } from '../../pwa/sign-out.ts';

/**
 * The dialog that removes the account of the person.
 *
 * The person gives the password again, so a session that somebody else holds
 * cannot remove the account. After the removal this device keeps nothing of
 * the account: its queued work cannot reach the server any more.
 */
export function RemoveOwnAccountDialog({
  store,
  accountId,
  onClose,
  onRemoved,
}: {
  readonly store: LocalStore | null;
  readonly accountId: string;
  readonly onClose: () => void;
  readonly onRemoved: () => void;
}): ReactNode {
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const focusInvalid = useValidationFocus();

  const submit = async (form: HTMLFormElement): Promise<void> => {
    setBusy(true);
    setError('');
    const result = await removeOwnAccount({ body: { password } });
    if (result.data === undefined) {
      setBusy(false);
      setError(
        problemCode(result.error) === 'forbidden'
          ? 'That password is not the password of this account.'
          : problemMessage(result.error),
      );
      focusInvalid(form);
      return;
    }
    // The refresh reads no account any more, and the loader then forgets
    // the account that this device cached.
    try {
      forgetFavourites(accountId);
      await clearAccount(store, accountId);
    } catch {
      // The account is gone on the server. What stays here is out of view
      // of every other account, and the next sign-in deletes it.
    }
    onRemoved();
  };

  return (
    <SettingsDialog
      open
      title="Delete your account?"
      titleId="remove-own-account-title"
      width="small"
      onClose={onClose}
    >
      <Form
        regions

        className="flex overflow-hidden flex-1 flex-col"
        onSubmit={(event): void => {
          event.preventDefault();
          void submit(event.currentTarget);
        }}
      >
        <DialogBody>
          <Inset as="p" className="text-body text-strong">
            Your account and every note in your workspaces go for good. You are
            signed out on every device.
          </Inset>
          <TextField
            id="remove-own-password"
            label="Password"
            value={password}
            inputType="password"
            autoComplete="current-password"
            required
            autoFocus
            error={error}
            onChange={(value) => {
              setPassword(value);
              setError('');
            }}
          />
        </DialogBody>
        <DialogFooter>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button
            type="submit"
            variant="danger"
            disabled={busy || password === ''}
          >
            {busy ? 'Deleting your account' : 'Delete account'}
          </Button>
        </DialogFooter>
      </Form>
    </SettingsDialog>
  );
}
