import { useEffect, useRef, useState, type ReactNode } from 'react';
import { readTag } from '@tidynotebook/markdown';
import {
  FormProblem,
  Button,
  Dialog,
  DialogBody,
  DialogFooter,
  Form,
  LoadingState,
  SectionHeading,
  Stack,
  TextField,
} from '@tidynotebook/ui';
import { displayNoteName } from '../../lib/note-name.ts';
import { noteCount } from '../../lib/note-count.ts';
import {
  joinText,
  newNameProblem,
  noRoomText,
  type PreviewSum,
} from '../../lib/tag-rename.ts';
import { ExceptionRows } from './rename-exceptions.tsx';
import { useRenamePreview } from './use-rename-preview.ts';
import type { TagRenames } from './use-tag-renames.ts';

const mostExceptions = 5;
/** The rest after the last key press, before the name gets a problem. */
const typingMs = 1000;

function PreviewText({
  sum,
  from,
  to,
  workspaceId,
}: {
  readonly sum: PreviewSum;
  readonly from: string;
  readonly to: string;
  readonly workspaceId: string;
}): ReactNode {
  const { all, notes, places, complete, exceptions } = sum;
  const joins = joinText(sum, from, to);
  if (sum.notesToRead > 0)
    return (
      <p className="m-0 text-body text-muted" role="status">
        The server still reads the tags of your notes. This can take a moment.
      </p>
    );
  return (
    <Stack gap={4}>
      <div role="status">
        <p className="m-0 text-body text-strong">
          {complete
            ? `${noteCount(notes)} will change, in ${places === 1 ? '1 place' : `${places.toLocaleString('en')} places`}.`
            : `${noteCount(all)} to check. You can start now.`}
        </p>
        {joins === null ? null : (
          <p className="m-0 text-secondary text-muted">{joins}</p>
        )}
      </div>
      {sum.examples.length === 0 ? null : (
        <Stack as="section" gap={2} aria-labelledby="rename-examples">
          <SectionHeading id="rename-examples" label="Examples" />
          <Stack as="ul" gap={3} pad={0} className="list-none">
            {sum.examples.map(({ fileId, path, before, after }) => (
              <li key={fileId} className="min-w-0">
                <p className="m-0 truncate text-secondary text-muted">
                  {displayNoteName(path)}
                </p>
                <p className="m-0 break-words text-body text-muted">
                  <span className="sr-only">Before: </span>
                  <del className="no-underline">{before}</del>
                </p>
                <p className="m-0 break-words text-body text-strong">
                  <span className="sr-only">After: </span>
                  <ins className="no-underline">{after}</ins>
                </p>
              </li>
            ))}
          </Stack>
        </Stack>
      )}
      {exceptions.length === 0 ? null : (
        <Stack as="section" gap={2} aria-labelledby="rename-stays">
          <SectionHeading
            id="rename-stays"
            label={`${noteCount(exceptions.length)} cannot change fully`}
          />
          <ExceptionRows
            names={{ from, to }}
            notes={exceptions.slice(0, mostExceptions)}
            workspaceId={workspaceId}
          />
          {exceptions.length > mostExceptions ? (
            <p className="m-0 text-secondary text-muted">
              After the rename, the page Tags shows all these notes.
            </p>
          ) : null}
        </Stack>
      )}
    </Stack>
  );
}

/** What keeps the rename from its start. */
function RenameProblem({
  renames: { online, open },
  hasRoom,
  failures,
}: {
  readonly renames: TagRenames;
  readonly hasRoom: boolean;
  readonly failures: readonly string[];
}): ReactNode {
  const failure =
    failures.find((text) => text !== '') ?? (hasRoom ? '' : noRoomText);
  if (failure !== '') return <FormProblem message={failure} />;
  return (
    <FormProblem
      tone="info"
      message={
        !online
          ? 'Connect to rename a tag.'
          : open === undefined
            ? ''
            : `#${open.from} is renamed now. Wait until that is complete.`
      }
    />
  );
}

/** Asks for the new name of a tag, and shows what the rename would do. */
export function RenameTagDialog({
  from,
  renames,
  workspaceId,
  onClose,
}: {
  readonly from: string;
  readonly renames: TagRenames;
  readonly workspaceId: string;
  readonly onClose: () => void;
}): ReactNode {
  const { online, open, start } = renames;
  const [text, setText] = useState(from);
  const [checked, setChecked] = useState(from);
  const [failure, setFailure] = useState('');
  const [starting, setStarting] = useState(false);
  // The same request keeps its identifier, so a lost answer starts one rename.
  const renameId = useRef(crypto.randomUUID());
  const problem = newNameProblem(from, text);
  const to = problem === null ? (readTag(text)?.name ?? null) : null;
  const preview = useRenamePreview(workspaceId, from, to, online);
  const showsProblem = text !== from && text === checked;
  const hasRoom = preview.sum?.enoughStorage ?? true;
  const nothing = preview.sum?.complete === true && preview.sum.notes === 0;

  useEffect(() => {
    const timer = setTimeout(() => setChecked(text), typingMs);
    return () => clearTimeout(timer);
  }, [text]);

  const submit = (): void => {
    setChecked(text);
    if (starting || to === null) return;
    setStarting(true);
    setFailure('');
    void start({ renameId: renameId.current, from, to }).then((refused) => {
      setStarting(false);
      if (refused === null) onClose();
      else setFailure(refused);
    });
  };

  return (
    <Dialog
      open
      onClose={onClose}
      title={`Rename #${from}`}
      titleId="rename-tag-title"
      width="small"
    >
      <Form
        regions
        onSubmit={(event) => {
          event.preventDefault();
          submit();
        }}
      >
        <DialogBody className="h-tag-preview">
          <Stack gap={4}>
            <TextField
              id="rename-tag-name"
              label="New name"
              hint={`The tag changes in all notes of this workspace. Tags below #${from} move along.`}
              value={text}
              error={showsProblem ? (problem ?? '') : ''}
              autoComplete="off"
              autoFocus
              onChange={(value) => {
                setText(value);
                setFailure('');
                renameId.current = crypto.randomUUID();
              }}
            />
            {to === null ? (
              <p className="m-0 text-secondary text-muted">
                The changes show here.
              </p>
            ) : preview.sum === null ? (
              online && preview.failure === '' ? (
                <LoadingState shape="list" rows={2} label="Loading preview" />
              ) : null
            ) : (
              <PreviewText
                sum={preview.sum}
                from={from}
                to={to}
                workspaceId={workspaceId}
              />
            )}
          </Stack>
        </DialogBody>
        <DialogFooter
          problem={
            <RenameProblem
              renames={renames}
              hasRoom={hasRoom}
              failures={[failure, preview.failure]}
            />
          }
        >
          <Button variant="secondary" type="button" onClick={onClose}>
            Cancel
          </Button>
          <Button
            variant="primary"
            type="submit"
            disabled={
              !online ||
              to === null ||
              open !== undefined ||
              nothing ||
              !hasRoom ||
              preview.sum === null ||
              preview.sum.notesToRead > 0
            }
            busyText={starting && 'Renaming'}
          >
            Rename
          </Button>
        </DialogFooter>
      </Form>
    </Dialog>
  );
}
