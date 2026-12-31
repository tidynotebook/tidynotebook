import type {
  WorkspaceInviteRole,
  WorkspaceMember,
} from '@tidynotebook/api-client';
import { Card, CheckIcon, DialogBody, ListRow, Stack } from '@tidynotebook/ui';
import type { ReactNode } from 'react';
import { roleHelp, roles } from './member-roles.ts';
import { roleName } from './role-name.ts';
import { SettingsDialog } from './settings-dialog.tsx';

/** The roles of one member on a phone, and the way to remove the member. */
export function MemberRoleDialog({
  open,
  member,
  isSelf,
  onChoose,
  onRemove,
  onClose,
}: {
  readonly open: boolean;
  readonly member: WorkspaceMember;
  readonly isSelf: boolean;
  readonly onChoose: (role: WorkspaceInviteRole) => void;
  readonly onRemove: () => void;
  readonly onClose: () => void;
}): ReactNode {
  return (
    <SettingsDialog
      open={open}
      titleId="workspace-member-role-title"
      title={`Role for ${member.displayName ?? member.email}`}
      onClose={onClose}
    >
      <DialogBody>
        <Stack gap={4}>
          <Card responsive>
            {roles.map((choice) => (
              <ListRow
                key={choice}
                as="button"
                label={roleName(choice)}
                help={roleHelp[choice]}
                control={choice === member.role ? <CheckIcon /> : undefined}
                aria-pressed={choice === member.role}
                onClick={() => onChoose(choice)}
              />
            ))}
          </Card>
          {isSelf ? null : (
            <Card responsive>
              <ListRow
                as="button"
                label="Remove from workspace"
                labelTone="danger"
                onClick={onRemove}
              />
            </Card>
          )}
        </Stack>
      </DialogBody>
    </SettingsDialog>
  );
}
