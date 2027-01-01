import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { Link, useLocation } from 'react-router';
import {
  getSetupStatus,
  type GetSetupStatusResponse,
} from '@tidynotebook/api-client';
import { Button, buttonClassName, Notice } from '@tidynotebook/ui';
import { endsAccount } from '../../app/kept-account.ts';
import { keepSetupStatus, knownSetupStatus } from '../../lib/sign-in-start.ts';
import { signInRoute } from '../../lib/sign-in-return.ts';
import { signUpRefOf, withSignUpRef } from '../../lib/sign-up-ref.ts';
import { useDocumentTitle } from '../../shell/document-title.ts';
import { StartupScreen } from '../../shell/startup-screen.ts';
import { AuthFrame } from './auth-frame.tsx';

const features = {
  openRegistration: {
    title: 'Create an account',
    unavailable: 'Account registration is off on this installation.',
  },
  passwordReset: {
    title: 'Reset your password',
    unavailable: 'Password reset is off on this installation.',
  },
};

export function AccountFeature({
  feature,
  children,
}: {
  readonly feature: keyof typeof features;
  readonly children: (
    status: GetSetupStatusResponse,
    /** Asks for the status again, while the form stays. */
    readAgain: () => void,
  ) => ReactNode;
}): ReactNode {
  const { title, unavailable } = features[feature];
  useDocumentTitle(title);
  const signUpRef = signUpRefOf(useLocation().search);
  const [status, setStatus] = useState<
    GetSetupStatusResponse | 'failed' | null
  >(() => (endsAccount() ? null : knownSetupStatus()));
  const [attempt, setAttempt] = useState(0);
  const [reading, setReading] = useState(false);
  /** Each failure is a new message, so a screen reader reads it again. */
  const [failures, setFailures] = useState(0);
  const readAgain = useCallback(() => {
    setReading(true);
    setAttempt((value) => value + 1);
  }, []);
  useEffect(() => {
    const controller = new AbortController();
    // A form that shows from an earlier answer stays, because a person can use
    // it already and its submit has an error of its own.
    const failed = () => {
      if (controller.signal.aborted) return;
      setReading(false);
      setFailures((count) => count + 1);
      setStatus((shown) => shown ?? 'failed');
    };
    void getSetupStatus({ signal: controller.signal })
      .then(({ data }) => {
        if (controller.signal.aborted) return;
        if (data === undefined) {
          failed();
          return;
        }
        keepSetupStatus(data);
        setReading(false);
        setStatus(data);
      })
      .catch(failed);
    return () => controller.abort();
  }, [attempt]);

  if (status && status !== 'failed' && status.initialized && status[feature])
    return children(status, readAgain);
  if (status === null) return <StartupScreen />;

  return (
    <AuthFrame
      title={title}
      documents={status === 'failed' ? null : status.legalDocuments}
    >
      {status === 'failed' ? (
        <>
          <Notice
            key={failures}
            tone="problem"
            message="Could not check if this feature is available."
          />
          <Button
            variant="secondary"
            aria-disabled={reading}
            onClick={() => {
              if (!reading) readAgain();
            }}
          >
            Try again
          </Button>
        </>
      ) : (
        <p className="text-body text-muted">{unavailable}</p>
      )}
      <Link
        className={buttonClassName({ variant: 'ghost' })}
        to={withSignUpRef(signInRoute, signUpRef)}
      >
        Back to sign in
      </Link>
    </AuthFrame>
  );
}
