import { useState, useEffect, useCallback } from 'react';

const openFoldersKey = 'notesapp.open-folders:';

/** Reads the folders a person left open, without trusting the stored shape. */
function readOpenFolders(workspaceId: string): ReadonlySet<string> {
  try {
    const stored = window.localStorage.getItem(
      `${openFoldersKey}${workspaceId}`,
    );
    if (stored === null) return new Set();
    const value: unknown = JSON.parse(stored);
    if (!Array.isArray(value)) return new Set();
    return new Set(value.filter((entry) => typeof entry === 'string'));
  } catch {
    return new Set();
  }
}

/**
 * Which folders of the tree are open, and how to change that.
 *
 * The frame holds one of these and gives it to the sidebar, because an action
 * outside the tree, such as the New folder dialog, must be able to show what
 * it made.
 */
export type OpenFoldersControl = {
  readonly openFolders: ReadonlySet<string>;
  readonly toggleFolder: (path: string) => void;
  readonly openFolder: (path: string) => void;
  /** Puts the whole open set in place, for Expand or Collapse all folders. */
  readonly setOpenFolders: (next: ReadonlySet<string>) => void;
};

/**
 * Keeps the open folders of the tree across refreshes and reloads.
 *
 * The state is a person choice, so a file list change never rewrites it. A
 * folder that the person collapsed stays collapsed when a keystroke changes
 * a local file summary, and it is still collapsed after a page reload.
 */
export function useOpenFolders(workspaceId: string): OpenFoldersControl {
  const [openFolders, setOpenFolders] = useState<ReadonlySet<string>>(() =>
    readOpenFolders(workspaceId),
  );

  useEffect(() => {
    setOpenFolders(readOpenFolders(workspaceId));
  }, [workspaceId]);

  /** Stores the open set so a reload keeps the shape of the tree. */
  const remember = useCallback(
    (next: ReadonlySet<string>): void => {
      try {
        window.localStorage.setItem(
          `${openFoldersKey}${workspaceId}`,
          JSON.stringify([...next]),
        );
      } catch {
        // The tree still works when browser preference storage fails.
      }
    },
    [workspaceId],
  );

  const toggleFolder = useCallback(
    (path: string): void => {
      setOpenFolders((current) => {
        const next = new Set(current);
        if (next.has(path)) next.delete(path);
        else next.add(path);
        remember(next);
        return next;
      });
    },
    [remember],
  );

  const openFolder = useCallback(
    (path: string): void => {
      if (path === '') return;
      setOpenFolders((current) => {
        if (current.has(path)) return current;
        const next = new Set(current);
        next.add(path);
        remember(next);
        return next;
      });
    },
    [remember],
  );

  const replaceOpenFolders = useCallback(
    (next: ReadonlySet<string>): void => {
      remember(next);
      setOpenFolders(next);
    },
    [remember],
  );

  return {
    openFolders,
    toggleFolder,
    openFolder,
    setOpenFolders: replaceOpenFolders,
  };
}
