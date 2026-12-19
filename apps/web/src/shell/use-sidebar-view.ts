import {
  type SidebarView,
  parseSidebarView,
  sidebarViewStorageKey,
} from '../lib/sidebar-view.ts';
import { useState, useCallback } from 'react';

/** The view of the sidebar on this device, kept across reloads. */
export function useSidebarView(): readonly [
  SidebarView,
  (view: SidebarView) => void,
] {
  const [view, setView] = useState<SidebarView>(() => {
    try {
      return parseSidebarView(
        window.localStorage.getItem(sidebarViewStorageKey),
      );
    } catch {
      return parseSidebarView(null);
    }
  });
  const choose = useCallback((next: SidebarView): void => {
    setView(next);
    try {
      window.localStorage.setItem(sidebarViewStorageKey, next);
    } catch {
      // The sidebar still works when browser preference storage fails.
    }
  }, []);
  return [view, choose] as const;
}
