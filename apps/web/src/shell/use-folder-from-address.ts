import { useEffect, useEffectEvent, useRef } from 'react';
import { useLocation } from 'react-router';
import type { CreateFolderReveal } from '../features/folders/created-folder-reveal.ts';

/** The folder that a history entry asks the tree to show, or `null`. */
function folderOfState(state: unknown): string | null {
  return typeof state === 'object' &&
    state !== null &&
    'revealFolder' in state &&
    typeof state.revealFolder === 'string'
    ? state.revealFolder
    : null;
}

/** Shows the folder that the history entry names, one time for each entry. */
export function useFolderFromAddress({
  onNotesPage,
  folders,
  treeShown,
  showTree,
  reveal,
}: {
  onNotesPage: boolean;
  /** Every folder of the tree. */
  folders: readonly string[];
  /** The sidebar shows the notes and not another view. */
  treeShown: boolean;
  showTree: () => void;
  reveal: (folder: string, createReveal: CreateFolderReveal) => void;
}) {
  const location = useLocation();
  const navigation = location.key;
  const folder = onNotesPage ? folderOfState(location.state) : null;
  const shownAt = useRef<string | null>(null);
  const show = useEffectEvent(reveal);
  const openTree = useEffectEvent(showTree);
  useEffect(() => {
    if (
      folder === null ||
      shownAt.current === navigation ||
      !folders.includes(folder)
    )
      return;
    if (!treeShown) {
      openTree();
      return;
    }
    let current = true;
    void import('../features/folders/created-folder-reveal.ts')
      .then(({ createFolderReveal }) => {
        if (!current) return;
        shownAt.current = navigation;
        show(folder, createFolderReveal);
      })
      .catch(() => {});
    return () => {
      current = false;
    };
  }, [folders, folder, navigation, treeShown]);
}
