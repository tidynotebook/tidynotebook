import {
  Inset,
  Button,
  buttonClassName,
  LoadingState,
  Notice,
  Stack,
} from '@tidynotebook/ui';
/**
 * The route `/portal`, the way back to the account portal of the operator.
 *
 * A page or a message of the portal links this route, with the portal path
 * in its query. The route needs a session of any standing, so it sits
 * outside the session guard, which would show the locked screen instead. It
 * sends a person with no session to sign-in, which comes back to it, and it
 * opens the portal through the one handoff of `open-portal.ts`. Every
 * decision of the route is in `lib/portal.ts`.
 */
import { useEffect, useRef, type ReactNode } from 'react';
import { Link, Navigate, useLocation } from 'react-router';

import { useSession } from '../../app/session.ts';
import { portalStep } from '../../lib/portal.ts';
import { useDocumentTitle } from '../../shell/document-title.ts';
import { AuthFrame } from './accounts.tsx';
import { useOpenPortal } from './open-portal.ts';

const usualFailure = 'The server had a problem. Try again in a moment.';

/** The link back to the notes, the way out of every state of the route. */
function BackToNotes(): ReactNode {
  return (
    <Link
      className={`w-full ${buttonClassName({ variant: 'secondary' })}`}
      to="/"
    >
      Back to your notes
    </Link>
  );
}

/**
 * The route `/portal`: opens the portal path of its query.
 *
 * The handoff starts once when the route opens. A failure offers Try again
 * and the way back. An installation with no portal says so and offers the
 * way back.
 */
export function PortalPage(): ReactNode {
  const session = useSession();
  const location = useLocation();
  const portal = useOpenPortal();
  const started = useRef(false);
  const step = portalStep(session, location.search);
  const title = step.kind === 'no-portal' ? 'No billing' : 'Billing';
  useDocumentTitle(title);

  const open = portal.open;
  const path = step.kind === 'open' ? step.path : null;
  useEffect(() => {
    if (path === null || started.current) return;
    started.current = true;
    void open(path);
  }, [path, open]);

  if (step.kind === 'sign-in') return <Navigate to={step.address} replace />;
  if (step.kind === 'no-portal')
    return (
      <AuthFrame title={title}>
        <Inset as="p" className="text-secondary text-muted">
          This installation has no billing.
        </Inset>
        <BackToNotes />
      </AuthFrame>
    );
  return (
    <AuthFrame title={title}>
      {/* A failure has its space from the start, so the page keeps its place. */}
      <div className="grid *:col-start-1 *:row-start-1">
        {portal.error === '' ? (
          <LoadingState label="Billing is opening." />
        ) : null}
        <Stack
          gap={4}
          className={portal.error === '' ? 'invisible' : undefined}
        >
          <Notice tone="problem" message={portal.error || usualFailure} />
          <Button
            className="w-full"
            disabled={path === null}
            busyText={portal.busyText}
            onClick={() => {
              if (path !== null) void open(path);
            }}
          >
            Try again
          </Button>
          <BackToNotes />
        </Stack>
      </div>
    </AuthFrame>
  );
}
