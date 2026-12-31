import type { NotificationService } from '@tidynotebook/core';
import {
  BellIcon,
  Button,
  Card,
  DialogBody,
  ListRow,
  Notice,
} from '@tidynotebook/ui';
import type { ReactNode } from 'react';
import { notificationsBlocked, pushSupported } from '../../pwa/push.ts';
import { blockedHelp } from './blocked-help.ts';
import { SettingsDialog } from './settings-dialog.tsx';

/** The places that can get reminders: this browser, then each service. */
export function AddChannelDialog({
  hasPush,
  isAdded,
  busy,
  problem,
  choices,
  onAddBrowser,
  onChoose,
  onClose,
}: {
  /** The installation can send notifications to a browser. */
  readonly hasPush: boolean;
  readonly isAdded: boolean;
  readonly busy: boolean;
  readonly problem: string;
  readonly choices: readonly NotificationService[];
  readonly onAddBrowser: () => void;
  readonly onChoose: (kind: string) => void;
  readonly onClose: () => void;
}): ReactNode {
  return (
    <SettingsDialog
      open
      title="Add channel"
      description="Choose where to get task reminders."
      titleId="add-channel-title"
      onClose={onClose}
    >
      <DialogBody>
        <Card responsive>
          <ListRow
            leading={<BellIcon />}
            label="This browser"
            help={
              !hasPush
                ? 'Browser notifications are off on this installation.'
                : !pushSupported()
                  ? 'Open the Home Screen app on iPhone or use a browser that supports notifications.'
                  : notificationsBlocked()
                    ? blockedHelp
                    : isAdded
                      ? 'This browser already receives reminders.'
                      : 'Get task reminders in this browser.'
            }
            control={
              <Button
                variant="secondary"
                busy={busy}
                disabled={
                  !hasPush ||
                  !pushSupported() ||
                  notificationsBlocked() ||
                  isAdded
                }
                doneText={isAdded && 'Added'}
                onClick={onAddBrowser}
              >
                Add this browser
              </Button>
            }
          />
          {choices.map((choice) => (
            <ListRow
              key={choice.kind}
              as="button"
              leading={<BellIcon />}
              label={choice.name}
              aria-label={'Add ' + choice.name}
              trailing={{ kind: 'chevron' }}
              onClick={() => onChoose(choice.kind)}
            />
          ))}
        </Card>
        {problem && <Notice tone="problem" message={problem} />}
      </DialogBody>
    </SettingsDialog>
  );
}
