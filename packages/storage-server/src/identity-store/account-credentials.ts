import {
  OperationalError,
  type AccountTransaction,
  type SessionRecord,
} from '@tidynotebook/core';
import type pg from 'pg';
import { apiKeyOf } from '../api-key-row.ts';
import {
  appChangeCursor,
  appChangeOf,
  connectedAppOf,
} from '../connected-app-row.ts';
import { setQueryWorkload } from '../pool.ts';
import { isoOf } from './stored-values.ts';

/** The keys, the connected apps and the sessions that act for the account. */
export function accountCredentials(
  client: pg.PoolClient,
): Pick<
  AccountTransaction,
  | 'apiKeys'
  | 'createApiKey'
  | 'revokeApiKey'
  | 'connectedApps'
  | 'appChanges'
  | 'revokeConnectedApp'
  | 'sessions'
  | 'revokeSession'
  | 'revokeOtherSessions'
  | 'openHandoff'
> {
  return {
    async apiKeys() {
      const rows = await client.query(
        'select * from notesapp_api_keys() /* not null: key_id, name, created_at, expires_at, read_only */',
      );
      return rows.rows.map(apiKeyOf);
    },

    async createApiKey(input) {
      const rows = await client.query(
        'select * from notesapp_add_api_key($1, $2, $3, $4, $5) /* not null: key_id, name, created_at, expires_at, read_only */',
        [
          input.keyId,
          input.name,
          input.tokenDigest,
          input.expiresInDays,
          input.readOnly,
        ],
      );
      const row = rows.rows[0];
      return row === undefined ? null : apiKeyOf(row);
    },

    async revokeApiKey(keyId) {
      const rows = await client.query(
        'select notesapp_revoke_api_key($1) as revoked /* not null: revoked */',
        [keyId],
      );
      return rows.rows[0]?.revoked ?? false;
    },

    async connectedApps() {
      const rows = await client.query(
        'select * from notesapp_account_connected_apps() /* not null: grant_id, client_id, scopes, scopes[] */',
      );
      return rows.rows.map(connectedAppOf);
    },

    async appChanges(grantId, cursor, limit) {
      const [micros, changesetId, revisionId] = cursor?.split('.') ?? [];
      const { rows } = await client.query(
        'select * from notesapp_app_changes($1, $2, $3, $4, $5) /* not null: micros, at, workspace_id, changeset_id, revision_id, file_id, kind, path, deleted, before_same_app, link_update, head_revision_id, head_path, head_deleted */',
        [
          grantId,
          micros ?? null,
          changesetId ?? null,
          revisionId ?? null,
          limit + 1,
        ],
      );
      const last = rows.length > limit ? rows[limit - 1] : undefined;
      return {
        changes: rows.slice(0, limit).map(appChangeOf),
        nextCursor: last === undefined ? null : appChangeCursor(last),
      };
    },

    async revokeConnectedApp(grantId) {
      // Apply the function's limits before its statement starts, and keep them through commit.
      await setQueryWorkload(client, 'oauth');
      const rows = await client.query(
        'select notesapp_revoke_connected_app($1) as revoked /* not null: revoked */',
        [grantId],
      );
      return rows.rows[0]?.revoked ?? false;
    },

    async sessions(): Promise<readonly SessionRecord[]> {
      const rows = await client.query(
        'select * from notesapp_account_sessions() /* not null: session_id, created_at, last_active_at, expires_at */',
      );
      return rows.rows.map((row) => ({
        sessionId: row.session_id,
        userAgent: row.user_agent,
        createdAt: isoOf(row.created_at),
        lastActiveAt: isoOf(row.last_active_at),
        expiresAt: isoOf(row.expires_at),
      }));
    },

    async revokeSession(sessionId: string): Promise<boolean> {
      const rows = await client.query(
        'select notesapp_revoke_session($1) as revoked /* not null: revoked */',
        [sessionId],
      );
      return rows.rows[0]?.revoked ?? false;
    },

    async revokeOtherSessions(keepSessionId: string): Promise<number> {
      const rows = await client.query(
        'select notesapp_revoke_other_sessions($1) as ended',
        [keepSessionId],
      );
      return rows.rows[0]?.ended ?? 0;
    },

    async openHandoff(tokenDigest: string): Promise<void> {
      if (!/^[0-9a-f]{64}$/.test(tokenDigest))
        throw new OperationalError(
          'unexpected',
          'Tidy Notebook: a handoff is stored as a digest.',
        );
      await client.query('select notesapp_open_handoff($1)', [tokenDigest]);
    },
  };
}
