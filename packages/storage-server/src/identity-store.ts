/**
 * PostgreSQL implementation of the account, workspace and installation ports.
 *
 * This module owns the connection pool and assembles the areas of
 * `identity-store/`. Each area holds the SQL of one context and runs it through
 * the unit of work in `identity-store/transactions.ts`.
 *
 * A membership change takes the same advisory workspace lock as a content
 * write, so the two have a defined order. The lock key is the workspace
 * identifier, exactly as in `workspace-store/transaction.ts`, so the two pools
 * contend on the same lock.
 *
 * The runtime role holds no right to insert a workspace, an account, or
 * another account's membership row. Those writes go through the reviewed
 * SECURITY DEFINER functions of the migrations, which check the caller's role
 * themselves. The rules in `@tidynotebook/core` are the first control; those
 * functions and the row policies are the second.
 *
 * Every lock follows one order: the installation lock, then the workspace
 * locks, then the account locks. An installation transaction takes the
 * installation lock first. A workspace transaction takes its workspace lock
 * first, and a database function takes the account lock after it.
 */
import type {
  AccountTransaction,
  Actor,
  CollaborationStore,
  CollaborationTransaction,
  HostedPlanStore,
  InstallationStore,
  InstallationTransaction,
  WorkspaceAdminStore,
  WorkspaceAdminTransaction,
  WorkspaceErasureStore,
} from '@tidynotebook/core';
import { collaborationTransaction } from './collaboration-store.ts';
import { writeAccountAudit } from './identity-store/account-audit.ts';
import {
  accountRemoval,
  type AccountRemoval,
} from './identity-store/account-removal.ts';
import { cachedTaskTimeZones } from './identity-store/account-settings.ts';
import { accountTransaction } from './identity-store/account-transaction.ts';
import {
  actorAccess,
  type ActorAccess,
} from './identity-store/actor-access.ts';
import { hostedPlanStore } from './identity-store/hosted-plan.ts';
import {
  installationSettingsReads,
  type InstallationSettingsReads,
} from './identity-store/installation-settings.ts';
import { installationTransaction } from './identity-store/installation-transaction.ts';
import {
  operatorAccess,
  type OperatorAccess,
} from './identity-store/operator-store.ts';
import {
  accountRegistration,
  type AccountRegistration,
} from './identity-store/registration.ts';
import { assertUuid } from './identity-store/stored-values.ts';
import {
  accessOf,
  identityTransactions,
} from './identity-store/transactions.ts';
import {
  usageAnalyticsConsent,
  type UsageAnalyticsConsent,
} from './identity-store/usage-analytics.ts';
import { workspaceErasure } from './identity-store/workspace-erasure.ts';
import { workspaceTransaction } from './identity-store/workspace-transaction.ts';
import {
  openPool,
  poolSizes,
  servingPool,
  untilNextStatement,
} from './pool.ts';
import { uuidLiteral } from './workspace-store/errors.ts';
import {
  defaultConnectionTimeoutMs,
  WorkspaceUnavailableError,
} from './workspace-store/index.ts';

/** An identity store and the calls that a process needs to manage its pool. */
export type IdentityStoreHandle = CollaborationStore &
  WorkspaceAdminStore &
  InstallationStore &
  InstallationSettingsReads &
  HostedPlanStore &
  WorkspaceErasureStore &
  ActorAccess &
  AccountRegistration &
  AccountRemoval &
  OperatorAccess &
  UsageAnalyticsConsent & {
    /**
     * Appends one content free record to the audit trail of an account. The
     * operator recovery command uses it.
     */
    recordAccountAudit(accountId: string, action: string): Promise<void>;
    /** Closes every pooled connection. */
    close(): Promise<void>;
  };

/** Options of one identity store pool. */
export type IdentityStoreOptions = {
  /** Maximum pooled connections. */
  readonly poolSize?: number;
};

/** Opens the account and workspace administration store. */
export function openIdentityStore(
  databaseUrl: string,
  options: IdentityStoreOptions = {},
): IdentityStoreHandle {
  const pool = openPool({
    connectionString: databaseUrl,
    poolName: 'identity',
    ...servingPool(options.poolSize ?? poolSizes.identity),
    // Every pool of this server takes the same bound. A pool with no bound
    // waits for a free slot and for the connection itself without end, so one
    // unreachable database turns into a queue of held request slots.
    connectionTimeoutMillis: defaultConnectionTimeoutMs,
  });
  const transactions = identityTransactions(pool);
  const { inTransaction } = transactions;
  const taskTimeZones = cachedTaskTimeZones();

  return {
    ...actorAccess(pool, transactions),
    ...accountRegistration(transactions),
    ...accountRemoval(transactions),
    ...hostedPlanStore(transactions),
    ...installationSettingsReads(transactions),
    ...operatorAccess(transactions),
    ...usageAnalyticsConsent(pool, transactions),
    ...workspaceErasure(transactions),

    collaboration<T>(
      actor: Actor | null,
      workspaceId: string | null,
      run: (tx: CollaborationTransaction) => Promise<T>,
      options: { readonly workspaceLock?: false } = {},
    ): Promise<T> {
      return inTransaction(
        actor?.accountId ?? null,
        options.workspaceLock === false ? null : workspaceId,
        (client, first) =>
          run(
            collaborationTransaction(
              client,
              workspaceId,
              first && untilNextStatement(client, first.rows[0]?.role ?? null),
            ),
          ),
        accessOf(actor),
        workspaceId === null
          ? undefined
          : `select notesapp_member_role(${uuidLiteral(workspaceId, 'the workspace')}) as role`,
      );
    },

    installation<T>(
      actor: Actor,
      run: (tx: InstallationTransaction) => Promise<T>,
    ): Promise<T> {
      assertUuid(actor.accountId, 'the actor account');
      return inTransaction(
        actor.accountId,
        null,
        async (client) => {
          // The first lock of the one order, before anything is read, so the
          // standing and the count that the use case reads are the ones its
          // change acts on.
          await client.query('select notesapp_lock_installation()');
          return run(installationTransaction(client));
        },
        accessOf(actor),
      );
    },

    account<T>(
      actor: Actor,
      run: (tx: AccountTransaction) => Promise<T>,
    ): Promise<T> {
      assertUuid(actor.accountId, 'the actor account');
      return inTransaction(
        actor.accountId,
        null,
        (client) =>
          run(accountTransaction(client, actor.accountId, taskTimeZones)),
        accessOf(actor),
      );
    },

    workspace<T>(
      actor: Actor,
      workspaceId: string,
      run: (tx: WorkspaceAdminTransaction) => Promise<T>,
    ): Promise<T> {
      assertUuid(actor.accountId, 'the actor account');
      assertUuid(workspaceId, 'the workspace');
      return inTransaction(
        actor.accountId,
        workspaceId,
        async (client) => {
          const seen = await client.query(
            'select id from workspaces where id = $1',
            [workspaceId],
          );
          if (seen.rowCount === 0)
            throw new WorkspaceUnavailableError(workspaceId);
          return run(
            workspaceTransaction(client, actor.accountId, workspaceId),
          );
        },
        accessOf(actor),
      );
    },

    async recordAccountAudit(accountId: string, action: string): Promise<void> {
      assertUuid(accountId, 'the account');
      await inTransaction(accountId, null, (client) =>
        writeAccountAudit(client, accountId, {
          action,
          targetKind: 'account',
          targetId: accountId,
        }),
      );
    },

    async close(): Promise<void> {
      await pool.end();
    },
  };
}
