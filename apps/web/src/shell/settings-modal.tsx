/**
 * Settings as a modal over the current page (issue 517, item 5).
 *
 * The frame mounts {@link SettingsModalHost} once. It reads the `settings`
 * search parameter of the address, so any page of the workspace can show
 * Settings and the page under it stays mounted, with its scroll, caret and
 * unsaved state. Opening adds one history entry, so Back closes the modal.
 * Close removes the parameter: it goes back when this tab opened the modal,
 * and replaces the address when a link or a reload opened it.
 *
 * The body of the modal loads when it first opens, in its own suspense
 * boundary, so the page under it never shows a loading state and the first
 * screen of the frame reads none of it (record 0177).
 *
 * The old Settings routes render `LegacySettingsRedirect` of
 * `legacy-settings.tsx`, which opens the modal over the last page of the
 * workspace in this tab that this host records.
 */
import { planStorageAnchor } from '../lib/hosted-plan.ts';
import {
  lazy,
  Suspense,
  useCallback,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { Dialog, DialogBody, DialogClose, Inline } from '@tidynotebook/ui';
import { useLocation, useNavigate } from 'react-router';
import {
  isSettingsRoute,
  lastRouteKey,
  searchWithSettings,
  settingsValueOf,
} from '../lib/settings-address.ts';
import { initialOf } from '../lib/initial.ts';
import { useSession } from '../app/session.ts';
import type { SettingsImportOutcome } from '../features/accounts/settings-import.tsx';

/** Loads the old Settings routes, which the frame chunk owns. */
export function loadLegacySettings() {
  return import('./legacy-settings.tsx');
}

const loadSettingsLoading = () => import('./settings-loading.tsx');
const SettingsLoading = lazy(() =>
  loadSettingsLoading().catch(() => ({ default: SettingsLoadError })),
);
export const preloadSettings = () => {
  void loadSettingsLoading().catch(() => {});
  return import('../features/accounts/account-settings.tsx');
};
const SettingsModal = lazy(() =>
  preloadSettings().then(
    ({ SettingsModal }) => ({ default: SettingsModal }),
    () => ({ default: SettingsLoadError }),
  ),
);

function SettingsLoadStatus({
  onClose,
  failed = false,
  restoreFocus,
}: {
  readonly onClose: () => void;
  readonly failed?: boolean;
  readonly restoreFocus?: (() => void) | undefined;
}): ReactNode {
  return (
    <Dialog
      open
      title="Settings"
      titleId="settings-load-title"
      hideTitle={!failed}
      width={failed ? 'medium' : 'settings'}
      onClose={onClose}
      returnFocus={restoreFocus ?? (() => {})}
    >
      {failed ? (
        <DialogBody>
          <p role="alert">Could not load settings.</p>
        </DialogBody>
      ) : (
        <Inline pad={{ fine: 6, coarse: 4 }} justify="between">
          <p role="status" aria-busy="true">
            Loading settings
          </p>
          <DialogClose onClose={onClose} />
        </Inline>
      )}
    </Dialog>
  );
}

function SettingsLoadError({
  onClose,
  returnFocus: restoreFocus,
}: {
  readonly onClose: () => void;
  readonly returnFocus?: (() => void) | undefined;
}): ReactNode {
  return (
    <SettingsLoadStatus onClose={onClose} restoreFocus={restoreFocus} failed />
  );
}

/** The history state that marks an entry this tab added to open Settings. */
const openedHere = 'settingsOpenedHere';

/** The element that opened Settings, so Close gives the focus back to it. */
let opener: HTMLElement | null = null;

function returnFocus(): void {
  const target = opener;
  opener = null;
  target?.focus();
}

function settingsOpenerFocus() {
  // A direct Settings address leaves focus restoration to the dialog.
  return opener?.isConnected === true ? returnFocus : undefined;
}

/** A copy of a history state as a plain record, or an empty one. */
function stateRecord(state: unknown): Record<string, unknown> {
  return state !== null && typeof state === 'object'
    ? Object.fromEntries(Object.entries(state))
    : {};
}

/** Writes one value of the session storage of this tab, when it can. */
function writeTab(key: string, value: string): void {
  try {
    window.sessionStorage.setItem(key, value);
  } catch {
    // A tab with no storage opens old Settings links over All notes.
  }
}

/**
 * Opens Settings over the current page at one section.
 *
 * `page` is the address of a section, or an empty string for the section
 * list. `from` is the control to focus when Settings closes; without it the
 * element that has the focus now takes it back.
 */
export function useOpenSettings(): (
  page?: string,
  from?: HTMLElement | null,
  anchor?: string,
) => void {
  const navigate = useNavigate();
  const location = useLocation();
  const state: unknown = location.state;
  return useCallback(
    (page = '', from?: HTMLElement | null, anchor?: string): void => {
      const active = document.activeElement;
      const open = settingsValueOf(location.search) !== null;
      // A section change keeps the control that first opened Settings.
      if (!open)
        opener =
          from ??
          (active instanceof HTMLElement && active !== document.body
            ? active
            : null);
      void navigate(
        {
          pathname: location.pathname,
          search: searchWithSettings(location.search, page),
          hash: anchor === undefined ? location.hash : `#${anchor}`,
        },
        {
          // A section change inside the open modal replaces its entry, so
          // Back closes Settings and does not walk through its sections.
          replace: open,
          state: open ? state : { ...stateRecord(state), [openedHere]: true },
        },
      );
    },
    [navigate, location, state],
  );
}

type SettingsImportJob = {
  readonly accountId: string;
  readonly workspaceId: string;
  readonly outcome: SettingsImportOutcome | null;
};

/** The modal of Settings when the address asks for it, and nothing else. */
export function SettingsModalHost({
  workspaceId,
}: {
  readonly workspaceId: string;
}): ReactNode {
  const location = useLocation();
  const navigate = useNavigate();
  const account = useSession().account;
  const value = settingsValueOf(location.search);
  const state: unknown = location.state;
  const restoreLoadingFocus = useRef(false);
  const [importJob, setImportJob] = useState<SettingsImportJob | null>(null);
  const runningImport = useRef<SettingsImportJob | null>(null);
  const accountId = account?.accountId;
  const accountImport = importJob?.accountId === accountId ? importJob : null;

  function startImport(run: () => Promise<SettingsImportOutcome>): void {
    if (
      accountId === undefined ||
      runningImport.current?.accountId === accountId
    )
      return;
    const job = { accountId, workspaceId, outcome: null };
    runningImport.current = job;
    setImportJob(job);
    void run().then((outcome) => {
      if (runningImport.current !== job) return;
      runningImport.current = null;
      setImportJob({ ...job, outcome });
    });
  }

  // The last page of the workspace in this tab, where an old Settings link
  // opens the modal. The open section is not a part of it.
  useEffect(() => {
    if (isSettingsRoute(location.pathname)) return;
    writeTab(
      lastRouteKey(workspaceId),
      `${location.pathname}${searchWithSettings(location.search, null)}`,
    );
  }, [workspaceId, location.pathname, location.search]);

  useEffect(() => {
    if (value !== null || !restoreLoadingFocus.current) return;
    restoreLoadingFocus.current = false;
    // The history change can finish after the next frame. Wait for the dialog
    // to unmount and release the inert background before restoring focus.
    if (document.activeElement === document.body) returnFocus();
    else opener = null;
  }, [value]);

  /** Opens one section in place, or closes Settings for `null`. */
  const show = useCallback(
    (page: string | null): void => {
      if (page === null && stateRecord(state)[openedHere] === true) {
        void navigate(-1);
        return;
      }
      void navigate(
        {
          pathname: location.pathname,
          search: searchWithSettings(location.search, page),
          hash:
            page !== 'billing' && location.hash === `#${planStorageAnchor}`
              ? ''
              : location.hash,
        },
        { replace: true, state },
      );
    },
    [navigate, location, state],
  );

  const close = useCallback((): void => {
    show(null);
  }, [show]);

  const closeLoading = () => {
    restoreLoadingFocus.current = true;
    close();
  };

  if (value === null) return null;
  return (
    <Suspense
      fallback={
        <Suspense fallback={<SettingsLoadStatus onClose={closeLoading} />}>
          <SettingsLoading
            listLevel={value === ''}
            onBack={() => show('')}
            onClose={closeLoading}
          />
        </Suspense>
      }
    >
      <SettingsModal
        workspaceId={workspaceId}
        initial={initialOf(account?.name ?? account?.email ?? '')}
        value={value}
        onChoose={show}
        onClose={close}
        returnFocus={settingsOpenerFocus()}
        importing={accountImport !== null && accountImport.outcome === null}
        importOutcome={
          accountImport?.workspaceId === workspaceId
            ? accountImport.outcome
            : null
        }
        onImport={startImport}
      />
    </Suspense>
  );
}
