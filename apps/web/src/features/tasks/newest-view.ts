import type { Task, TaskCompletion } from '@tidynotebook/core';
import type { LocalStore } from '@tidynotebook/sync';
import type { unappliedTaskChecks } from './pending.ts';

/** The tasks of one account and workspace, as this device shows them. */
export type TaskView = {
  /** The account and the workspace, as `taskViewKey` writes them. */
  readonly key: string;
  readonly tasks: readonly Task[];
  readonly completions: readonly TaskCompletion[];
  readonly refused: number;
  readonly unapplied: ReturnType<typeof unappliedTaskChecks>;
  readonly source: 'none' | 'open' | 'synced';
};

type ViewStore = Pick<LocalStore, 'subscribe'>;

export function taskViewKey(
  accountId: string | undefined,
  workspaceId: string,
): string {
  return JSON.stringify([accountId, workspaceId]);
}

const newest = new WeakMap<ViewStore, { view: TaskView | undefined }>();

/** The newest view of a store, so the next screen starts with its tasks. */
export function newestView(
  store: ViewStore,
  key: string,
): TaskView | undefined {
  const view = newest.get(store)?.view;
  return view?.key === key ? view : undefined;
}

/**
 * Keeps the newest view of a store. A reset takes the data of the workspace
 * from the device, also while no screen shows its tasks, so it takes the view.
 */
export function keepNewestView(store: ViewStore, view: TaskView): void {
  const kept = newest.get(store);
  if (kept) {
    kept.view = view;
    return;
  }
  const entry: { view: TaskView | undefined } = { view };
  newest.set(store, entry);
  store.subscribe((change) => {
    if (
      change.kind === 'reset' &&
      entry.view?.key === taskViewKey(change.accountId, change.workspaceId)
    )
      entry.view = undefined;
  });
}
