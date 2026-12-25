import { useEffect, useState, type ReactNode } from 'react';
import { Link } from 'react-router';
import {
  Button,
  focusOutline,
  Inline,
  LoadingState,
  Notice,
  SectionHeading,
  Stack,
} from '@tidynotebook/ui';
import {
  listTagRenameNotes,
  type TagRename,
  type TagRenameNote,
} from '@tidynotebook/api-client';
import { problemMessage } from '../../app/problem-message.ts';
import { displayNoteName } from '../../lib/note-name.ts';
import { reasonText } from '../../lib/tag-rename.ts';

/** Notes with the reason why they, or a part of them, stay as they are. */
export function ExceptionRows({
  names,
  notes,
  workspaceId,
  done = false,
}: {
  readonly names: Pick<TagRename, 'from' | 'to'>;
  readonly notes: readonly TagRenameNote[];
  readonly workspaceId: string;
  /** Whether the rename happened, so a row has the way to its note. */
  readonly done?: boolean;
}): ReactNode {
  const link = `text-secondary text-accent underline ${focusOutline}`;
  return (
    <Stack as="ul" gap={3} pad={0} className="list-none">
      {notes.map(({ fileId, path, state, reason }) => {
        const note = `/w/${workspaceId}/notes/${fileId}`;
        const name = displayNoteName(path);
        return (
          <li key={fileId} className="min-w-0">
            <p className="m-0 break-words text-body text-strong">{name}</p>
            <p className="m-0 text-secondary text-muted">
              {reasonText(reason, names)}
              {state !== 'renamed'
                ? null
                : done
                  ? ' The other places changed.'
                  : ' The other places will change.'}
            </p>
            {done ? (
              <Inline gap={4} wrap>
                <Link className={link} to={note} aria-label={`Open ${name}`}>
                  Open note
                </Link>
                <Link
                  className={link}
                  to={`${note}/history`}
                  aria-label={`Version history of ${name}`}
                >
                  Version history
                </Link>
              </Inline>
            ) : null}
          </li>
        );
      })}
    </Stack>
  );
}

type Read = {
  readonly notes: readonly TagRenameNote[];
  readonly next: string | null;
  readonly loading: boolean;
  readonly failure: string;
};

const firstRead: Read = { notes: [], next: null, loading: true, failure: '' };

/** The notes that a complete rename, or its undo, did not change. */
export function RenameExceptions({
  rename,
  workspaceId,
}: {
  readonly rename: TagRename;
  readonly workspaceId: string;
}): ReactNode {
  const { renameId, state, kept, notUndone } = rename;
  const [read, setRead] = useState(firstRead);
  const [cursor, setCursor] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let ended = false;
    setRead((held) => ({ ...held, loading: true, failure: '' }));
    listTagRenameNotes({
      path: { workspaceId, renameId },
      query: cursor === null ? {} : { cursor },
    })
      .then(({ data, error }) => {
        if (ended) return;
        setRead((held) =>
          data === undefined
            ? { ...held, loading: false, failure: problemMessage(error) }
            : {
                notes: [...(cursor === null ? [] : held.notes), ...data.notes],
                next: data.nextCursor,
                loading: false,
                failure: '',
              },
        );
      })
      .catch(() => {
        if (!ended)
          setRead((held) => ({
            ...held,
            loading: false,
            failure: 'The notes could not be read. Try again.',
          }));
      });
    return () => {
      ended = true;
    };
  }, [workspaceId, renameId, cursor, attempt]);
  const undone = state === 'undone';
  const id = `rename-notes-${renameId}`;
  const { notes, next, loading, failure } = read;
  if (notes.length === 0 && failure === '') {
    if (loading && (undone ? notUndone : kept) > 0)
      return <LoadingState shape="list" rows={2} label="Loading notes" />;
    return null;
  }
  return (
    <Stack as="section" gap={2} aria-labelledby={id}>
      <SectionHeading
        id={id}
        label={undone ? 'Not changed back' : 'Not changed'}
      />
      <ExceptionRows
        names={rename}
        notes={notes}
        workspaceId={workspaceId}
        done
      />
      {failure === '' ? null : (
        <Notice tone="problem" message={failure}>
          <Button
            variant="secondary"
            size="compact"
            onClick={() => setAttempt((count) => count + 1)}
          >
            Try again
          </Button>
        </Notice>
      )}
      {next === null || failure !== '' ? null : (
        <div>
          <Button
            variant="secondary"
            size="compact"
            disabled={loading}
            onClick={() => setCursor(next)}
          >
            Show more notes
          </Button>
        </div>
      )}
    </Stack>
  );
}
