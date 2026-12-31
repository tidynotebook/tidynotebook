import {
  Button,
  buttonClassName,
  FrameSide,
  noteEditorGutterClassName,
  NoteToolRow,
  Notice,
  PageHeader,
  PageRegion,
} from '@tidynotebook/ui';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Link } from 'react-router';
import type { LinkTarget } from '@tidynotebook/editor';
import type { LocalStore } from '@tidynotebook/sync';

import { useSession } from '../../app/session.ts';
import { useRequestSync } from '../../app/sync.ts';
import { useWorkspaceRole } from '../../app/workspace.ts';
import { useParkedSaves } from '../attention/use-parked-saves.ts';
import { AllNotesAction } from '../../shell/all-notes-action.tsx';
import { LoadingSide } from '../../shell/loading-side.tsx';
import { useDeleteNotice } from '../trash/delete-notice-context.ts';
import { restoreNote } from '../trash/restore-note.ts';
import { WaitingText } from '../trash/waiting-text.tsx';
import {
  editorWaitMs,
  savedTextNotice,
  type NoteLoadIdentity,
} from '../../lib/note-load-state.ts';
import { SavedNoteText } from './saved-note-text.tsx';
import { noteFrameClassName, noteRowClassName } from '../../lib/note-column.ts';
import { displayNoteName } from '../../lib/note-name.ts';

/** Kept text is offered only when this account and note have a record. */
export function PurgedNotePage({
  store,
  accountId,
  workspaceId,
  fileId,
}: {
  readonly store: LocalStore | null;
  readonly accountId: string;
  readonly workspaceId: string;
  readonly fileId: string;
}): ReactNode {
  const kept = useParkedSaves(store, accountId, workspaceId);
  const hasText = kept.saves.some((save) => save.fileId === fileId);
  return (
    <PageRegion>
      <PageHeader
        title="This note was deleted"
        description={
          hasText
            ? 'It is gone for good. Text from this device is in Needs attention.'
            : 'It is gone for good.'
        }
        actions={
          <>
            {hasText ? (
              <Link
                className={buttonClassName()}
                to={`/w/${workspaceId}/attention`}
              >
                Open Needs attention
              </Link>
            ) : null}
            <AllNotesAction workspaceId={workspaceId} />
          </>
        }
      />
    </PageRegion>
  );
}

/** The note did not load, and a second read can help. */
export function UnavailableNotePage({
  workspaceId,
  message,
  onRetry,
}: {
  readonly workspaceId: string;
  readonly message: string;
  readonly onRetry: () => void;
}): ReactNode {
  return (
    <PageRegion>
      <PageHeader
        title="Can't open this note"
        description={message}
        actions={
          <>
            <Button onClick={onRetry}>Try again</Button>
            <AllNotesAction workspaceId={workspaceId} />
          </>
        }
      />
    </PageRegion>
  );
}

/** Restore uses the same operation and waiting rule as Trash. */
export function DeletedNotePage({
  store,
  workspaceId,
  fileId,
  path,
  onRestored,
}: {
  readonly store: LocalStore | null;
  readonly workspaceId: string;
  readonly fileId: string;
  readonly path: string;
  readonly onRestored: () => void;
}): ReactNode {
  const accountId = useSession().account?.accountId ?? null;
  const requestSync = useRequestSync();
  const canRestore = useWorkspaceRole(workspaceId) !== 'viewer';
  const { restored } = useDeleteNotice();
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  const active = useRef(false);
  useEffect(() => {
    active.current = true;
    return () => {
      active.current = false;
    };
  }, []);
  return (
    <PageRegion>
      <PageHeader
        title={`${displayNoteName(path)} is in Trash`}
        description={
          canRestore
            ? 'Restore it to edit.'
            : 'You can only read this workspace. Ask a person who can edit to restore the note.'
        }
        actions={
          <>
            {canRestore ? (
              <Button
                onClick={() => {
                  if (busy) return;
                  setBusy(true);
                  setProblem('');
                  void restoreNote({ store, accountId, workspaceId }, fileId)
                    .then((result) => {
                      if (!active.current) return;
                      setBusy(false);
                      if (!result.ok) {
                        setProblem(result.message);
                        return;
                      }
                      restored(fileId);
                      requestSync();
                      onRestored();
                    })
                    .catch(() => {
                      if (active.current) {
                        setBusy(false);
                        setProblem('Could not restore this note. Try again.');
                      }
                    });
                }}
                busyText={busy && 'Restoring'}
              >
                Restore note
              </Button>
            ) : null}
            <AllNotesAction workspaceId={workspaceId} />
          </>
        }
      />
      {problem === '' ? null : <Notice tone="problem" message={problem} />}
      <WaitingText
        store={store}
        accountId={accountId}
        workspaceId={workspaceId}
        fileId={fileId}
      />
    </PageRegion>
  );
}

/** The text of the server, before this device can open an editor. */
export function SavedTextPage({
  note,
  path,
  text,
  isStoreOpen,
  isStoreFailed,
  onOpenLink,
}: {
  readonly note: NoteLoadIdentity;
  readonly path: string;
  readonly text: string;
  readonly isStoreOpen: boolean;
  readonly isStoreFailed: boolean;
  readonly onOpenLink: (target: LinkTarget) => void;
}): ReactNode {
  const [isLate, setIsLate] = useState(false);
  useEffect(() => {
    const timer = window.setTimeout(() => setIsLate(true), editorWaitMs);
    return () => window.clearTimeout(timer);
  }, []);
  const notice = savedTextNotice({ isStoreOpen, isStoreFailed, isLate });
  return (
    <div
      className={`flex flex-1 flex-col overflow-hidden ${noteEditorGutterClassName()}`}
    >
      <h1 className="sr-only">{displayNoteName(path)}</h1>
      <div className={noteRowClassName()}>
        <div className={noteFrameClassName()}>
          <NoteToolRow>
            {notice === null ? null : (
              <Notice
                compact
                tone={notice === 'opening' ? 'info' : 'problem'}
                message={
                  notice === 'opening' ? (
                    'Opening the editor'
                  ) : (
                    <>
                      <span className="max-md:hidden">
                        Editing is unavailable on this device. You can read the
                        saved text.
                      </span>
                      <span className="md:hidden">
                        You can only read on this device.
                      </span>
                    </>
                  )
                }
              />
            )}
          </NoteToolRow>
          <SavedNoteText
            note={note}
            path={path}
            text={text}
            onOpenLink={onOpenLink}
          />
        </div>
      </div>
      {/* The editor that replaces this page fills the panel. A late editor can
          still come, so the panel then stays, with no sign of loading. */}
      {isStoreFailed ? null : notice === 'unavailable' ? (
        <FrameSide>{null}</FrameSide>
      ) : (
        <LoadingSide />
      )}
    </div>
  );
}
