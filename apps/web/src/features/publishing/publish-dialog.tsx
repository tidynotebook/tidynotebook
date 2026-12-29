import { PlanProblem } from '../accounts/hosted-plan-action.tsx';
import { useSession } from '../../app/session.ts';
import { useWorkspaceRole } from '../../app/workspace.ts';
import {
  Stack,
  Inset,
  Button,
  CopyIcon,
  Dialog,
  DialogBody,
  DialogFooter,
  Form,
  Notice,
  ReadOnlyField,
  SelectField,
  TextField,
  FormProblem,
} from '@tidynotebook/ui';
/**
 * The dialog that publishes one note or one folder.
 *
 * The dialog has two states and one purpose. The first state states what the
 * link opens, takes the password and the optional expiry, and sends
 * the create. The second state shows the link one time.
 *
 * Every rule of both states lives in `publishing.ts`, which has its own unit
 * test. This file holds the state of the dialog, its markup, and the one
 * generated operation that it calls.
 *
 * The one time link is the hardest moment of the feature, so the dialog
 * protects it. The server keeps a digest of the token and can never show it
 * again. A person who closes this dialog without the link therefore has to
 * revoke the link and publish again, so the dialog says that before it closes
 * and asks once. Escape still closes, as every dialog of this application does:
 * the first press raises the question and the second press answers it, which is
 * the ordinary shape of a guard over unsaved work.
 *
 * A browser that serves this page over plain HTTP has no clipboard, which a
 * deployment on a local network commonly is. The dialog says so and leaves the
 * link in a field that a person selects with the keyboard, so the feature
 * works without a clipboard. The field takes focus with the whole value
 * selected as soon as the link appears, because the control that the person
 * pressed has just left the screen, and a keyboard then starts at the one
 * value that this moment exists to hand over.
 */
import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import {
  createPublishedLink,
  listPublishedLinks,
} from '@tidynotebook/api-client';
import type { PublicationScope } from '@tidynotebook/core';

import { copyText } from '../../platform.ts';
import { useSendWords } from '../../app/use-send-words.ts';
import { useOnline } from '../editor/use-online.ts';
import { problemCode, problemStatus } from '../../lib/problem-text.ts';
import {
  closedLinkSentence,
  expiryChoices,
  expiryInstant,
  folderScopeSentences,
  fileIdsInScope,
  linkPasswordProblem,
  linkPasswordRule,
  noteScopeSentence,
  notesInScope,
  parseExpiryChoice,
  publishedLinkAddress,
  publishFailureSentence,
  type ExpiryChoice,
  type OwnedLink,
} from './publishing.ts';

/** The words of the one time link, in one place. */
const copyNow = 'Copy this link now. You see it one time.';
const loseItBack =
  'This link is not shown again. If you lose it, revoke it and publish again.';
const notCopied =
  'You did not copy this link. It is gone after you close this dialog.';
const noClipboard =
  'Copying is not available here. Select the link and copy it with your keyboard.';

/** What the link opens, which also describes the dialog. */
function ScopeText({
  id,
  sentences,
}: {
  readonly id: string;
  readonly sentences: readonly string[];
}): ReactNode {
  return (
    <Stack gap={3} as="div" id={id}>
      {sentences.map((sentence) => (
        <p className="m-0 text-secondary text-muted" key={sentence}>
          {sentence}
        </p>
      ))}
    </Stack>
  );
}

/**
 * Says that an earlier link of this scope is closed.
 *
 * It is only a help, so a list that the server does not give shows nothing
 * and stops nothing.
 */
function ClosedLink({
  workspaceId,
  scope,
}: {
  readonly workspaceId: string;
  readonly scope: PublicationScope;
}): ReactNode {
  const [links, setLinks] = useState<readonly OwnedLink[]>([]);

  useEffect(() => {
    let cancelled = false;
    setLinks([]);
    listPublishedLinks({ path: { workspaceId } }).then(
      (result) => {
        if (!cancelled) setLinks(result.data?.links ?? []);
      },
      () => undefined,
    );
    return (): void => {
      cancelled = true;
    };
  }, [workspaceId]);

  const sentence = closedLinkSentence(scope, links, Date.now());
  return sentence === null ? null : <Notice message={sentence} />;
}

/** Makes the link, or says why there is none. */
async function makeLink(
  workspaceId: string,
  scope: PublicationScope,
  password: string,
  expiry: ExpiryChoice,
): Promise<
  | { readonly address: string }
  | { readonly failure: string; readonly blockedByPlan: boolean }
> {
  const expiresAt = expiryInstant(expiry, Date.now());
  const { data, error } = await createPublishedLink({
    path: { workspaceId },
    body: { scope, password, ...(expiresAt === null ? {} : { expiresAt }) },
  });
  if (error !== undefined || data === undefined)
    return {
      failure: publishFailureSentence(problemCode(error), problemStatus(error)),
      blockedByPlan: problemCode(error) === 'publishing_off',
    };
  return { address: publishedLinkAddress(window.location.origin, data.token) };
}

/** The buttons are direct children, so a phone finds Publish as the main one. */
function PublishFooter({
  busy,
  onCancel,
  failure,
  upgrade,
}: {
  readonly busy: boolean;
  readonly onCancel: () => void;
  readonly failure: string;
  readonly upgrade: boolean;
}): ReactNode {
  const online = useOnline();
  return (
    <DialogFooter
      problem={
        failure === '' ? (
          <FormProblem
            tone="info"
            message={online ? '' : 'You need a connection to publish.'}
          />
        ) : (
          <PlanProblem message={failure} upgrade={upgrade} />
        )
      }
    >
      <Button variant="secondary" size="compact" onClick={onCancel}>
        Cancel
      </Button>
      <Button
        variant="primary"
        size="compact"
        disabled={!online}
        type="submit"
        busyText={busy && 'Publishing'}
      >
        Publish
      </Button>
    </DialogFooter>
  );
}

/** Publishes one note or one folder and shows the new link one time. */
export function PublishDialog({
  open,
  onClose,
  workspaceId,
  scope,
  notes,
}: {
  readonly open: boolean;
  readonly onClose: () => void;
  readonly workspaceId: string;
  /** The one note, or the one folder, that the link opens. */
  readonly scope: PublicationScope;
  /** The notes of the workspace, which state the reach of a folder link. */
  readonly notes: readonly { readonly fileId: string; readonly path: string }[];
}): ReactNode {
  const sendWords = useSendWords(workspaceId);
  const asked = useRef<object | null>(null);
  const fieldId = useId();
  const titleId = `${fieldId}-title`;
  const scopeId = `${fieldId}-scope`;
  const [expiry, setExpiry] = useState<ExpiryChoice>('never');
  const [password, setPassword] = useState('');
  const [passwordError, setPasswordError] = useState('');
  const [failure, setFailure] = useState('');
  const [planLimit, setPlanLimit] = useState(false);
  const role = useWorkspaceRole(workspaceId);
  const hosted = useSession().account?.hostedPlan !== undefined;
  const [busy, setBusy] = useState(false);
  const [address, setAddress] = useState('');
  const [copied, setCopied] = useState(false);
  const [clipboardMissing, setClipboardMissing] = useState(false);
  const [asking, setAsking] = useState(false);

  useEffect(() => {
    asked.current = null;
    if (!open) return;
    setExpiry('never');
    setPassword('');
    setPasswordError('');
    setFailure('');
    setBusy(false);
    setAddress('');
    setCopied(false);
    setClipboardMissing(false);
    setAsking(false);
  }, [open]);

  const folder = scope.kind === 'folder';
  const title = folder ? 'Publish this folder' : 'Publish this note';
  const sentences = folder
    ? folderScopeSentences(notesInScope(scope, notes))
    : [noteScopeSentence];

  /** Asks once before the one time link leaves the screen. */
  const requestClose = (): void => {
    if (address !== '' && !copied && !asking) setAsking(true);
    else onClose();
  };

  const copy = (): void => {
    void copyText(address).then((done) => {
      setCopied(done);
      setClipboardMissing(!done);
      if (done) setAsking(false);
    });
  };

  const publish = (): void => {
    if (busy) return;
    const problem = linkPasswordProblem(password);
    setPasswordError(problem ?? '');
    setFailure('');
    if (problem !== null) return;
    setBusy(true);
    const request = {};
    asked.current = request;
    void (async (): Promise<void> => {
      const unsent = await sendWords(fileIdsInScope(scope, notes));
      // The person closed the dialog in this time, so no page opens.
      if (asked.current !== request) return;
      const made =
        unsent === null
          ? await makeLink(workspaceId, scope, password, expiry)
          : { failure: unsent.message, blockedByPlan: false };
      setBusy(false);
      if ('address' in made) {
        setAddress(made.address);
        return;
      }
      setPlanLimit(made.blockedByPlan && role === 'owner');
      setFailure(
        made.blockedByPlan && hosted && role !== 'owner'
          ? 'Ask the workspace owner to manage publishing.'
          : made.failure,
      );
    })();
  };

  return (
    <Dialog
      open={open}
      onClose={requestClose}
      title={title}
      titleId={titleId}
      width="small"
      describedBy={scopeId}
    >
      {address === '' ? (
        <Form
          regions
          onSubmit={(event) => {
            event.preventDefault();
            publish();
          }}
        >
          <DialogBody>
            <ScopeText id={scopeId} sentences={sentences} />
            <ClosedLink workspaceId={workspaceId} scope={scope} />
            <Stack gap={3} as="div">
              <SelectField
                id={`${fieldId}-expiry`}
                label="Expiry"
                value={expiry}
                options={expiryChoices}
                onChange={(value) => setExpiry(parseExpiryChoice(value))}
              />
              <TextField
                id={`${fieldId}-password`}
                label="Password"
                value={password}
                inputType="exact"
                hint={linkPasswordRule}
                error={passwordError}
                onChange={(value) => {
                  setPassword(value);
                  setPasswordError('');
                }}
              />
            </Stack>
          </DialogBody>
          <PublishFooter
            busy={busy}
            onCancel={requestClose}
            failure={failure}
            upgrade={planLimit}
          />
        </Form>
      ) : (
        <>
          <DialogBody>
            <p className="m-0 text-body text-strong" id={scopeId}>
              {copyNow}
            </p>
            <Inset as="div">
              <ReadOnlyField
                id={`${fieldId}-address`}
                label="Link"
                value={address}
                takeFocus
                describedBy={`${fieldId}-warning`}
              />
            </Inset>
            <Inset
              as="p"
              className="text-secondary text-muted"
              id={`${fieldId}-warning`}
            >
              {loseItBack}
            </Inset>
            {clipboardMissing ? (
              <Inset as="p" className="text-secondary text-muted" role="status">
                {noClipboard}
              </Inset>
            ) : null}
          </DialogBody>
          <DialogFooter
            problem={<FormProblem message={asking ? notCopied : ''} />}
          >
            {/*
              The pair is fixed. Copy link is the second action of this state
              and Done is the one that confirms it, whether or not the dialog
              has asked its question, so a variant never moves under a person
              who is reaching for a control. Only the word of the confirming
              action changes, and the notice above states why.
            */}
            <Button
              variant="secondary"
              size="compact"
              icon={<CopyIcon />}
              onClick={copy}
              doneText={copied && 'Copied'}
            >
              Copy link
            </Button>
            <Button variant="primary" size="compact" onClick={requestClose}>
              {asking ? 'Close anyway' : 'Done'}
            </Button>
          </DialogFooter>
        </>
      )}
    </Dialog>
  );
}
