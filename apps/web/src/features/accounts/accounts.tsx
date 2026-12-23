import { hasEmailProblem } from '../../lib/email-problem.ts';
import { AuthFrame } from './auth-frame.tsx';
import { useAuthValidationFocus } from './auth-validation-focus.ts';
import {
  Form,
  Inline,
  Inset,
  ActionGroup,
  Stack,
  Button,
  Checkbox,
  DownloadIcon,
  LoadingState,
  Notice,
  SignOutIcon,
  TextField,
  focusOutline,
} from '@tidynotebook/ui';

/**
 * Account screens: first-run setup, login, and settings.
 *
 * The sign in screen and the setup screen are the two screens that carry the
 * wordmark, which is a monochrome mark and the product name. Both are one
 * centred column on the chrome plane with one raised panel, so a first run
 * meets a neutral surface and the one filled control on it is the one action.
 *
 * Settings is the one place for the profile, the palette, the spell check,
 * offline availability, and sign-out. It is a page of the workspace frame, so the
 * breadcrumb and the sidebar are the way back, and the sections that act on one
 * workspace act on the workspace of the address. It reads as sections and not as
 * a stack of cards: each section states its name and its sentence in a column of
 * its own and holds its controls beside them, and a hairline separates one from
 * the next. Theme changes apply locally first and sync in the background through
 * the provider in `app.tsx`.
 */
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Link, Navigate, useLocation, useNavigate } from 'react-router';
import {
  acceptLegalDocuments,
  createOwner,
  type LegalDocuments,
  getSetupStatus,
  signInWithPassword,
} from '@tidynotebook/api-client';
import { RemoveOwnAccountDialog } from './remove-account-dialog.tsx';

import { actionIcon } from '../../shell/action-icons.tsx';
import { deleteGlyph } from '../../lib/delete-label.ts';
import { problemMessage } from '../../app/problem-message.ts';
import { useLocalStore } from '../../app/store.ts';
import { useSession } from '../../app/session.ts';
import { problemCode, problemStatus } from '../../lib/problem-text.ts';
import { forgotPasswordRoute, signUpRoute } from '../../lib/accounts.ts';
import { consentTo } from '../../lib/legal.ts';
import { lockedSentences, signedInSentence } from '../../lib/locked.ts';
import { portalHome } from '../../lib/portal.ts';
import { returnOf } from '../../lib/sign-in-return.ts';
import { signUpRefOf, withSignUpRef } from '../../lib/sign-up-ref.ts';
import { readSetupStatus } from '../../lib/sign-in-start.ts';
import { providerFailureOf } from '../../lib/provider-sign-in.ts';
import { GoogleAccountSignIn } from './google-account-sign-in.tsx';
import {
  oauthInvalidMessage,
  oauthResetSentence,
  oauthSignInDescription,
} from '../../lib/oauth-entry.ts';
import { useOpenPortal } from './open-portal.ts';
import { useNow } from '../../shell/now.ts';
import { LegalLinks } from './legal-links.tsx';

import { passwordProblem, passwordRule } from '../../lib/password-policy.ts';

import {
  downloadOwnedWorkspaces,
  transferFailureMessage,
} from '../export/export.ts';

import { useDocumentTitle } from '../../shell/document-title.ts';
import { normalizeEmail } from '@tidynotebook/core';

export { RequireSession } from './require-session.tsx';

/**
 * The account that is signed in, and Sign out, under the card of a screen
 * that keeps a person out of the notes.
 *
 * Sign out leaves the screen and changes nothing of the account, so it sits
 * outside the card with the other ways out, and the card keeps the choices
 * about the account. `signedInSentence` decides the words.
 */
function SignedInFooter({
  email,
  disabled,
  onSignOut,
}: {
  readonly email: string | null | undefined;
  readonly disabled: boolean;
  readonly onSignOut: () => void;
}): ReactNode {
  const sentence = signedInSentence(email);
  return (
    <Inline gap={2} align="center" justify="between" as="div">
      <p
        className="m-0 min-w-0 truncate text-secondary text-muted"
        data-tooltip={sentence}
      >
        {sentence}
      </p>
      <Button
        variant="secondary"
        size="compact"
        icon={<SignOutIcon />}
        disabled={disabled}
        onClick={onSignOut}
      >
        Sign out
      </Button>
    </Inline>
  );
}

/**
 * The one screen of a locked account.
 *
 * When the installation names an account portal, the one filled action opens
 * it, and the portal unlocks the account. The person can also export the
 * notes, delete the account, or sign out. The stream of the account says
 * when it changes, and the screen reads it again then and when the person
 * comes back to the tab, so an unlock opens the application with no reload.
 */
export function LockedPage(): ReactNode {
  const session = useSession();
  const store = useLocalStore();
  const now = useNow();
  const portal = useOpenPortal();
  const [working, setWorking] = useState(false);
  const [exportError, setExportError] = useState('');
  const [removing, setRemoving] = useState(false);
  const busy = working || portal.busy;
  // One message for one cause: each action clears the message of the other.
  const error = portal.error === '' ? exportError : portal.error;
  useDocumentTitle('Your account is locked');

  // The stream says when the account changes. A return to the tab reads it
  // again too, for a browser whose stream is closed, and a removed account
  // or an ended session goes to sign-in.
  const recheck = session.recheck;
  useEffect(() => {
    const check = (): void => {
      if (document.visibilityState === 'visible') recheck();
    };
    window.addEventListener('focus', check);
    document.addEventListener('visibilitychange', check);
    return () => {
      window.removeEventListener('focus', check);
      document.removeEventListener('visibilitychange', check);
    };
  }, [recheck]);

  const account = session.account;
  if (account === null) return <Navigate to="/login" replace />;

  const exportNotes = async (): Promise<void> => {
    setWorking(true);
    setExportError('');
    portal.reset();
    try {
      await downloadOwnedWorkspaces();
    } catch (failure: unknown) {
      setExportError(transferFailureMessage(failure));
    } finally {
      setWorking(false);
    }
  };

  return (
    <AuthFrame
      title="Your account is locked"
      footer={
        <SignedInFooter
          email={account.email}
          disabled={busy}
          onSignOut={session.signOut}
        />
      }
    >
      {lockedSentences(account, now).map((sentence) => (
        <Inset key={sentence} as="p" className="text-secondary text-muted">
          {sentence}
        </Inset>
      ))}
      {error === '' ? null : <Notice tone="problem" message={error} />}
      {account.accountPortal ? (
        <Button
          className="w-full"
          disabled={busy}
          onClick={() => {
            setExportError('');
            void portal.open(portalHome, true);
          }}
        >
          {account.controls.trialState === 'expired'
            ? 'Upgrade account'
            : 'Open billing'}
        </Button>
      ) : null}
      <Inset as="p" className="text-secondary text-muted">
        You can export your notes or delete your account.
      </Inset>
      <Inline gap={2} wrap as="div">
        <Button
          className="grow basis-0"
          variant="secondary"
          icon={<DownloadIcon />}
          disabled={busy}
          onClick={() => {
            void exportNotes();
          }}
        >
          Export notes
        </Button>
        <Button
          className="grow basis-0"
          variant="secondary"
          tone="danger"
          icon={actionIcon(deleteGlyph)}
          disabled={busy}
          onClick={() => {
            setRemoving(true);
          }}
        >
          Delete account
        </Button>
      </Inline>
      {removing ? (
        <RemoveOwnAccountDialog
          store={store.store}
          accountId={account.accountId}
          onClose={() => {
            setRemoving(false);
          }}
          onRemoved={() => {
            session.refresh();
          }}
        />
      ) : null}
    </AuthFrame>
  );
}

/** How far the read of the legal documents got. */
type DocumentsState =
  | { readonly kind: 'loading' }
  | { readonly kind: 'failed'; readonly message: string }
  | { readonly kind: 'ready'; readonly documents: LegalDocuments | null };

/**
 * The step that asks for consent again after the operator raised a version
 * of the terms or of the privacy notice.
 *
 * The one filled action accepts. A person who does not accept can export
 * their notes, delete their account, or sign out, and the application stays
 * closed until they accept.
 */
export function ConsentPage(): ReactNode {
  const session = useSession();
  const store = useLocalStore();
  const [state, setState] = useState<DocumentsState>({ kind: 'loading' });
  const [generation, setGeneration] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [removing, setRemoving] = useState(false);
  useDocumentTitle('Accept the terms');

  useEffect(() => {
    let cancelled = false;
    void getSetupStatus().then((result) => {
      if (cancelled) return;
      setState(
        result.data === undefined
          ? { kind: 'failed', message: problemMessage(result.error) }
          : { kind: 'ready', documents: result.data.legalDocuments },
      );
    });
    return () => {
      cancelled = true;
    };
  }, [generation]);

  const account = session.account;
  if (account === null) return <Navigate to="/login" replace />;
  const documents = state.kind === 'ready' ? state.documents : null;

  const accept = async (): Promise<void> => {
    if (documents === null) return;
    setBusy(true);
    setError('');
    const result = await acceptLegalDocuments({ body: consentTo(documents) });
    setBusy(false);
    if (result.error !== undefined) {
      setError(problemMessage(result.error));
      // A version that changed while the person read reads again.
      setGeneration((value) => value + 1);
      return;
    }
    // A full load of the session would drop the application that waits hidden.
    session.recheck();
  };

  const exportNotes = async (): Promise<void> => {
    setBusy(true);
    setError('');
    try {
      await downloadOwnedWorkspaces();
    } catch (failure: unknown) {
      setError(transferFailureMessage(failure));
    } finally {
      setBusy(false);
    }
  };

  return (
    <AuthFrame
      title="Accept the terms"
      footer={
        <SignedInFooter
          email={account.email}
          disabled={busy}
          onSignOut={session.signOut}
        />
      }
    >
      {state.kind === 'loading' ? (
        <LoadingState label="Loading terms" />
      ) : state.kind === 'failed' ? (
        <Stack gap={3} as="div">
          <Notice tone="problem" message={state.message} />
          <Button
            onClick={() => {
              setGeneration((value) => value + 1);
            }}
          >
            Try again
          </Button>
        </Stack>
      ) : (
        <>
          <Inset as="p" className="text-secondary text-muted">
            Read the terms and the privacy notice of this service, then accept
            them to open your notes. A new version asks you again.
          </Inset>
          {documents === null ? null : <LegalLinks documents={documents} />}
          {error === '' ? null : <Notice tone="problem" message={error} />}
          <Button
            className="w-full"
            disabled={busy || documents === null}
            onClick={() => {
              void accept();
            }}
          >
            {busy ? 'Saving your answer' : 'Accept and continue'}
          </Button>
          <Inset as="p" className="text-secondary text-muted">
            If you do not accept them, you can export your notes and delete your
            account.
          </Inset>
          <Inline gap={2} wrap as="div">
            <Button
              className="grow basis-0"
              variant="secondary"
              icon={<DownloadIcon />}
              disabled={busy}
              onClick={() => {
                void exportNotes();
              }}
            >
              Export notes
            </Button>
            <Button
              className="grow basis-0"
              variant="secondary"
              tone="danger"
              icon={actionIcon(deleteGlyph)}
              disabled={busy}
              onClick={() => {
                setRemoving(true);
              }}
            >
              Delete account
            </Button>
          </Inline>
        </>
      )}
      {removing ? (
        <RemoveOwnAccountDialog
          store={store.store}
          accountId={account.accountId}
          onClose={() => {
            setRemoving(false);
          }}
          onRemoved={() => {
            session.refresh();
          }}
        />
      ) : null}
    </AuthFrame>
  );
}

/** How far the setup status call got. */
type SetupStatus =
  | { readonly kind: 'loading' }
  | { readonly kind: 'unreachable'; readonly message: string }
  /** True when the owner account of this installation already exists. */
  | {
      readonly kind: 'ready';
      readonly initialized: boolean;
      /** Whether setup asks for the code from the log of the server. */
      readonly setupCodeRequired: boolean;
      /** Whether a person can ask for an account. */
      readonly openRegistration: boolean;
      /** Whether a person can reset a password by mail. */
      readonly passwordReset: boolean;
      /** The terms and the privacy notice, or `null`. */
      readonly legalDocuments: LegalDocuments | null;
      /** Whether the page offers **Continue with Google**. */
      readonly googleSignIn: boolean;
      /** The client ID of the Google account button, or `null`. */
      readonly googleAccountButton: string | null;
    };

/** Only the committed plain sign-in screen owns this title. */
function PlainLoginTitle({ screen }: { readonly screen: string }): ReactNode {
  useDocumentTitle(screen);
  return null;
}

/** The other ways in, under the card of the sign-in screen. */
function SignInFooter({
  passwordReset,
  openRegistration,
  oauth,
}: {
  readonly passwordReset: boolean;
  readonly openRegistration: boolean;
  /** Whether the screen signs in for a connected app. */
  readonly oauth: boolean;
}): ReactNode {
  const signUpRef = signUpRefOf(useLocation().search);
  const linkClass = `inline-flex items-center coarse:h-touch-target text-secondary text-accent underline ${focusOutline}`;
  return (
    <Inline gap={4} wrap justify="center">
      {passwordReset ? (
        <>
          <Link className={linkClass} to={forgotPasswordRoute}>
            Forgot password
          </Link>
          {oauth ? (
            <Inset as="p" className="text-secondary text-muted">
              {oauthResetSentence}
            </Inset>
          ) : null}
        </>
      ) : null}
      {openRegistration ? (
        <Link className={linkClass} to={withSignUpRef(signUpRoute, signUpRef)}>
          Create an account
        </Link>
      ) : null}
    </Inline>
  );
}

/**
 * First-run setup and email and password sign in.
 *
 * One screen serves both, and it says which one it is: setup states that it
 * creates the first account of the installation, its administrator, and asks
 * for the password twice, sign in asks for it once. The password rule is under the
 * field from the start, so nobody learns it from a refusal. A status call
 * that does not answer offers Retry instead of a dead submit button.
 */
export function LoginPage({
  oauthQuery,
}: { readonly oauthQuery?: string } = {}): ReactNode {
  const session = useSession();
  const focusInvalid = useAuthValidationFocus();
  const navigate = useNavigate();
  // Where sign-in goes back to: a path of this origin, or the root.
  const location = useLocation();
  const back = returnOf(location.search);
  const providerFailure = providerFailureOf(location.search);
  const signInState: unknown = location.state;
  const [email, setEmail] = useState(
    signInState !== null &&
      typeof signInState === 'object' &&
      'email' in signInState &&
      typeof signInState.email === 'string'
      ? signInState.email
      : '',
  );
  const [emailError, setEmailError] = useState('');
  const [password, setPassword] = useState('');
  const [confirmation, setConfirmation] = useState('');
  const [setupCode, setSetupCode] = useState('');
  const [reveal, setReveal] = useState(false);
  const [error, setError] = useState('');
  const [fieldError, setFieldError] = useState('');
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<SetupStatus>({ kind: 'loading' });
  const pending = useRef(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let cancelled = false;
    setStatus({ kind: 'loading' });
    void readSetupStatus().then((result) => {
      if (cancelled) return;
      if (result.error !== undefined || result.data === undefined) {
        setStatus({
          kind: 'unreachable',
          message: problemMessage(result.error),
        });
        return;
      }
      setStatus({
        kind: 'ready',
        initialized: result.data.initialized,
        setupCodeRequired: result.data.setupCodeRequired,
        openRegistration: result.data.openRegistration,
        passwordReset: result.data.passwordReset,
        legalDocuments: result.data.legalDocuments,
        googleSignIn: result.data.googleSignIn,
        googleAccountButton: result.data.googleAccountButton,
      });
    });
    return () => {
      cancelled = true;
    };
  }, [attempt]);

  const setup = status.kind === 'ready' && !status.initialized;
  const askSetupCode = setup && status.setupCodeRequired;

  async function submitPassword(form: HTMLFormElement): Promise<void> {
    if (pending.current) return;
    setFieldError('');
    const problem = setup ? passwordProblem(password) : null;
    if (problem !== null) {
      setFieldError(problem);
      focusInvalid(form);
      return;
    }
    if (setup && confirmation !== password) {
      setFieldError('The two passwords are not the same.');
      focusInvalid(form);
      return;
    }
    pending.current = true;
    setBusy(true);
    setError('');
    const result = await (
      setup
        ? createOwner({
            body: {
              email,
              password,
              ...(askSetupCode ? { setupCode: setupCode.trim() } : {}),
            },
          })
        : signInWithPassword({
            body: {
              email,
              password,
              ...(oauthQuery === undefined ? {} : { oauth_query: oauthQuery }),
            },
          })
    ).finally(() => {
      pending.current = false;
      setBusy(false);
    });
    if (result.error !== undefined || result.data === undefined) {
      if (hasEmailProblem(result.error)) {
        setEmailError('Enter an email address.');
        return;
      }
      const code = problemCode(result.error);
      const httpStatus = result.response?.status ?? problemStatus(result.error);
      if (code === 'oauth_request_invalid') {
        setError(problemMessage(result.error));
        return;
      }
      if (
        httpStatus === 400 ||
        httpStatus === 401 ||
        code === 'unauthenticated' ||
        code === 'invalid_request'
      ) {
        setError(
          setup
            ? 'The account could not be created. Check the address and the password.'
            : 'That address and password do not match an account.',
        );
        return;
      }
      setError(problemMessage(result.error));
      return;
    }
    if (oauthQuery !== undefined) {
      if (
        'redirect' in result.data &&
        result.data.redirect &&
        typeof result.data.url === 'string'
      )
        window.location.assign(result.data.url);
      else setError(oauthInvalidMessage);
      return;
    }
    session.refresh('user' in result.data ? result.data.user.id : undefined);
    void navigate(back);
  }

  if (session.status === 'signed-in' && oauthQuery === undefined)
    return <Navigate to={back} replace />;

  const title = setup ? 'Create your account' : 'Sign in';
  const documents = status.kind === 'ready' ? status.legalDocuments : null;
  return (
    <AuthFrame
      showSignInLink={false}
      title={title}
      documents={documents}
      description={
        status.kind !== 'ready'
          ? undefined
          : setup
            ? 'This installation has no account yet. What you enter here becomes the first account. It administers the installation and invites other people.'
            : oauthQuery === undefined
              ? 'Enter the address and the password of your account.'
              : oauthSignInDescription
      }
      footer={
        status.kind === 'ready' &&
        !setup &&
        (status.passwordReset || status.openRegistration) ? (
          <SignInFooter
            passwordReset={status.passwordReset}
            openRegistration={status.openRegistration}
            oauth={oauthQuery !== undefined}
          />
        ) : null
      }
    >
      {oauthQuery === undefined ? (
        <PlainLoginTitle
          screen={status.kind === 'loading' ? 'Loading sign-in screen' : title}
        />
      ) : null}
      {status.kind === 'loading' ? (
        <LoadingState label="Loading sign-in screen" />
      ) : status.kind === 'unreachable' ? (
        <Stack gap={3} as="div">
          <Notice tone="problem" message={status.message} />
          <Button
            onClick={() => {
              setAttempt((value) => value + 1);
            }}
          >
            Try again
          </Button>
        </Stack>
      ) : (
        <>
          {providerFailure === null ? null : (
            <Notice tone="problem" message={providerFailure} />
          )}
          <Form
            gap={{ fine: 6, coarse: 4 }}
            noValidate
            aria-label={title}
            aria-describedby={error === '' ? undefined : 'login-form-error'}
            onSubmit={(event): void => {
              event.preventDefault();
              if (pending.current) return;
              setEmailError(
                email.trim() !== '' &&
                  (normalizeEmail(email) === null ||
                    event.currentTarget.querySelector<HTMLInputElement>(
                      'input[type=email]',
                    )?.validity.valid === false)
                  ? 'Enter an email address.'
                  : '',
              );
              if (
                event.currentTarget.checkValidity() &&
                normalizeEmail(email) !== null
              )
                void submitPassword(event.currentTarget);
              else focusInvalid(event.currentTarget);
            }}
          >
            <Stack gap={3}>
              <TextField
                id="login-email"
                error={emailError}
                label="Email address"
                value={email}
                inputType="email"
                autoComplete={setup ? 'email' : 'username'}
                required
                autoFocus
                onChange={setEmail}
              />
              <TextField
                id="login-password"
                label="Password"
                value={password}
                inputType={reveal ? 'text' : 'password'}
                autoComplete={setup ? 'new-password' : 'current-password'}
                hint={setup ? passwordRule : undefined}
                required
                error={fieldError}
                onChange={setPassword}
              />
              {setup ? (
                <TextField
                  id="login-password-again"
                  label="Password again"
                  value={confirmation}
                  inputType={reveal ? 'text' : 'password'}
                  autoComplete="new-password"
                  required
                  onChange={setConfirmation}
                />
              ) : null}
              {askSetupCode ? (
                <TextField
                  id="login-setup-code"
                  label="Setup code"
                  value={setupCode}
                  autoComplete="off"
                  hint="Find it in the log of the server. It shows once at each start while no account exists."
                  required
                  onChange={setSetupCode}
                />
              ) : null}
              <Inset as="div">
                <Checkbox
                  id="login-reveal"
                  label="Show the password"
                  checked={reveal}
                  onChange={setReveal}
                />
              </Inset>
              {error === '' ? null : (
                <div id="login-form-error">
                  <Notice tone="problem" message={error} />
                </div>
              )}
            </Stack>
            <ActionGroup>
              <Button type="submit" aria-disabled={busy} className="w-full">
                {busy
                  ? setup
                    ? 'Creating your account'
                    : 'Signing in'
                  : setup
                    ? 'Create account'
                    : 'Sign in'}
              </Button>
            </ActionGroup>
          </Form>
          {!setup && status.googleSignIn && oauthQuery === undefined ? (
            <GoogleAccountSignIn
              clientId={status.googleAccountButton}
              callbackURL={back}
              signUpRef={signUpRefOf(location.search)}
            />
          ) : null}
        </>
      )}
    </AuthFrame>
  );
}

export { AuthFrame } from './auth-frame.tsx';
