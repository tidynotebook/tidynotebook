import { useAuthValidationFocus } from './auth-validation-focus.ts';
import { clearingDifference, clearingError } from './clearing-error.ts';
import { joinedWorkspaceState } from '../../shell/workspace-invites.ts';
import {
  Form,
  ActionGroup,
  Stack,
  Button,
  buttonClassName,
  FormProblem,
  Notice,
  ReadOnlyField,
  TextField,
} from '@tidynotebook/ui';

/**
 * The page that accepts an invitation.
 *
 * The link of an invitation opens this page with the token in the fragment,
 * so no server log holds it. The page reads the address that the invitation
 * binds, shows it, and asks for a name and a password. The person cannot
 * change the address. A revoked, expired or unknown invitation reads the same.
 * An invitation that made an account says so, because the person can lose the
 * answer of the registration. The page offers sign in in each case.
 *
 * The account starts its session when it exists, so the page opens the notes
 * of the new account at once.
 */
import { useEffect, useState, type ReactNode } from 'react';
import { Link, useLocation, useNavigate } from 'react-router';
import {
  getSetupStatus,
  readInvitation,
  registerAccount,
  type LegalDocuments,
  type ProblemDetails,
  type WorkspaceInviteRole,
} from '@tidynotebook/api-client';

import { problemMessage } from '../../app/problem-message.ts';
import { useSession } from '../../app/session.ts';
import { invitationTokenOf } from '../../lib/accounts.ts';
import { newPasswordError, passwordRule } from '../../lib/password-policy.ts';
import { NoAnswer } from './no-answer.tsx';
import { useDocumentTitle } from '../../shell/document-title.ts';
import { StartupScreen } from '../../shell/startup-screen.ts';
import { consentMissing, consentTo } from '../../lib/legal.ts';
import { problemCode } from '../../lib/problem-text.ts';
import { trialOffer } from '../../lib/trial.ts';
import { AuthFrame } from './auth-frame.tsx';
import { ConsentBox } from './legal-links.tsx';
import { useRegistrationConsent } from './use-legal-documents.ts';

/** The sentence of an invitation that opens nothing. */
function refusalMessage(error: unknown): string {
  return problemMessage(
    problemCode(error) === 'invitation_used'
      ? error
      : { code: 'invitation_invalid' },
  );
}

/** The sentence of a registration that made no account. */
function registrationMessage(error: ProblemDetails | undefined): string {
  if (error?.code === 'collaboration_off' || error?.code === 'member_limit')
    return error.title;
  return error?.status === 403 ? refusalMessage(error) : problemMessage(error);
}

/** How far the read of the invitation got. */
type InvitationState =
  | { readonly kind: 'loading' }
  | {
      readonly kind: 'invalid';
      readonly message: string;
      /** The address of the invitation, when the page read it before. */
      readonly email?: string;
    }
  | {
      readonly kind: 'unreachable';
      readonly message: string;
      /** Whether the page asks again now. */
      readonly reading?: boolean;
    }
  | {
      readonly kind: 'ready';
      readonly trialSeconds: number | null;
      readonly token: string;
      readonly email: string;
      /** The terms and the privacy notice, or `null`. */
      readonly documents: LegalDocuments | null;
    };

/** The page that an invitation link opens. */
export function InvitationPage(): ReactNode {
  const location = useLocation();
  const [state, setState] = useState<InvitationState>({ kind: 'loading' });
  const [attempt, setAttempt] = useState(0);
  useDocumentTitle('Accept the invitation');

  useEffect(() => {
    const token = invitationTokenOf(location.hash);
    if (token === null) {
      setState({ kind: 'invalid', message: refusalMessage(null) });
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
      readInvitation({ body: { invitation: token } }),
      getSetupStatus(),
    ]).then(([result, setup]) => {
      if (cancelled) return;
      if (result.data !== undefined && setup.data !== undefined) {
        setState({
          kind: 'ready',
          trialSeconds: setup.data.newAccountTrialSeconds,
          token,
          email: result.data.email,
          documents: setup.data.legalDocuments,
        });
        return;
      }
      if (result.data !== undefined) {
        setState({ kind: 'unreachable', message: problemMessage(setup.error) });
        return;
      }
      const status = result.response?.status ?? 0;
      setState(
        status === 403
          ? { kind: 'invalid', message: refusalMessage(result.error) }
          : { kind: 'unreachable', message: problemMessage(result.error) },
      );
    });
    return () => {
      cancelled = true;
    };
  }, [location.hash, attempt]);

  if (state.kind === 'loading') return <StartupScreen />;
  return (
    <AuthFrame
      title="Make your account"
      description={
        state.kind === 'ready'
          ? 'You have an invitation to this installation. Choose a password, and your account and its own notes are ready.'
          : undefined
      }
    >
      {state.kind === 'invalid' ? (
        <Stack gap={3} as="div">
          <Notice tone="problem" message={state.message} />
          <Link
            className={buttonClassName({ variant: 'primary' })}
            to="/login"
            state={
              state.email === undefined ? undefined : { email: state.email }
            }
          >
            Go to sign in
          </Link>
        </Stack>
      ) : state.kind === 'unreachable' ? (
        <NoAnswer
          failure={state}
          onTryAgain={() => {
            setAttempt((value) => value + 1);
          }}
        />
      ) : (
        <AcceptForm
          token={state.token}
          email={state.email}
          documents={state.documents}
          trialSeconds={state.trialSeconds}
          onUsed={(message) => {
            setState({ kind: 'invalid', message, email: state.email });
          }}
        />
      )}
    </AuthFrame>
  );
}

/** The workspace that the account joins, and the trial of a new account. */
function AcceptIntroduction({
  workspace,
  trialSeconds,
}: {
  readonly workspace: string | undefined;
  readonly trialSeconds: number | null;
}): ReactNode {
  const offer = trialOffer(trialSeconds);
  return (
    <>
      {workspace === undefined ? null : (
        <p className="text-secondary text-muted">
          {`Create an account to join ${workspace}.`}
        </p>
      )}
      {offer === null ? null : <Notice message={offer} />}
    </>
  );
}

/** The fields that make the account of one valid invitation. */
export function AcceptForm({
  token,
  email,
  documents: shown,
  trialSeconds,
  onUsed,
  workspace,
}: {
  readonly token: string;
  readonly email: string;
  readonly documents: LegalDocuments | null;
  readonly trialSeconds: number | null;
  /** The invitation made the account at an earlier try. */
  readonly onUsed?: (message: string) => void;
  readonly workspace?: {
    readonly id: string;
    readonly name: string;
    readonly role: WorkspaceInviteRole;
    readonly onAccepted: () => void;
  };
}): ReactNode {
  const session = useSession();
  const navigate = useNavigate();
  const focusInvalid = useAuthValidationFocus();
  const [name, setName] = useState('');
  const [password, setPassword] = useState('');
  const [confirmation, setConfirmation] = useState('');
  const [fieldError, setFieldError] = useState('');
  const [consentError, setConsentError] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const { documents, accepted, setAccepted, renew } =
    useRegistrationConsent(shown);

  const submit = async (form: HTMLFormElement): Promise<void> => {
    const passwordError = newPasswordError(password, confirmation);
    const missing = documents !== null && !accepted ? consentMissing : '';
    setError('');
    setFieldError(passwordError);
    setConsentError(missing);
    if (!form.checkValidity() || passwordError !== '' || missing !== '') {
      focusInvalid(form);
      return;
    }
    setBusy(true);
    const result = await registerAccount({
      body: {
        invitation: token,
        password,
        ...(name.trim() === '' ? {} : { name: name.trim() }),
        ...(documents === null ? {} : { consent: consentTo(documents) }),
      },
    });
    await renew(result.error);
    setBusy(false);
    if (result.data === undefined) {
      const message = registrationMessage(result.error);
      if (onUsed && problemCode(result.error) === 'invitation_used')
        onUsed(message);
      else setError(message);
      return;
    }
    session.refresh();
    workspace?.onAccepted();
    if (workspace === undefined) void navigate('/');
    else
      void navigate(`/w/${workspace.id}`, {
        state: joinedWorkspaceState({
          workspaceId: workspace.id,
          workspaceName: workspace.name,
          role: workspace.role,
        }),
      });
  };

  return (
    <>
      <AcceptIntroduction
        workspace={workspace?.name}
        trialSeconds={trialSeconds}
      />
      <Form
        gap={{ fine: 6, coarse: 4 }}
        noValidate
        onSubmit={(event): void => {
          event.preventDefault();
          void submit(event.currentTarget);
        }}
      >
        <Stack gap={3}>
          <ReadOnlyField
            id="invite-address"
            label="Email address"
            value={email}
            plain
          />
          <TextField
            id="invite-name"
            label="Your name"
            value={name}
            autoComplete="name"
            hint={
              workspace === undefined
                ? 'An administrator of this installation sees it. You can leave it empty.'
                : 'Members of this workspace can see it. You can leave it empty.'
            }
            autoFocus
            onChange={setName}
          />
          <TextField
            id="invite-password"
            label="Password"
            value={password}
            inputType="password"
            autoComplete="new-password"
            hint={passwordRule}
            required
            error={fieldError}
            onChange={clearingError(setPassword, () => setFieldError(''))}
          />
          <TextField
            id="invite-password-again"
            label="Password again"
            value={confirmation}
            inputType="password"
            autoComplete="new-password"
            required
            onChange={clearingDifference(setConfirmation, setFieldError)}
          />
          {documents === null ? null : (
            <ConsentBox
              id="invite-consent"
              documents={documents}
              checked={accepted}
              error={consentError}
              onChange={clearingError(setAccepted, () => setConsentError(''))}
            />
          )}
        </Stack>
        <ActionGroup>
          <Button
            type="submit"
            className="w-full"
            busyText={busy && 'Making your account'}
          >
            {workspace ? 'Create account and join' : 'Make account'}
          </Button>
        </ActionGroup>
        <FormProblem message={error} />
      </Form>
    </>
  );
}
