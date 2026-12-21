import type { Role, WorkspaceAdminTransaction } from '@tidynotebook/core';
import type pg from 'pg';
import { setQueryWorkload } from '../pool.ts';
import { writeAccountAudit } from './account-audit.ts';
import { writeMembershipChange } from './membership-changes.ts';
import { asRole, assertUuid, storedIcon } from './stored-values.ts';

/** The administration of one workspace. */
export function workspaceTransaction(
  client: pg.PoolClient,
  accountId: string,
  workspaceId: string,
): WorkspaceAdminTransaction {
  return {
    async describe() {
      const rows = await client.query<{
        name: string;
        personal: boolean;
        icon_text: string | null;
        icon_color: string | null;
      }>(
        'select name, personal, icon_text, icon_color from workspaces where id = $1',
        [workspaceId],
      );
      const row = rows.rows[0];
      return row === undefined
        ? null
        : { name: row.name, personal: row.personal, icon: storedIcon(row) };
    },

    async role(account: string): Promise<Role | null> {
      assertUuid(account, 'the account');
      const rows = await client.query<{ role: string }>(
        `select notesapp_member_role(workspace_id) as role from memberships
            where workspace_id = $1 and account_id = $2`,
        [workspaceId, account],
      );
      const value = rows.rows[0]?.role;
      return value === undefined ? null : asRole(value);
    },

    async accountWorkspaceCount(): Promise<number> {
      // The account comes from the transaction and never from a request, so
      // one account cannot ask how many workspaces another one holds.
      const rows = await client.query<{ held: string }>(
        'select count(*)::text as held from memberships where account_id = $1',
        [accountId],
      );
      return Number(rows.rows[0]?.held ?? '0');
    },

    async rename(name: string): Promise<void> {
      await client.query('update workspaces set name = $2 where id = $1', [
        workspaceId,
        name,
      ]);
    },

    async setIcon(icon): Promise<void> {
      await client.query(
        'update workspaces set icon_text = $2, icon_color = $3 where id = $1',
        [workspaceId, icon.text, icon.color],
      );
    },

    async destroy(): Promise<void> {
      // The delete removes every row of the workspace in one statement, so
      // it needs more than the limit of a standard request.
      await setQueryWorkload(client, 'changeset');
      await client.query('select notesapp_delete_workspace($1)', [workspaceId]);
    },

    async auditAccount(input): Promise<void> {
      // Deleting a workspace removes every row of it, so the record of that
      // deletion goes to the account trail, which no workspace owns.
      await writeAccountAudit(client, accountId, {
        action: input.action,
        targetKind: 'workspace',
        targetId: workspaceId,
      });
    },

    async recordMembershipChange(input): Promise<void> {
      await writeMembershipChange(client, workspaceId, input);
    },
  };
}
