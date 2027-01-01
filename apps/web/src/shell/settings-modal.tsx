/**
 * Settings as a modal over the current page (issue 517, item 5).
 *
 * The frame mounts {@link SettingsModalHost} once. It reads the `settings`
 * search parameter of the address, so any page of the workspace can show
 * Settings and the page under it stays mounted, with its scroll, caret and
 * unsaved state. Opening adds one history entry, so Back closes the modal. On
 * a phone a page that opens from the list adds one more, so Back goes to the
 * list. Close removes the parameter: it goes back when this tab opened the modal,
 * and replaces the address when a link or a reload opened it.
 *
 * The body of the modal loads when it first opens, in its own suspense
 * boundary, so the page under it never shows a loading state and the first
 * screen of the frame reads none of it.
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
  type ComponentProps,
  type ReactNode,
} from 'react';
import {
  Dialog,
  DialogBody,
  DialogClose,
  DialogSequence,
  Inline,
} from '@tidynotebook/ui';
import { useLocation, useNavigate } from 'react-router';
import {
  isSettingsRoute,
  lastRouteKey,
  searchWithSettings,
  settingsMove,
  settingsValueOf,
} from '../lib/settings-address.ts';
import { initialOf } from '../lib/initial.ts';
import { useSession } from '../app/session.ts';
import {
  loadedSettings,
  loadSettingsLoading,
  preloadSettings,
} from './settings-modules.ts';
import {
  returnFocus,
  forgetOpener,
  nextSettingsState,
  settingsEntries,
  settingsOpenerFocus,
} from './open-settings.ts';

const SettingsLoading = lazy(() =>
  loadSettingsLoading().catch(() => ({ default: SettingsLoadError })),
);
const SettingsModal = lazy(() =>
  preloadSettings().then(
    ({ SettingsModal }) => ({ default: SettingsModal }),
    () => ({ default: SettingsLoadError }),
  ),
);

/** Code that is there already opens with no loading state. */
function SettingsView(props: ComponentProps<typeof SettingsModal>): ReactNode {
  const [View] = useState(() => loadedSettings() ?? SettingsModal);
  return <View {...props} />;
}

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

/** Writes one value of the session storage of this tab, when it can. */
function writeTab(key: string, value: string): void {
  try {
    window.sessionStorage.setItem(key, value);
  } catch {
    // A tab with no storage opens old Settings links over All notes.
  }
}

/** The modal of Settings when the address asks for it, and nothing else. */
export function SettingsModalHost({
  workspaceId,
  onImport,
}: {
  readonly workspaceId: string;
  readonly onImport: (() => void) | undefined;
}): ReactNode {
  const location = useLocation();
  const navigate = useNavigate();
  const account = useSession().account;
  const value = settingsValueOf(location.search);
  const state: unknown = location.state;
  const restoreLoadingFocus = useRef(false);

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
    else forgetOpener();
  }, [value]);

  /** Opens one section in place, or closes Settings for `null`. */
  const show = useCallback(
    (page: string | null, fromList = false): void => {
      const move = settingsMove(page, settingsEntries(state), fromList);
      if (typeof move === 'number') {
        void navigate(move);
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
        move === 'push'
          ? { state: nextSettingsState(state) }
          : { replace: true, state },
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
    <DialogSequence>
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
        <SettingsView
          workspaceId={workspaceId}
          initial={initialOf(account?.name ?? account?.email ?? '')}
          value={value}
          onChoose={show}
          onClose={close}
          returnFocus={settingsOpenerFocus()}
          onImport={onImport}
        />
      </Suspense>
    </DialogSequence>
  );
}
