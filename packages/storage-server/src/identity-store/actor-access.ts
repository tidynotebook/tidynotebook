import type { ConsentRecord, ControlStanding, Role } from '@tidynotebook/core';
import type pg from 'pg';
import { storedStanding } from '../account-controls-row.ts';
import { resolveOAuthToken, type OAuthTokenIdentity } from '../oauth-store.ts';
import { queryBatch } from '../pool.ts';
import { uuidLiteral } from '../workspace-store/errors.ts';
import { consentOf, consentQuery } from './account-consent.ts';
import { asRole, assertUuid } from './stored-values.ts';
import { actorSetting, type IdentityTransactions } from './transactions.ts';

/** The account of a session and its standing (record 0201). */
export type SessionStanding = {
  readonly accountId: string;
  readonly standing: ControlStanding;
};

/** What the actor resolver reads about one account. */
export type AccountAccess = {
  readonly memberships: readonly {
    readonly workspaceId: string;
    readonly role: Role;
    readonly personal?: boolean;
    readonly welcomePending?: boolean;
  }[];
  readonly consent: ConsentRecord | null;
};

export type ApiKeyIdentity = SessionStanding & {
  readonly authUserId: string;
  readonly email: string;
  readonly name: string;
};

export type ActorAccess = {
  /**
   * The account that a session of a Better Auth user serves: an enabled
   * account that is not removed, or `null` (record 0111). The actor resolver
   * and the session create hook both ask this, so a disabled account gets no
   * actor and no new session.
   */
  sessionAccount(authUserId: string): Promise<string | null>;
  /**
   * The account that a session serves and its standing, or `null` for the
   * same accounts as `sessionAccount` (records 0111 and 0201). The actor
   * resolver reads it, so a locked account keeps only its list.
   */
  sessionStanding(authUserId: string): Promise<SessionStanding | null>;
  /** Resolve one unexpired key of an enabled account. No secret is returned. */
  apiKeyIdentity(tokenDigest: string): Promise<ApiKeyIdentity | null>;
  /** Resolve an MCP access token through the existing runtime pool (0225). */
  oauthTokenIdentity(
    digest: string,
    resource: string,
  ): Promise<OAuthTokenIdentity | null>;
  /**
   * The workspaces that one notice stream may still hear about, or `null`
   * when its session ended or expired, or no longer serves an enabled
   * account (record 0129). Nothing caches the answer.
   */
  noticeAccess(
    sessionId: string,
    accountId: string,
  ): Promise<readonly string[] | null>;
  /** The current role of one account in each of its workspaces. */
  memberships(accountId: string): Promise<AccountAccess['memberships']>;
  /**
   * The current memberships of one account and the legal documents that it
   * accepted, read in one round trip. The actor resolver reads it on every
   * request, and nothing caches the answer.
   */
  accountAccess(accountId: string): Promise<AccountAccess>;
};

/** The account behind a credential and what that account may reach now. */
export function actorAccess(
  pool: pg.Pool,
  { oneStatement, withClient }: IdentityTransactions,
): ActorAccess {
  return {
    async sessionAccount(authUserId: string): Promise<string | null> {
      const [row] = await oneStatement<{ account: string | null }>(
        'select notesapp_session_account($1) as account',
        [authUserId],
      );
      return row?.account ?? null;
    },

    async sessionStanding(authUserId: string): Promise<SessionStanding | null> {
      const [row] = await oneStatement<{
        account_id: string;
        standing: string;
      }>('select account_id, standing from notesapp_session_standing($1)', [
        authUserId,
      ]);
      return row === undefined
        ? null
        : {
            accountId: row.account_id,
            standing: storedStanding(row.standing),
          };
    },

    async apiKeyIdentity(tokenDigest: string): Promise<ApiKeyIdentity | null> {
      const [row] = await oneStatement<{
        account_id: string;
        auth_user_id: string;
        standing: string;
        email: string;
        name: string;
      }>('select * from notesapp_api_key_identity($1)', [tokenDigest]);
      return row === undefined
        ? null
        : {
            accountId: row.account_id,
            authUserId: row.auth_user_id,
            standing: storedStanding(row.standing),
            email: row.email,
            name: row.name,
          };
    },

    oauthTokenIdentity: (digest, resource) =>
      resolveOAuthToken(pool, digest, resource),

    async noticeAccess(
      sessionId: string,
      accountId: string,
    ): Promise<readonly string[] | null> {
      assertUuid(accountId, 'the account');
      const [row] = await oneStatement<{ workspaces: string[] | null }>(
        'select notesapp_notice_access($1, $2) as workspaces',
        [sessionId, accountId],
      );
      return row?.workspaces ?? null;
    },

    async memberships(accountId: string) {
      return (await this.accountAccess(accountId)).memberships;
    },

    async accountAccess(accountId: string): Promise<AccountAccess> {
      const account = uuidLiteral(accountId, 'the account');
      return withClient(async (client) => {
        // Several statements of one message without `begin` run as one
        // transaction, so a failure leaves nothing open.
        const [, memberships, consent] = await queryBatch(client, [
          actorSetting(account),
          `select m.workspace_id, notesapp_member_role(m.workspace_id) as role, w.personal,
             (n.workspace_id is not null and n.completed_at is null
               and (n.attempted_at is null or n.attempted_at <= now() - interval '5 minutes')) as welcome_pending
             from memberships m join workspaces w on w.id = m.workspace_id
             left join workspace_welcome_notes n on n.workspace_id = w.id and w.personal and m.role = 'owner'
             where m.account_id = ${account} order by m.workspace_id`,
          consentQuery(account),
        ]);
        const rows: readonly {
          workspace_id: string;
          role: string;
          personal: boolean;
          welcome_pending: boolean;
        }[] = memberships?.rows ?? [];
        return {
          memberships: rows.map((row) => ({
            workspaceId: row.workspace_id,
            role: asRole(row.role),
            personal: row.personal,
            welcomePending: row.welcome_pending,
          })),
          consent: consentOf(consent?.rows[0]),
        };
      });
    },
  };
}
