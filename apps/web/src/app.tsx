/**
 * Application composition of the Tidy Notebook web client.
 *
 * This module wires the maintained pieces together: the generated HTTP
 * client, the IndexedDB local store, the foreground sync engine, and the
 * theme registry. Feature screens consume the providers below and call
 * generated operations directly; there is no second network layer here.
 */
import {
  lazy,
  Suspense,
  Fragment,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { getAccount } from '@tidynotebook/api-client';
import { askEarly } from './lib/early-list.ts';
import { startBrowserWorkspaceRefresh } from './lib/workspace-refresh.ts';
import { waitsForConsent } from './lib/legal-wait.ts';
import { isLocked } from './lib/locked.ts';
import { createSyncSession } from './pwa/sync-session.ts';
import { keptAccountId, rememberAccount } from './app/kept-account.ts';
import { type SessionValue, SessionContext } from './app/session-context.ts';
import { useProductAnalytics, useSessionLoader } from './app/session-loader.ts';
import {
  type WorkspaceValue,
  WorkspaceContext,
} from './app/workspace-context.ts';
import {
  type EarlyWorkspaces,
  askWorkspaceList,
} from './app/workspace-list.ts';
import { useWorkspaceLoader } from './app/workspace-loader.ts';
import { StoreContext } from './app/store-context.ts';
import { leaveComingTask } from './features/tasks/coming-task.ts';
import { keepTasksOf } from './features/tasks/unsaved-tasks.ts';
import { useStoreLoader, useIdleAccountReset } from './app/store-loader.ts';
import { ThemeContext } from './app/theme-context.ts';
import { useThemeLoader } from './app/theme-loader.ts';
import {
  type SyncValue,
  SyncSessionContext,
  NoticesContext,
  SyncLoadFailedContext,
  SyncContext,
  SyncRequestContext,
  FreshnessContext,
  InputHoldContext,
} from './app/sync-context.ts';
import { useAccountNotices } from './app/account-notices.ts';
import { useTabNotices } from './app/tab-notices.ts';
import { useBackgroundSync } from './app/background-sync.ts';
import { mayWriteIn } from './app/workspace.ts';

const TaskNotifications = lazy(() =>
  import('./pwa/task-notifications.tsx').catch(() => ({ default: () => null })),
);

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
          <InputHoldContext.Provider value={value.inputHold}>
            {children}
          </InputHoldContext.Provider>
        </FreshnessContext.Provider>
      </SyncRequestContext.Provider>
    </SyncContext.Provider>
  );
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
    session,
    workspaceGeneration,
    storeValue.store,
    earlyList,
  );

  // Stable, because a caller reads it in an effect. A new function on every
  // render would make that effect run on every render.
  const reloadWorkspaces = useCallback(() => {
    setWorkspaceGeneration((current) => current + 1);
  }, []);

  // The drain sits here and not in the shell, so a workspace that still holds
  // queued work keeps sending while the person reads another workspace, and
  // while they are on a screen that has no shell at all. A locked account and
  // an account that waits for consent run no engine, and their queue waits.
  // Their notices still run, so the stream or another tab says when the
  // account changes and the screen follows with no reload.
  const consentWaits =
    session.account !== null && waitsForConsent(session.account);
  const syncAccountId =
    session.account === null || isLocked(session.account) || consentWaits
      ? null
      : session.account.accountId;
  const { notices, loadFailed } = useTabNotices(
    storeValue.store,
    session.account?.accountId ?? null,
    syncSession,
    currentTabId,
  );
  useEffect(() => {
    if (syncAccountId === null) return;
    return startBrowserWorkspaceRefresh(reloadWorkspaces);
  }, [syncAccountId, reloadWorkspaces]);
  useAccountNotices(notices, consentWaits, session.recheck, reloadWorkspaces);
  useBackgroundSync(
    storeValue.store,
    syncAccountId,
    syncSession,
    notices,
    session.recheck,
    (workspaceId) => mayWriteIn(workspaceState, workspaceId),
  );
  useIdleAccountReset(storeValue.store, session);

  const refresh = useCallback((accountId?: string) => {
    earlyList.current = askEarly(
      accountId ?? keptAccountId(),
      askWorkspaceList,
    );
    setGeneration((current) => current + 1);
  }, []);

  const signedOutStore = storeValue.store;
  const { invalidate: invalidateSession, reportError } = session;
  const doSignOut = useCallback(() => {
    async function end(): Promise<void> {
      const { signOutKeepingWork } = await import('./pwa/sign-out.ts');
      await signOutKeepingWork(signedOutStore);
      invalidateSession();
      rememberAccount(null);
      earlyList.current = null;
      setGeneration((current) => current + 1);
    }
    return end().catch(() => reportError('Sign-out failed. Try again.'));
  }, [signedOutStore, invalidateSession, reportError]);

  const sessionValue = useMemo<SessionValue>(
    () => ({
      status: session.status,
      account: session.account,
      error: session.error,
      confirmed: session.confirmed,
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

  return (
    <ThemeContext.Provider value={theme}>
      <StoreContext.Provider value={storeValue}>
        <SessionContext.Provider value={sessionValue}>
          <WorkspaceContext.Provider value={workspaceValue}>
            <SyncSessionContext.Provider value={syncSession}>
              <NoticesContext.Provider value={notices}>
                <SessionScope
                  accountKey={session.account?.accountId ?? 'signed-out'}
                >
                  <AccountNotifications waits={consentWaits} />
                  <SyncLoadFailedContext.Provider value={loadFailed}>
                    {children}
                  </SyncLoadFailedContext.Provider>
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
 * The task notifications of the account, which end while it waits for consent:
 * the server refuses their requests then. The app badge and the push channel
 * stay as they are.
 */
function AccountNotifications({
  waits,
}: {
  readonly waits: boolean;
}): ReactNode {
  return waits ? null : (
    <Suspense fallback={null}>
      <TaskNotifications />
    </Suspense>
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
  useEffect(() => {
    leaveComingTask();
    keepTasksOf(accountKey);
  }, [accountKey]);
  return <Fragment key={accountKey}>{children}</Fragment>;
}
