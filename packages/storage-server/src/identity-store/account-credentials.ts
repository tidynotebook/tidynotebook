import {
  OperationalError,
  type AccountTransaction,
  type SessionRecord,
} from '@tidynotebook/core';
import type pg from 'pg';
import { apiKeyOf, type ApiKeyRow } from '../api-key-row.ts';
import { connectedAppOf, type ConnectedAppRow } from '../connected-app-row.ts';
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
  | 'revokeConnectedApp'
  | 'sessions'
  | 'revokeSession'
  | 'revokeOtherSessions'
  | 'openHandoff'
> {
  return {
    async apiKeys() {
      const rows = await client.query<ApiKeyRow>(
        'select * from notesapp_account_keys()',
      );
      return rows.rows.map(apiKeyOf);
    },

    async createApiKey(input) {
      const rows = await client.query<ApiKeyRow>(
        'select * from notesapp_create_api_key($1, $2, $3, $4)',
        [input.keyId, input.name, input.tokenDigest, input.expiresInDays],
      );
      const row = rows.rows[0];
      return row === undefined ? null : apiKeyOf(row);
    },

    async revokeApiKey(keyId) {
      const rows = await client.query<{ revoked: boolean }>(
        'select notesapp_revoke_api_key($1) as revoked',
        [keyId],
      );
      return rows.rows[0]?.revoked ?? false;
    },

    async connectedApps() {
      const rows = await client.query<ConnectedAppRow>(
        'select * from notesapp_account_connected_apps()',
      );
      return rows.rows.map(connectedAppOf);
    },

    async revokeConnectedApp(grantId) {
      // Apply the function's limits before its statement starts, and keep them through commit.
      await setQueryWorkload(client, 'oauth');
      const rows = await client.query<{ revoked: boolean }>(
        'select notesapp_revoke_connected_app($1) as revoked',
        [grantId],
      );
      return rows.rows[0]?.revoked ?? false;
    },

    async sessions(): Promise<readonly SessionRecord[]> {
      const rows = await client.query<{
        session_id: string;
        user_agent: string | null;
        created_at: Date;
        last_active_at: Date;
        expires_at: Date;
      }>('select * from notesapp_account_sessions()');
      return rows.rows.map((row) => ({
        sessionId: row.session_id,
        userAgent: row.user_agent,
        createdAt: isoOf(row.created_at),
        lastActiveAt: isoOf(row.last_active_at),
        expiresAt: isoOf(row.expires_at),
      }));
    },

    async revokeSession(sessionId: string): Promise<boolean> {
      const rows = await client.query<{ revoked: boolean }>(
        'select notesapp_revoke_session($1) as revoked',
        [sessionId],
      );
      return rows.rows[0]?.revoked ?? false;
    },

    async revokeOtherSessions(keepSessionId: string): Promise<number> {
      const rows = await client.query<{ ended: number }>(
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
