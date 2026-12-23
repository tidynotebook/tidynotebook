import {
  Activity,
  Suspense,
  useEffect,
  useLayoutEffect,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from 'react';
import { Page, LoadingState } from '@tidynotebook/ui';
import { UnsavedTextContext } from '../../app/unsaved-text-context.ts';
import { createReloadGuard } from '../../lib/screen-writer.ts';
import { createUnsavedText } from '../../lib/unsaved-text.ts';

/** How long after its start the application loads the consent page ahead. */
const consentPageAheadMs = 5_000;

/**
 * The application, or the consent page while the account waits for consent.
 *
 * New legal documents can come while the person types. The application then
 * stays hidden with its state, so a form that nobody sent yet keeps its text
 * and the person comes back to the same place. A hidden application runs no
 * effect, so it writes the open note, sends nothing and starts again after the
 * consent. When that write fails, the gate asks before the tab closes.
 */
export function ConsentGate({
  waits,
  page,
  loadPage,
  children,
}: {
  readonly waits: boolean;
  readonly page: ReactNode;
  readonly loadPage: () => Promise<unknown>;
  readonly children: ReactNode;
}): ReactNode {
  const [opened, setOpened] = useState(!waits);
  if (!waits && !opened) setOpened(true);
  const [unsaved] = useState(createUnsavedText);
  // The notes read this when they hide, which is before any effect of the gate.
  unsaved.hide(waits);
  // The snapshot stays the same while the person types in the open application.
  const guards = useSyncExternalStore(
    unsaved.held.subscribe,
    () => waits && unsaved.held.get(),
  );
  useLayoutEffect(() => {
    if (!guards) return;
    const guard = createReloadGuard(window, () => {});
    guard.open();
    guard.set(true);
    return guard.close;
  }, [guards]);
  // New documents often come with a new release, and that release takes away
  // the files that an open tab has not loaded yet.
  useEffect(() => {
    if (!opened) return;
    const timer = window.setTimeout(() => {
      void loadPage().catch(() => {});
    }, consentPageAheadMs);
    return () => window.clearTimeout(timer);
  }, [opened, loadPage]);
  return (
    <UnsavedTextContext.Provider value={unsaved}>
      {waits ? (
        <Suspense
          fallback={
            <Page>
              <LoadingState label="Loading the terms" />
            </Page>
          }
        >
          {page}
        </Suspense>
      ) : null}
      {opened ? (
        <Activity mode={waits ? 'hidden' : 'visible'}>{children}</Activity>
      ) : null}
    </UnsavedTextContext.Provider>
  );
}
