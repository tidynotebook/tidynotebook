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
  Notice,
  ReadOnlyField,
  TextField,
} from '@tidynotebook/ui';

/**
 * The pages of open registration.
 *
 * The sign-up page asks for an address only, and then says to open the link
 * in the message. It says the same for every address, because the server
 * answers the same, so the page never tells a stranger whether an address has
 * an account. The verification page opens the link: it shows the address,
 * and the person chooses the password and accepts the legal documents there.
 * That makes the account and signs the person in, in any browser. The token
 * travels in the fragment, so no server log holds it.
 */
import { useEffect, useState, type ReactNode } from 'react';
import { Link, useLocation, useNavigate } from 'react-router';
import {
  getSetupStatus,
  getSignUpChallenge,
  readVerification,
  signUpAccount,
  verifyAddress,
  type GetSetupStatusResponse,
  type LegalDocuments,
} from '@tidynotebook/api-client';

import { problemMessage } from '../../app/problem-message.ts';
import { useSession } from '../../app/session.ts';
import {
  verificationTokenOf,
  verificationRecoveryOf,
  verificationTitleOf,
} from '../../lib/accounts.ts';
import { problemCode, problemSentence } from '../../lib/problem-text.ts';
import { passwordProblem, passwordRule } from '../../lib/password-policy.ts';
import { solveChallenge } from '../../lib/proof-of-work.ts';
import {
  oauthSignInAddress,
  oauthSignUpSentence,
} from '../../lib/oauth-entry.ts';
import { oauthRequest } from '../../lib/oauth-consent.ts';
import { signInRoute } from '../../lib/sign-in-return.ts';
import { signUpRefOf, withSignUpRef } from '../../lib/sign-up-ref.ts';
import { consentTo } from '../../lib/legal.ts';
import { NoAnswer } from './no-answer.tsx';
import { useDocumentTitle } from '../../shell/document-title.ts';
import { StartupScreen } from '../../shell/startup-screen.ts';
import { trialOffer } from '../../lib/trial.ts';
import { AuthFrame } from './accounts.tsx';
import {
  signUpMailPaused,
  signUpMailPausedSentence,
} from './sign-up-problem.ts';
import { ConsentLabel } from './legal-links.tsx';
import { useRegistrationConsent } from './use-legal-documents.ts';
import { AccountFeature } from './account-feature.tsx';
import { TurnstileWidget } from './turnstile-widget.tsx';
import { GoogleAccountSignIn } from './google-account-sign-in.tsx';

/** The one sentence of a verification link that opens nothing. */
const invalidLink = 'This link no longer works.';

/**
 * What the address of the sign-up page carries: the signed request of a
 * connected app, or the channel tag of a link, and the way to sign-in with it.
 */
function useSignUpEntry(): {
  readonly oauthQuery: string | undefined;
  readonly signUpRef: string | null;
  readonly signIn: string;
} {
  const { search } = useLocation();
  const oauthQuery = oauthRequest(search)?.query;
  if (oauthQuery !== undefined)
    return {
      oauthQuery,
      signUpRef: null,
      signIn: oauthSignInAddress(oauthQuery),
    };
  const signUpRef = signUpRefOf(search);
  return {
    oauthQuery,
    signUpRef,
    signIn: withSignUpRef(signInRoute, signUpRef),
  };
}

/** The page that asks for an account. */
export function SignUpPage(): ReactNode {
  return (
    <AccountFeature feature="openRegistration">
      {(status, readAgain) => (
        <SignUpForm status={status} readStatusAgain={readAgain} />
      )}
    </AccountFeature>
  );
}

const sentTitle = 'Open the link in your email';

/** The answer to every sign-up, which is the same for every address. */
function SignUpSent({
  documents,
  sentTo,
  onBack,
}: {
  readonly documents: LegalDocuments | null;
  readonly sentTo: string;
  readonly onBack: () => void;
}): ReactNode {
  const { oauthQuery, signIn } = useSignUpEntry();
  return (
    <AuthFrame
      documents={documents}
      followsForm
      title={sentTitle}
      description={
        <>
          {' '}
          A message goes to {sentTo}. Open the link in it to choose your
          password and finish your account. The link works on any device.{' '}
        </>
      }
    >
      <Inset as="p" className="text-secondary text-muted">
        Check your spam folder if the message does not arrive. To send another
        link or use a different address, return to the form. Email limits can
        delay another message.
      </Inset>
      {oauthQuery === undefined ? null : (
        <Inset as="p" className="text-secondary text-muted">
          {oauthSignUpSentence}
        </Inset>
      )}
      <ActionGroup>
        <Button variant="secondary" onClick={onBack}>
          Change address or send another link
        </Button>
        <Link
          className={buttonClassName({ variant: 'ghost' })}
          to={signIn}
          state={{ email: sentTo }}
        >
          Go to sign in
        </Link>
      </ActionGroup>
    </AuthFrame>
  );
}

function SignUpForm({
  status,
  readStatusAgain,
}: {
  readonly status: GetSetupStatusResponse;
  readonly readStatusAgain: () => void;
}): ReactNode {
  const focusInvalid = useAuthValidationFocus();
  const { signUpRef } = useSignUpEntry();
  const [emailError, setEmailError] = useState('');
  const [email, setEmail] = useState('');
  const [error, setError] = useState('');
  const [mailPaused, setMailPaused] = useState(false);
  const [busy, setBusy] = useState<'checking' | 'sending' | null>(null);
  const [sentTo, setSentTo] = useState<string | null>(null);
  useDocumentTitle(sentTo === null ? 'Create an account' : sentTitle);
  // The terms and the privacy notice, when the installation names them. The
  // frame links both. The person accepts them at the link, where the account is
  // made.
  const {
    legalDocuments: documents,
    newAccountTrialSeconds: trialSeconds,
    turnstileSiteKey,
  } = status;
  // The token of the Turnstile widget works once, so each sign-up that the form
  // sends asks the widget for a new one.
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
    // script cannot make accounts for free.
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
        proof: { challenge: challenge.data.challenge, solution },
        ...(turnstileToken === null ? {} : { turnstileToken }),
        ...(signUpRef === null ? {} : { ref: signUpRef }),
      },
    });
    setBusy(null);
    if (turnstileSiteKey !== null) setTurnstileRound((round) => round + 1);
    if (result.data === undefined) {
      if (hasEmailProblem(result.error)) {
        setEmailError('Enter an email address.');
        return;
      }
      // The installation can have the check since the page got its status.
      if (problemCode(result.error) === 'human_check_failed') readStatusAgain();
      const paused = signUpMailPaused(result.error);
      setMailPaused(paused);
      setError(
        paused
          ? signUpMailPausedSentence(status.googleSignIn)
          : problemMessage(result.error),
      );
      return;
    }
    setMailPaused(false);
    setSentTo(email.trim());
  };

  if (sentTo !== null)
    return (
      <SignUpSent
        documents={documents}
        sentTo={sentTo}
        onBack={() => {
          setSentTo(null);
        }}
      />
    );

  return (
    <AuthFrame
      documents={documents}
      title="Create an account"
      description="Enter your email address. A link goes to it. Open the link to choose your password."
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
          setEmailError(emailProblem);
          if (nativeValid && emailValid) void submit();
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
          {turnstileSiteKey === null ? null : (
            <TurnstileWidget
              siteKey={turnstileSiteKey}
              round={turnstileRound}
              onToken={setTurnstileToken}
            />
          )}
          {error === '' ? null : <Notice tone="problem" message={error} />}
        </Stack>
        <SignUpActions status={status} busy={busy} mailPaused={mailPaused} />
      </Form>
    </AuthFrame>
  );
}

/** The ways to go on. Google comes first while the server cannot send email. */
function SignUpActions({
  status,
  busy,
  mailPaused,
}: {
  readonly status: GetSetupStatusResponse;
  readonly busy: 'checking' | 'sending' | null;
  readonly mailPaused: boolean;
}): ReactNode {
  const { oauthQuery, signUpRef, signIn } = useSignUpEntry();
  const googleFirst = mailPaused && status.googleSignIn;
  const email = (
    <Button
      key="email"
      type="submit"
      variant={googleFirst ? 'secondary' : 'primary'}
      disabled={busy !== null}
      className="w-full"
      busyText={
        busy === null
          ? undefined
          : busy === 'checking'
            ? 'Checking this browser'
            : 'Sending the link'
      }
    >
      {googleFirst ? 'Try email again' : 'Continue'}
    </Button>
  );
  const google = status.googleSignIn ? (
    <GoogleAccountSignIn
      key="google"
      clientId={status.googleAccountButton}
      callbackURL="/"
      signUpRef={signUpRef}
      oauthQuery={oauthQuery}
    />
  ) : null;
  return (
    <ActionGroup>
      {googleFirst ? [google, email] : [email, google]}
      <Link className={buttonClassName({ variant: 'ghost' })} to={signIn}>
        I have an account
      </Link>
    </ActionGroup>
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
  | {
      readonly kind: 'unreachable';
      readonly message: string;
      /** Whether the page asks again now. */
      readonly reading?: boolean;
    }
  | {
      readonly kind: 'password';
      readonly token: string;
      readonly email: string;
      /** The terms and the privacy notice, or `null`. */
      readonly documents: LegalDocuments | null;
    }
  | { readonly kind: 'verified'; readonly email: string };

/** The state of a link that the server refused with a 403. */
function refusedLink(error: unknown): VerifyState {
  const closed = problemCode(error) === 'registration_closed';
  return {
    kind: 'invalid',
    reason: closed ? 'registration_closed' : 'verification_invalid',
    message: closed ? problemMessage(error) : invalidLink,
  };
}

/** The page that a verification link opens. */
export function VerifyPage(): ReactNode {
  const location = useLocation();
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
    setState((shown) =>
      shown.kind === 'unreachable'
        ? { ...shown, reading: true }
        : { kind: 'loading' },
    );
    // The terms and the privacy notice come with the setup status, so the
    // form links both and asks for consent when the installation names them.
    void Promise.all([
      readVerification({ body: { token } }),
      getSetupStatus(),
    ]).then(([result, setup]) => {
      if (cancelled) return;
      if (result.data !== undefined) {
        if (result.data.verified) {
          setState({ kind: 'verified', email: result.data.email });
          return;
        }
        setState(
          setup.data === undefined
            ? { kind: 'unreachable', message: problemMessage(setup.error) }
            : {
                kind: 'password',
                token,
                email: result.data.email,
                documents: setup.data.legalDocuments,
              },
        );
        return;
      }
      setState(
        (result.response?.status ?? 0) === 403
          ? refusedLink(result.error)
          : { kind: 'unreachable', message: problemMessage(result.error) },
      );
    });
    return () => {
      cancelled = true;
    };
  }, [location.hash, attempt]);

  if (state.kind === 'loading') return <StartupScreen />;
  const recovery =
    state.kind === 'invalid'
      ? verificationRecoveryOf(state.reason)
      : { path: '/login', label: 'Continue to sign in' };

  return (
    <AuthFrame
      title={title}
      {...(state.kind === 'password' ? { documents: state.documents } : {})}
      description={
        state.kind === 'invalid'
          ? state.reason === 'registration_closed'
            ? 'Ask the owner of this server for an invitation.'
            : 'This link is too old or was used already. Get a new link.'
          : state.kind === 'verified'
            ? state.email
            : state.kind === 'password'
              ? 'Your email address is confirmed. Choose a password to finish your account.'
              : undefined
      }
    >
      {state.kind === 'password' ? (
        <PasswordForm
          token={state.token}
          email={state.email}
          documents={state.documents}
          onDone={(next) => {
            setState(next);
          }}
        />
      ) : state.kind === 'unreachable' ? (
        <NoAnswer
          failure={state}
          onTryAgain={() => {
            setAttempt((value) => value + 1);
          }}
        />
      ) : (
        <Stack gap={3} as="div">
          <Link
            className={buttonClassName({
              variant: 'primary',
            })}
            to={withSignUpRef(recovery.path, signUpRefOf(location.search))}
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

/**
 * The form that chooses the password of the new account at its link. It
 * makes the account and starts its session.
 */
function PasswordForm({
  token,
  email,
  documents: shown,
  onDone,
}: {
  readonly token: string;
  readonly email: string;
  readonly documents: LegalDocuments | null;
  readonly onDone: (state: VerifyState) => void;
}): ReactNode {
  const navigate = useNavigate();
  const { refresh } = useSession();
  const focusInvalid = useAuthValidationFocus();
  const [password, setPassword] = useState('');
  const [reveal, setReveal] = useState(false);
  const { documents, accepted, setAccepted, renew } =
    useRegistrationConsent(shown);
  const [fieldError, setFieldError] = useState('');
  const [consentError, setConsentError] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const submit = async (): Promise<void> => {
    setBusy(true);
    setError('');
    const result = await verifyAddress({
      body: {
        token,
        password,
        ...(documents === null ? {} : { consent: consentTo(documents) }),
      },
    });
    await renew(result.error);
    setBusy(false);
    if (result.data !== undefined) {
      if (result.data.signedIn === true) {
        refresh();
        void navigate('/', { replace: true });
        return;
      }
      onDone({ kind: 'verified', email: result.data.email });
      return;
    }
    const code = problemCode(result.error);
    if (code === 'password_breached') {
      setFieldError(problemMessage(result.error));
      return;
    }
    if ((result.response?.status ?? 0) === 403) {
      onDone(refusedLink(result.error));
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
        const consentProblem =
          documents !== null && !accepted
            ? 'Accept the terms and the privacy notice to make an account.'
            : '';
        setFieldError(passwordError);
        setConsentError(consentProblem);
        if (
          form.checkValidity() &&
          passwordError === '' &&
          consentProblem === ''
        )
          void submit();
        else focusInvalid(form);
      }}
    >
      <Stack gap={3}>
        <ReadOnlyField
          id="verify-address"
          label="Email address"
          value={email}
          autoComplete="username"
          plain
        />
        <TextField
          id="verify-password"
          label="Password"
          value={password}
          inputType={reveal ? 'text' : 'password'}
          autoComplete="new-password"
          hint={passwordRule}
          required
          autoFocus
          error={fieldError}
          onChange={setPassword}
        />
        <CheckboxStack>
          <Inset as="div">
            <Checkbox
              id="verify-reveal"
              label="Show the password"
              checked={reveal}
              onChange={setReveal}
            />
          </Inset>
          {documents === null ? null : (
            <Inset as="div">
              <Stack gap={2}>
                <Checkbox
                  id="verify-consent"
                  label={<ConsentLabel documents={documents} />}
                  checked={accepted}
                  onChange={setAccepted}
                  invalid={consentError !== ''}
                  describedBy={
                    consentError === '' ? undefined : 'verify-consent-error'
                  }
                />
                {consentError === '' ? null : (
                  <p
                    id="verify-consent-error"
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
        {error === '' ? null : <Notice tone="problem" message={error} />}
      </Stack>
      <ActionGroup>
        <Button
          type="submit"
          disabled={busy}
          className="w-full"
          busyText={busy ? 'Making your account' : undefined}
        >
          Create account
        </Button>
      </ActionGroup>
    </Form>
  );
}
