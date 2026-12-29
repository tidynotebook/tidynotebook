import type { ReactNode } from 'react';

/**
 * The text below the title of a Settings page. On a phone with large text a
 * long one scrolls, so the form below it keeps its room.
 */
export function SettingsDescription({
  text,
}: {
  readonly text: string | undefined;
}): ReactNode {
  return text === undefined ? null : (
    <p className="text-secondary text-muted max-lg:max-h-sheet-description max-lg:overflow-y-auto">
      {text}
    </p>
  );
}
