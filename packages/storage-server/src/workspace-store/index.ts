/**
 * The composition root of the PostgreSQL workspace store.
 *
 * This module owns the connection pool and assembles the repositories over the
 * unit of work in `transaction.ts`. Each repository holds the SQL of one
 * context and implements its slice of the port; `createTransaction` spreads
 * them into the one `WorkspaceTransaction` that the unit of work hands to a
 * callback. The store keeps the same public surface as before the split.
 *
 * One call to `transact` opens one database transaction. It sets the actor
 * identity for that transaction only, then locks the workspace row, so the
 * commit ordered cursor cannot skip a transaction that commits late. `accept`
 * performs the atomic write inside a savepoint, so an expected domain failure
 * leaves the open transaction usable and writes nothing.
 */
import { createHash, randomUUID } from 'node:crypto';
import type { NodePgDatabase } from 'drizzle-orm/node-postgres';
import pg from 'pg';
import { openPool, poolSizes, servingPool } from '../pool.ts';
import { databaseWorkloads } from '../database-workloads.ts';
import { permitRead, stableRead } from '@tidynotebook/core';
import type {
  Actor,
  DocumentService,
  PublicationReader,
  PublicationStore,
  Result,
  WorkspaceStore,
  TagFill,
  WorkspaceTransaction,
  WelcomeNoteStore,
  WelcomeNoteTransaction,
} from '@tidynotebook/core';
import { takeMarks } from '../search-state.ts';
import { settleSearchWords } from '../search-words.ts';
import { runSyncCleanup } from '../snapshots.ts';
import {
  isDatabaseUnavailable,
  operational,
  WorkspaceUnavailableError,
} from './errors.ts';
import {
  runTransaction,
  withSerializationRetry,
  workspaceStoreInTransaction,
  type TransactionBuilder,
} from './transaction.ts';
import type { OpeningReads } from './context.ts';
import {
  notePreparation,
  type NotePreparation,
  type PreparationLimits,
  type PreparedNotes,
} from './prepared-notes.ts';
import { membershipRepository } from './membership-repository.ts';
import { dailyNoteSettingsRepository } from './daily-note-settings-repository.ts';
import { favoritesRepository } from './favorites-repository.ts';
import { folderLinksRepository } from './folder-links-repository.ts';
import { readOnlyFoldersRepository } from './read-only-folders-repository.ts';
import { createNoteRefresh } from '../note-refresh.ts';
import { createTagFill } from '../tag-fill.ts';
import { createWorkspaceTurns } from '../workspace-turns.ts';
import { tagsRepository } from './tags-repository.ts';
import {
  cleanupTagRenames,
  tagRenamesRepository,
} from './tag-renames-repository.ts';
import { templateSettingsRepository } from './template-settings-repository.ts';
import { notesRepository } from './notes-repository.ts';
import { historyRepository } from './history-repository.ts';
import { trashRepository } from './trash-repository.ts';
import { searchRepository } from './search-repository.ts';
import { purgeObservedTasks } from './task-trash.ts';
import { taskReads } from './task-reads.ts';
import { takeBackTasks } from './task-returns.ts';
import { writeTask } from './task-writes.ts';
import { syncRepository } from './sync-repository.ts';
import { archiveImportRepository } from './archive-imports.ts';
import { readChangeSummaries } from './change-summaries.ts';
import {
  pendingWelcomeNote,
  welcomeNoteRepository,
} from './welcome-note-repository.ts';
import {
  probePublicationWrite,
  runPublicationRead,
} from './publication-transaction.ts';
import { publicationsRepository } from './publications-repository.ts';
import {
  publicationsOwnerRepository,
  runPublicationCleanup,
  type OwnedPublishedLink,
  type PublicationCleanupResult,
  type PublishedLinkDraft,
} from './publications-owner.ts';
import {
  reportPublication,
  type PublicationReport,
} from './publication-report.ts';
import {
  unlockPublication,
  type PublicationUnlockAttempt,
  type PublicationUnlockResult,
} from './publication-unlock.ts';

export {
  DatabaseFailure,
  isLockedRefusal,
  writeRefusalCode,
  WorkspaceUnavailableError,
} from './errors.ts';
export type {
  OwnedPublishedLink,
  PublicationCleanupResult,
  PublishedLinkDraft,
} from './publications-owner.ts';
export type { PublicationReport } from './publication-report.ts';
export type {
  PublicationUnlockAttempt,
  PublicationUnlockResult,
} from './publication-unlock.ts';

/**
 * What one readiness read learns about the database behind the pool.
 *
 * The read answers instead of throwing, because an unreachable database is a
 * readiness answer and not a fault of the caller.
 */
export type DatabaseProbeResult = {
  /** True when a pooled connection answered a trivial statement. */
  readonly reachable: boolean;
  /**
   * The number of applied migrations, or `null` when the database gave no
   * answer. A reachable database with no answer has no migrated schema.
   */
  readonly schemaVersion: number | null;
};

/** Options of one storage pool. */
export type WorkspaceStoreOptions = {
  /** Maximum pooled connections. A test uses one to reuse one connection. */
  readonly poolSize?: number;
  /** Statement timeout of every pooled connection, in milliseconds. */
  readonly statementTimeoutMs?: number;
  /**
   * How long a caller waits for a free connection, in milliseconds.
   *
   * Defaults to {@link defaultConnectionTimeoutMs}.
   */
  readonly connectionTimeoutMs?: number;
  /** Migration tests write to snapshots older than the contributor tables. */
  readonly recordRevisionContributors?: boolean;
  /** The limits of the parse of a large move before its transaction. */
  readonly preparation?: Partial<PreparationLimits>;
  /** Learns that the read of the stale notes of a workspace, or of one, failed. */
  readonly reportNoteFault?: () => void;
  /** Learns that a search took too long, so the text index answered. */
  readonly reportSearchStop?: () => void;
};

/** The rest between two batches of notes, for the other work of the server. */
const noteWorkRestMs = 10;

/** The pool bounds both checkout and connection startup. */
export const defaultConnectionTimeoutMs = 1000;

/**
 * The links of one workspace, as their owner reads and changes them.
 *
 * The owner path holds a verified actor, so each call opens one workspace
 * transaction with the identity of that actor. The reader path of
 * `publications` below holds no actor and never reaches these calls.
 */
export type PublishedLinkStore = {
  /** Writes one more link of this workspace, or refuses as the rule decided. */
  create(
    actor: Actor,
    workspaceId: string,
    draft: PublishedLinkDraft,
  ): Promise<Result<OwnedPublishedLink>>;
  /** Every link of this workspace, newest first, and no digest of any. */
  list(
    actor: Actor,
    workspaceId: string,
  ): Promise<readonly OwnedPublishedLink[]>;
  /** Stops one link of this workspace at `at`. */
  revoke(
    actor: Actor,
    workspaceId: string,
    publicationId: string,
    at: Date,
  ): Promise<Result<OwnedPublishedLink>>;
};

/** A workspace store and the calls that a process needs to manage its pool. */
export type WorkspaceStoreHandle = WorkspaceStore &
  NotePreparation &
  TagFill & {
    pendingWelcomeNote: WelcomeNoteStore['pendingWelcomeNote'];
    welcomeNote: WelcomeNoteStore['welcomeNote'];
    /**
     * The read-only store of the reader path.
     *
     * It is the `PublicationStore` port of `packages/core`. Its transaction is
     * marked read only and holds no actor.
     */
    publications: PublicationStore;
    /** The owner side of published links, which needs a verified actor. */
    publishedLinks: PublishedLinkStore;
    /**
     * Turns the password of one link into a reading ticket.
     *
     * It is the one write of the published boundary, so it opens a transaction
     * of its own rather than the read-only unit of work above. The password
     * digest stays inside this package: the caller passes a callback that
     * answers whether the password matches, and it receives no digest of any
     * kind. See `publication-unlock.ts`.
     */
    unlockPublication(
      attempt: PublicationUnlockAttempt,
    ): Promise<PublicationUnlockResult>;
    /**
     * Stores one report of a link that opens now, or nothing for any other
     * token. It is the second write of the published boundary, one statement that
     * calls one function. See `publication-report.ts`.
     */
    reportPublication(report: PublicationReport): Promise<void>;
    /**
     * Removes every link that stopped before `cutoff` and every expired ticket.
     *
     * The hourly cleanup of `apps/server` calls it. A revoked link and an
     * expired link stop opening at once, because the resolve rule reads the
     * record on every request, so this run only takes the dead record away.
     */
    cleanupPublications(cutoff: Date): Promise<PublicationCleanupResult>;
    /**
     * The SQLSTATE that PostgreSQL answers for a write inside the read-only
     * publication transaction.
     *
     * A guarantee that no test can see is a comment, so this call makes the read
     * only transaction observable, as `readPooledIdentity` below makes the
     * absence of an identity leak observable. The attempted write can leave no
     * row behind: see `publication-transaction.ts`.
     */
    probePublicationWrite(): Promise<string>;
    /**
     * Removes expired snapshots and change records older than the retention.
     *
     * Revisions, contents, receipts, and purge markers are left alone, so saved
     * history stays valid beyond the event window. Returns how many snapshot
     * rows and change rows were removed.
     */
    cleanupSync(now: Date): Promise<{
      expiredSnapshots: number;
      oldChanges: number;
    }>;
    /** Brings the words of each workspace up to its notes. */
    settleSearchWords(stopped?: () => boolean): Promise<void>;
    /**
     * Deletes the renames of a tag that can no longer be undone, with the
     * undo work of their notes. Returns the number of deleted rows.
     */
    cleanupTagRenames(): Promise<number>;
    /**
     * The identity setting of one pooled connection outside a transaction.
     *
     * The value must be `null`. The transaction identity is set with the local
     * flag of `set_config`, so it disappears at commit or rollback and cannot
     * reach the next user of the connection.
     *
     * The call takes whichever connection the pool hands out, so it proves the
     * absence of a leak only at pool size 1, where that is the connection the
     * earlier transaction used.
     */
    readPooledIdentity(): Promise<string | null>;
    /** Reads the database and schema state without waiting behind workspace traffic. */
    probeDatabase(): Promise<DatabaseProbeResult>;
    /** Closes every pooled connection. */
    close(): Promise<void>;
  };

/** The answer of a read that no pooled connection could complete. */
const unreachableDatabase: DatabaseProbeResult = {
  reachable: false,
  schemaVersion: null,
};

/** Builds the port implementation over one open transaction. */
function createTransaction(
  client: pg.PoolClient,
  db: NodePgDatabase,
  actor: Actor,
  workspaceId: string,
  documents: DocumentService,
  recordRevisionContributors: boolean,
  opening: OpeningReads,
  prepared: PreparedNotes | null = null,
): WorkspaceTransaction {
  const context = {
    client,
    db,
    actor,
    workspaceId,
    documents,
    ...opening,
    prepared,
  };
  return {
    tasks: () => ({
      ...taskReads(context),
      emptyTrash: (mutationId, digest, entries) =>
        purgeObservedTasks(context, mutationId, digest, entries),
      write: (request) => writeTask(context, request),
      takeBack: (deviceId, returned) =>
        takeBackTasks(context, deviceId, returned),
    }),
    ...membershipRepository(context),
    ...dailyNoteSettingsRepository(context),
    ...templateSettingsRepository(context),
    ...favoritesRepository(context),
    ...readOnlyFoldersRepository(context),
    folderLinks: () => folderLinksRepository(context),
    ...tagsRepository(context),
    tagRenames: () => tagRenamesRepository(context),
    ...notesRepository(context),
    ...historyRepository(context),
    ...trashRepository(context),
    ...searchRepository(context),
    ...syncRepository(context, recordRevisionContributors),
    archiveImports: () => archiveImportRepository(context),
    changeSummaries: (query) => readChangeSummaries(context, query),
  };
}

export function workspaceTransactions(
  connection: pg.Pool | pg.PoolClient,
  documents: DocumentService,
  recordRevisionContributors = true,
  prepared: PreparedNotes | null = null,
): WorkspaceStore {
  return {
    documents,
    transact(actor, workspaceId, run, options = {}) {
      const once = () =>
        runTransaction(
          connection,
          actor,
          workspaceId,
          run,
          options,
          (client, db, transactionActor, scope, opening) =>
            createTransaction(
              client,
              db,
              transactionActor,
              scope,
              documents,
              recordRevisionContributors,
              opening,
              prepared,
            ),
        );
      return options.isolation === 'repeatable-read'
        ? withSerializationRetry(once)
        : once();
    },
  };
}

/** The store of a pool, with the preparation of large moves. */
function preparingStore(
  pool: pg.Pool,
  documents: DocumentService,
  recordRevisionContributors: boolean,
  { preparation }: WorkspaceStoreOptions,
): WorkspaceStore & NotePreparation {
  const storeWith = (prepared: PreparedNotes | null) =>
    workspaceTransactions(
      pool,
      documents,
      recordRevisionContributors,
      prepared,
    );
  return {
    ...storeWith(null),
    ...notePreparation(
      (actor, workspaceId) => (run) =>
        runTransaction(
          pool,
          actor,
          workspaceId,
          async (reads: Parameters<typeof run>[0]) =>
            (await permitRead(reads.tx, actor, workspaceId)).ok
              ? run(reads)
              : null,
          stableRead,
          (client, db, transactionActor, scope, opening) => ({
            client,
            db,
            tx: createTransaction(
              client,
              db,
              transactionActor,
              scope,
              documents,
              recordRevisionContributors,
              opening,
            ),
          }),
        ),
      storeWith,
      preparation,
    ),
  };
}

/** Opens one connection of the pool for a call that is not a transaction. */
function clientsOf(pool: pg.Pool) {
  return async <T>(run: (client: pg.PoolClient) => Promise<T>): Promise<T> => {
    let client: pg.PoolClient;
    try {
      client = await pool.connect();
    } catch (error) {
      throw operational(error);
    }
    try {
      return await run(client);
    } catch (error) {
      throw operational(error);
    } finally {
      client.release();
    }
  };
}

/**
 * The work on the notes that a workspace already had. Each use of a workspace
 * through `transact` starts the read of its stale notes.
 */
function noteWork<Content extends WorkspaceStore>(
  pool: pg.Pool,
  documents: DocumentService,
  content: Content,
  {
    recordRevisionContributors,
    reportNoteFault,
    reportSearchStop,
  }: WorkspaceStoreOptions,
): {
  readonly served: Content & TagFill;
  readonly stop: () => Promise<void>;
} {
  const turns = createWorkspaceTurns(noteWorkRestMs);
  const { fillTags } = createTagFill(content, clientsOf(pool), {}, turns);
  const { refreshNotes } = createNoteRefresh(
    () => pool.connect(),
    (client) =>
      workspaceTransactions(client, documents, recordRevisionContributors),
    turns,
    () => reportNoteFault?.(),
  );
  return {
    served: {
      ...content,
      async transact(actor, workspaceId, run, options) {
        const value = await content.transact(actor, workspaceId, run, options);
        const { stopped, stale } = takeMarks(workspaceId);
        if (stopped) reportSearchStop?.();
        void refreshNotes(actor, workspaceId, stale);
        return value;
      },
      fillTags,
    },
    stop: turns.stop,
  };
}

/** Opens a workspace store over one PostgreSQL connection pool. */
export function openWorkspaceStore(
  databaseUrl: string,
  documents: DocumentService,
  options: WorkspaceStoreOptions = {},
): WorkspaceStoreHandle {
  const recordRevisionContributors =
    options.recordRevisionContributors !== false;
  const pool = openPool({
    connectionString: databaseUrl,
    poolName: 'content',
    ...servingPool(options.poolSize ?? poolSizes.content),
    connectionTimeoutMillis:
      options.connectionTimeoutMs ?? defaultConnectionTimeoutMs,
    ...(options.statementTimeoutMs === undefined
      ? {}
      : { statement_timeout: options.statementTimeoutMs }),
  });
  const readinessPool = openPool({
    connectionString: databaseUrl,
    usePoolTimeouts: true,
    poolName: 'readiness',
    ...servingPool(poolSizes.readiness),
    connectionTimeoutMillis: 400,
    statement_timeout: databaseWorkloads.readiness.statementTimeoutMs,
    lock_timeout: databaseWorkloads.readiness.lockTimeoutMs,
    query_timeout: 400,
  });

  const withClient = clientsOf(pool);
  const content = preparingStore(
    pool,
    documents,
    recordRevisionContributors,
    options,
  );
  const { served, stop } = noteWork(pool, documents, content, options);

  return {
    ...served,
    async pendingWelcomeNote(actor, workspaceId) {
      try {
        return await runTransaction(
          pool,
          actor,
          workspaceId,
          pendingWelcomeNote,
          { readOnly: true },
          (client, db, transactionActor, scope) => ({
            client,
            db,
            actor: transactionActor,
            workspaceId: scope,
            documents,
          }),
        );
      } catch (error) {
        if (error instanceof WorkspaceUnavailableError) return false;
        throw error;
      }
    },
    async welcomeNote(actor, workspaceId, run) {
      const build: TransactionBuilder<WelcomeNoteTransaction> = (
        client,
        db,
        transactionActor,
        scope,
        opening,
      ) => {
        const tx = createTransaction(
          client,
          db,
          transactionActor,
          scope,
          documents,
          recordRevisionContributors,
          opening,
        );
        const content = workspaceStoreInTransaction(
          documents,
          transactionActor,
          scope,
          tx,
        );
        return welcomeNoteRepository(
          {
            client,
            db,
            actor: transactionActor,
            workspaceId: scope,
            documents,
          },
          content,
        );
      };
      try {
        return await runTransaction(pool, actor, workspaceId, run, {}, build);
      } catch (error) {
        // The failed content transaction is gone. Record only a fixed code
        // in a new transaction, without replacing a concurrent completion.
        try {
          await runTransaction(
            pool,
            actor,
            workspaceId,
            (tx) => tx.record('unexpected'),
            {},
            build,
          );
        } catch {
          // An unavailable database cannot keep its own failure record. The
          // caller still logs the safe unexpected failure code.
        }
        throw error;
      }
    },
    publications: {
      read<T>(run: (reader: PublicationReader) => Promise<T>): Promise<T> {
        return runPublicationRead(pool, run, publicationsRepository);
      },
    },

    publishedLinks: {
      create(actor, workspaceId, draft) {
        return runTransaction(
          pool,
          actor,
          workspaceId,
          (owner) => owner.create(draft),
          {},
          publicationsOwnerRepository,
        );
      },
      list(actor, workspaceId) {
        return runTransaction(
          pool,
          actor,
          workspaceId,
          (owner) => owner.list(),
          { readOnly: true, isolation: 'repeatable-read' },
          publicationsOwnerRepository,
        );
      },
      revoke(actor, workspaceId, publicationId, at) {
        return runTransaction(
          pool,
          actor,
          workspaceId,
          (owner) => owner.revoke(publicationId, at),
          {},
          publicationsOwnerRepository,
        );
      },
    },

    unlockPublication(
      attempt: PublicationUnlockAttempt,
    ): Promise<PublicationUnlockResult> {
      return unlockPublication(pool, attempt);
    },

    reportPublication(report: PublicationReport): Promise<void> {
      return reportPublication(pool, report);
    },

    cleanupPublications: (cutoff) =>
      withClient((client) => runPublicationCleanup(client, cutoff)),

    async probePublicationWrite(): Promise<string> {
      return probePublicationWrite(pool, {
        ticketDigest: createHash('sha256')
          .update(randomUUID(), 'utf8')
          .digest('hex'),
        workspaceId: randomUUID(),
        publicationId: randomUUID(),
      });
    },

    cleanupSync: (now) => withClient((client) => runSyncCleanup(client, now)),
    settleSearchWords: (stopped) => settleSearchWords(withClient, stopped),
    cleanupTagRenames: () => cleanupTagRenames(withClient),

    async readPooledIdentity(): Promise<string | null> {
      const client = await pool.connect();
      try {
        const result = await client.query(
          "select nullif(current_setting('notesapp.account_id', true), '') as value",
        );
        return result.rows[0]?.value ?? null;
      } finally {
        client.release();
      }
    },

    async probeDatabase(): Promise<DatabaseProbeResult> {
      try {
        // Pool.query discards the client on a read timeout, so the next probe can reconnect.
        const result = await readinessPool.query(
          'select public.notesapp_schema_version() as version',
        );
        return { reachable: true, schemaVersion: result.rows[0]?.version ?? 0 };
      } catch (error) {
        return error instanceof pg.DatabaseError &&
          error.severity === 'ERROR' &&
          !isDatabaseUnavailable(error)
          ? { reachable: true, schemaVersion: null }
          : unreachableDatabase;
      }
    },

    async close(): Promise<void> {
      await stop();
      await Promise.all([pool.end(), readinessPool.end()]);
    },
  };
}
