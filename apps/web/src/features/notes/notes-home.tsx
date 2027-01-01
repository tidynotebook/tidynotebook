import { PlanStorageNotice } from './plan-storage-notice.tsx';
import {
  Stack,
  Toast,
  Button,
  EmptyState,
  FileTextIcon,
  Notice,
  Page,
  PageHeader,
  pageListClassName,
  PlusIcon,
  rowClassName,
} from '@tidynotebook/ui';

/**
 * The note list of one open area.
 *
 * The screen has one job and one primary button for it. New note sits in the
 * empty state when there are no notes, and in the page header otherwise. The
 * sidebar holds a row instead of a second filled button.
 *
 * The notes group by how recently they changed. A group label is a quiet
 * heading in sentence case, and the rows under it separate by space and by
 * fill and never by a rule. Each row is the one row recipe of the product, so a
 * note of this list, a note of the tree and a row of a menu are one size, one
 * radius and one focus treatment.
 *
 * The page has the note measure, as every page does, and lists its groups in
 * the side region.
 *
 * A group of a thousand notes renders the rows in view and a few around them,
 * and keeps the height of the others as space. Every heading stays in the
 * document, so the list of groups in the side region finds each one. Each row
 * states its place and the size of its group, so a screen reader reads a list
 * of a thousand. The page keeps its scroll offset for the session, so a person
 * who opens a note and comes back finds the row they left.
 *
 * The layout frame lives in `shell.tsx`; this file owns the note list screen
 * only.
 */
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { useParams } from 'react-router';

import { useLocalStore } from '../../app/store.ts';
import { useSession } from '../../app/session.ts';
import { useWorkspaceRole } from '../../app/workspace.ts';
import { useDocumentTitle } from '../../shell/document-title.ts';
import { useOnline } from '../editor/use-online.ts';
import { useNow } from '../../shell/now.ts';
import { useFiles } from '../../shell/files-context.ts';
import { useCreateNote } from './new-note.tsx';
import { groupNotesByRecency } from '../../lib/note-groups.ts';
import { noteGroupSections } from '../../lib/note-group-sections.ts';
import { showNewNoteInHeader } from '../../lib/notes-home-action.ts';
import { NoteGroups } from './note-groups.tsx';
import { useKeptOffset } from './kept-offset.ts';

const placeholderNames = ['w-2/5', 'w-1/3', 'w-1/2', 'w-2/5', 'w-1/4'];

function NotesLoading(): ReactNode {
  return (
    <Stack gap={2} role="status">
      <span className="sr-only">Loading notes</span>
      <span className="h-4 w-8 rounded-md bg-hover" aria-hidden="true" />
      <ul
        className={`${pageListClassName()} motion-safe:animate-pulse`}
        aria-hidden="true"
      >
        {placeholderNames.map((width, index) => (
          <li
            key={index}
            className={rowClassName({
              density: 'pageLink',
              contentEdge: true,
              interactive: false,
            })}
          >
            <span className="flex h-lh shrink-0 items-center">
              <span className="size-icon-inline rounded-md bg-hover" />
            </span>
            <span className="min-w-0 flex-1">
              <span className={`block h-3 rounded-md bg-hover ${width}`} />
            </span>
            <span className="h-3 w-12 rounded-md bg-hover" />
          </li>
        ))}
      </ul>
    </Stack>
  );
}

/** The note list of the open area. */
export function NotesHomeView(): ReactNode {
  const params = useParams();
  const workspaceId =
    typeof params.workspaceId === 'string' ? params.workspaceId : '';
  const files = useFiles();
  const session = useSession();
  const store = useLocalStore();
  const accountId = session.account?.accountId ?? null;
  const newNote = useCreateNote(store.store, accountId, workspaceId);
  useDocumentTitle('All notes');
  const now = useNow();
  const groups = useMemo(
    () => groupNotesByRecency(files.notes, now),
    [files.notes, now],
  );
  const total = files.notes.length;
  const online = useOnline();
  const unavailable = files.listUnavailable;
  const [partSeen, setPartSeen] = useState(false);
  useEffect(() => {
    if (!unavailable) setPartSeen(false);
  }, [unavailable]);
  const readOnly = useWorkspaceRole(workspaceId) === 'viewer';
  const actions = readOnly ? null : (
    <Button
      icon={<PlusIcon />}
      disabled={store.store === null}
      onClick={() => newNote.create('')}
    >
      New note
    </Button>
  );
  const tryAgain = (
    <Button variant="secondary" size="compact" onClick={files.reload}>
      Try again
    </Button>
  );
  const keepOffset = useKeptOffset(workspaceId, files.shown);

  return (
    <Page
      emptyState={
        files.shown && !unavailable && total === 0 ? (
          <EmptyState
            icon={<FileTextIcon size={20} />}
            title="No notes yet"
            description={
              readOnly
                ? 'New notes appear here when a workspace member adds them.'
                : 'Write your first note.'
            }
            action={actions}
          />
        ) : null
      }
      sections={
        !files.shown || total === 0 ? undefined : noteGroupSections(groups)
      }
    >
      <Stack gap={4} as="div" ref={keepOffset}>
        <PageHeader
          title="All notes"
          actionLayout="inline"
          actions={
            unavailable || showNewNoteInHeader(!files.shown, total)
              ? actions
              : null
          }
        />
        {online ? <PlanStorageNotice /> : null}
        {!unavailable || total > 0 ? null : !online ? (
          <Notice
            tone="info"
            message="Offline. Connect to the internet to load your notes."
          />
        ) : (
          <Notice tone="problem" message="The note list did not load.">
            {tryAgain}
          </Notice>
        )}
        {newNote.error !== null ? (
          <Toast message={newNote.error} onDismiss={newNote.clearError} />
        ) : unavailable && online && total > 0 && !partSeen ? (
          <Toast
            message="The full note list did not load. Showing notes from this device."
            onDismiss={() => setPartSeen(true)}
          >
            {tryAgain}
          </Toast>
        ) : null}
        {!files.shown ? (
          <NotesLoading />
        ) : total === 0 ? null : (
          <NoteGroups groups={groups} workspaceId={workspaceId} now={now} />
        )}
      </Stack>
    </Page>
  );
}
