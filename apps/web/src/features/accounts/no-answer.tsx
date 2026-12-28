import { useState, type ReactNode } from 'react';
import { Button, Notice, Stack } from '@tidynotebook/ui';

/**
 * What a page before a session shows when the server gives no answer. It stays
 * while the page asks again, so the frame around it does not move. The button
 * keeps the focus then, so it is off with `aria-disabled` only.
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
  const reading = failure.reading === true;
  const [wasReading, setWasReading] = useState(reading);
  /** Each failure is a new message, so a screen reader reads it again. */
  const [failures, setFailures] = useState(0);
  if (reading !== wasReading) {
    setWasReading(reading);
    if (!reading) setFailures((count) => count + 1);
  }
  return (
    <Stack gap={3} as="div">
      <Notice key={failures} tone="problem" message={failure.message} />
      <Button
        aria-disabled={reading}
        onClick={() => {
          if (!reading) onTryAgain();
        }}
      >
        Try again
      </Button>
    </Stack>
  );
}
