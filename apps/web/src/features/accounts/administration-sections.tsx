import type { ReactNode } from 'react';
import type { SettingsSectionKey } from '../../lib/page-sections.ts';
import { AdministrationSection } from './administration-section.tsx';

/** The pages of Settings for an administrator of the server. */
export const administrationSections = {
  'admin-accounts': (
    <AdministrationSection page="accounts" label="Loading accounts" />
  ),
  'admin-mail': (
    <AdministrationSection page="mail" label="Loading mail settings" />
  ),
  'admin-legal': (
    <AdministrationSection page="legal" label="Loading legal documents" />
  ),
  'admin-reports': (
    <AdministrationSection page="reports" label="Loading reports" />
  ),
} satisfies Partial<Record<SettingsSectionKey, ReactNode>>;
