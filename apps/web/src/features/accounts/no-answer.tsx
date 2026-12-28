import type { ReactNode } from 'react';
import { Button, Notice, Stack } from '@tidynotebook/ui';

/**
 * What a page before a session shows when the server gives no answer. It stays
 * while the page asks again, so the frame around it does not move.
 */
export function NoAnswer({
  failure,
  onTryAgain,
}: {
  readonly failure: {
    readonly message: string;
    /** Whether the page asks again now. */
    readonly reading?: boolean;
  };
  readonly onTryAgain: () => void;
}): ReactNode {
  return (
    <Stack gap={3} as="div">
      <Notice tone="problem" message={failure.message} />
      <Button disabled={failure.reading === true} onClick={onTryAgain}>
        Try again
      </Button>
    </Stack>
  );
}
