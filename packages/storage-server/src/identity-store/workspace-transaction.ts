import type { Role, WorkspaceAdminTransaction } from '@tidynotebook/core';
import type pg from 'pg';
import { setQueryWorkload } from '../pool.ts';
import { writeAccountAudit } from './account-audit.ts';
import { writeMembershipChange } from './membership-changes.ts';
import { asRole, storedIcon } from './stored-values.ts';

/** The administration of one workspace. */
export function workspaceTransaction(
  client: pg.PoolClient,
  accountId: string,
  workspaceId: string,
): WorkspaceAdminTransaction {
  return {
    async describe() {
      const rows = await client.query(
        'select name, personal, icon_text, icon_color from workspaces where id = $1',
        [workspaceId],
      );
      const row = rows.rows[0];
      return row === undefined
        ? null
        : { name: row.name, personal: row.personal, icon: storedIcon(row) };
    },

    async role(): Promise<Role | null> {
      const { rows } = await client.query(
        'select notesapp_member_role($1) as role',
        [workspaceId],
      );
      const role = rows[0]?.role ?? null;
      return role === null ? null : asRole(role);
    },

    async writableWorkspaceCount(): Promise<number> {
      // The account comes from the transaction and never from a request, so
      // one account cannot ask how many workspaces another one holds.
      const rows = await client.query(
        `select count(*)::text as held
         from memberships m join workspaces w on w.id = m.workspace_id
         where m.account_id = $1 and m.role <> 'viewer'
           and w.deleting_at is null /* not null: held */`,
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

    async hasReadOnlyFolder(): Promise<boolean> {
      const { rowCount } = await client.query(
        'select 1 as one from read_only_folders where workspace_id = $1 limit 1',
        [workspaceId],
      );
      return rowCount === 1;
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
