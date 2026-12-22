import { actionsForRole, workspaceRoles } from '@tidynotebook/core';
import type pg from 'pg';
import type {
  ArchiveDelete,
  ArchiveIntakeCandidate,
} from '../object-store/cleanup.ts';
import { importIntakeFromKey } from '../object-store/keys.ts';
import { runArchiveDelete } from './archive-delete-claim.ts';
import type {
  ArchiveCleanupDeadline,
  ArchiveDeleteClaim,
  CoordinationQuery,
} from './queries.ts';

const archiveWriteRoles = workspaceRoles.filter((role) =>
  actionsForRole(role).includes('write'),
);

export type ArchiveDeletes = {
  dueArchiveDeletes(
    now: Date,
    workspaceId?: string,
    deadline?: ArchiveCleanupDeadline,
  ): Promise<readonly ArchiveDelete[]>;
  withArchiveDeleteClaim(
    key: string,
    signal: AbortSignal,
    run: (claim: ArchiveDeleteClaim) => Promise<boolean>,
  ): Promise<boolean>;
  readArchiveDeleteSession(
    deadline: ArchiveCleanupDeadline & { readonly claim: ArchiveDeleteClaim },
  ): Promise<string | null>;
  waitForArchiveDeletes(): Promise<void>;
  queueExpiredArchiveIntakes(
    intakes: readonly ArchiveIntakeCandidate[],
    now: Date,
    inactiveBefore: Date,
    deadline?: ArchiveCleanupDeadline,
  ): Promise<readonly string[]>;
  queueOrphanedArchiveIntake(
    accountId: string,
    workspaceId: string,
    importId: string,
    generation: string,
    sessionId: string | null,
  ): Promise<boolean>;
  finishArchiveDelete(
    entry: ArchiveDelete,
    deadline?: ArchiveCleanupDeadline,
  ): Promise<void>;
  retryArchiveDelete(
    entry: ArchiveDelete,
    now: Date,
    deadline?: ArchiveCleanupDeadline,
  ): Promise<void>;
  claimArchiveRetirementDelete(
    entry: ArchiveDelete,
    now: Date,
    deadline?: ArchiveCleanupDeadline,
  ): Promise<boolean>;
  preserveArchiveIntake(
    entry: ArchiveDelete,
    latestPart: Date,
    deadline?: ArchiveCleanupDeadline,
  ): Promise<boolean>;
};

function storedAction(text: string): ArchiveDelete['action'] {
  if (text === 'object' || text === 'session' || text === 'marker') return text;
  throw new Error('The archive delete queue contains an invalid action.');
}

/**
 * The queue of the archive objects to delete, and the claim that one process
 * holds while it deletes one.
 *
 * @param cleansInactive read at each run, because an operator can switch the
 *   cleanup of inactive intakes off.
 */
export function archiveDeletes(
  pool: pg.Pool,
  query: CoordinationQuery,
  cleansInactive: () => boolean,
): ArchiveDeletes {
  const running = new Set<Promise<boolean>>();
  return {
    withArchiveDeleteClaim(key, signal, run) {
      const work = runArchiveDelete(pool, query, key, signal, run);
      running.add(work);
      return work.finally(() => {
        running.delete(work);
      });
    },

    async readArchiveDeleteSession(deadline) {
      const { rows } = await query(
        'select public.notesapp_archive_delete_session($1) as "sessionId"',
        [deadline.claim.key],
        deadline,
      );
      return rows[0]?.sessionId ?? null;
    },

    async waitForArchiveDeletes() {
      await Promise.allSettled(running);
    },

    async dueArchiveDeletes(now, workspaceId, deadline) {
      const result = await query(
        'select object_key as key, action, session_id as "sessionId", retirement_observed_at as "observedAt", retirement_delete_started as "deleteStarted" from notesapp_due_archive_import_deletes($1, $2, $3) /* not null: key, action, deleteStarted */',
        [now, workspaceId ?? null, cleansInactive()],
        deadline,
      );
      return result.rows.map(
        ({ key, action, sessionId, observedAt, deleteStarted }) => ({
          key,
          action: storedAction(action),
          sessionId,
          ...(observedAt === null ? {} : { retirementObservedAt: observedAt }),
          ...(observedAt !== null && deleteStarted
            ? { retirementDeleteStarted: true as const }
            : {}),
        }),
      );
    },

    async queueExpiredArchiveIntakes(intakes, now, inactiveBefore, deadline) {
      if (intakes.length === 0) return [];
      const { rows } = await query(
        'select public.notesapp_queue_expired_archive_intakes($1, $2, $3, $4, $5) as key /* not null: key */',
        [
          JSON.stringify(intakes),
          now,
          inactiveBefore,
          archiveWriteRoles,
          cleansInactive(),
        ],
        deadline,
      );
      return rows.map(({ key }) => key);
    },

    async queueOrphanedArchiveIntake(
      accountId,
      workspaceId,
      importId,
      generation,
      sessionId,
    ) {
      const result = await query(
        'select public.notesapp_queue_orphaned_archive_intake($1, $2, $3, $4, $5, $6) as queued',
        [
          accountId,
          workspaceId,
          importId,
          generation,
          sessionId,
          archiveWriteRoles,
        ],
      );
      return result.rows[0]?.queued === true;
    },

    async finishArchiveDelete({ key, action }, deadline) {
      await query(
        'select notesapp_finish_archive_import_delete($1, $2)',
        [key, action],
        deadline,
      );
    },

    async retryArchiveDelete({ key, action }, now, deadline) {
      await query(
        'select notesapp_retry_archive_import_delete($1, $2, $3)',
        [key, action, now],
        deadline,
      );
    },

    async claimArchiveRetirementDelete(
      { key, retirementObservedAt },
      now,
      deadline,
    ) {
      if (retirementObservedAt === undefined) return false;
      const { rows } = await query(
        'select public.notesapp_claim_archive_retirement_delete($1, $2, $3) as claimed',
        [key, retirementObservedAt, now],
        deadline,
      );
      return rows[0]?.claimed === true;
    },

    async preserveArchiveIntake(
      { key, retirementObservedAt },
      latestPart,
      deadline,
    ) {
      const intake = importIntakeFromKey(key);
      if (intake === null || retirementObservedAt === undefined) return false;
      const { rows } = await query(
        'select public.notesapp_keep_archive_intake($1, $2, $3, $4, $5, $6) as kept',
        [
          intake.workspaceId,
          intake.accountId,
          intake.importId,
          retirementObservedAt,
          latestPart,
          archiveWriteRoles,
        ],
        deadline,
      );
      return rows[0]?.kept === true;
    },
  };
}
