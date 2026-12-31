/**
 * The page that saves what another app shared.
 *
 * The item waits on this device (`pwa/shared-items.ts`). The person reads it,
 * changes its name or its words, and chooses where it goes.
 */
import { useEffect, useState, type ReactNode } from 'react';
import { useLocation, useNavigate, useParams } from 'react-router';
import {
  Button,
  EmptyState,
  Inline,
  LoadingState,
  Notice,
  Page,
  PageHeader,
  Stack,
  TextAreaField,
  TextField,
} from '@tidynotebook/ui';
import { useSession } from '../../app/session.ts';
import { useWorkspaceRole } from '../../app/workspace.ts';
import { queryValue } from '../../lib/address-query.ts';
import { sharedItemMember, shareTitle } from '../../pwa/app-entries.ts';
import { finishSharedItem } from '../../pwa/shared-item-saved.ts';
import {
  arrivalOf,
  maxSharedBytes,
  maxSharedFiles,
  updateSharedItem,
  type SharedItem,
} from '../../pwa/shared-items.ts';
import { useDocumentTitle } from '../../shell/document-title.ts';
import { dropHeldText } from '../editor/held-text.ts';
import { refusedImagesLine } from './send-images.ts';
import { draftOf, type SharedDraft } from './shared-draft.ts';
import { useSaveShared } from './use-save-shared.ts';
import { useSharedItem } from './use-shared-item.ts';

/** Why an item did not arrive, by the reason that the address names. */
const arrivalProblems: ReadonlyMap<string, string> = new Map([
  [
    'worker',
    'The shared item did not arrive, because this app is not up to date. Update the app, then share the item again.',
  ],
  [
    'text',
    'The shared text is too long for one note, so the app did not keep it. Share it in smaller parts.',
  ],
  [
    'files',
    `The app takes ${String(maxSharedFiles)} files at a time, so it did not keep these. Share fewer files.`,
  ],
  [
    'size',
    `The app takes ${String(maxSharedBytes / 1024 / 1024)} MB at a time, so it did not keep this item. Share fewer files.`,
  ],
  [
    'full',
    'Too many shared items wait on this device, so the app did not keep the new one. Save or discard the items that wait, then share it again.',
  ],
  [
    'space',
    'The shared items that wait use all the space, so the app did not keep the new one. Save or discard the items that wait, then share it again.',
  ],
  ['read', 'This device could not read the shared items. Load the page again.'],
  [
    '1',
    'The shared item could not be kept on this device. Free space and share it again.',
  ],
]);

/** The pictures of an item, small, so the person knows what arrived. */
function ImageStrip({ files }: { readonly files: readonly File[] }) {
  const [urls, setUrls] = useState<readonly string[]>([]);
  useEffect(() => {
    const made = files.map((file) => URL.createObjectURL(file));
    setUrls(made);
    return () => {
      for (const url of made) URL.revokeObjectURL(url);
    };
  }, [files]);
  return (
    <Inline as="ul" gap={2} wrap aria-label="Images">
      {urls.map((url, index) => (
        <li key={url}>
          <img
            src={url}
            alt={files[index]?.name ?? ''}
            className="size-20 rounded-lg border border-edge-subtle object-cover"
          />
        </li>
      ))}
    </Inline>
  );
}

function SaveForm({
  draft,
  count,
  workspaceId,
  onGone,
  onDiscarded,
  onStopped,
}: {
  readonly draft: SharedDraft;
  readonly count: number;
  readonly workspaceId: string;
  readonly onGone: () => void;
  readonly onDiscarded: () => void;
  readonly onStopped: (saved: number, problem: string) => void;
}): ReactNode {
  const form = useSaveShared(draft, workspaceId, {
    gone: onGone,
    discarded: onDiscarded,
    stopped: onStopped,
  });
  const { name, text, busy, waitsForNetwork, images, refused } = form;
  const { others } = draft;
  const hasRest = images.length + others.length > 0 || text.trim() !== '';
  if (refused.size > 0 && !hasRest)
    return (
      <DiscardOnly
        message={refusedImagesLine(refused, false)}
        onDiscard={form.discard}
      />
    );
  return (
    <Stack gap={4}>
      <TextField
        id="shared-name"
        label="Name"
        value={name}
        onChange={form.setName}
        error={form.noteName === null ? 'Type a name.' : ''}
      />
      {images.length > 0 && <ImageStrip files={images} />}
      {draft.first.text === '' && images.length > 0 ? null : (
        <TextAreaField
          id="shared-text"
          label="Text"
          value={text}
          onChange={form.setText}
          size="growing"
        />
      )}
      {others.length > 0 && (
        <p className="text-secondary text-muted">
          {`${others.length === 1 ? '1 more file becomes a note' : `${String(others.length)} more files become notes`}: ${others.map((note) => note.name).join(', ')}`}
        </p>
      )}
      {draft.refused.length > 0 && (
        <Notice
          message={`A note cannot hold these files, so they stay out: ${draft.refused.join(', ')}.`}
        />
      )}
      {waitsForNetwork && (
        <Notice message="You are offline. Images need a connection. The item stays on this device until you save it." />
      )}
      {form.sending !== '' && (
        <p className="text-secondary text-muted" role="status">
          {form.sending}
        </p>
      )}
      {refused.size > 0 && (
        <Notice tone="problem" message={refusedImagesLine(refused, true)} />
      )}
      {form.problem !== '' && <Notice tone="problem" message={form.problem} />}
      <Inline gap={2} wrap>
        <Button
          busy={busy}
          disabled={form.noteName === null || waitsForNetwork}
          onClick={form.saveNote}
        >
          {others.length === 0 ? 'New note' : 'New notes'}
        </Button>
        {others.length === 0 && (
          <Button
            variant="secondary"
            busy={busy}
            disabled={waitsForNetwork}
            onClick={form.saveToday}
          >
            Add to today’s note
          </Button>
        )}
        {others.length === 0 && images.length === 0 && (
          <Button
            variant="secondary"
            busy={busy}
            disabled={name.trim() === ''}
            onClick={form.saveTask}
          >
            New task
          </Button>
        )}
        <Button variant="ghost" onClick={form.discard}>
          Discard
        </Button>
      </Inline>
      {count > 1 && (
        <p className="text-secondary text-muted">
          {count === 2
            ? '1 more shared item waits.'
            : `${String(count - 1)} more shared items wait.`}
        </p>
      )}
    </Stack>
  );
}

/** Asks before it shows an item that came while nobody was signed in. */
function OwnerQuestion({
  item,
  onAnswer,
}: {
  readonly item: SharedItem;
  readonly onAnswer: (mine: boolean) => void;
}): ReactNode {
  const arrival = new Date(arrivalOf(item)).toLocaleString(undefined, {
    dateStyle: 'medium',
    timeStyle: 'short',
    hourCycle: 'h23',
  });
  return (
    <Stack gap={4}>
      <Notice
        message={`An item arrived on this device while nobody was signed in: ${arrival}. Open it only if you shared it.`}
      />
      <Inline gap={2} wrap>
        <Button onClick={() => onAnswer(true)}>I shared it</Button>
        <Button variant="ghost" onClick={() => onAnswer(false)}>
          Discard
        </Button>
      </Inline>
    </Stack>
  );
}

/** An item that cannot go into a note here. */
function DiscardOnly({
  message,
  onDiscard,
}: {
  readonly message: string;
  readonly onDiscard: () => void;
}): ReactNode {
  return (
    <Stack gap={4}>
      <Notice message={message} />
      <Inline>
        <Button variant="ghost" onClick={onDiscard}>
          Discard
        </Button>
      </Inline>
    </Stack>
  );
}

/** What a save left behind when it stopped after some notes of an item. */
type StoppedSave = {
  readonly id: string;
  readonly saved: number;
  readonly problem: string;
};

/** The draft of the item that this account can open. */
function useDraft(
  item: SharedItem | null,
  stopped: StoppedSave | null,
): SharedDraft | null {
  const [draft, setDraft] = useState<SharedDraft | null>(null);
  const saved = stopped?.id === item?.id ? (stopped?.saved ?? 0) : 0;
  useEffect(() => {
    if (item === null || item.owner === null) return;
    let current = true;
    void draftOf({ ...item, saved: Math.max(item.saved, saved) }).then(
      (next) => {
        if (current) setDraft(next);
      },
    );
    return () => {
      current = false;
      setDraft(null);
    };
  }, [item, saved]);
  return draft;
}

export function SharePage(): ReactNode {
  useDocumentTitle(shareTitle);
  const { workspaceId = '' } = useParams();
  const { pathname, search } = useLocation();
  const navigate = useNavigate();
  const accountId = useSession().account?.accountId ?? null;
  const readOnly = useWorkspaceRole(workspaceId) === 'viewer';
  const { waiting, failure, readAgain } = useSharedItem(
    accountId,
    queryValue(search, sharedItemMember),
  );
  const [stopped, setStopped] = useState<StoppedSave | null>(null);
  // The person came back, so an earlier choice of today's note is over.
  useEffect(dropHeldText, []);
  const item = waiting.kind === 'item' ? waiting.item : null;
  const draft = useDraft(item, stopped);
  const problem =
    arrivalProblems.get(failure ?? queryValue(search, 'failed') ?? '') ??
    (stopped?.id === item?.id ? stopped?.problem : undefined);
  const next = (): void => {
    if (search !== '') void navigate(pathname, { replace: true });
    readAgain();
  };
  const discarded = (): void => {
    if (waiting.kind === 'item' && waiting.count > 1) next();
    else void navigate(`/w/${workspaceId}`, { replace: true });
  };
  const discard = (id: string): void =>
    void finishSharedItem(id).then(discarded);
  const answerOwner = (mine: boolean): void => {
    if (item === null) return;
    if (!mine) discard(item.id);
    else
      void updateSharedItem(window.caches, item.id, { owner: accountId }).then(
        readAgain,
      );
  };

  let body: ReactNode = null;
  if (item !== null && item.owner === null)
    body = <OwnerQuestion item={item} onAnswer={answerOwner} />;
  else if (item !== null && readOnly)
    body = (
      <DiscardOnly
        message="You can only view this workspace. Open a workspace where you can write, then save the item there."
        onDiscard={() => discard(item.id)}
      />
    );
  else if (item !== null && draft?.isEmpty === true)
    body = (
      <DiscardOnly
        message={`A note cannot hold ${draft.refused.join(', ')}. You can share PNG, JPEG, GIF and WebP images, and text files.`}
        onDiscard={() => discard(item.id)}
      />
    );
  else if (waiting.kind === 'item' && draft !== null)
    body = (
      <SaveForm
        key={`${draft.item.id}:${String(draft.item.saved)}`}
        draft={draft}
        count={waiting.count}
        workspaceId={workspaceId}
        onGone={next}
        onDiscarded={discarded}
        onStopped={(saved, reason) =>
          setStopped({ id: draft.item.id, saved, problem: reason })
        }
      />
    );
  else if (waiting.kind !== 'none')
    body = <LoadingState label="Loading the shared item" />;
  return (
    <Page
      emptyState={
        problem === undefined && waiting.kind === 'none' ? (
          <EmptyState
            title="Nothing waits here"
            description="Share text, a link, an image or a text file from another app, and it shows here."
          />
        ) : undefined
      }
    >
      <PageHeader title={shareTitle} />
      {problem !== undefined && <Notice tone="problem" message={problem} />}
      {body}
    </Page>
  );
}
