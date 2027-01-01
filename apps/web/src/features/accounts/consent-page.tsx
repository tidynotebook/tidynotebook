import { useEffect, useEffectEvent, useState, type ReactNode } from 'react';
import { Navigate } from 'react-router';
import {
  acceptLegalDocuments,
  getSetupStatus,
  type LegalDocuments,
} from '@tidynotebook/api-client';
import {
  Button,
  DownloadIcon,
  Inline,
  Inset,
  LoadingState,
  Notice,
  Stack,
} from '@tidynotebook/ui';
import { problemMessage } from '../../app/problem-message.ts';
import { useSession } from '../../app/session.ts';
import { useLocalStore } from '../../app/store.ts';
import { deleteGlyph } from '../../lib/delete-label.ts';
import { consentTo, openAfterConsent } from '../../lib/legal.ts';
import { actionIcon } from '../../shell/action-icons.tsx';
import { useDocumentTitle } from '../../shell/document-title.ts';
import {
  downloadOwnedWorkspaces,
  transferFailureMessage,
} from '../export/export.ts';
import { AuthFrame } from './auth-frame.tsx';
import { ConsentFooter, UnsavedTextNotice } from './consent-footer.tsx';
import { LegalLinks } from './legal-links.tsx';
import { RemoveOwnAccountDialog } from './remove-account-dialog.tsx';

/** How far the read of the legal documents got. */
type DocumentsState =
  | { readonly kind: 'loading' }
  | { readonly kind: 'failed'; readonly message: string }
  | { readonly kind: 'ready'; readonly documents: LegalDocuments | null };

/** The two ways out for a person who does not accept. */
function LeaveChoices({
  accountId,
  busy,
  onBusy,
  onError,
}: {
  readonly accountId: string;
  readonly busy: boolean;
  readonly onBusy: (busy: boolean) => void;
  readonly onError: (message: string) => void;
}): ReactNode {
  const { refresh } = useSession();
  const { store } = useLocalStore();
  const [removing, setRemoving] = useState(false);
  const exportNotes = async (): Promise<void> => {
    onBusy(true);
    onError('');
    try {
      await downloadOwnedWorkspaces();
    } catch (failure: unknown) {
      onError(transferFailureMessage(failure));
    } finally {
      onBusy(false);
    }
  };
  return (
    <>
      <Inline gap={2} wrap as="div">
        <Button
          className="grow basis-0"
          variant="secondary"
          icon={<DownloadIcon />}
          busy={busy}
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
          busy={busy}
          onClick={() => {
            setRemoving(true);
          }}
        >
          Delete account
        </Button>
      </Inline>
      {removing ? (
        <RemoveOwnAccountDialog
          store={store}
          accountId={accountId}
          onClose={() => {
            setRemoving(false);
          }}
          onRemoved={() => {
            refresh();
          }}
        />
      ) : null}
    </>
  );
}

/**
 * Reads the account after an accepted consent until this page goes. A full
 * load of the session would drop the application that waits hidden.
 */
function useOpenAfterConsent(
  accepted: boolean,
  read: () => void,
  onFailed: () => void,
): void {
  const failed = useEffectEvent(onFailed);
  useEffect(() => {
    if (!accepted) return;
    return openAfterConsent({
      read,
      failed: () => failed(),
      defer: (run, delayMs) => {
        const timer = window.setTimeout(run, delayMs);
        return () => {
          window.clearTimeout(timer);
        };
      },
    });
  }, [accepted, read]);
}

/**
 * The step that asks for consent again after the operator raised a version
 * of the terms or of the privacy notice.
 *
 * The one filled action accepts. A person who does not accept can export
 * their notes, delete their account, or sign out, and the application stays
 * closed until they accept.
 */
export default function ConsentPage({
  connects = false,
}: {
  /** Whether the request of a connected app continues after the accept. */
  readonly connects?: boolean;
}): ReactNode {
  const session = useSession();
  const [state, setState] = useState<DocumentsState>({ kind: 'loading' });
  const [generation, setGeneration] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [accepted, setAccepted] = useState(false);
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

  useOpenAfterConsent(accepted, session.recheck, () => {
    setAccepted(false);
    setError(
      connects
        ? 'Your answer is saved, but the access request did not open. Check your connection, then try again.'
        : 'Your answer is saved, but your notes did not open. Check your connection, then try again.',
    );
  });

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
    setAccepted(true);
  };

  return (
    <AuthFrame
      title="Accept the terms"
      footer={
        <ConsentFooter
          email={account.email}
          busy={busy}
          onSignOut={() => {
            void session.signOut();
          }}
        />
      }
    >
      <UnsavedTextNotice />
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
            them to {connects ? 'connect the app' : 'open your notes'}. A new
            version asks you again.
          </Inset>
          {documents === null ? null : <LegalLinks documents={documents} />}
          {error === '' ? null : <Notice tone="problem" message={error} />}
          <Button
            className="w-full"
            busy={busy}
            disabled={accepted || documents === null}
            busyText={
              accepted
                ? connects
                  ? 'Opening the access request'
                  : 'Opening your notes'
                : busy
                  ? 'Saving your answer'
                  : undefined
            }
            onClick={() => {
              void accept();
            }}
          >
            Accept and continue
          </Button>
          <Inset as="p" className="text-secondary text-muted">
            If you do not accept them, you can export your notes and delete your
            account.
          </Inset>
          <LeaveChoices
            accountId={account.accountId}
            busy={busy}
            onBusy={setBusy}
            onError={setError}
          />
        </>
      )}
    </AuthFrame>
  );
}
