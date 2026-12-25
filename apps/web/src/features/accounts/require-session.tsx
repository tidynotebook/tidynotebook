import { lazy, Suspense, type ReactNode } from 'react';
import { Navigate, useLocation } from 'react-router';
import { Page, LoadingState } from '@tidynotebook/ui';
import { useSession } from '../../app/session.ts';
import { waitsForConsent } from '../../lib/legal-wait.ts';
import { isLocked } from '../../lib/locked.ts';
import { signInAddress } from '../../lib/sign-in-return.ts';
import { StartupScreen } from '../../shell/startup-screen.ts';
import { ConsentGate } from './consent-gate.tsx';

const loadConsentPage = () => import('./consent-page.tsx');
const ConsentPage = lazy(loadConsentPage);
const LockedPage = lazy(async () => ({
  default: (await import('./accounts.tsx')).LockedPage,
}));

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
  return (
    <ConsentGate
      waits={waits}
      page={<ConsentPage />}
      loadPage={loadConsentPage}
    >
      {children}
    </ConsentGate>
  );
}
