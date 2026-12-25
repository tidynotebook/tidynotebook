import { useState, type ReactNode } from 'react';
import { Button, Toast } from '@tidynotebook/ui';
import { dropStrandedWords, type StrandedWords } from '../lib/note-typing.ts';
import { copyText } from '../platform.ts';

const shownLength = 80;

/** Shows the words that a person typed for a note that did not open. */
export function StrandedWordsToast({
  problem,
  words,
}: StrandedWords): ReactNode {
  const [copied, setCopied] = useState('');
  const shown =
    words.length > shownLength
      ? `${words.slice(0, shownLength).trim()}…`
      : words.trim();
  return (
    <Toast
      message={`${problem} The next new note gets your words: “${shown}”.`}
      onDismiss={dropStrandedWords}
    >
      <Button
        size="compact"
        variant="secondary"
        onClick={() =>
          void copyText(words).then((done) => setCopied(done ? words : ''))
        }
      >
        {copied === words ? 'Copied' : 'Copy'}
      </Button>
    </Toast>
  );
}
