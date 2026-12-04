import { authorize, type Actor } from '../identity/actor.ts';
import { fail, type Result } from './model.ts';
import type { SyncAreas, SyncEntityKind, WorkspaceStore } from './ports.ts';

export type ChangePosition = {
  readonly cursor: string;
  readonly tail?: {
    readonly kind: Exclude<SyncEntityKind, 'membership'>;
    readonly id: string;
  };
};

export type ChangeSummary = {
  readonly kind:
    | 'note'
    | 'attachment'
    | 'file_purge'
    | 'task'
    | 'task_completion'
    | 'task_reopen'
    | 'task_purge';
  readonly at: string;
  readonly fileId?: string;
  readonly version?: string;
  readonly path?: string;
  readonly deleted?: boolean;
  readonly taskId?: string;
  readonly title?: string;
  readonly revision?: number;
  readonly state?: 'open' | 'completed';
  readonly completionId?: string;
  readonly occurrenceId?: string;
};

export type ChangeSummaryQuery = {
  readonly after: ChangePosition | null;
  readonly since: string | null;
  readonly areas: SyncAreas;
  readonly limit: number;
};

export type ChangeSummaryPage = {
  readonly changes: readonly ChangeSummary[];
  readonly next: ChangePosition;
  readonly hasMore: boolean;
};

export function listWorkspaceChanges(
  store: WorkspaceStore,
  actor: Actor,
  workspaceId: string,
  query: ChangeSummaryQuery,
): Promise<Result<ChangeSummaryPage>> {
  return store.transact(
    actor,
    workspaceId,
    async (tx) => {
      const role = await tx.role(actor.accountId);
      if (!role || !authorize(actor, workspaceId, role, 'read').ok)
        return fail('forbidden');
      return tx.changeSummaries(query);
    },
    { readOnly: true, isolation: 'repeatable-read' },
  );
}
