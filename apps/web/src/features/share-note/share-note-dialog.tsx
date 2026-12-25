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
import { canShare, shareContent } from '../../platform.ts';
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

  useEffect(() => {
    if (!open) return;
    const request = new AbortController();
    setReady(null);
    setProblem('');
    prepared(kind, readNote(), request.signal).then(
      (content) => {
        if (!request.signal.aborted) setReady(content);
      },
      () => {
        if (!request.signal.aborted)
          setProblem('Could not prepare this note. Try again.');
      },
    );
    return () => request.abort();
  }, [open, kind, readNote, attempt]);

  const isEmpty = ready?.data.text === '';
  const share = (): void => {
    if (ready === null) {
      setAttempt(attempt + 1);
      return;
    }
    setProblem('');
    void shareContent(ready.data).then((result) => {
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
        {ready === null || ready.left === '' ? null : (
          <Notice message={ready.left} />
        )}
        {isEmpty ? <Notice message="This note has no words." /> : null}
        {problem === '' ? null : <Notice tone="problem" message={problem} />}
      </DialogBody>
      <DialogFooter>
        <Button
          onClick={share}
          disabled={isEmpty || (ready === null && problem === '')}
        >
          {ready === null && problem === '' ? 'Preparing…' : 'Share'}
        </Button>
      </DialogFooter>
    </Dialog>
  );
}
