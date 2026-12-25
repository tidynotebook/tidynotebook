import type { ReactNode } from 'react';
import { sectionOf, settingsSections } from '../../lib/page-sections.ts';
import { SettingActionRow, SettingsSection } from './settings-section.tsx';

const help =
  'Markdown, text, Word, HTML and image files, and exports of Notion, Evernote, Bear and Google Keep. You see what comes in before anything changes.';

export function ImportSettings({
  onImport,
}: {
  /** Without it, the person can only read the workspace. */
  readonly onImport: (() => void) | undefined;
}): ReactNode {
  return (
    <SettingsSection
      section={sectionOf(settingsSections, 'import')}
      grouped
      rows
      description={help}
    >
      <SettingActionRow
        label="Import notes…"
        actionLabel="Import"
        help={
          onImport === undefined
            ? 'You can read this workspace, but you cannot add notes to it.'
            : help
        }
        disabled={onImport === undefined}
        onClick={() => onImport?.()}
      />
    </SettingsSection>
  );
}
