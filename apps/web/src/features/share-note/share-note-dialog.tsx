/** Gives the words or the file of a note to another app of this device. */
import { useEffect, useState, type ReactNode } from 'react';
import {
  Button,
  Dialog,
  DialogBody,
  DialogFooter,
  Notice,
  Segment,
  SegmentedControl,
} from '@tidynotebook/ui';
import { shareContent } from '../../lib/share-content.ts';
import { canShare } from '../../platform.ts';
import {
  noteHtmlFile,
  noteMessageOf,
  noteNameOf,
  type NoteCopyInput,
} from './note-copies.ts';

const titleId = 'share-note-title';

type Kind = 'text' | 'file';
type Ready = { readonly data: ShareData; readonly left: string };

const about: Readonly<Record<Kind, string>> = {
  text: 'The words of the note, for a message. Pictures stay out.',
  file: 'One HTML file with the look and the pictures of the note. It opens in each browser.',
};

const lookEveryMs = 1000;

const isSameNote = (
  held: Pick<NoteCopyInput, 'text' | 'path'> | null,
  now: Pick<NoteCopyInput, 'text' | 'path'>,
): boolean => held?.text === now.text && held.path === now.path;

const takesFiles = (): boolean =>
  canShare({ files: [new File([''], 'note.html', { type: 'text/html' })] });

async function prepared(
  kind: Kind,
  note: NoteCopyInput,
  signal: AbortSignal,
): Promise<Ready> {
  if (kind === 'file') {
    const { file, left } = await noteHtmlFile(note, signal);
    return { data: { files: [file] }, left };
  }
  return {
    data: { title: noteNameOf(note.path), text: await noteMessageOf(note) },
    left: '',
  };
}

export function ShareNoteDialog({
  open,
  onClose,
  readNote,
}: {
  readonly open: boolean;
  readonly onClose: () => void;
  readonly readNote: () => NoteCopyInput;
}): ReactNode {
  const [kind, setKind] = useState<Kind>('text');
  const [ready, setReady] = useState<Ready | null>(null);
  const [problem, setProblem] = useState('');
  const [attempt, setAttempt] = useState(0);
  const [isSharing, setSharing] = useState(false);
  const [note, setNote] = useState<NoteCopyInput | null>(null);

  // Another person can change the note while the dialog is open. The copy
  // follows when the text is the same for one interval.
  useEffect(() => {
    if (!open) return;
    let seen = readNote();
    setNote(seen);
    const timer = window.setInterval(() => {
      const now = readNote();
      if (isSameNote(now, seen))
        setNote((held) => (isSameNote(held, now) ? held : now));
      seen = now;
    }, lookEveryMs);
    return () => {
      window.clearInterval(timer);
      setNote(null);
    };
  }, [open, readNote]);

  useEffect(() => {
    if (note === null) return;
    const request = new AbortController();
    setReady(null);
    setProblem('');
    prepared(kind, note, request.signal).then(
      (content) => {
        if (!request.signal.aborted) setReady(content);
      },
      () => {
        if (!request.signal.aborted)
          setProblem('Could not prepare this note. Try again.');
      },
    );
    return () => request.abort();
  }, [kind, note, attempt]);

  const isPreparing = ready === null && problem === '';
  const isEmpty = ready?.data.text === '';
  const share = (): void => {
    if (ready === null) {
      setAttempt(attempt + 1);
      return;
    }
    const now = readNote();
    if (!isSameNote(note, now)) {
      setNote(now);
      return;
    }
    setProblem('');
    setSharing(true);
    void shareContent(ready.data).then((result) => {
      setSharing(false);
      if (result === 'shared') onClose();
      if (result === 'failed')
        setProblem('This device did not share the note. Try again.');
    });
  };

  return (
    <Dialog open={open} onClose={onClose} title="Share note" titleId={titleId}>
      <DialogBody>
        {takesFiles() ? (
          <SegmentedControl label="What to share">
            <Segment pressed={kind === 'text'} onClick={() => setKind('text')}>
              Text
            </Segment>
            <Segment pressed={kind === 'file'} onClick={() => setKind('file')}>
              File
            </Segment>
          </SegmentedControl>
        ) : null}
        <p className="text-body text-strong">{about[kind]}</p>
        <span role="status" className="sr-only">
          {isPreparing ? 'Preparing…' : ''}
        </span>
        {ready === null || ready.left === '' ? null : (
          <Notice message={ready.left} />
        )}
        {isEmpty ? <Notice message="This note has no words." /> : null}
        {problem === '' ? null : <Notice tone="problem" message={problem} />}
      </DialogBody>
      <DialogFooter>
        <Button
          onClick={share}
          disabled={isEmpty || isPreparing || isSharing}
          busyText={isPreparing ? 'Preparing' : undefined}
        >
          Share
        </Button>
      </DialogFooter>
    </Dialog>
  );
}
