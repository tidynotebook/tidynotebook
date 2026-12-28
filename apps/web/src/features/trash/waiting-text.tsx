import {
  Button,
  CopyIcon,
  Inline,
  Notice,
  PreviewBlock,
  Stack,
} from '@tidynotebook/ui';
import { useState, type ReactNode } from 'react';
import type { LocalStore } from '@tidynotebook/sync';
import { useLocalQuery } from '../../local-query.ts';
import { copyText } from '../../platform.ts';

/** The text of a note in Trash with words that only this device holds. */
export function WaitingText({
  store,
  accountId,
  workspaceId,
  fileId,
}: {
  readonly store: LocalStore | null;
  readonly accountId: string | null;
  readonly workspaceId: string;
  readonly fileId: string;
}): ReactNode {
  const text = useLocalQuery<string | null>(
    store,
    accountId,
    workspaceId,
    async (activeStore, activeAccount, activeWorkspace) => {
      const words = await import('../../lib/trash-words.ts');
      return words.readTrashWords(
        activeStore,
        activeAccount,
        activeWorkspace,
        fileId,
      );
    },
    null,
  ).value;
  const [copy, setCopy] = useState<{ text: string; done: boolean } | null>(
    null,
  );
  if (text === null) return null;
  const copied = copy?.text === text ? copy.done : null;
  return (
    <Stack gap={2} as="section" aria-label="Text that was not sent">
      <p className="m-0 text-body">
        This device has text that was not sent. It stays here, and it goes into
        the note when somebody restores it.
      </p>
      <PreviewBlock className="max-h-96" aria-label="Text of the note">
        {text}
      </PreviewBlock>
      {copied === false ? (
        <Notice
          tone="problem"
          message="The text was not copied. Select the text and copy it."
        />
      ) : null}
      <Inline as="div">
        <Button
          variant="secondary"
          size="compact"
          icon={<CopyIcon />}
          onClick={() => {
            void copyText(text).then((done) => setCopy({ text, done }));
          }}
          doneText={copied === true ? 'Copied' : undefined}
        >
          Copy text
        </Button>
      </Inline>
    </Stack>
  );
}
