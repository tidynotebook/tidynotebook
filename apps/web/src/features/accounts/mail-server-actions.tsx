import { useEffect, useRef, type ReactNode } from 'react';
import { Card } from '@tidynotebook/ui';
import { SettingActionRow } from './settings-section.tsx';

/** The request of the mail form that runs. */
export type MailWork = 'save' | 'test' | 'remove';

/** The actions of a saved mail server. */
export function MailServerActions({
  working,
  changed,
  onTest,
  onRemove,
}: {
  readonly working: MailWork | null;
  /** The form has words that no save has, so a test would not try them. */
  readonly changed: boolean;
  readonly onTest: () => void;
  readonly onRemove: () => void;
}): ReactNode {
  const busy = working !== null;
  const place = useRef<HTMLDivElement>(null);
  // These rows go away with the server. The message then takes the focus, and
  // the empty form is a new one, so it shows no error.
  useEffect(() => {
    const form = place.current?.closest('form');
    return () => {
      form?.reset();
      if (document.activeElement === document.body)
        form?.querySelector<HTMLElement>('[data-form-problem]')?.focus();
    };
  }, []);
  return (
    <Card ref={place} responsive>
      <SettingActionRow
        label="Send a test message"
        actionLabel="Send a test message"
        busy={busy}
        disabled={changed}
        busyText={working === 'test' && 'Sending a test message'}
        onClick={onTest}
      />
      <SettingActionRow
        label="Remove mail server…"
        actionLabel="Remove mail server"
        danger
        busy={busy}
        busyText={working === 'remove' && 'Removing the mail server'}
        onClick={onRemove}
      />
    </Card>
  );
}
