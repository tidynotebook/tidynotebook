import { loadDialogHelpers } from '@tidynotebook/ui';

/** Loads the old Settings routes, which the frame chunk owns. */
export function loadLegacySettings() {
  return import('./legacy-settings.tsx');
}

export const loadSettingsLoading = () => import('./settings-loading.tsx');

type Settings = typeof import('../features/accounts/account-settings.tsx');
let settings: Settings | undefined;

/** The code of Settings, when it is there already. */
export const loadedSettings = () => settings?.SettingsModal;

export const preloadSettings = async (): Promise<Settings> => {
  void loadSettingsLoading().catch(() => {});
  const [code] = await Promise.all([
    import('../features/accounts/account-settings.tsx'),
    loadDialogHelpers(),
  ]);
  settings = code;
  return code;
};
