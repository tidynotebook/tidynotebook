import type { WorkspaceRecoveryNotice } from '../lib/workspace-recovery.ts';
import { recoveryText } from './recovery-text.ts';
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
import { writeRecord } from './kept-account.ts';
import { readStored } from './stored-value.ts';
import type { SessionValue } from './session-context.ts';
import type { WorkspaceState, WorkspaceValue } from './workspace-context.ts';
import {
  type EarlyWorkspaces,
  type WorkspaceRead,
  askWorkspaceList,
} from './workspace-list.ts';

/** What the loader reads from the session. */
type LoaderSession = Pick<
  SessionValue,
  'status' | 'account' | 'confirmed' | 'recheck'
>;

type WorkspaceSnapshot = {
  readonly accountId: string | null;
  readonly revision: number;
  readonly state: WorkspaceState;
};

/** A new request keeps the list on the screen and clears the last failure. */
function askedAgain(
  current: WorkspaceSnapshot,
  accountId: string,
): WorkspaceSnapshot {
  if (current.accountId !== accountId)
    return { accountId, revision: 0, state: { status: 'loading' } };
  if (current.state.status !== 'ready')
    return { ...current, state: { status: 'loading' } };
  return current.state.failure === null
    ? current
    : { ...current, state: { ...current.state, failure: null } };
}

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
  if (source === 'mutation') keepWorkspaces(accountId, workspaces);
  writeRecord(accountId, workspaceChoiceKey(accountId), chosen.workspaceId);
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

function keepWorkspaces(
  accountId: string,
  workspaces: readonly Workspace[],
): void {
  writeRecord(
    accountId,
    workspaceListKey(accountId),
    JSON.stringify(workspaces),
  );
}

/** The list that this device keeps for one account. */
function keptWorkspaces(accountId: string): readonly Workspace[] {
  return parseCachedWorkspaces(readStored(workspaceListKey(accountId)));
}

/** The status of an answer, or 0 when none arrived. */
const statusOf = (response: Response | undefined): number =>
  response?.status ?? 0;

/** Whether a failed read says nothing about the workspaces of the account. */
const keepsList = (responseStatus: number): boolean =>
  responseStatus === 0 || responseStatus >= 500;

/** Whether this device holds work that the account cannot send. */
async function holdsRefusedWork(
  store: LocalStore,
  accountId: string,
  { workspaceId, role }: Workspace,
): Promise<boolean> {
  if (role !== 'viewer') return false;
  const [saves, tasks] = await Promise.all([
    store.pending(accountId, workspaceId),
    store.tasks.list(accountId, workspaceId),
  ]).catch(() => [[], []]);
  return saves.length > 0 || tasks.some(({ accepted }) => !accepted);
}

/**
 * The workspaces that the account lost, or can only read now, and those that
 * it can only read while this device still holds work for them.
 */
async function lostAccess(
  store: LocalStore | null,
  accountId: string,
  previous: readonly Workspace[],
  workspaces: readonly Workspace[],
): Promise<readonly Workspace[]> {
  const lost = previous.filter((old) => {
    const current = workspaces.find(
      (entry) => entry.workspaceId === old.workspaceId,
    );
    return (
      current === undefined ||
      (current.role === 'viewer' && old.role !== 'viewer')
    );
  });
  if (store === null) return lost;
  const held = await Promise.all(
    workspaces.map((entry) => holdsRefusedWork(store, accountId, entry)),
  );
  return [
    ...lost,
    ...workspaces.filter(
      ({ workspaceId }, index) =>
        held[index] === true && !isMemberOf(lost, workspaceId),
    ),
  ];
}

/** Keeps the work of each workspace that the account lost. */
function recoverAccess(
  recovery: typeof import('../lib/workspace-recovery.ts') | null,
  store: LocalStore | null,
  accountId: string,
  lost: readonly Workspace[],
  available: readonly Workspace[] | null,
): readonly Promise<WorkspaceRecoveryNotice | null>[] {
  if (recovery === null || store === null || available === null) return [];
  return lost.map((old) =>
    recovery.recoverWorkspaceAccess(
      store,
      accountId,
      old,
      available,
      !isMemberOf(available, old.workspaceId),
      recoveryText,
    ),
  );
}

type Update = (
  change: (current: WorkspaceSnapshot) => WorkspaceSnapshot,
) => void;

/** Opens the list of this device, when it holds one. */
function openKept(accountId: string, update: Update): void {
  const kept = keptWorkspaces(accountId);
  if (kept.length === 0) return;
  update((current) =>
    current.accountId === accountId && current.state.status !== 'ready'
      ? settleWorkspaceList(current, accountId, kept, null, 'fallback')
      : current,
  );
}

/**
 * Opens the list of this device when the first answer of the server is late.
 * The answer still settles the list when it arrives.
 */
function openWhenLate(
  read: WorkspaceRead,
  accountId: string,
  update: Update,
): void {
  const left = read.askedAt + startWaitMs - performance.now();
  void settlesWithin(read.result, Math.max(0, left)).then((inTime) => {
    if (!inTime) openKept(accountId, update);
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
 *
 * Until the server confirms the account, the page shows the account that the
 * device kept, and the cookie can belong to another one. A list that arrives
 * before that can be the list of the other account. It would remove the notes
 * of this account from the device, so the list of the device stays. The page asks
 * again after the confirmation, because the account can join a workspace while an
 * old list waits, and that list would remove the notes of the new workspace.
 */
export function useWorkspaceLoader(
  { status, account, confirmed, recheck }: LoaderSession,
  generation: number,
  store: LocalStore | null,
  earlyList: RefObject<EarlyWorkspaces | null>,
): Omit<WorkspaceValue, 'reload'> {
  const accountId = account?.accountId ?? null;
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
    /** The answer came before the server confirmed the account. */
    isEarly: boolean;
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
      keepWorkspaces(activeAccount, workspaces);
    };
    if (mutation.current.accountId !== activeAccount)
      mutation.current = { accountId: activeAccount };
    const requestedMutation = mutation.current;
    let read = listRead.current;
    if (
      read === null ||
      read.mutation !== requestedMutation ||
      read.generation !== generation ||
      read.retryGeneration !== retryGeneration ||
      (confirmed && read.isEarly)
    ) {
      read = {
        mutation: requestedMutation,
        generation,
        retryGeneration,
        asked: earlyFor(earlyList.current, activeAccount) ?? askWorkspaceList(),
        published: false,
        isEarly: false,
      };
      earlyList.current = null;
      listRead.current = read;
      setSnapshot((current) => askedAgain(current, activeAccount));
    }

    // An adopt or forget after the start of this read is newer than its list.
    const isOld = (): boolean => {
      if (cancelled || mutation.current === requestedMutation) return cancelled;
      setRetryGeneration((current) => current + 1);
      return true;
    };
    // Opening the local store can enable recovery from this answer. Only a
    // fresh server request can settle a new list revision.
    async function load(
      request: NonNullable<typeof listRead.current>,
    ): Promise<void> {
      const result = await request.asked.result;
      if (isOld()) return;
      request.isEarly = !confirmed;
      if (!confirmed && result.data !== undefined) {
        openKept(activeAccount, setSnapshot);
        recheck();
        return;
      }
      let workspaces: readonly Workspace[] | null;
      let changes: readonly Workspace[] = [];
      let failure: string | null = null;
      let allowPrevious = false;
      if (result.error !== undefined || result.data === undefined) {
        const responseStatus = statusOf(result.response);
        allowPrevious = !confirmed || keepsList(responseStatus);
        if (responseStatus === 401 && !request.published) recheck();
        workspaces = allowPrevious ? keptWorkspaces(activeAccount) : null;
        failure = problemMessage(result.error);
      } else {
        workspaces = result.data.workspaces;
        // Another tab can finish recovery while this tab still has an open draft.
        const previous =
          recoveryBaseline.current?.accountId === activeAccount
            ? recoveryBaseline.current.workspaces
            : keptWorkspaces(activeAccount);
        changes = await lostAccess(store, activeAccount, previous, workspaces);
        if (isOld()) return;
        if (changes.length === 0) rememberAccess(workspaces);
      }
      const needsRecovery = changes.length > 0 && store !== null;
      const recoveryModule = needsRecovery
        ? await import('../lib/workspace-recovery.ts').catch(() => null)
        : null;
      if (isOld()) return;
      const recovery = recoverAccess(
        recoveryModule,
        store,
        activeAccount,
        changes,
        workspaces,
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
          workspaces !== null &&
          recoveryModule !== null &&
          results.every((result) => result.status === 'fulfilled')
        )
          rememberAccess(workspaces);
      }
    }
    openWhenLate(read.asked, activeAccount, setSnapshot);
    void load(read);
    return () => {
      cancelled = true;
    };
  }, [
    status,
    accountId,
    confirmed,
    recheck,
    earlyList,
    generation,
    retryGeneration,
    store,
  ]);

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
        writeRecord(accountId, workspaceChoiceKey(accountId), workspaceId);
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
    showRecoveryNotice: setRecoveryNotice,
  };
}
