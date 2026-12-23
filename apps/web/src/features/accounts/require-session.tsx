import {
  Activity,
  lazy,
  Suspense,
  useEffect,
  useState,
  type ReactNode,
} from 'react';
import { Navigate, useLocation } from 'react-router';
import { Page, LoadingState } from '@tidynotebook/ui';
import { useSession } from '../../app/session.ts';
import { waitsForConsent } from '../../lib/legal.ts';
import { isLocked } from '../../lib/locked.ts';
import { signInAddress } from '../../lib/sign-in-return.ts';
import { StartupScreen } from '../../shell/startup-screen.ts';
const loadAccountPages = () => import('./accounts.tsx');
const ConsentPage = lazy(async () => ({
  default: (await loadAccountPages()).ConsentPage,
}));
const LockedPage = lazy(async () => ({
  default: (await loadAccountPages()).LockedPage,
}));
/** How long after its start the application loads the consent page ahead. */
const consentPageAheadMs = 5_000;

/**
 * The application, or the consent page while the account waits for consent.
 *
 * New legal documents can come while the person types. The application then
 * stays hidden with its state, so a form that nobody sent yet keeps its text
 * and the person comes back to the same place. A hidden application runs no
 * effect, so it writes the open note, sends nothing and starts again after the
 * consent.
 */
function ConsentGate({
  waits,
  children,
}: {
  readonly waits: boolean;
  readonly children: ReactNode;
}): ReactNode {
  const [opened, setOpened] = useState(!waits);
  if (!waits && !opened) setOpened(true);
  // New documents often come with a new release, and that release takes away
  // the files that an open tab has not loaded yet.
  useEffect(() => {
    if (!opened) return;
    const timer = window.setTimeout(() => {
      void loadAccountPages().catch(() => {});
    }, consentPageAheadMs);
    return () => window.clearTimeout(timer);
  }, [opened]);
  return (
    <>
      {waits ? (
        <Suspense
          fallback={
            <Page>
              <LoadingState label="Loading the terms" />
            </Page>
          }
        >
          <ConsentPage />
        </Suspense>
      ) : null}
      {opened ? (
        <Activity mode={waits ? 'hidden' : 'visible'}>{children}</Activity>
      ) : null}
    </>
  );
}

/** Redirects to login when no session exists. */
export function RequireSession({
  children,
}: {
  readonly children: ReactNode;
}): ReactNode {
  const session = useSession();
  const location = useLocation();
  if (session.status === 'loading') return <StartupScreen />;
  if (session.status === 'signed-out' || session.account === null) {
    return (
      <Navigate
        to={signInAddress(location.pathname + location.search + location.hash)}
        replace
      />
    );
  }
  // The application opens after consent to the current legal documents.
  const waits = waitsForConsent(session.account);
  // A locked account signs in to one screen.
  if (!waits && isLocked(session.account))
    return (
      <Suspense
        fallback={
          <Page>
            <LoadingState label="Loading account access" />
          </Page>
        }
      >
        <LockedPage />
      </Suspense>
    );
  return <ConsentGate waits={waits}>{children}</ConsentGate>;
}
