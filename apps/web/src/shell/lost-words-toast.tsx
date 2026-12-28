import { useState, type ReactNode } from 'react';
import { Button, Toast } from '@tidynotebook/ui';
import { dropLostWords, type LostWords } from '../lib/note-typing.ts';
import { copyText } from '../platform.ts';

const shownLength = 80;

/** Shows the words that a person typed for a note that did not open. */
export function LostWordsToast({
  lost,
  isHere,
}: {
  readonly lost: LostWords;
  readonly isHere: boolean;
}): ReactNode {
  const { problem, words } = lost;
  const [copied, setCopied] = useState('');
  const shown = words.trim();
  const isLong = shown.length > shownLength;
  const start = isLong ? `${shown.slice(0, shownLength).trim()}…` : shown;
  return (
    <Toast
      message={
        shown === ''
          ? problem
          : `${problem} Your next New note${isHere ? '' : ' in the other workspace'} gets these words: “${start}”.`
      }
      onDismiss={() => dropLostWords(lost)}
    >
      {shown === '' ? null : (
        <Button
          size="compact"
          variant="secondary"
          onClick={() =>
            void copyText(words).then((done) => setCopied(done ? words : ''))
          }
          doneText={copied === words && 'Copied'}
        >
          Copy
        </Button>
      )}
    </Toast>
  );
}
