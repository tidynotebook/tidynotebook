/** Loads the old Settings routes, which the frame chunk owns. */
export function loadLegacySettings() {
  return import('./legacy-settings.tsx');
}

export const loadSettingsLoading = () => import('./settings-loading.tsx');

export const preloadSettings = () => {
  void loadSettingsLoading().catch(() => {});
  return import('../features/accounts/account-settings.tsx');
};
