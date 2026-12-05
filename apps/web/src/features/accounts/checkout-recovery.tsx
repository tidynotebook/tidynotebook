import { openHostedCheckout } from '@notesapp/api-client';
import { Button, LoadingState, Notice, buttonClassName } from '@notesapp/ui';
import { useEffect, useState, type ReactNode } from 'react';
import { Link, Navigate, useLocation, useNavigate } from 'react-router';
import { useSession } from '../../app.tsx';
import { queryAddress, queryValues } from '../../lib/address-query.ts';
import { signInAddress } from '../../lib/sign-in-return.ts';
import { AuthFrame } from './accounts.tsx';

const recoveryPath = '/billing/checkout';

function transactionFrom(search: string): string | null {
  const values = queryValues(search, '_ptxn');
  const value = values?.[0];
  return values?.length === 1 &&
    value !== undefined &&
    /^txn_[a-z0-9]{26}$/.test(value)
    ? value
    : null;
}

export function CheckoutRecovery(): ReactNode {
  const session = useSession();
  const { search } = useLocation();
  const navigate = useNavigate();
  const [transaction] = useState(() => transactionFrom(search));
  const [attempt, setAttempt] = useState(0);
  const [state, setState] = useState<
    'waiting' | 'closed' | 'paid' | 'unavailable'
  >('waiting');
  const signedIn = session.status === 'signed-in';
  const available = session.account?.accountPortal === true;
  useEffect(() => {
    if (!signedIn || !available) return;
    if (search !== '') {
      void navigate(recoveryPath, { replace: true });
      return;
    }
    if (transaction === null) return;
    const controller = new AbortController();
    void (async () => {
      try {
        const { data } = await openHostedCheckout({
          body: { kind: 'recover', transactionId: transaction },
          signal: controller.signal,
        });
        if (controller.signal.aborted) return;
        if (data?.kind === 'complete') setState('paid');
        else if (data?.kind === 'ready') {
          const { openPaddleCheckout } = await import('./paddle-checkout.ts');
          const result = await openPaddleCheckout(data, controller.signal);
          if (!controller.signal.aborted) setState(result);
        } else setState('unavailable');
      } catch {
        if (!controller.signal.aborted) setState('unavailable');
      }
    })();
    return () => controller.abort();
  }, [attempt, available, navigate, search, signedIn, transaction]);

  if (session.status === 'signed-out' && transaction !== null)
    return (
      <Navigate
        to={signInAddress(queryAddress(recoveryPath, '_ptxn', transaction))}
        replace
      />
    );
  const waiting =
    session.status === 'loading' ||
    (signedIn && available && transaction !== null && state === 'waiting');
  const message =
    state === 'paid'
      ? 'Check your plan for the current payment status.'
      : state === 'closed'
        ? 'Payment was closed.'
        : 'This payment link could not open. Check the account you signed in to and try again.';
  return (
    <AuthFrame title="Payment">
      {waiting ? (
        <LoadingState label="Opening payment" />
      ) : (
        <Notice message={message} />
      )}
      {state === 'closed' || state === 'unavailable' ? (
        <Button
          onClick={() => {
            setState('waiting');
            setAttempt((value) => value + 1);
          }}
        >
          Try again
        </Button>
      ) : null}
      <Link
        className={buttonClassName({ variant: 'secondary' })}
        to="/?settings=billing"
      >
        Plan and billing
      </Link>
    </AuthFrame>
  );
}
