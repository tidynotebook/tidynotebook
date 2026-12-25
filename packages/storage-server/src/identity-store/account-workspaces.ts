import {
  customIconPart,
  remadeWorkspaces,
  workspaceAccesses,
  type AccountTransaction,
  type WorkspaceSummary,
} from '@tidynotebook/core';
import type pg from 'pg';
import { lockWorkspace, writeMembershipChange } from './membership-changes.ts';
import { asRole, assertUuid, oneOf, storedIcon } from './stored-values.ts';

/** The workspaces of the account and its memberships. */
export function accountWorkspaces(
  client: pg.PoolClient,
  accountId: string,
): Pick<
  AccountTransaction,
  | 'workspaces'
  | 'memberships'
  | 'createWorkspace'
  | 'remakeWorkspace'
  | 'workspaceAccess'
  | 'lockWorkspace'
  | 'recordMembershipChange'
> {
  return {
    async workspaces(after, limit): Promise<readonly WorkspaceSummary[]> {
      const rows = await client.query(
        `select page.*,
            (select count(*)::int from memberships tally where tally.workspace_id = page.id) as member_count,
            case when page.role <> 'owner' and page.owner_account_id is not null then
              (select coalesce(member.display_name, member.email)
                 from notesapp_workspace_member_page(page.id, null, page.owner_account_id) member) end as owner_name
           from (
             select w.id, w.name, w.personal, w.icon_text, w.icon_color,
                    notesapp_member_role(w.id) as role,
                    (select owner.account_id from memberships owner
                      where owner.workspace_id = w.id and owner.role = 'owner' limit 1) as owner_account_id
               from memberships m
               join workspaces w on w.id = m.workspace_id
              where m.account_id = $1
                and ($2::boolean is null or w.personal < $2
                  or (w.personal = $2 and (w.name, w.id) > ($3::text, $4::uuid)))
              order by w.personal desc, w.name asc, w.id asc
              limit $5
           ) page
           order by page.personal desc, page.name asc, page.id asc /* not null: role, member_count */`,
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
        ...(row.owner_account_id === null
          ? {}
          : { ownerAccountId: row.owner_account_id }),
        ...(row.owner_name === null ? {} : { ownerName: row.owner_name }),
        ...(row.member_count > 1 ? { memberCount: row.member_count } : {}),
        ...customIconPart(storedIcon(row)),
      }));
    },

    async memberships() {
      const rows = await client.query(
        `select workspace_id, notesapp_member_role(workspace_id) as role
             from memberships where account_id = $1 order by workspace_id /* not null: role */`,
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

    async remakeWorkspace(input) {
      assertUuid(input.workspaceId, 'the workspace');
      const reserved = await client.query(
        'select notesapp_reserved_workspace_id($1) as reserved',
        [input.workspaceId],
      );
      if (reserved.rows[0]?.reserved !== false) return 'taken';
      await lockWorkspace(client, input.workspaceId);
      const { rows } = await client.query(
        'select notesapp_remake_workspace($1, $2) as outcome',
        [input.workspaceId, input.name],
      );
      return oneOf(remadeWorkspaces, rows[0]?.outcome);
    },

    async workspaceAccess(workspaceId) {
      assertUuid(workspaceId, 'the workspace');
      const { rows } = await client.query(
        'select notesapp_workspace_access($1) as access',
        [workspaceId],
      );
      return oneOf(workspaceAccesses, rows[0]?.access);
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
