import { createContext, useContext } from 'react';

export const Surface = createContext(false),
  Row = createContext(false);

/** The body keeps one group gap below the header and above its bottom edge. */
export function settingsContentClassName(): string {
  return 'py-6 narrow-coarse:py-4';
}

export function useSettingsSurface(): boolean {
  return useContext(Surface);
}

export function useSettingsRowActions(): boolean {
  return useContext(Row);
}
