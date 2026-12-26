import {
  Button,
  DialogBody,
  DialogFooter,
  Form,
  Notice,
  SelectField,
} from '@tidynotebook/ui';
import type { AccountSummary } from '@tidynotebook/api-client';
import { useState, type ReactNode } from 'react';
import { accountActions, accountName, roleWord } from '../../lib/accounts.ts';
import { SettingsDialog } from './settings-dialog.tsx';

/** The question before an account is disabled, enabled or deleted. */
export function AccountQuestion({
  title,
  message,
  answer,
  permanent = false,
  busy,
  failure,
  onClose,
  onAnswer,
}: {
  readonly title: string;
  readonly message: string;
  readonly answer: string;
  readonly permanent?: boolean;
  readonly busy: boolean;
  readonly failure: string;
  readonly onClose: () => void;
  readonly onAnswer: () => void;
}): ReactNode {
  return (
    <SettingsDialog
      open
      title={title}
      titleId="account-question-title"
      onClose={onClose}
    >
      <DialogBody>
        <p className="m-0 text-body text-strong">{message}</p>
        {failure === '' ? null : <Notice tone="problem" message={failure} />}
      </DialogBody>
      <DialogFooter>
        <Button variant="ghost" onClick={onClose}>
          Cancel
        </Button>
        <Button
          variant={permanent ? 'danger' : 'primary'}
          tone={permanent ? undefined : 'danger'}
          disabled={busy}
          onClick={onAnswer}
        >
          {answer}
        </Button>
      </DialogFooter>
    </SettingsDialog>
  );
}

/** The question before a role changes. */
export function RoleDialog({
  account,
  asked,
  administrators,
  busy,
  failure,
  onClose,
  onSave,
}: {
  readonly account: AccountSummary;
  /** The role that the select shows first. */
  readonly asked: AccountSummary['installationRole'];
  readonly administrators: number;
  readonly busy: boolean;
  readonly failure: string;
  readonly onClose: () => void;
  readonly onSave: (role: 'administrator' | 'member') => void;
}): ReactNode {
  const [role, setRole] = useState(asked);
  const actions = accountActions(account, administrators);
  return (
    <SettingsDialog
      open
      title={`Role of ${accountName(account)}`}
      titleId="account-role-title"
      onClose={onClose}
    >
      <Form
        regions
        className="ui-dialog-form"
        onSubmit={(event) => {
          event.preventDefault();
          onSave(role);
        }}
      >
        <DialogBody>
          <SelectField
            id="account-role"
            label="Role"
            value={role}
            options={[
              {
                value: account.installationRole,
                label: roleWord(account.installationRole),
              },
              ...(account.installationRole === 'member' &&
              actions.includes('make-administrator')
                ? [{ value: 'administrator', label: 'Administrator' }]
                : []),
              ...(account.installationRole === 'administrator' &&
              actions.includes('make-member')
                ? [{ value: 'member', label: 'Member' }]
                : []),
            ]}
            onChange={(value) =>
              setRole(value === 'administrator' ? 'administrator' : 'member')
            }
          />
          {failure === '' ? null : <Notice tone="problem" message={failure} />}
        </DialogBody>
        <DialogFooter>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button
            type="submit"
            disabled={busy || role === account.installationRole}
          >
            Save
          </Button>
        </DialogFooter>
      </Form>
    </SettingsDialog>
  );
}
