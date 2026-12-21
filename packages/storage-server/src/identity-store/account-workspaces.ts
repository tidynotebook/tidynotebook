import {
  customIconPart,
  type AccountTransaction,
  type WorkspaceSummary,
} from '@tidynotebook/core';
import type pg from 'pg';
import { lockWorkspace, writeMembershipChange } from './membership-changes.ts';
import { asRole, assertUuid, storedIcon } from './stored-values.ts';

/** The workspaces of the account and its memberships. */
export function accountWorkspaces(
  client: pg.PoolClient,
  accountId: string,
): Pick<
  AccountTransaction,
  | 'workspaces'
  | 'memberships'
  | 'createWorkspace'
  | 'lockWorkspace'
  | 'recordMembershipChange'
> {
  return {
    async workspaces(after, limit): Promise<readonly WorkspaceSummary[]> {
      const rows = await client.query<{
        id: string;
        name: string;
        personal: boolean;
        icon_text: string | null;
        icon_color: string | null;
        role: string;
        member_count: number;
      }>(
        `select page.*,
            (select count(*)::int from memberships tally where tally.workspace_id = page.id) as member_count
           from (
             select w.id, w.name, w.personal, w.icon_text, w.icon_color,
                    notesapp_member_role(w.id) as role
               from memberships m
               join workspaces w on w.id = m.workspace_id
              where m.account_id = $1
                and ($2::boolean is null or w.personal < $2
                  or (w.personal = $2 and (w.name, w.id) > ($3::text, $4::uuid)))
              order by w.personal desc, w.name asc, w.id asc
              limit $5
           ) page
           order by page.personal desc, page.name asc, page.id asc`,
        [
          accountId,
          after?.personal ?? null,
          after?.name ?? null,
          after?.workspaceId ?? null,
          limit,
        ],
      );
      return rows.rows.map((row) => ({
        workspaceId: row.id,
        name: row.name,
        personal: row.personal,
        role: asRole(row.role),
        ...(row.member_count > 1 ? { memberCount: row.member_count } : {}),
        ...customIconPart(storedIcon(row)),
      }));
    },

    async memberships() {
      const rows = await client.query<{ workspace_id: string; role: string }>(
        `select workspace_id, notesapp_member_role(workspace_id) as role
             from memberships where account_id = $1 order by workspace_id`,
        [accountId],
      );
      return rows.rows.map((row) => ({
        workspaceId: row.workspace_id,
        role: asRole(row.role),
      }));
    },

    async createWorkspace(input): Promise<void> {
      assertUuid(input.workspaceId, 'the workspace');
      // The new workspace takes the same lock as every other write of that
      // workspace, so its first membership record and its first cursor are
      // allocated in the same order as a later change.
      await lockWorkspace(client, input.workspaceId);
      await client.query('select notesapp_create_workspace($1, $2)', [
        input.workspaceId,
        input.name,
      ]);
    },

    async lockWorkspace(workspaceId: string): Promise<void> {
      await lockWorkspace(client, workspaceId);
    },

    async recordMembershipChange(workspaceId: string, input): Promise<void> {
      assertUuid(workspaceId, 'the workspace');
      await writeMembershipChange(client, workspaceId, input);
    },
  };
}
