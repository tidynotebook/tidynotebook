import { createContext, useContext, useLayoutEffect } from 'react';

/** The longest time that the lists of a page wait for each other. */
export const listsWaitMs = 1000;

type SettingsLists = {
  readonly isShown: boolean;
  readonly report: (id: string, isRead: boolean) => void;
};

export const SettingsListsContext = createContext<SettingsLists | null>(null);

/**
 * Whether a list of a Settings page waits for the other lists of the page.
 * `isRead` is also true for a list that failed.
 */
export function useWaitsForLists(id: string, isRead: boolean): boolean {
  const lists = useContext(SettingsListsContext);
  const report = lists?.report;
  useLayoutEffect(() => {
    report?.(id, isRead);
    // The others do not wait for a list that goes away.
    return () => report?.(id, true);
  }, [report, id, isRead]);
  return lists !== null && !lists.isShown;
}
