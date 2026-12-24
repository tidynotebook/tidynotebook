/**
 * The page that saves what another app shared.
 *
 * The item waits on this device (`pwa/shared-items.ts`). The person reads it,
 * changes its name or its words, and chooses where it goes.
 */
import { useEffect, useState, type ReactNode } from 'react';
import { useLocation, useParams } from 'react-router';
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
import { useWorkspaceRole } from '../../app/workspace.ts';
import { queryValue } from '../../lib/address-query.ts';
import { shareTitle } from '../../pwa/app-entries.ts';
import { useDocumentTitle } from '../../shell/document-title.ts';
import { holdTextFor } from '../editor/held-text.ts';
import { draftOf, type SharedDraft } from './shared-draft.ts';
import { useSaveShared } from './use-save-shared.ts';
import { useSharedItem } from './use-shared-item.ts';

const receiveProblems: Readonly<Record<string, string>> = {
  worker:
    'The shared item did not arrive, because this app was not up to date. It is up to date now. Share the item again.',
  '1': 'The shared item could not be kept on this device. Free space and share it again.',
};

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
  onDone,
}: {
  readonly draft: SharedDraft;
  readonly count: number;
  readonly workspaceId: string;
  readonly onDone: () => void;
}): ReactNode {
  const form = useSaveShared(draft, workspaceId);
  const { name, text, busy, waitsForNetwork } = form;
  const { images, others } = draft;
  return (
    <Stack gap={4}>
      <TextField
        id="shared-name"
        label="Name"
        value={name}
        onChange={form.setName}
        error={form.noteName === null ? 'Type a name.' : undefined}
      />
      {images.length > 0 && <ImageStrip files={images} />}
      {text === '' && images.length > 0 ? null : (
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
      {form.problem !== '' && <Notice tone="problem" message={form.problem} />}
      <Inline gap={2} wrap>
        <Button
          disabled={busy || form.noteName === null || waitsForNetwork}
          onClick={form.saveNote}
        >
          {others.length === 0 ? 'New note' : 'New notes'}
        </Button>
        {others.length === 0 && (
          <Button
            variant="secondary"
            disabled={busy || waitsForNetwork}
            onClick={form.saveToday}
          >
            Add to today’s note
          </Button>
        )}
        {others.length === 0 && images.length === 0 && (
          <Button
            variant="secondary"
            disabled={busy || name.trim() === ''}
            onClick={form.saveTask}
          >
            New to-do
          </Button>
        )}
        <Button
          variant="ghost"
          disabled={busy}
          onClick={() => void form.discard().then(onDone)}
        >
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

export function SharePage(): ReactNode {
  useDocumentTitle(shareTitle);
  const { workspaceId = '' } = useParams();
  const { search } = useLocation();
  const readOnly = useWorkspaceRole(workspaceId) === 'viewer';
  const { waiting, readAgain } = useSharedItem();
  const [draft, setDraft] = useState<SharedDraft | null>(null);
  // The person came back, so an earlier choice of today's note is over.
  useEffect(() => holdTextFor(null), []);
  const item = waiting.kind === 'item' ? waiting.item : null;
  useEffect(() => {
    if (item === null) return;
    let current = true;
    void draftOf(item).then((next) => {
      if (current) setDraft(next);
    });
    return () => {
      current = false;
    };
  }, [item]);
  const failure =
    waiting.kind === 'failed'
      ? receiveProblems['1']
      : receiveProblems[queryValue(search, 'failed') ?? ''];

  if (waiting.kind === 'item' && draft?.item === waiting.item)
    return (
      <Page>
        <PageHeader title={shareTitle} />
        {failure !== undefined && <Notice tone="problem" message={failure} />}
        {readOnly ? (
          <Notice message="You can only view this workspace. Open a workspace where you can write, then save the item there." />
        ) : (
          <SaveForm
            key={draft.item.id}
            draft={draft}
            count={waiting.count}
            workspaceId={workspaceId}
            onDone={readAgain}
          />
        )}
      </Page>
    );
  return (
    <Page
      emptyState={
        failure === undefined && waiting.kind === 'none' ? (
          <EmptyState
            title="Nothing waits here"
            description="Share text, a link, an image or a text file from another app, and it shows here."
          />
        ) : undefined
      }
    >
      <PageHeader title={shareTitle} />
      {failure !== undefined ? (
        <Notice tone="problem" message={failure} />
      ) : waiting.kind === 'none' ? null : (
        <LoadingState label="Loading the shared item" />
      )}
    </Page>
  );
}
