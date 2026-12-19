import type { WorkspaceRecoveryNotice } from './lib/workspace-recovery.ts';
import {
  browserRefusesTracking,
  browserSignals,
  connectAnalytics,
  track,
} from './lib/product-analytics.ts';
/**
 * Application composition of the Tidy Notebook web client.
 *
 * This module wires the maintained pieces together: the generated HTTP
 * client, the IndexedDB local store, the foreground sync engine, and the
 * theme registry. Feature screens consume the providers below and call
 * generated operations directly; there is no second network layer here.
 */
import {
  createContext,
  lazy,
  Suspense,
  Fragment,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
  type RefObject,
} from 'react';
import {
  getAccount,
  listWorkspaces,
  updatePreferences,
  type Account,
  type Preferences,
  type Workspace,
} from '@tidynotebook/api-client';
import { defaultSpellCheck, isThemeFamilyId } from '@tidynotebook/core';
import { openLocalStore } from '@tidynotebook/storage-browser';
import {
  createSyncEngine,
  timerSchedule,
  type LocalStore,
  type SyncNotice,
} from '@tidynotebook/sync';
import {
  appearanceStorageKey,
  applyThemeToDocument,
  defaultThemeFamilyId,
  parseAppearanceChoice,
  resolveAppearance,
  themeFamilyStorageKey,
  themeFor,
  themeOfFamily,
  type Appearance,
  type AppearanceChoice,
  type Theme,
  type ThemeFamily,
} from '@tidynotebook/ui';
import {
  importedPaletteStorageKey,
  inlineImportedFamily,
  keptImportedFamily,
} from './lib/first-paint.ts';
import {
  chooseableFamilies,
  familyAmong,
  importedFamilies,
  isImportedFamilyId,
} from './lib/imported-themes.ts';
import { askEarly, earlyFor, type EarlyList } from './lib/early-list.ts';
import { createFocusPass } from './lib/focus-pass.ts';
import { onPageReturn } from './lib/page-return.ts';
import { startBrowserWorkspaceRefresh } from './lib/workspace-refresh.ts';
import {
  checkEnded,
  checkNoticeDelayMs,
  checkStaleAfterMs,
  currentFreshness,
  freshnessOf,
  resumeStartsCheck,
  type Freshness,
} from './lib/freshness.ts';
import { createAccountRecheck, isLocked } from './lib/locked.ts';
import { createTrialRecheck } from './lib/trial.ts';
import { displayNoteName } from './lib/note-name.ts';
import {
  chooseWorkspace,
  isMemberOf,
  parseCachedWorkspaces,
  workspaceChoiceKey,
  workspaceListKey,
} from './lib/workspace-choice.ts';
import {
  problemCode,
  problemLimit,
  problemSentence,
  problemStatus,
} from './lib/problem-text.ts';
import {
  noticeReadsQueue,
  noticeRechecksAccount,
  startingSyncState,
  syncQueueOf,
  syncStateOfNotice,
  syncStateOfQueue,
  syncStateOnline,
  type SyncQueue,
  type SyncState,
} from './lib/sync-state.ts';
import { subscribeToSystemTheme, systemPrefersDark } from './platform.ts';
import { webLogger } from './logging.ts';
import { describeStorageFailure } from './pwa/lifecycle.ts';
import { createSyncSession, type SyncSession } from './pwa/sync-session.ts';
import {
  startTabNotices,
  type TabChannel,
  type TabNoticeDependencies,
  type TabNotices,
} from './pwa/notices.ts';

/**
 * Turns a generated failure into one plain sentence for the person.
 *
 * The sentence never carries a problem code, a status number, a note
 * identifier, or note content. The code goes to the browser console, where
 * it is available for a report without reaching the screen.
 */
export function problemMessage(error: unknown): string {
  const knownCode = problemCode(error);
  const knownStatus = problemStatus(error);
  if (knownCode !== null)
    webLogger.emit('web.problem', { problemCode: knownCode });
  return problemSentence(knownCode, knownStatus, problemLimit(error));
}

const TaskNotifications = lazy(() =>
  import('./pwa/task-notifications.tsx').catch(() => ({ default: () => null })),
);

/** Where the session stands. */
export type SessionStatus = 'loading' | 'signed-in' | 'signed-out';

/** The signed-in account, or why there is none yet. */
export type SessionValue = {
  readonly status: SessionStatus;
  readonly account: Account | null;
  readonly error: string | null;
  /** Reads the session again. A sign-in names the account that it opened. */
  readonly refresh: (accountId?: string) => void;
  /**
   * Reads the account again with no loading screen, so a lock or an unlock
   * changes the screen in place, and a gone session goes to sign-in (record
   * 0201).
   */
  readonly recheck: () => void;
  readonly signOut: () => void;
  /**
   * Takes the settings that the account answered after a write, so every
   * screen reads them at once and the next start reads them offline.
   */
  readonly adoptPreferences: (preferences: Preferences) => void;
  /** Applies a saved display name to the avatar and the cached account. */
  readonly adoptProfileName: (name: string) => void;
};

const SessionContext = createContext<SessionValue>({
  status: 'loading',
  account: null,
  error: null,
  refresh: () => {},
  recheck: () => {},
  signOut: () => {},
  adoptPreferences: () => {},
  adoptProfileName: () => {},
});

const cachedAccountKey = 'notesapp.cached-account';

/** The account that this device kept, so its session is probably alive. */
export function keptAccountId(): string | null {
  try {
    const kept: unknown = JSON.parse(readStored(cachedAccountKey) ?? 'null');
    return kept !== null &&
      typeof kept === 'object' &&
      'accountId' in kept &&
      typeof kept.accountId === 'string'
      ? kept.accountId
      : null;
  } catch {
    return null;
  }
}

async function cachedAccount(): Promise<Account | null> {
  try {
    const source = window.localStorage.getItem(cachedAccountKey);
    if (source === null) return null;
    const { readCachedAccount } = await import('./lib/cached-account.ts');
    return readCachedAccount(source);
  } catch {
    return null;
  }
}

function rememberAccount(account: Account | null): void {
  try {
    if (account === null) window.localStorage.removeItem(cachedAccountKey);
    else window.localStorage.setItem(cachedAccountKey, JSON.stringify(account));
  } catch {
    // The live session remains usable when browser preference storage fails.
  }
}

const SyncSessionContext = createContext<SyncSession | null>(null);

/** The notices of this tab and its account, or `null` before both exist. */
const NoticesContext = createContext<TabNotices | null>(null);

export function useTabNoticeStream(): TabNotices | null {
  return useContext(NoticesContext);
}

/** One channel between the tabs of this browser profile. */
function browserChannel(name: string): TabChannel {
  // A browser without the channel serves only its own tab, as before.
  if (typeof BroadcastChannel === 'undefined')
    return { post: () => {}, onMessage: () => {}, close: () => {} };
  const channel = new BroadcastChannel(name);
  return {
    post: (message) => {
      channel.postMessage(message);
    },
    onMessage: (listener) => {
      channel.onmessage = (event: MessageEvent<unknown>): void => {
        listener(event.data);
      };
    },
    close: () => {
      channel.close();
    },
  };
}

/**
 * Runs the notices of this tab for one account (record 0130).
 *
 * The notices hold the sender lease of the tab, so the engines of the tab
 * start only once they exist, and the lease is given back when the account
 * changes, the tab closes, or an update stops the sync session.
 */
function useTabNotices(
  store: LocalStore | null,
  accountId: string | null,
  syncSession: SyncSession,
  currentTabId: () => Promise<string>,
): TabNotices | null {
  const [notices, setNotices] = useState<TabNotices | null>(null);
  useEffect(() => {
    if (store === null || accountId === null) {
      setNotices(null);
      return;
    }
    const dependencies: TabNoticeDependencies = {
      store,
      accountId,
      tabId: syncSession.ownerId,
      channel: browserChannel,
      loadStream: () =>
        import('./pwa/notice-stream.ts').then(
          (module) => module.createTabNoticeStream,
        ),
      streamLoadFailed: () => webLogger.emit('web.notices_unavailable', {}),
      schedule: timerSchedule,
      clock: Date.now,
      random: Math.random,
    };
    let tab: TabNotices | null = null;
    let stopped = Promise.resolve();
    let generation = 0;
    let active = true;
    const open = (): void => {
      tab = startTabNotices(dependencies);
      setNotices(tab);
    };
    const stop = (): Promise<void> => {
      generation += 1;
      if (tab !== null) {
        stopped = tab.stop().catch(() => {});
        tab = null;
      }
      return stopped;
    };
    let finish: () => void = () => {};
    const finished = new Promise<void>((resolve) => {
      finish = resolve;
    });
    const shutdown = (): void => {
      active = false;
      void stop().then(finish);
    };
    const unregister = syncSession.register({
      stop: shutdown,
      finished,
    });
    // A closed tab gives the lease back at once, so another tab takes over
    // without waiting for the lease to expire.
    const onHide = (): void => {
      void stop();
    };
    const onShow = (event: PageTransitionEvent): void => {
      if (!event.persisted || !active || tab !== null) return;
      const showing = ++generation;
      void Promise.all([currentTabId(), stopped])
        .then(([id]) => {
          if (showing === generation && id === syncSession.ownerId) open();
        })
        .catch(dependencies.streamLoadFailed);
    };
    window.addEventListener('pagehide', onHide);
    window.addEventListener('pageshow', onShow);
    if (active) open();
    return () => {
      window.removeEventListener('pagehide', onHide);
      window.removeEventListener('pageshow', onShow);
      unregister();
      shutdown();
      setNotices(null);
    };
  }, [store, accountId, syncSession, currentTabId]);
  return notices;
}

/** Reads the shared sync identity and running engines of this browser tab. */
export function useSyncSession(): SyncSession {
  const session = useContext(SyncSessionContext);
  if (session === null)
    throw new Error('The sync session provider is not available.');
  return session;
}

/** Reads the current session value. */
export function useSession(): SessionValue {
  return useContext(SessionContext);
}

/**
 * Starts product analytics for the signed-in account while it allows them,
 * and stops it when the account, its choice or its consent period changes.
 */
function useProductAnalytics(
  accountId: string | null,
  allows: boolean,
  period: string | undefined,
): void {
  useEffect(() => {
    if (
      accountId === null ||
      !allows ||
      period === undefined ||
      browserRefusesTracking(browserSignals())
    )
      return;
    return connectAnalytics(async () =>
      (await import('./lib/analytics.ts')).startBrowserAnalytics(period),
    );
  }, [accountId, allows, period]);
}

/** Loads the account once and reloads it whenever `generation` changes. */
function useSessionLoader(
  generation: number,
  initialAccount: ReturnType<typeof getAccount<false>>,
): {
  readonly status: SessionStatus;
  readonly account: Account | null;
  readonly error: string | null;
  readonly adoptPreferences: (preferences: Preferences) => void;
  readonly adoptProfileName: (name: string) => void;
  readonly recheck: () => void;
  /** Moves the session epoch on, so a read that runs is dropped. */
  readonly invalidate: () => void;
  readonly reportError: (message: string) => void;
} {
  const [status, setStatus] = useState<SessionStatus>('loading');
  const [account, setAccount] = useState<Account | null>(null);
  const [error, setError] = useState<string | null>(null);
  // The session epoch. A load of the session and a sign-out move it on, and a
  // read of the account again that started in an earlier one is dropped.
  const epoch = useRef(0);

  useEffect(() => {
    let cancelled = false;
    epoch.current += 1;
    async function load(): Promise<void> {
      setStatus('loading');
      setError(null);
      const result = await (generation === 0 ? initialAccount : getAccount());
      if (cancelled) return;
      if (result.error !== undefined || result.data === undefined) {
        const responseStatus = result.response?.status ?? 0;
        if (responseStatus === 401) {
          rememberAccount(null);
          setAccount(null);
          setStatus('signed-out');
          return;
        }
        const cached = await cachedAccount();
        if (cancelled) return;
        if (
          cached !== null &&
          (responseStatus === 0 || responseStatus >= 500)
        ) {
          setAccount(cached);
          setStatus('signed-in');
          setError('The account is offline. Local notes remain available.');
          return;
        }
        setAccount(null);
        setStatus('signed-out');
        setError(problemMessage(result.error));
        return;
      }
      rememberAccount(result.data);
      setAccount(result.data);
      setStatus('signed-in');
    }
    void load();
    return () => {
      cancelled = true;
    };
  }, [generation, initialAccount]);

  const adoptPreferences = useCallback((preferences: Preferences): void => {
    setAccount((current) =>
      current === null ? null : { ...current, preferences },
    );
  }, []);

  const adoptProfileName = useCallback((name: string): void => {
    setAccount((current) => (current === null ? null : { ...current, name }));
  }, []);

  // The cached account follows the settings that a write returned, so a start
  // with no connection reads the settings of the last write.
  useEffect(() => {
    if (status === 'signed-in' && account !== null) rememberAccount(account);
  }, [status, account]);

  // One read at a time, and one more for the notices that came while it ran
  // (`lib/locked.ts`). The recheck lives as long as the application.
  const [recheck] = useState(() =>
    createAccountRecheck<Account>({
      read: async () => {
        const result = await getAccount();
        return {
          status: result.response?.status ?? 0,
          account: result.data,
        };
      },
      epoch: () => epoch.current,
      adopt: (read) => {
        rememberAccount(read);
        setAccount(read);
        setStatus('signed-in');
        setError(null);
      },
      signOut: () => {
        rememberAccount(null);
        setAccount(null);
        setStatus('signed-out');
      },
    }),
  );

  const hosted = account?.hostedPlan !== undefined;
  useEffect(() => {
    if (!hosted) return;
    window.addEventListener('focus', recheck);
    return () => window.removeEventListener('focus', recheck);
  }, [hosted, recheck]);

  const [trialRecheck] = useState(() => createTrialRecheck(recheck));
  useEffect(() => {
    if (
      account?.controls.trialState !== 'active' ||
      account.controls.trialEndsAt === null
    )
      return;
    const end = Date.parse(account.controls.trialEndsAt);
    let timer: number | undefined;
    const check = (): void => {
      window.clearTimeout(timer);
      const now = Date.now();
      if (now >= end)
        timer = window.setTimeout(check, trialRecheck(performance.now()));
      else
        timer = window.setTimeout(
          check,
          Math.min(2147483647, end - Date.now()),
        );
    };
    check();
    window.addEventListener('focus', check);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener('focus', check);
    };
  }, [account, trialRecheck]);

  const invalidate = useCallback((): void => {
    epoch.current += 1;
  }, []);

  return {
    status,
    account,
    error,
    adoptPreferences,
    adoptProfileName,
    recheck,
    reportError: setError,
    invalidate,
  };
}

/**
 * Whether the editor checks the spelling of a note (record 0103).
 *
 * The setting follows the account. It reads the cached account when there is
 * no connection, and the default before any account arrives.
 */
export function useSpellCheck(): boolean {
  return (
    useContext(SessionContext).account?.preferences.spellCheck ??
    defaultSpellCheck
  );
}

/** Where the workspaces of this account stand. */
export type WorkspaceState =
  | { readonly status: 'loading' }
  | { readonly status: 'error'; readonly message: string }
  | {
      readonly status: 'ready';
      /**
       * The workspace this device chose.
       *
       * It is where the root address goes, and nothing else. The workspace a
       * screen is showing is the one in its address.
       */
      readonly workspaceId: string;
      /** Every workspace of the account, as the switcher lists them. */
      readonly workspaces: readonly Workspace[];
      /**
       * How many times this list has been settled.
       *
       * A caller that asks for the list again has to know whether the answer
       * it is reading arrived before or after its question. Comparing this
       * number is exact, where comparing the contents is a guess.
       */
      readonly revision: number;
      /** The revision of the last successful server list, not a cache read. */
      readonly serverRevision: number;
      /** A failed refresh can keep known workspaces usable. */
      readonly failure: string | null;
    };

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

/** The workspaces of the account and the ways the list changes. */
export type WorkspaceValue = {
  readonly state: WorkspaceState;
  readonly recoveryNotice?: WorkspaceRecoveryNotice | null | undefined;
  readonly dismissRecoveryNotice?: (() => void) | undefined;
  /** Asks the server for the list again. */
  readonly reload: () => void;
  /**
   * Records one workspace of the account as the choice of this device.
   *
   * The address is the one thing that says which workspace is open, so this
   * is called from exactly one place: the membership check that every
   * workspace route passes through. A screen that wants another workspace
   * navigates to it and the address does the rest. Two writers of this fact
   * would race, and one of them would win by accident.
   *
   * A workspace the account does not hold is ignored, so a stale address
   * cannot move the choice (record 0049).
   */
  readonly remember: (workspaceId: string) => void;
  /**
   * Takes a workspace that the server has just created into the list.
   *
   * The create operation answers with the whole workspace, so throwing that
   * answer away and asking for the list again would only make the caller wait
   * for something it already holds, and would leave a window in which the
   * address names a workspace this device does not know. The list is a cache
   * of a server fact, and this is that fact.
   */
  readonly adopt: (workspace: Workspace) => void;
  /** Drops a workspace that the server has just deleted, for the same reason. */
  readonly forget: (workspaceId: string) => void;
};

const WorkspaceContext = createContext<WorkspaceValue>({
  state: { status: 'loading' },
  reload: () => {},
  remember: () => {},
  adopt: () => {},
  forget: () => {},
});

/**
 * Reads the workspaces of the signed-in account.
 *
 * Every screen that needs a workspace reads it here. The list operation runs
 * once for the session instead of once for every screen that mounts.
 */
export function useWorkspace(): WorkspaceValue {
  return useContext(WorkspaceContext);
}

export function useWorkspaceRole(
  workspaceId: string,
): Workspace['role'] | undefined {
  const { state } = useWorkspace();
  return state.status === 'ready'
    ? state.workspaces.find(
        (workspace) => workspace.workspaceId === workspaceId,
      )?.role
    : undefined;
}

/** Reads one local settings value, for a start with no connection. */
function readStored(key: string): string | null {
  try {
    const stored = window.localStorage.getItem(key);
    return stored === null || stored === '' ? null : stored;
  } catch {
    return null;
  }
}

function writeStored(key: string, value: string): void {
  try {
    window.localStorage.setItem(key, value);
  } catch {
    // The live workspace stays usable when cache storage fails.
  }
}

export type EarlyWorkspaces = EarlyList<ReturnType<typeof readWorkspaceList>>;

export async function readWorkspaceList() {
  const first = await listWorkspaces({ query: { limit: 500 } });
  return first.data?.nextCursor || first.response?.status === 400
    ? await import('./lib/workspace-pages.ts').then(
        ({ readAllWorkspaces }) => readAllWorkspaces(first),
        () => ({ data: undefined, error: undefined, response: undefined }),
      )
    : first;
}

/**
 * Loads the workspaces of the signed-in account and the one to open.
 *
 * `chooseWorkspace` decides which one that is: the choice of this device, then
 * the personal workspace, then the first the server named. A network failure
 * falls back to the cached list of this account, which keeps the switcher and
 * the offline notes reachable after a reload. An empty answer from a server
 * that did answer is a failed read and not an empty account, because record
 * 0051 stops an account from reaching that state.
 */
function useWorkspaceLoader(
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
    readonly result: ReturnType<typeof readWorkspaceList>;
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
        result:
          earlyFor(earlyList.current, activeAccount) ?? readWorkspaceList(),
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
      const result = await request.result;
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
        ? await import('./lib/workspace-recovery.ts').catch(() => null)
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

/** What the sync engine of the open workspace reports and accepts. */
export type SyncValue = {
  /** Where sync stands, as a typed value the view selects copy from. */
  readonly state: SyncState;
  /** The note the state speaks about, when the local list knew its name. */
  readonly noteName: string | null;
  /** Asks the engine for a pass without waiting for its interval. */
  readonly requestSync: () => void;
  /** Whether the notes on the screen are the notes of the server. */
  readonly freshness: Freshness;
};

/** The local store of one server origin, once it is open. */
export type StoreValue = {
  readonly origin: string;
  readonly store: LocalStore | null;
  readonly error: string | null;
};

const StoreContext = createContext<StoreValue>({
  origin: '',
  store: null,
  error: null,
});

/** Reads the local store value. */
export function useLocalStore(): StoreValue {
  return useContext(StoreContext);
}

/** Opens the IndexedDB store of the page origin once. */
function useStoreLoader(origin: string): StoreValue {
  const [store, setStore] = useState<LocalStore | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    async function open(): Promise<void> {
      try {
        const opened = await openLocalStore(origin);
        if (!cancelled) setStore(opened);
        else await opened.close();
      } catch (failure: unknown) {
        // The person reads one sentence about the cause and what to do, and
        // never the notice of the storage engine.
        if (!cancelled) setError(describeStorageFailure(failure));
      }
    }
    void open();
    return () => {
      cancelled = true;
    };
  }, [origin]);

  return useMemo(() => ({ origin, store, error }), [origin, store, error]);
}

/** The appearance choice, the theme family, and the palette in force. */
export type ThemeValue = {
  readonly choice: AppearanceChoice;
  readonly resolved: Appearance;
  /** The identifier of the chosen family, for example `tokyo-night`. */
  readonly familyId: string;
  /** Every family to choose: the registry, then the imported (0143). */
  readonly families: readonly ThemeFamily[];
  /** The palette that the document renders with right now. */
  readonly theme: Theme;
  readonly setChoice: (choice: AppearanceChoice) => void;
  readonly setFamily: (familyId: string) => void;
  /** Why the choice did not reach the account, when that happened. */
  readonly syncError: string | null;
};

const startingTheme = themeFor(defaultThemeFamilyId, 'dark');

const ThemeContext = createContext<ThemeValue>({
  choice: 'system',
  resolved: 'dark',
  familyId: startingTheme.family,
  families: chooseableFamilies([]),
  theme: startingTheme,
  setChoice: () => {},
  setFamily: () => {},
  syncError: null,
});

/** Reads the theme value. */
export function useTheme(): ThemeValue {
  return useContext(ThemeContext);
}

/** Reads one local settings value without trusting its shape. */
function readSetting(key: string): string | null {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

/**
 * Reads a stored family identifier by its shape alone.
 *
 * An imported theme arrives with the account after the first render, so the
 * registry cannot decide yet. A family that names nothing paints the default
 * family, and the effective family is decided when the families are known.
 */
function parseFamilySetting(value: string | null | undefined): string {
  return typeof value === 'string' && isThemeFamilyId(value)
    ? value
    : defaultThemeFamilyId;
}

/**
 * Owns the appearance choice and the theme family.
 *
 * Both are stored locally first so the next paint is already correct, then
 * synced to the account in the background without delaying the local change.
 * A failed sync keeps the local choice and reports it; it never rolls the
 * visible theme back. A device that has never chosen adopts the settings of
 * the account, so a second device opens in the palette of the first.
 */
function useThemeLoader(stored: Preferences | null): ThemeValue {
  const [choice, setChoiceState] = useState<AppearanceChoice>(() =>
    parseAppearanceChoice(readSetting(appearanceStorageKey)),
  );
  const [storedFamilyId, setFamilyState] = useState<string>(() =>
    parseFamilySetting(readSetting(themeFamilyStorageKey)),
  );
  const [prefersDark, setPrefersDark] = useState<boolean>(systemPrefersDark);
  const [syncError, setSyncError] = useState<string | null>(null);
  const resolved = resolveAppearance(choice, prefersDark);
  // Until the account answers, the imported theme that this device chose
  // stands in for the themes of the account, so the page keeps the palette of
  // the first paint (record 0143).
  const [kept] = useState<ThemeFamily | null>(() =>
    keptImportedFamily(
      readSetting(importedPaletteStorageKey),
      parseFamilySetting(readSetting(themeFamilyStorageKey)),
    ),
  );
  const families = useMemo(
    () =>
      chooseableFamilies(
        stored === null
          ? kept === null
            ? []
            : [kept]
          : importedFamilies(stored.themes),
      ),
    [stored, kept],
  );
  const family = familyAmong(families, storedFamilyId);
  const familyId = family.id;
  const theme = themeOfFamily(family, resolved);

  // The script of the first paint reads the chosen imported theme from this
  // device, because the account arrives after it (record 0143).
  useEffect(() => {
    try {
      if (isImportedFamilyId(family.id))
        window.localStorage.setItem(
          importedPaletteStorageKey,
          inlineImportedFamily(family),
        );
      else window.localStorage.removeItem(importedPaletteStorageKey);
    } catch {
      // The palette still applies below. Only the next first paint differs.
    }
  }, [family]);

  useEffect(() => {
    return subscribeToSystemTheme(setPrefersDark);
  }, []);

  useEffect(() => {
    applyThemeToDocument(theme);
  }, [theme]);

  // The account settings arrive after the first paint. They apply only when
  // this device never chose, so a local choice is never overwritten by an
  // older one from the account.
  useEffect(() => {
    if (stored === null) return;
    if (readSetting(appearanceStorageKey) === null)
      setChoiceState(parseAppearanceChoice(stored.appearance));
    if (readSetting(themeFamilyStorageKey) === null)
      setFamilyState(parseFamilySetting(stored.themeFamily));
  }, [stored]);

  const store = useCallback(
    (nextChoice: AppearanceChoice, nextFamily: string): boolean => {
      try {
        window.localStorage.setItem(appearanceStorageKey, nextChoice);
        window.localStorage.setItem(themeFamilyStorageKey, nextFamily);
        return true;
      } catch {
        setSyncError('The theme could not be stored on this device.');
        return false;
      }
    },
    [],
  );

  const publish = useCallback(
    (nextChoice: AppearanceChoice, nextFamily: string): void => {
      if (!store(nextChoice, nextFamily)) return;
      async function sync(): Promise<void> {
        const result = await updatePreferences({
          body: { appearance: nextChoice, themeFamily: nextFamily },
        });
        if (result.error !== undefined)
          setSyncError(
            'The theme is set on this device but not on your account yet.',
          );
        else setSyncError(null);
      }
      void sync();
    },
    [store],
  );

  const setChoice = useCallback(
    (next: AppearanceChoice) => {
      setChoiceState(next);
      publish(next, familyId);
      track('settings.changed', { setting: 'appearance' });
    },
    [publish, familyId],
  );

  const setFamily = useCallback(
    (next: string) => {
      const known = familyAmong(families, next).id;
      setFamilyState(known);
      publish(choice, known);
      track('settings.changed', { setting: 'theme_family' });
    },
    [publish, choice, families],
  );

  return useMemo(
    () => ({
      choice,
      resolved,
      familyId,
      families,
      theme,
      setChoice,
      setFamily,
      syncError,
    }),
    [
      choice,
      resolved,
      familyId,
      families,
      theme,
      setChoice,
      setFamily,
      syncError,
    ],
  );
}

/**
 * Runs the foreground sync engine of the workspace the person is reading.
 *
 * Returns the typed sync state. The engine only announces changes, so the
 * returned state stays until the next announcement. The view selects the
 * sentence from the state; no screen reads engine prose.
 *
 * This is the one engine that speaks to the person. A workspace that is not
 * open drains through `useBackgroundSync` below and says nothing.
 */
export function useWorkspaceSync(
  store: LocalStore | null,
  accountId: string | null,
  workspaceId: string | null,
): SyncValue {
  const [state, setState] = useState<SyncState>(startingSyncState);
  const [noteName, setNoteName] = useState<string | null>(null);
  const [checkingSince, setCheckingSince] = useState<number | null>(null);
  const [checkShown, setCheckShown] = useState(false);
  const [checkTimedOut, setCheckTimedOut] = useState(false);
  const [currentAt, setCurrentAt] = useState<string | null>(null);
  const [online, setOnline] = useState(
    () => typeof navigator === 'undefined' || navigator.onLine,
  );
  const readCurrent = useRef<() => void>(() => {});
  const syncSession = useSyncSession();
  const notices = useContext(NoticesContext);
  const { recheck: recheckAccount, error: accountProblem } =
    useContext(SessionContext);
  const accountConfirmed = useRef(false);
  accountConfirmed.current = accountProblem === null;
  const wake = useRef<() => void>(() => {});

  useEffect(() => {
    if (
      store === null ||
      accountId === null ||
      workspaceId === null ||
      notices === null
    ) {
      setState(startingSyncState);
      setNoteName(null);
      setCheckingSince(null);
      setCurrentAt(null);
      return;
    }
    const activeStore = store;
    const activeAccount = accountId;
    const activeWorkspace = workspaceId;
    const controller = new AbortController();
    // A cold open and a new workspace show the local copy at once, and they
    // check it against the server before it counts as current (record 0265).
    setCheckingSince(Date.now());
    setCurrentAt(null);
    const readCurrentAt = (): void => {
      void activeStore
        .readCurrentAt(activeAccount, activeWorkspace)
        .then((at) => {
          if (!controller.signal.aborted) setCurrentAt(at);
        })
        .catch(() => {
          // The check stays open, and the engine reports a storage failure.
        });
    };
    readCurrent.current = readCurrentAt;
    readCurrentAt();
    // The tab that holds the lease reads the feed for this one, and it can
    // rest for minutes on a healthy stream, so the check asks it for a pass.
    notices.requestPull(activeWorkspace);
    // The last queue this hook read. A notice states its state through it at
    // once, so a send of one note never reads as "everything is saved" for
    // a moment while a parked save still waits.
    let queue: SyncQueue | null = null;
    let connectedBefore = false;
    const onNotice = (notice: SyncNotice): void => {
      // A paused session cannot send for this account. The lease goes to a
      // tab that can, so a tab of another account is not kept waiting.
      if (notice.kind === 'paused') void notices.suspend();
      // A recovered connection clears the account banner of an offline
      // start. A locked refusal also reads the account (record 0201). The
      // first proof of an engine is no recovery when the server already
      // confirmed the account.
      if (
        noticeRechecksAccount(
          notice,
          !connectedBefore && accountConfirmed.current,
        )
      )
        recheckAccount();
      if (notice.kind === 'connected') connectedBefore = true;
      const next = syncStateOfNotice(notice);
      if (next !== null) {
        setState(queue === null ? next : syncStateOfQueue(next, queue));
        setNoteName(
          next.kind === 'delete-refused' ? displayNoteName(next.path) : null,
        );
      }
      // A send, a refusal, a pull, and a session that serves the engine again
      // each change the queue or prove the connection, and nothing else may
      // announce for a while, so the queue states where the work stands.
      if (noticeReadsQueue(notice)) readQueue();
      if (notice.kind === 'current') readCurrentAt();
    };
    const engine = createSyncEngine(store, accountId, workspaceId, {
      announce: onNotice,
      ownerId: syncSession.ownerId,
      lease: notices.gate,
      interval: notices.interval,
      watchReturn: onPageReturn,
    });
    const requestSync = (): void => {
      engine.requestSync();
    };
    wake.current = requestSync;
    // A notice of this workspace wakes this engine, and the other tabs learn
    // that this tab reads it.
    const unregisterWake = notices.register(workspaceId, requestSync);
    notices.open(workspaceId);
    /**
     * Reports what the queue of this device holds right now.
     *
     * The engine announces only what it did, so a device with nothing to
     * send never reports anything. The queue fills that gap and keeps a
     * quiet state honest: a queued save means a send is in progress, a
     * parked save waits for the person, and an empty queue means everything
     * reached the server.
     */
    const readQueue = (): void => {
      if (typeof navigator !== 'undefined' && !navigator.onLine) {
        setState({ kind: 'waiting' });
        return;
      }
      void Promise.all([
        activeStore.pending(activeAccount, activeWorkspace),
        activeStore.tasks.list(activeAccount, activeWorkspace),
      ])
        .then(([entries, tasks]) => {
          if (controller.signal.aborted) return;
          queue = syncQueueOf(
            entries,
            tasks.filter((task) => !task.accepted),
          );
          const read = queue;
          setState((current) => syncStateOfQueue(current, read));
        })
        .catch(() => {
          // A queue that cannot be read changes nothing the person needs to
          // act on; the engine reports a real failure on its own.
        });
    };
    const unsubscribe = store.subscribe((change) => {
      if (
        change.accountId === accountId &&
        change.workspaceId === workspaceId &&
        (change.kind === 'queue' || change.kind === 'reset')
      ) {
        if (change.accessReset === 'viewer') setState(syncStateOnline);
        readQueue();
        requestSync();
      }
    });
    const onOnline = (): void => {
      setOnline(true);
      setState(syncStateOnline);
      readQueue();
      requestSync();
    };
    const onOffline = (): void => {
      setOnline(false);
      setState({ kind: 'waiting' });
    };
    // A tab that comes back to the screen asks for a pass. `focus` alone is
    // not enough: a browser gives a tab that becomes visible again only the
    // visibility event, so a person who returns to the tab would otherwise
    // wait for the safety interval. One return often sends both events, and a
    // person who moves between two windows returns again soon, so the bound in
    // `lib/focus-pass.ts` holds the ask to one pass for each quiet period.
    const focusPass = createFocusPass();
    const onReturn = (): void => {
      if (focusPass.ask(Date.now())) requestSync();
    };
    let hiddenAt: number | null =
      document.visibilityState === 'hidden' ? Date.now() : null;
    const onVisible = (): void => {
      if (document.visibilityState !== 'visible') {
        hiddenAt ??= Date.now();
        return;
      }
      const now = Date.now();
      const away = hiddenAt === null ? 0 : now - hiddenAt;
      hiddenAt = null;
      if (!resumeStartsCheck(away)) {
        onReturn();
        return;
      }
      // A browser can freeze a hidden tab for days. The return checks the
      // copy before it counts as current, whatever the focus bound says.
      setCheckingSince(now);
      focusPass.ask(now);
      requestSync();
      notices.requestPull(activeWorkspace);
    };
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    window.addEventListener('focus', onReturn);
    document.addEventListener('visibilitychange', onVisible);
    readQueue();
    const running = engine.run(controller.signal);
    const unregister = syncSession.register({
      stop: () => {
        controller.abort();
        engine.stop();
      },
      finished: running,
    });
    void running.catch(() => {
      setState({ kind: 'stopped' });
    });
    return () => {
      unregisterWake();
      notices.open(null);
      unregister();
      unsubscribe();
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
      window.removeEventListener('focus', onReturn);
      document.removeEventListener('visibilitychange', onVisible);
      controller.abort();
      engine.stop();
      wake.current = () => {};
      readCurrent.current = () => {};
    };
  }, [store, accountId, workspaceId, syncSession, notices, recheckAccount]);

  // Another tab can hold the lease and read the feed for this one, so the
  // proof comes from the store and not only from the engine of this tab.
  useEffect(() => {
    if (checkingSince === null) {
      setCheckShown(false);
      setCheckTimedOut(false);
      return;
    }
    if (checkEnded(checkingSince, currentAt)) {
      setCheckingSince(null);
      return;
    }
    const since = Date.now() - checkingSince;
    const shown = setTimeout(
      () => setCheckShown(true),
      Math.max(0, checkNoticeDelayMs - since),
    );
    const timedOut = setTimeout(
      () => setCheckTimedOut(true),
      Math.max(0, checkStaleAfterMs - since),
    );
    const poll = setInterval(() => readCurrent.current(), 1000);
    return () => {
      clearTimeout(shown);
      clearTimeout(timedOut);
      clearInterval(poll);
    };
  }, [checkingSince, currentAt]);

  // A new check starts its own deadline.
  useEffect(() => {
    setCheckTimedOut(false);
  }, [checkingSince]);

  const latest = checkShown
    ? freshnessOf({
        checkingSince,
        currentAt,
        online,
        state,
        timedOut: checkTimedOut,
      })
    : currentFreshness;
  const { kind } = latest;
  const syncing = kind === 'stale' && latest.syncing;
  const freshness = useMemo<Freshness>(
    () =>
      kind === 'stale'
        ? { kind, currentAt, syncing }
        : kind === 'checking'
          ? { kind }
          : currentFreshness,
    [kind, currentAt, syncing],
  );

  const requestSync = useCallback((): void => {
    wake.current();
  }, []);
  return useMemo(
    () => ({ state, noteName, requestSync, freshness }),
    [state, noteName, requestSync, freshness],
  );
}

/**
 * Drains every workspace of the account that still holds queued work.
 *
 * A save is durable when it reaches the local store and it reaches the server
 * when the engine of its workspace sends it. A person who writes in one
 * workspace and switches to another must not leave that save on the device,
 * so record 0050 keeps an engine running for every workspace with a queue
 * until the queue drains.
 *
 * The open workspace is excluded here, because `useWorkspaceSync` already
 * serves it. That is the one rule this hook has to hold: two engines on one
 * workspace in one tab would both submit its queue. The exclusion is done in
 * one place, over the same identifier the shell opens, so no caller can forget
 * it.
 *
 * A background engine is quiet. It announces nothing to the person, because
 * the sidebar speaks about the workspace that is open.
 */
export function useBackgroundSync(
  store: LocalStore | null,
  accountId: string | null,
  openWorkspaceId: string | null,
  syncSession: SyncSession,
  notices: TabNotices | null,
): void {
  const [queued, setQueued] = useState<readonly string[]>([]);
  const [served, setServed] = useState<readonly string[]>([]);

  // The workspaces that other tabs read, which this tab serves while it
  // holds the lease (record 0130).
  useEffect(() => {
    if (notices === null) {
      setServed([]);
      return;
    }
    setServed(notices.served());
    return notices.onServed(() => {
      setServed(notices.served());
    });
  }, [notices]);

  useEffect(() => {
    notices?.queued(queued);
  }, [notices, queued]);

  // Which workspaces hold work. The local store publishes a queue change on
  // every enqueue and every acknowledgment, so the set follows the queue
  // without a poll of its own.
  useEffect(() => {
    if (store === null || accountId === null) {
      setQueued([]);
      return;
    }
    const activeStore = store;
    const activeAccount = accountId;
    let cancelled = false;
    const read = (): void => {
      void activeStore
        .queuedWorkspaces(activeAccount)
        .then((workspaces) => {
          if (cancelled) return;
          // The identity of the array decides whether the engines below are
          // torn down, so an unchanged set keeps the running engines alive.
          setQueued((current) =>
            current.length === workspaces.length &&
            current.every((id) => workspaces.includes(id))
              ? current
              : workspaces,
          );
        })
        .catch(() => {
          // A queue that cannot be read changes nothing the person can act
          // on. The open workspace reports a real storage failure already.
        });
    };
    const unsubscribe = activeStore.subscribe((change) => {
      if (
        change.accountId === activeAccount &&
        (change.kind === 'queue' || change.kind === 'reset')
      )
        read();
    });
    read();
    return () => {
      cancelled = true;
      unsubscribe();
    };
  }, [store, accountId]);

  const background = useMemo(
    () =>
      [...new Set([...queued, ...served])].filter(
        (workspaceId) => workspaceId !== openWorkspaceId,
      ),
    [queued, served, openWorkspaceId],
  );
  // The joined key and not the array, so a re-read that answers the same set
  // does not stop and start every engine.
  const backgroundKey = background.join(' ');

  useEffect(() => {
    if (
      store === null ||
      accountId === null ||
      notices === null ||
      backgroundKey === ''
    )
      return;
    const controller = new AbortController();
    const runs = backgroundKey.split(' ').map((workspaceId) => {
      const engine = createSyncEngine(store, accountId, workspaceId, {
        // A background engine says nothing. The person is reading another
        // workspace, and a sentence about this one would name a note they
        // cannot see.
        announce: () => {},
        ownerId: syncSession.ownerId,
        lease: notices.gate,
        interval: notices.interval,
        watchReturn: onPageReturn,
      });
      const unregisterWake = notices.register(workspaceId, () => {
        engine.requestSync();
      });
      const finished = engine
        .run(controller.signal)
        .catch(() => {
          // The workspace keeps its queue and the next pass tries again. The
          // work is durable in the local store either way.
        })
        .finally(unregisterWake);
      return { engine, finished };
    });
    const unregister = syncSession.register({
      stop: () => {
        controller.abort();
        for (const run of runs) run.engine.stop();
      },
      finished: Promise.all(runs.map((run) => run.finished)).then(
        () => undefined,
      ),
    });
    return () => {
      unregister();
      controller.abort();
      for (const run of runs) run.engine.stop();
    };
  }, [store, accountId, backgroundKey, syncSession, notices]);
}

/**
 * Deletes the idle data of every other account when an account signs in.
 *
 * One browser profile serves the account of its session (record 0113). The
 * partitions of an absent account that hold no work leave the device, and a
 * partition with work waits out of view for its own account. Only an account
 * that the server confirmed counts: a start with no connection reads the
 * cached account, and the cookie of the browser may name another one.
 */
export function useIdleAccountReset(
  store: LocalStore | null,
  confirmedAccountId: string | null,
): void {
  useEffect(() => {
    if (store === null || confirmedAccountId === null) return;
    void store.clearIdleAccounts(confirmedAccountId).catch(() => {
      // The data stays until the next sign-in tries again. A failed reset
      // takes nothing from the person who is signed in.
    });
  }, [store, confirmedAccountId]);
}

const SyncContext = createContext<SyncValue>({
  state: startingSyncState,
  noteName: null,
  requestSync: () => {},
  freshness: currentFreshness,
});

/** Reads the sync state of the open notes area. */
export function useSyncState(): SyncValue {
  return useContext(SyncContext);
}

/**
 * The ask for a pass alone. It never changes, so a screen that only asks,
 * such as the open note, renders nothing when the state of sync changes
 * (record 0175).
 */
const SyncRequestContext = createContext<() => void>(() => {});

/**
 * The freshness alone, so the open note renders again only when the notes
 * stop or start being current, and not on every change of sync.
 */
const FreshnessContext = createContext<Freshness>(currentFreshness);

/** Whether the notes on the screen are the notes of the server. */
export function useFreshness(): Freshness {
  return useContext(FreshnessContext);
}

/** Publishes the sync state of the open workspace to the screens below. */
export function SyncProvider({
  value,
  children,
}: {
  readonly value: SyncValue;
  readonly children: ReactNode;
}): ReactNode {
  return (
    <SyncContext.Provider value={value}>
      <SyncRequestContext.Provider value={value.requestSync}>
        <FreshnessContext.Provider value={value.freshness}>
          {children}
        </FreshnessContext.Provider>
      </SyncRequestContext.Provider>
    </SyncContext.Provider>
  );
}

/**
 * Asks the sync engine for a pass now.
 *
 * A screen calls this after it changed workspace state through the server, so
 * the local cache follows at once instead of at the next safety interval.
 */
export function useRequestSync(): () => void {
  return useContext(SyncRequestContext);
}

/**
 * Provides session, workspace, store, and theme to the whole application.
 *
 * The `key` of the `SessionScope` below is the account ID: when the account
 * changes, every screen remounts and no private state leaks across accounts.
 */
export function AppProviders({
  children,
  tabId,
  currentTabId,
  initialAccount,
  initialWorkspaces,
}: {
  readonly children: ReactNode;
  readonly tabId: string;
  readonly currentTabId: () => Promise<string>;
  readonly initialAccount: ReturnType<typeof getAccount<false>>;
  /** The list that the page asked for together with the account. */
  readonly initialWorkspaces: EarlyWorkspaces | null;
}): ReactNode {
  const origin = useMemo(() => window.location.origin, []);
  const syncSession = useMemo(() => createSyncSession(tabId), [tabId]);
  const storeValue = useStoreLoader(origin);
  const [generation, setGeneration] = useState(0);
  const session = useSessionLoader(generation, initialAccount);
  useProductAnalytics(
    session.status === 'signed-in'
      ? (session.account?.accountId ?? null)
      : null,
    session.account?.preferences.usageAnalytics === true,
    session.account?.preferences.usageAnalyticsPeriod,
  );
  const theme = useThemeLoader(session.account?.preferences ?? null);
  const [workspaceGeneration, setWorkspaceGeneration] = useState(0);
  // Each load of the session asks for its list at the same time.
  const earlyList = useRef(initialWorkspaces);
  useEffect(() => {
    // The answer belongs to the session that ended.
    if (session.status === 'signed-out') earlyList.current = null;
  }, [session.status]);
  const {
    state: workspaceState,
    remember: rememberWorkspace,
    adopt: adoptWorkspace,
    forget: forgetWorkspace,
    recoveryNotice,
    dismissRecoveryNotice,
  } = useWorkspaceLoader(
    session.status,
    session.account?.accountId ?? null,
    workspaceGeneration,
    storeValue.store,
    earlyList,
  );

  // Record 0050. The drain sits here and not in the shell, so a workspace that
  // still holds queued work keeps sending while the person reads another
  // workspace, and while they are on a screen that has no shell at all. A
  // locked account runs no engine, and its queue waits until it is active
  // again (record 0201). Its notices still run, so the stream says when the
  // account changes and the screen follows with no reload.
  const syncAccountId =
    session.account === null || isLocked(session.account)
      ? null
      : session.account.accountId;
  const notices = useTabNotices(
    storeValue.store,
    session.account?.accountId ?? null,
    syncSession,
    currentTabId,
  );
  useEffect(() => {
    if (syncAccountId === null) return;
    return startBrowserWorkspaceRefresh(() =>
      setWorkspaceGeneration((current) => current + 1),
    );
  }, [syncAccountId]);
  const recheckAccount = session.recheck;
  useEffect(
    () =>
      notices === null
        ? undefined
        : notices.onAccountChanged(() => {
            recheckAccount();
            setWorkspaceGeneration((current) => current + 1);
          }),
    [notices, recheckAccount],
  );
  useBackgroundSync(
    storeValue.store,
    syncAccountId,
    workspaceState.status === 'ready' ? workspaceState.workspaceId : null,
    syncSession,
    notices,
  );
  useIdleAccountReset(
    storeValue.store,
    session.status === 'signed-in' && session.error === null
      ? (session.account?.accountId ?? null)
      : null,
  );

  const refresh = useCallback((accountId?: string) => {
    earlyList.current = askEarly(
      accountId ?? keptAccountId(),
      readWorkspaceList,
    );
    setGeneration((current) => current + 1);
  }, []);

  // Stable, because a caller reads it in an effect. A new function on every
  // render would make that effect run on every render.
  const reloadWorkspaces = useCallback(() => {
    setWorkspaceGeneration((current) => current + 1);
  }, []);

  const signedOutStore = storeValue.store;
  const invalidateSession = session.invalidate;
  const reportError = session.reportError;
  const doSignOut = useCallback(() => {
    async function end(): Promise<void> {
      const { signOutKeepingWork } = await import('./pwa/sign-out.ts');
      await signOutKeepingWork(signedOutStore);
      invalidateSession();
      rememberAccount(null);
      earlyList.current = null;
      setGeneration((current) => current + 1);
    }
    void end().catch(() => reportError('Sign-out failed. Try again.'));
  }, [signedOutStore, invalidateSession, reportError]);

  const sessionValue = useMemo<SessionValue>(
    () => ({
      status: session.status,
      account: session.account,
      error: session.error,
      refresh,
      recheck: session.recheck,
      signOut: doSignOut,
      adoptPreferences: session.adoptPreferences,
      adoptProfileName: session.adoptProfileName,
    }),
    [session, refresh, doSignOut],
  );

  const workspaceValue = useMemo<WorkspaceValue>(
    () => ({
      state: workspaceState,
      reload: reloadWorkspaces,
      remember: rememberWorkspace,
      adopt: adoptWorkspace,
      forget: forgetWorkspace,
      recoveryNotice,
      dismissRecoveryNotice,
    }),
    [
      workspaceState,
      reloadWorkspaces,
      rememberWorkspace,
      adoptWorkspace,
      forgetWorkspace,
      recoveryNotice,
      dismissRecoveryNotice,
    ],
  );

  const themeValue = useMemo<ThemeValue>(() => theme, [theme]);

  return (
    <ThemeContext.Provider value={themeValue}>
      <StoreContext.Provider value={storeValue}>
        <SessionContext.Provider value={sessionValue}>
          <WorkspaceContext.Provider value={workspaceValue}>
            <SyncSessionContext.Provider value={syncSession}>
              <NoticesContext.Provider value={notices}>
                <SessionScope
                  accountKey={session.account?.accountId ?? 'signed-out'}
                >
                  <Suspense fallback={null}>
                    <TaskNotifications />
                  </Suspense>
                  {children}
                </SessionScope>
              </NoticesContext.Provider>
            </SyncSessionContext.Provider>
          </WorkspaceContext.Provider>
        </SessionContext.Provider>
      </StoreContext.Provider>
    </ThemeContext.Provider>
  );
}

/**
 * Remounts its children whenever the signed-in account changes.
 *
 * The key rides on a fragment, so the application tree gets a new identity
 * without a node in the layout. React compares the key of the one child it
 * holds: a new account gives a new key, so React drops the whole tree below
 * and builds it again. Every store, cache, and screen state of the account
 * that left goes with it.
 */
function SessionScope({
  accountKey,
  children,
}: {
  readonly accountKey: string;
  readonly children: ReactNode;
}): ReactNode {
  return <Fragment key={accountKey}>{children}</Fragment>;
}
