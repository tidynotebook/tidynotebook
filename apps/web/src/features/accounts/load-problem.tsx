import type { ReactNode } from 'react';
import { Button, Notice, Stack } from '@tidynotebook/ui';
import { SettingRow } from './settings-section.tsx';

/** Why a list of the settings did not load, with a button to read it again. */
export function LoadProblem({
  message,
  onRetry,
}: {
  /** An empty text shows nothing. */
  readonly message: string;
  readonly onRetry: () => void;
}): ReactNode {
  return message === '' ? null : (
    <Stack gap={2}>
      <Notice tone="problem" message={message} />
      <SettingRow label={null}>
        <Button variant="secondary" onClick={onRetry}>
          Try again
        </Button>
      </SettingRow>
    </Stack>
  );
}
