import {
  Form,
  Inset,
  ActionGroup,
  Stack,
  Button,
  buttonClassName,
  Checkbox,
  FormProblem,
  Notice,
  TextField,
} from '@tidynotebook/ui';

/**
 * The pages of a password reset.
 *
 * The first page asks for the address and then says to open the link in the
 * message. It says the same for every address, because the server answers
 * the same, so the page never tells a stranger whether an address has an
 * account. The second page opens the link: the token travels in the
 * fragment, so no server log holds it, and the page sends it with the new
 * password. The server then ends every session of the account, so the person
 * signs in again with the new password.
 */
import { clearingError } from './clearing-error.ts';
import { useState, type ReactNode } from 'react';
import { Link, useLocation } from 'react-router';
import {
  requestPasswordReset,
  resetPassword,
  type LegalDocuments,
} from '@tidynotebook/api-client';

import { problemMessage } from '../../app/problem-message.ts';
import { useSession } from '../../app/session.ts';
import { resetTokenOf } from '../../lib/accounts.ts';
import { forgotPasswordRoute } from '../../lib/account-routes.ts';
import { emailError } from '../../lib/email-problem.ts';
import { problemCode } from '../../lib/problem-text.ts';
import {
  differentPasswords,
  passwordProblem,
  passwordRule,
} from '../../lib/password-policy.ts';
import { useDocumentTitle } from '../../shell/document-title.ts';
import { AuthFrame } from './accounts.tsx';
import { AccountFeature } from './account-feature.tsx';
import { useAuthValidationFocus } from './auth-validation-focus.ts';

/** The one sentence of a reset link that opens nothing. */
const invalidLink =
  'This link is not valid any more. Ask for a new link and use it within 1 hour.';

const sentTitle = 'Open the link in your email';

/** The page that asks for a reset message. */
export function ForgotPasswordPage(): ReactNode {
  return (
    <AccountFeature feature="passwordReset">
      {({ legalDocuments }) => (
        <ForgotPasswordForm documents={legalDocuments} />
      )}
    </AccountFeature>
  );
}

function ForgotPasswordForm({
  documents,
}: {
  readonly documents: LegalDocuments | null;
}): ReactNode {
  const focusInvalid = useAuthValidationFocus();
  const [email, setEmail] = useState('');
  const [addressError, setAddressError] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [sentTo, setSentTo] = useState<string | null>(null);
  useDocumentTitle(sentTo === null ? 'Reset your password' : sentTitle);

  const submit = async (): Promise<void> => {
    setBusy(true);
    setError('');
    const result = await requestPasswordReset({
      body: { email: email.trim() },
    });
    setBusy(false);
    if (result.data === undefined) {
      setError(problemMessage(result.error));
      return;
    }
    setSentTo(email.trim());
  };

  if (sentTo !== null)
    return (
      <AuthFrame
        documents={documents}
        followsForm
        title={sentTitle}
        description={
          <>
            {' '}
            If {sentTo} has an account, a message with a link goes to it. Open
            the link within 1 hour to choose a new password. If no message
            comes, look in your spam folder, or ask again in a few minutes.{' '}
          </>
        }
      >
        <Link className={buttonClassName({ variant: 'secondary' })} to="/login">
          Go to sign in
        </Link>
      </AuthFrame>
    );

  return (
    <AuthFrame
      documents={documents}
      title="Reset your password"
      description={
        <>
          {' '}
          Enter the address of your account. A link to choose a new password
          goes to it.{' '}
        </>
      }
    >
      <Form
        noValidate
        gap={{ fine: 6, coarse: 4 }}
        onChange={() => setAddressError('')}
        onSubmit={(event): void => {
          event.preventDefault();
          const problem = emailError(email);
          setError('');
          setAddressError(problem);
          if (problem === '') void submit();
          else focusInvalid(event.currentTarget);
        }}
      >
        <Stack gap={3}>
          <TextField
            id="forgot-email"
            error={addressError}
            label="Email address"
            value={email}
            inputType="email"
            autoComplete="username"
            required
            autoFocus
            onChange={setEmail}
          />
        </Stack>
        <ActionGroup>
          <Button
            type="submit"
            className="w-full"
            busyText={busy && 'Sending the link'}
          >
            Send link
          </Button>
          <Link
            className={`w-full ${buttonClassName({ variant: 'ghost' })}`}
            to="/login"
          >
            Back to sign in
          </Link>
        </ActionGroup>
        <FormProblem message={error} />
      </Form>
    </AuthFrame>
  );
}

const beforeReset =
  'Choose a new password for your account. Every device then signs out. If your account has a password now, its API keys and connected apps stop working too.';

const afterReset =
  'Every device is signed out. If your account had a password before, its API keys and connected apps stopped working too. Sign in with your new password.';

function ExpiredLink({ title }: { readonly title: string }): ReactNode {
  return (
    <AuthFrame followsForm title={title}>
      <Stack gap={3} as="div">
        <Notice tone="problem" message={invalidLink} />
        <Link
          className={buttonClassName({ variant: 'primary' })}
          to={forgotPasswordRoute}
        >
          Ask for a new link
        </Link>
      </Stack>
    </AuthFrame>
  );
}

/** The page that a reset link opens. */
export function ResetPasswordPage(): ReactNode {
  const location = useLocation();
  const session = useSession();
  const focusInvalid = useAuthValidationFocus();
  const token = resetTokenOf(location.hash);
  const [password, setPassword] = useState('');
  const [confirmation, setConfirmation] = useState('');
  const [reveal, setReveal] = useState(false);
  const [fieldError, setFieldError] = useState<{
    readonly field: 'password' | 'confirmation';
    readonly message: string;
  } | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const [expired, setExpired] = useState(token === null);
  const title = done ? 'Your password changed' : 'Choose a new password';
  useDocumentTitle(title);

  const submit = async (form: HTMLFormElement): Promise<void> => {
    if (token === null) return;
    setFieldError(null);
    setError('');
    const problem = passwordProblem(password);
    if (problem !== null) {
      setFieldError({ field: 'password', message: problem });
      focusInvalid(form);
      return;
    }
    if (confirmation !== password) {
      setFieldError({
        field: 'confirmation',
        message: differentPasswords,
      });
      focusInvalid(form);
      return;
    }
    setBusy(true);
    setError('');
    const result = await resetPassword({
      body: { token, newPassword: password },
    });
    setBusy(false);
    if (result.data !== undefined) {
      setDone(true);
      return;
    }
    // A leaked password is a refusal that the person can act on here. Any
    // other refusal of the request means that the link does not work.
    const code = problemCode(result.error);
    if (code === 'password_breached') {
      setFieldError({
        field: 'password',
        message: problemMessage(result.error),
      });
      focusInvalid(form);
      return;
    }
    if ((result.response?.status ?? 0) === 400) {
      setExpired(true);
      return;
    }
    setError(problemMessage(result.error));
  };

  if (done)
    return (
      <AuthFrame followsForm title={title} description={afterReset}>
        <Link
          className={buttonClassName({ variant: 'primary' })}
          to="/login"
          onClick={() => {
            // The server ended every session of the account, and this browser
            // can hold one of them. The session is read again on the way out,
            // so sign in shows its form and does not send the person to the
            // notes of a session that ended. A read here, before the person
            // leaves, would remount this page and lose its answer, because a
            // change of account rebuilds the whole tree.
            session.refresh();
          }}
        >
          Go to sign in
        </Link>
      </AuthFrame>
    );

  if (expired) return <ExpiredLink title={title} />;

  return (
    <AuthFrame title={title} description={beforeReset}>
      <Form
        gap={{ fine: 6, coarse: 4 }}
        onSubmit={(event): void => {
          event.preventDefault();
          void submit(event.currentTarget);
        }}
      >
        <Stack gap={3}>
          <TextField
            id="reset-password"
            label="New password"
            value={password}
            inputType={reveal ? 'text' : 'password'}
            autoComplete="new-password"
            hint={passwordRule}
            required
            autoFocus
            error={
              fieldError?.field === 'password' ? fieldError.message : undefined
            }
            onChange={clearingError(setPassword, () => setFieldError(null))}
          />
          <TextField
            id="reset-password-again"
            label="New password again"
            value={confirmation}
            inputType={reveal ? 'text' : 'password'}
            autoComplete="new-password"
            required
            error={
              fieldError?.field === 'confirmation'
                ? fieldError.message
                : undefined
            }
            onChange={clearingError(setConfirmation, () =>
              setFieldError((current) =>
                current?.field === 'confirmation' ? null : current,
              ),
            )}
          />
          <Inset as="div">
            <Checkbox
              id="reset-reveal"
              label="Show the password"
              checked={reveal}
              onChange={setReveal}
            />
          </Inset>
        </Stack>
        <ActionGroup>
          <Button
            type="submit"
            className="w-full"
            busyText={busy && 'Saving your password'}
          >
            Save password
          </Button>
        </ActionGroup>
        <FormProblem message={error} />
      </Form>
    </AuthFrame>
  );
}
