import {
  inviteRole,
  workspaceMemberPageSize,
  workspaceSeatUsage,
  workspaceRoles,
  type CollaborationTransaction,
  type Role,
  type WorkspaceInvite,
  type WorkspaceMember,
  type WorkspaceSeats,
} from '@tidynotebook/core';
import type pg from 'pg';
import type { OpeningValue } from './pool.ts';

type InviteRow = {
  id: string;
  workspace_id: string;
  workspace_name: string;
  email: string;
  role: string;
  inviter_name: string | null;
  expires_at: Date;
  collaboration_enabled: boolean;
  seat_owner_name: string | null;
};

type MemberRow = {
  account_id: string;
  display_name: string | null;
  email: string;
  role: string;
  member_count: string;
  color_slot: number;
  owner_workspace_memberships: number;
  task_zone: string;
};

/** Whether the outer join gave a member. It gives all columns or none. */
function hasMember<
  Row extends { [Name in keyof MemberRow]: MemberRow[Name] | null },
>(row: Row): row is Row & MemberRow {
  return row.account_id !== null;
}

function storedRole(text: string): Role {
  const role = workspaceRoles.find((value) => value === text);
  if (role === undefined)
    throw new Error('The workspace contains an invalid role.');
  return role;
}

type SeatRow = {
  member_limit: number | null;
  members_used: number;
  pending_invites: number;
};

function seatsOf(row: SeatRow): WorkspaceSeats | null {
  return row.member_limit === null
    ? null
    : workspaceSeatUsage(
        row.member_limit,
        row.members_used,
        row.pending_invites,
      );
}

/** One page of the rows of `notesapp_workspace_member_page`. */
function memberPageOf(rows: readonly MemberRow[]) {
  const members = rows.slice(0, workspaceMemberPageSize).map(memberOf);
  return {
    members,
    memberCount: Number(rows[0]?.member_count ?? 1),
    nextAfterAccountId:
      rows.length > workspaceMemberPageSize
        ? (members.at(-1)?.accountId ?? null)
        : null,
  };
}

function inviteOf(row: InviteRow): WorkspaceInvite {
  const role = inviteRole(row.role);
  if (role === null)
    throw new Error('The invitation contains an invalid role.');
  return {
    invitationId: row.id,
    workspaceId: row.workspace_id,
    workspaceName: row.workspace_name,
    email: row.email,
    role,
    inviterName: row.inviter_name,
    expiresAt: row.expires_at.toISOString(),
    collaborationEnabled: row.collaboration_enabled,
    seatOwnerName: row.seat_owner_name,
  };
}

function memberOf(row: MemberRow): WorkspaceMember {
  return {
    accountId: row.account_id,
    displayName: row.display_name,
    taskTimeZone: row.task_zone,
    email: row.email,
    role: storedRole(row.role),
    colorSlot: row.color_slot,
    ownerWorkspaceMemberships: row.owner_workspace_memberships,
  };
}

export function collaborationTransaction(
  client: pg.PoolClient,
  workspaceId: string | null,
  /** The role that the opening read, while no other statement ran after it. */
  openingRole?: OpeningValue<string | null>,
): CollaborationTransaction {
  return {
    async role() {
      const opened = openingRole?.take();
      if (opened !== undefined)
        return opened === null ? null : storedRole(opened);
      const { rows } = await client.query(
        'select notesapp_member_role($1) as role',
        [workspaceId],
      );
      const role = rows[0]?.role;
      return role == null ? null : storedRole(role);
    },
    async invitationEnabled() {
      const { rows } = await client.query(
        'select notesapp_workspace_invitation_enabled($1) as enabled',
        [workspaceId],
      );
      return rows[0]?.enabled === true;
    },
    async liveEnabled() {
      const { rows } = await client.query(
        'select notesapp_workspace_live_collaboration($1) as enabled /* not null: enabled */',
        [workspaceId],
      );
      return rows[0]?.enabled === true;
    },
    async seatPreview(emails, lock) {
      const { rows } = await client.query(
        'select * from notesapp_workspace_seat_preview($1, $2, $3) /* not null: members_used, pending_invites, additional_places */',
        [workspaceId, emails, lock],
      );
      const row = rows[0];
      if (row === undefined)
        throw new Error('The seat preview returned no row.');
      return {
        seats: seatsOf(row),
        additionalPlaces: row.additional_places,
      };
    },
    async liveNoteAccess(fileId) {
      const { rows } = await client.query(
        `select f.head_revision_id as head, d.epoch, notesapp_member_role($1) as role,
          notesapp_workspace_writable($1) as writable,
          notesapp_current_member_color($1) as color_slot
         from note_documents d join files f on f.workspace_id = d.workspace_id and f.id = d.file_id
         where d.workspace_id = $1 and d.file_id = $2 and not f.deleted /* not null: role, writable, color_slot */`,
        [workspaceId, fileId],
      );
      const row = rows[0];
      return row === undefined
        ? null
        : {
            head: row.head,
            epoch: row.epoch,
            role: storedRole(row.role),
            writable: row.writable,
            colorSlot: row.color_slot,
          };
    },
    async liveNote(fileId) {
      const { rows } = await client.query(
        `select d.bytes as document, f.head_revision_id as head, d.epoch, notesapp_member_role($1) as role,
          notesapp_workspace_writable($1) as writable,
          notesapp_current_member_color($1) as color_slot
         from note_documents d join files f on f.workspace_id = d.workspace_id and f.id = d.file_id
         where d.workspace_id = $1 and d.file_id = $2 and not f.deleted /* not null: role, writable, color_slot */`,
        [workspaceId, fileId],
      );
      const row = rows[0];
      return row === undefined
        ? null
        : {
            bytes: row.document,
            head: row.head,
            epoch: row.epoch,
            role: storedRole(row.role),
            writable: row.writable,
            colorSlot: row.color_slot,
          };
    },
    async bindNoteClient(fileId, epoch, clientId) {
      const { rows } = await client.query(
        'select notesapp_bind_note_client($1, $2, $3, $4) as bound /* not null: bound */',
        [workspaceId, fileId, epoch, clientId],
      );
      return rows[0]?.bound === true;
    },
    async members(after) {
      const { rows } = await client.query(
        `select m.*, clock.zone as task_zone from notesapp_workspace_member_page($1, $2) with ordinality m
         cross join lateral notesapp_task_clock($1, m.account_id, m.account_id) clock
         order by m.ordinality /* not null: account_id, email, role, member_count, color_slot, owner_workspace_memberships, task_zone */`,
        [workspaceId, after],
      );
      return memberPageOf(rows);
    },
    async memberOverview(after) {
      // The limits give the planner the true size of the function scans. The
      // default estimate of 1000 rows for each scan starts the JIT compiler.
      const { rows } = await client.query(
        `select notesapp_workspace_invitation_enabled($1) as enabled,
                seats.member_limit, seats.members_used, seats.pending_invites,
                page.*
           from (select * from notesapp_workspace_seat_preview($1, '{}', false)
                  limit 1) seats
           left join (
             select m.*, clock.zone as task_zone
               from notesapp_workspace_member_page($1, $2) with ordinality m
               cross join lateral
                 notesapp_task_clock($1, m.account_id, m.account_id) clock
              limit $3
           ) page on true
          order by page.ordinality /* not null: enabled, members_used, pending_invites */`,
        [workspaceId, after, workspaceMemberPageSize + 1],
      );
      const row = rows[0];
      if (row === undefined)
        throw new Error('The seat preview returned no row.');
      return {
        ...memberPageOf(rows.filter(hasMember)),
        collaborationEnabled: row.enabled === true,
        seats: seatsOf(row),
      };
    },
    async member(accountId) {
      const { rows } = await client.query(
        `select m.*, clock.zone as task_zone from notesapp_workspace_member_page($1, null, $2) m
         cross join lateral notesapp_task_clock($1, m.account_id, m.account_id) clock /* not null: account_id, email, role, member_count, color_slot, owner_workspace_memberships, task_zone */`,
        [workspaceId, accountId],
      );
      return rows[0] === undefined ? null : memberOf(rows[0]);
    },
    async changeMember(accountId, role, leave) {
      const { rows } = await client.query(
        'select notesapp_change_workspace_member($1, $2, $3, $4) as outcome /* not null: outcome */',
        [workspaceId, accountId, role, leave],
      );
      const outcome = rows[0]?.outcome;
      if (
        outcome === 'ok' ||
        outcome === 'last_workspace' ||
        outcome === 'forbidden' ||
        outcome === 'not_found'
      )
        return outcome;
      throw new Error('The member change returned no outcome.');
    },
    async invites(after) {
      const { rows } = await client.query(
        'select * from notesapp_workspace_invite_list($1, $2) /* not null: id, workspace_id, workspace_name, email, role, expires_at, collaboration_enabled */',
        [workspaceId, after],
      );
      return rows.map(inviteOf);
    },
    async inspectInvite(digest) {
      const { rows } = await client.query(
        'select * from notesapp_workspace_invite_details($1) /* not null: id, workspace_id, workspace_name, email, role, expires_at, collaboration_enabled */',
        [digest],
      );
      return rows[0] === undefined ? null : inviteOf(rows[0]);
    },
    async createInvite(invite) {
      const { rows } = await client.query(
        'select * from notesapp_create_workspace_invite($1, $2, $3, $4, $5, $6) /* not null: outcome */',
        [
          workspaceId,
          invite.invitationId,
          invite.email,
          invite.role,
          invite.digest,
          invite.seal,
        ],
      );
      const row = rows[0];
      if (row?.outcome === 'already_member' || row?.outcome === 'pending_limit')
        return { outcome: row.outcome };
      if (
        (row?.outcome === 'created' || row?.outcome === 'pending_invite') &&
        row.invitation_id !== null
      )
        return { outcome: row.outcome, invitationId: row.invitation_id };
      throw new Error('The workspace invitation returned no outcome.');
    },
    async adminInvite(invitationId, revoke) {
      const { rows } = await client.query(
        'select notesapp_admin_workspace_invite($1, $2, $3) as result',
        [workspaceId, invitationId, revoke],
      );
      return rows[0]?.result ?? null;
    },
    async answerInvite(invitationId, accept) {
      const { rows } = await client.query(
        'select * from notesapp_answer_workspace_invite($1, $2) /* not null: workspace_id, name, personal, role */',
        [invitationId, accept],
      );
      const row = rows[0];
      if (row === undefined) return null;
      return {
        workspaceId: row.workspace_id,
        name: row.name,
        personal: row.personal,
        role: storedRole(row.role),
      };
    },
  };
}
