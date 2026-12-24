import type { WorkspaceRecoveryNotice } from '../lib/workspace-recovery.ts';
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type RefObject,
} from 'react';
import type { Workspace } from '@tidynotebook/api-client';
import type { LocalStore } from '@tidynotebook/sync';
import { earlyFor } from '../lib/early-list.ts';
import {
  chooseWorkspace,
  isMemberOf,
  parseCachedWorkspaces,
  workspaceChoiceKey,
  workspaceListKey,
} from '../lib/workspace-choice.ts';
import { settlesWithin, startWaitMs } from '../lib/start-wait.ts';
import { problemMessage } from './problem-message.ts';
import { readStored, writeStored } from './stored-value.ts';
import type { SessionStatus } from './session-context.ts';
import type { WorkspaceState, WorkspaceValue } from './workspace-context.ts';
import {
  type EarlyWorkspaces,
  type WorkspaceRead,
  askWorkspaceList,
} from './workspace-list.ts';

type WorkspaceSnapshot = {
  readonly accountId: string | null;
  readonly revision: number;
  readonly state: WorkspaceState;
};

/** Refreshes and local membership changes use the same choice and revision. */
function settleWorkspaceList(
  current: WorkspaceSnapshot,
  accountId: string,
  workspaces: readonly Workspace[],
  failure: string | null,
  source: 'server' | 'fallback' | 'mutation',
): WorkspaceSnapshot {
  const previous = current.state.status === 'ready' ? current.state : null;
  const chosen = chooseWorkspace(
    workspaces,
    readStored(workspaceChoiceKey(accountId)),
  );
  const revision = current.revision + 1;
  if (chosen === null)
    return {
      ...current,
      revision,
      state: {
        status: 'error',
        message: failure ?? 'Your notes did not open. Try again.',
      },
    };
  if (source === 'mutation')
    writeStored(workspaceListKey(accountId), JSON.stringify(workspaces));
  writeStored(workspaceChoiceKey(accountId), chosen.workspaceId);
  return {
    ...current,
    revision,
    state: {
      status: 'ready',
      workspaceId: chosen.workspaceId,
      workspaces,
      revision,
      serverRevision:
        source === 'server' ? revision : (previous?.serverRevision ?? 0),
      failure: source === 'mutation' ? (previous?.failure ?? null) : failure,
    },
  };
}

/**
 * Opens the list of this device when the first answer of the server is late.
 * The answer still settles the list when it arrives.
 */
function openWhenLate(
  read: WorkspaceRead,
  accountId: string,
  update: (change: (current: WorkspaceSnapshot) => WorkspaceSnapshot) => void,
): void {
  const left = read.askedAt + startWaitMs - performance.now();
  void settlesWithin(read.result, Math.max(0, left)).then((inTime) => {
    if (inTime) return;
    const kept = parseCachedWorkspaces(readStored(workspaceListKey(accountId)));
    if (kept.length === 0) return;
    update((current) =>
      current.accountId === accountId && current.state.status !== 'ready'
        ? settleWorkspaceList(current, accountId, kept, null, 'fallback')
        : current,
    );
  });
}

/**
 * Loads the workspaces of the signed-in account and the one to open.
 *
 * `chooseWorkspace` decides which one that is: the choice of this device, then
 * the personal workspace, then the first the server named. A network failure
 * falls back to the cached list of this account, which keeps the switcher and
 * the offline notes reachable after a reload. An empty answer from a server
 * that did answer is a failed read and not an empty account, because an account
 * always keeps one workspace.
 */
export function useWorkspaceLoader(
  status: SessionStatus,
  accountId: string | null,
  generation: number,
  store: LocalStore | null,
  earlyList: RefObject<EarlyWorkspaces | null>,
): Omit<WorkspaceValue, 'reload'> {
  const [snapshot, setSnapshot] = useState<WorkspaceSnapshot>({
    accountId: null,
    revision: 0,
    state: { status: 'loading' },
  });
  const [retryGeneration, setRetryGeneration] = useState(0);
  const [recoveryNotice, setRecoveryNotice] =
    useState<WorkspaceRecoveryNotice | null>(null);
  const dismissRecoveryNotice = useCallback(() => setRecoveryNotice(null), []);
  const recoveryAccount = useRef<string | null>(null);
  recoveryAccount.current = status === 'signed-in' ? accountId : null;
  const recoveryBaseline = useRef<{
    readonly accountId: string;
    readonly workspaces: readonly Workspace[];
  } | null>(null);
  // A local server-confirmed mutation makes an earlier list request stale.
  const mutation = useRef<{ readonly accountId: string | null }>({
    accountId: null,
  });
  const listRead = useRef<{
    readonly mutation: typeof mutation.current;
    readonly generation: number;
    readonly retryGeneration: number;
    readonly asked: WorkspaceRead;
    published: boolean;
  } | null>(null);
  const state: WorkspaceState =
    status === 'signed-in' && snapshot.accountId === accountId
      ? snapshot.state
      : { status: 'loading' };

  useEffect(() => {
    if (status !== 'signed-in' || accountId === null) {
      mutation.current = { accountId: null };
      listRead.current = null;
      recoveryBaseline.current = null;
      setRecoveryNotice(null);
      setSnapshot({
        accountId: null,
        revision: 0,
        state: { status: 'loading' },
      });
      return;
    }
    const activeAccount = accountId;
    let cancelled = false;

    const rememberAccess = (workspaces: readonly Workspace[]): void => {
      recoveryBaseline.current = { accountId: activeAccount, workspaces };
      writeStored(workspaceListKey(activeAccount), JSON.stringify(workspaces));
    };
    if (mutation.current.accountId !== activeAccount)
      mutation.current = { accountId: activeAccount };
    const requestedMutation = mutation.current;
    let read = listRead.current;
    if (
      read === null ||
      read.mutation !== requestedMutation ||
      read.generation !== generation ||
      read.retryGeneration !== retryGeneration
    ) {
      read = {
        mutation: requestedMutation,
        generation,
        retryGeneration,
        asked: earlyFor(earlyList.current, activeAccount) ?? askWorkspaceList(),
        published: false,
      };
      earlyList.current = null;
      listRead.current = read;
      setSnapshot((current) =>
        current.accountId === activeAccount
          ? current.state.status === 'ready' && current.state.failure === null
            ? current
            : {
                ...current,
                state:
                  current.state.status === 'ready'
                    ? { ...current.state, failure: null }
                    : { status: 'loading' },
              }
          : {
              accountId: activeAccount,
              revision: 0,
              state: { status: 'loading' },
            },
      );
    }

    // Opening the local store can enable recovery from this answer. Only a
    // fresh server request can settle a new list revision.
    async function load(
      request: NonNullable<typeof listRead.current>,
    ): Promise<void> {
      const result = await request.asked.result;
      if (cancelled) return;
      if (mutation.current !== requestedMutation) {
        // An adopt or forget completed after this read started. Ask again
        // instead of replacing that newer server fact with an older list.
        setRetryGeneration((current) => current + 1);
        return;
      }
      let workspaces: readonly Workspace[] | null;
      let changes: Workspace[] = [];
      let failure: string | null = null;
      let allowPrevious = false;
      if (result.error !== undefined || result.data === undefined) {
        const cached = parseCachedWorkspaces(
          readStored(workspaceListKey(activeAccount)),
        );
        const responseStatus = result.response?.status ?? 0;
        allowPrevious = responseStatus === 0 || responseStatus >= 500;
        workspaces = allowPrevious && cached.length > 0 ? cached : null;
        failure = problemMessage(result.error);
      } else {
        workspaces = result.data.workspaces;
        // Another tab can finish recovery while this tab still has an open draft.
        const previous =
          recoveryBaseline.current?.accountId === activeAccount
            ? recoveryBaseline.current.workspaces
            : parseCachedWorkspaces(
                readStored(workspaceListKey(activeAccount)),
              );
        changes = previous.filter((old) => {
          const current = result.data?.workspaces.find(
            (entry) => entry.workspaceId === old.workspaceId,
          );
          return (
            current === undefined ||
            (current.role === 'viewer' && old.role !== 'viewer')
          );
        });
        if (changes.length === 0) rememberAccess(workspaces);
      }
      const needsRecovery =
        changes.length > 0 && store !== null && workspaces !== null;
      const recoveryModule = needsRecovery
        ? await import('../lib/workspace-recovery.ts').catch(() => null)
        : null;
      if (cancelled) return;
      const available = workspaces;
      const recovery =
        store === null || available === null || recoveryModule === null
          ? []
          : changes.map((old) =>
              recoveryModule.recoverWorkspaceAccess(
                store,
                activeAccount,
                old,
                available,
                !available.some(
                  (space) => space.workspaceId === old.workspaceId,
                ),
              ),
            );
      // Keep completion numbers across loading, failures and repeated reads.
      if (!request.published) {
        request.published = true;
        setSnapshot((current) => {
          if (current.accountId !== activeAccount) return current;
          const previous =
            current.state.status === 'ready' ? current.state : null;
          const list =
            (allowPrevious ? previous?.workspaces : null) ?? workspaces ?? [];
          return settleWorkspaceList(
            current,
            activeAccount,
            list,
            failure,
            failure === null ? 'server' : 'fallback',
          );
        });
      }
      if (needsRecovery) {
        const results = await Promise.allSettled(recovery);
        if (recoveryAccount.current !== activeAccount) return;
        if (
          recoveryModule === null ||
          results.some((result) => result.status === 'rejected')
        )
          setRecoveryNotice({
            message:
              'Your unsent text is safe on this device. Recovery will try again after sync.',
          });
        for (const result of results)
          if (result.status === 'fulfilled' && result.value !== null)
            setRecoveryNotice(result.value);
        if (
          !cancelled &&
          available !== null &&
          recoveryModule !== null &&
          results.every((result) => result.status === 'fulfilled')
        )
          rememberAccess(available);
      }
    }
    openWhenLate(read.asked, activeAccount, setSnapshot);
    void load(read);
    return () => {
      cancelled = true;
    };
  }, [status, accountId, earlyList, generation, retryGeneration, store]);

  const remember = useCallback(
    (workspaceId: string): void => {
      if (accountId === null) return;
      setSnapshot((current) => {
        if (current.accountId !== accountId || current.state.status !== 'ready')
          return current;
        const ready = current.state;
        if (
          !isMemberOf(ready.workspaces, workspaceId) ||
          ready.workspaceId === workspaceId
        )
          return current;
        writeStored(workspaceChoiceKey(accountId), workspaceId);
        return { ...current, state: { ...ready, workspaceId } };
      });
    },
    [accountId],
  );

  /** Replaces the list with one the caller derived from a server answer. */
  const replaceList = useCallback(
    (
      change: (workspaces: readonly Workspace[]) => readonly Workspace[],
    ): void => {
      if (accountId === null || mutation.current.accountId !== accountId)
        return;
      mutation.current = { accountId };
      setSnapshot((current) => {
        if (current.accountId !== accountId || current.state.status !== 'ready')
          return current;
        const ready = current.state;
        const workspaces = change(ready.workspaces);
        if (workspaces === ready.workspaces) return current;
        return settleWorkspaceList(
          current,
          accountId,
          workspaces,
          null,
          'mutation',
        );
      });
    },
    [accountId],
  );

  const adopt = useCallback(
    (workspace: Workspace): void => {
      replaceList((workspaces) =>
        isMemberOf(workspaces, workspace.workspaceId)
          ? workspaces
          : [...workspaces, workspace],
      );
    },
    [replaceList],
  );

  const forget = useCallback(
    (workspaceId: string): void => {
      replaceList((workspaces) =>
        isMemberOf(workspaces, workspaceId)
          ? workspaces.filter((one) => one.workspaceId !== workspaceId)
          : workspaces,
      );
    },
    [replaceList],
  );

  return {
    state,
    remember,
    adopt,
    forget,
    recoveryNotice,
    dismissRecoveryNotice,
  };
}
