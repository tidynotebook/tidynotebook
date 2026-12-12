import { hasEmailProblem } from '../../lib/email-problem.ts';
import { useAuthValidationFocus } from './auth-validation-focus.ts';
import { normalizeEmail } from '@tidynotebook/core';
import {
  ActionGroup,
  CheckboxStack,
  Form,
  Inset,
  Stack,
  Button,
  buttonClassName,
  Checkbox,
  LoadingState,
  Notice,
  TextField,
} from '@tidynotebook/ui';

/**
 * The pages of open registration (record 0114).
 *
 * The sign-up page asks for an address and a password, and then says to
 * open the link in the message. It says the same for every address, because
 * the server answers the same, so the page never tells a stranger whether an
 * address has an account. The verification page opens the link: it makes the
 * account. A matching browser proof continues once. In another browser the
 * person sets the password of the account at the link. The token travels in
 * the fragment, so no server log holds it.
 */
import { useEffect, useState, type ReactNode } from 'react';
import { Link, useLocation, useNavigate } from 'react-router';
import {
  getSignUpChallenge,
  signUpAccount,
  verifyAddress,
  type GetSetupStatusResponse,
} from '@tidynotebook/api-client';

import { problemMessage, useSession } from '../../app.tsx';
import {
  verificationTokenOf,
  verificationRecoveryOf,
  verificationTitleOf,
} from '../../lib/accounts.ts';
import { problemCode, problemSentence } from '../../lib/problem-text.ts';
import { passwordProblem, passwordRule } from '../../lib/password-policy.ts';
import { solveChallenge } from '../../lib/proof-of-work.ts';
import { consentTo } from '../../lib/legal.ts';
import { useDocumentTitle } from '../../shell/document-title.ts';
import { trialOffer } from '../../lib/trial.ts';
import { AuthFrame } from './accounts.tsx';
import { signUpProblemSentence } from './sign-up-problem.ts';
import { ConsentLabel } from './legal-links.tsx';
import { AccountFeature } from './account-feature.tsx';
import { TurnstileWidget } from './turnstile-widget.tsx';

/** The one sentence of a verification link that opens nothing. */
const invalidLink = 'This link no longer works.';

/** The page that asks for an account. */
export function SignUpPage(): ReactNode {
  return (
    <AccountFeature feature="openRegistration">
      {(status) => <SignUpForm status={status} />}
    </AccountFeature>
  );
}

function SignUpForm({
  status,
}: {
  readonly status: GetSetupStatusResponse;
}): ReactNode {
  const focusInvalid = useAuthValidationFocus();
  const [consentError, setConsentError] = useState('');
  const [emailError, setEmailError] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [reveal, setReveal] = useState(false);
  const [fieldError, setFieldError] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState<'checking' | 'sending' | null>(null);
  const [sentTo, setSentTo] = useState<string | null>(null);
  // The terms and the privacy notice, when the installation names them
  // (record 0120). The form links both and asks for consent.
  const {
    legalDocuments: documents,
    newAccountTrialSeconds: trialSeconds,
    turnstileSiteKey,
  } = status;
  const [accepted, setAccepted] = useState(false);
  // The token of the Turnstile widget works once (record 0261), so each
  // sign-up that the form sends asks the widget for a new one.
  const [turnstileToken, setTurnstileToken] = useState<string | null>(null);
  const [turnstileRound, setTurnstileRound] = useState(0);

  const submit = async (): Promise<void> => {
    if (turnstileSiteKey !== null && turnstileToken === null) {
      setError(problemSentence('human_check_failed', null, null));
      return;
    }
    setBusy('checking');
    setError('');
    // The browser pays a short proof of work that this server issued, so a
    // script cannot make accounts for free (record 0115).
    const challenge = await getSignUpChallenge();
    if (challenge.data === undefined) {
      setBusy(null);
      setError(problemMessage(challenge.error));
      return;
    }
    const solution = await solveChallenge(
      challenge.data.value,
      challenge.data.difficulty,
    );
    setBusy('sending');
    const result = await signUpAccount({
      body: {
        email: email.trim(),
        password,
        proof: { challenge: challenge.data.challenge, solution },
        ...(turnstileToken === null ? {} : { turnstileToken }),
        ...(documents === null ? {} : { consent: consentTo(documents) }),
      },
    });
    setBusy(null);
    if (turnstileSiteKey !== null) setTurnstileRound((round) => round + 1);
    if (result.data === undefined) {
      if (hasEmailProblem(result.error)) {
        setEmailError('Enter an email address.');
        return;
      }
      setError(
        signUpProblemSentence(result.error) ?? problemMessage(result.error),
      );
      return;
    }
    setSentTo(email.trim());
  };

  if (sentTo !== null)
    return (
      <AuthFrame
        documents={documents}
        title="Open the link in your mail"
        description={
          <>
            {' '}
            A message goes to {sentTo}. Open the link in it to finish your
            account. This browser can sign you in after verification. On another
            device, the link asks you to set your password again.{' '}
          </>
        }
      >
        <Inset as="p" className="text-secondary text-muted">
          Check your spam folder if the message does not arrive. To send another
          link or use a different address, return to the form. Email limits can
          delay another message.
        </Inset>
        <ActionGroup>
          <Button
            variant="secondary"
            onClick={() => {
              setSentTo(null);
            }}
          >
            Change address or send another link
          </Button>
          <Link
            className={buttonClassName({ variant: 'ghost' })}
            to="/login"
            state={{ email: sentTo }}
          >
            Go to sign in
          </Link>
        </ActionGroup>
      </AuthFrame>
    );

  return (
    <AuthFrame
      documents={documents}
      title="Create an account"
      description="Enter your address and choose a password. A link goes to the address to prove that it is yours."
    >
      {trialOffer(trialSeconds) === null ? null : (
        <Notice message={trialOffer(trialSeconds) ?? ''} />
      )}
      <Form
        noValidate
        gap={{ fine: 6, coarse: 4 }}
        onSubmit={(event): void => {
          event.preventDefault();
          const form = event.currentTarget;
          const nativeValid = form.checkValidity();
          const emailValid = normalizeEmail(email) !== null;
          const emailProblem =
            email.trim() !== '' &&
            (!emailValid ||
              form.querySelector<HTMLInputElement>('input[type=email]')
                ?.validity.valid === false)
              ? 'Enter an email address.'
              : '';
          const passwordError =
            password === '' ? '' : (passwordProblem(password) ?? '');
          const consentProblem =
            documents !== null && !accepted
              ? 'Accept the terms and the privacy notice to make an account.'
              : '';
          setEmailError(emailProblem);
          setFieldError(passwordError);
          setConsentError(consentProblem);
          if (
            nativeValid &&
            emailValid &&
            passwordError === '' &&
            consentProblem === ''
          )
            void submit();
          else focusInvalid(form);
        }}
      >
        <Stack gap={3}>
          <TextField
            id="signup-email"
            error={emailError}
            label="Email address"
            value={email}
            inputType="email"
            autoComplete="email"
            required
            autoFocus
            onChange={setEmail}
          />
          <TextField
            id="signup-password"
            label="Password"
            value={password}
            inputType={reveal ? 'text' : 'password'}
            autoComplete="new-password"
            hint={passwordRule}
            required
            error={fieldError}
            onChange={setPassword}
          />
          <CheckboxStack>
            <Inset as="div">
              <Checkbox
                id="signup-reveal"
                label="Show the password"
                checked={reveal}
                onChange={setReveal}
              />
            </Inset>
            {documents === null ? null : (
              <Inset as="div">
                <Stack gap={2}>
                  <Checkbox
                    id="signup-consent"
                    label={<ConsentLabel documents={documents} />}
                    checked={accepted}
                    onChange={setAccepted}
                    invalid={consentError !== ''}
                    describedBy={
                      consentError === '' ? undefined : 'signup-consent-error'
                    }
                  />
                  {consentError === '' ? null : (
                    <p
                      id="signup-consent-error"
                      className="m-0 text-secondary text-danger"
                      role="alert"
                    >
                      {consentError}
                    </p>
                  )}
                </Stack>
              </Inset>
            )}
          </CheckboxStack>
          {turnstileSiteKey === null ? null : (
            <TurnstileWidget
              siteKey={turnstileSiteKey}
              round={turnstileRound}
              onToken={setTurnstileToken}
            />
          )}
          {error === '' ? null : <Notice tone="problem" message={error} />}
        </Stack>
        <ActionGroup>
          <Button type="submit" disabled={busy !== null} className="w-full">
            {busy === 'checking'
              ? 'Checking this browser'
              : busy === 'sending'
                ? 'Sending the link'
                : 'Create account'}
          </Button>
          <Link className={buttonClassName({ variant: 'ghost' })} to="/login">
            I have an account
          </Link>
        </ActionGroup>
      </Form>
    </AuthFrame>
  );
}

/** How far the verification got. */
type VerifyState =
  | { readonly kind: 'loading' }
  | {
      readonly kind: 'invalid';
      readonly message: string;
      readonly reason: 'registration_closed' | 'verification_invalid';
    }
  | { readonly kind: 'unreachable'; readonly message: string }
  | { readonly kind: 'password'; readonly token: string }
  | { readonly kind: 'verified'; readonly email: string };

/** The page that a verification link opens. */
export function VerifyPage(): ReactNode {
  const location = useLocation();
  const navigate = useNavigate();
  const { refresh } = useSession();
  const [state, setState] = useState<VerifyState>({ kind: 'loading' });
  const [attempt, setAttempt] = useState(0);
  const title = verificationTitleOf(
    state.kind,
    state.kind === 'invalid' ? state.reason : undefined,
  );
  useDocumentTitle(title);

  useEffect(() => {
    const token = verificationTokenOf(location.hash);
    if (token === null) {
      setState({
        kind: 'invalid',
        message: invalidLink,
        reason: 'verification_invalid',
      });
      return;
    }
    let cancelled = false;
    setState({ kind: 'loading' });
    void verifyAddress({ body: { token } }).then((result) => {
      if (cancelled) return;
      if (result.data !== undefined) {
        if (result.data.signedIn === true) {
          refresh();
          void navigate('/', { replace: true });
          return;
        }
        setState({ kind: 'verified', email: result.data.email });
        return;
      }
      const status = result.response?.status ?? 0;
      if (problemCode(result.error) === 'verification_password_required') {
        setState({ kind: 'password', token });
        return;
      }
      const closed = problemCode(result.error) === 'registration_closed';
      setState(
        status === 403
          ? {
              kind: 'invalid',
              reason: closed ? 'registration_closed' : 'verification_invalid',
              message: closed ? problemMessage(result.error) : invalidLink,
            }
          : { kind: 'unreachable', message: problemMessage(result.error) },
      );
    });
    return () => {
      cancelled = true;
    };
  }, [location.hash, attempt, navigate, refresh]);

  const recovery =
    state.kind === 'invalid'
      ? verificationRecoveryOf(state.reason)
      : { path: '/login', label: 'Continue to sign in' };

  return (
    <AuthFrame
      title={title}
      description={
        state.kind === 'invalid'
          ? state.reason === 'registration_closed'
            ? 'Ask the owner of this server for an invitation.'
            : 'Links work once and for a short time.'
          : state.kind === 'verified'
            ? state.email
            : state.kind === 'password'
              ? 'You opened the link in another browser than the one you signed up in. Choose a password to finish your account. It replaces the password of the sign-up.'
              : undefined
      }
    >
      {state.kind === 'loading' ? (
        <LoadingState label="Loading link" />
      ) : state.kind === 'password' ? (
        <NewPasswordForm
          token={state.token}
          onDone={(next) => {
            setState(next);
          }}
        />
      ) : state.kind === 'unreachable' ? (
        <Stack gap={3} as="div">
          <Notice tone="problem" message={state.message} />
          <Button
            onClick={() => {
              setAttempt((value) => value + 1);
            }}
          >
            Try again
          </Button>
        </Stack>
      ) : (
        <Stack gap={3} as="div">
          <Link
            className={buttonClassName({
              variant: 'primary',
            })}
            to={recovery.path}
            state={
              state.kind === 'verified' ? { email: state.email } : undefined
            }
          >
            {state.kind === 'verified' ? 'Continue' : recovery.label}
          </Link>
        </Stack>
      )}
    </AuthFrame>
  );
}

/** The form that sets a new password when the link opens in another browser. */
function NewPasswordForm({
  token,
  onDone,
}: {
  readonly token: string;
  readonly onDone: (state: VerifyState) => void;
}): ReactNode {
  const focusInvalid = useAuthValidationFocus();
  const [password, setPassword] = useState('');
  const [reveal, setReveal] = useState(false);
  const [fieldError, setFieldError] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const submit = async (): Promise<void> => {
    setBusy(true);
    setError('');
    const result = await verifyAddress({ body: { token, password } });
    setBusy(false);
    if (result.data !== undefined) {
      onDone({ kind: 'verified', email: result.data.email });
      return;
    }
    const code = problemCode(result.error);
    if (code === 'password_breached') {
      setFieldError(problemMessage(result.error));
      return;
    }
    if ((result.response?.status ?? 0) === 403) {
      const closed = code === 'registration_closed';
      onDone({
        kind: 'invalid',
        reason: closed ? 'registration_closed' : 'verification_invalid',
        message: closed ? problemMessage(result.error) : invalidLink,
      });
      return;
    }
    setError(problemMessage(result.error));
  };

  return (
    <Form
      gap={{ fine: 6, coarse: 4 }}
      noValidate
      onSubmit={(event): void => {
        event.preventDefault();
        const form = event.currentTarget;
        const passwordError =
          password === '' ? '' : (passwordProblem(password) ?? '');
        setFieldError(passwordError);
        if (form.checkValidity() && passwordError === '') void submit();
        else focusInvalid(form);
      }}
    >
      <Stack gap={3}>
        <TextField
          id="verify-password"
          label="New password"
          value={password}
          inputType={reveal ? 'text' : 'password'}
          autoComplete="new-password"
          hint={passwordRule}
          required
          autoFocus
          error={fieldError}
          onChange={setPassword}
        />
        <Inset as="div">
          <Checkbox
            id="verify-reveal"
            label="Show the password"
            checked={reveal}
            onChange={setReveal}
          />
        </Inset>
        {error === '' ? null : <Notice tone="problem" message={error} />}
      </Stack>
      <ActionGroup>
        <Button type="submit" disabled={busy} className="w-full">
          {busy ? 'Finishing your account' : 'Finish account'}
        </Button>
      </ActionGroup>
    </Form>
  );
}
