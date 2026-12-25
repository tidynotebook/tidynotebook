import { useEffect, useEffectEvent, useRef, type ReactNode } from 'react';
import { Button, Notice, Stack } from '@tidynotebook/ui';
import { SettingRow } from './settings-section.tsx';

/** How the read of a list goes. */
export type ListLoad = {
  /** Why it failed, or an empty text, which shows nothing. */
  readonly message: string;
  /** The first read of the list did not end yet. */
  readonly waits: boolean;
};

/**
 * Why a list of the settings did not load, with a button to read it again. The
 * return of the connection reads it too, also when it came back before the read
 * failed.
 */
export function LoadProblem({
  message,
  waits,
  onRetry,
}: ListLoad & {
  readonly onRetry: () => void;
}): ReactNode {
  const failed = message !== '';
  const readAgain = useEffectEvent(onRetry);
  const cameBack = useRef(false);
  useEffect(() => {
    if (failed && cameBack.current) readAgain();
    cameBack.current = false;
    if (!failed && !waits) return;
    const onOnline = (): void => {
      if (failed) readAgain();
      else cameBack.current = true;
    };
    window.addEventListener('online', onOnline);
    return () => window.removeEventListener('online', onOnline);
  }, [failed, waits]);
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
