import type {
  InstallationTransaction,
  InvitationRecord,
  NewInvitation,
} from '@tidynotebook/core';
import type pg from 'pg';
import { assertUuid, isoOf } from './stored-values.ts';

/** Stores one invitation through the one checked function. */
export async function writeInvitation(
  client: pg.PoolClient,
  invitation: NewInvitation,
): Promise<InvitationRecord | null> {
  assertUuid(invitation.invitationId, 'the invitation');
  const rows = await client.query<{ created_at: Date | null }>(
    'select notesapp_invite($1, $2, $3, $4::timestamptz, $5) as created_at',
    [
      invitation.invitationId,
      invitation.tokenDigest,
      invitation.email,
      invitation.expiresAt,
      invitation.mailed,
    ],
  );
  const made = rows.rows[0]?.created_at ?? null;
  if (made === null) return null;
  return {
    invitationId: invitation.invitationId,
    email: invitation.email,
    createdAt: isoOf(made),
    expiresAt: isoOf(invitation.expiresAt),
    mailed: invitation.mailed,
  };
}

/** The invitations to the installation, for an administrator. */
export function installationInvitations(
  client: pg.PoolClient,
): Pick<
  InstallationTransaction,
  'invitations' | 'invite' | 'revokeInvitation'
> {
  return {
    async invitations(): Promise<readonly InvitationRecord[]> {
      const rows = await client.query<{
        invitation_id: string;
        email: string;
        created_at: Date;
        expires_at: Date;
        mailed: boolean;
      }>('select * from notesapp_list_invitations()');
      return rows.rows.map((row) => ({
        invitationId: row.invitation_id,
        email: row.email,
        createdAt: isoOf(row.created_at),
        expiresAt: isoOf(row.expires_at),
        mailed: row.mailed,
      }));
    },

    invite(invitation: NewInvitation): Promise<InvitationRecord | null> {
      return writeInvitation(client, invitation);
    },

    async revokeInvitation(invitationId: string): Promise<boolean> {
      assertUuid(invitationId, 'the invitation');
      const rows = await client.query<{ revoked: boolean }>(
        'select notesapp_revoke_invitation($1) as revoked',
        [invitationId],
      );
      return rows.rows[0]?.revoked ?? false;
    },
  };
}
