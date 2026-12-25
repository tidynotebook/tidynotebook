import type { ReactNode } from 'react';
import type { SettingsSectionKey } from '../../lib/page-sections.ts';
import { ApiKeySettings } from './api-keys.tsx';
import { ConnectedAppSettings } from './connected-apps.tsx';
import { ReadOnlyFolderSettings } from './read-only-folders.tsx';

/** The sections about what works with the notes besides the person. */
export const appAccessSections = {
  'api-keys': <ApiKeySettings />,
  'connected-apps': <ConnectedAppSettings />,
  'read-only-folders': <ReadOnlyFolderSettings />,
} satisfies Partial<Record<SettingsSectionKey, ReactNode>>;
