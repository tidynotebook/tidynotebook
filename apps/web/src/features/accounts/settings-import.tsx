import type { ReactNode } from 'react';
import { sectionOf, settingsSections } from '../../lib/page-sections.ts';
import { SettingActionRow, SettingsSection } from './settings-section.tsx';

const help =
  'Markdown files, text files, images, folders and ZIP files. You see what comes in before anything changes.';

export function ImportSettings({
  onImport,
}: {
  readonly onImport: () => void;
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
        help={help}
        onClick={onImport}
      />
    </SettingsSection>
  );
}
