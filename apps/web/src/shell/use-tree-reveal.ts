import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  type RefObject,
} from 'react';
import { useLocation } from 'react-router';
import type { CreatedFolderReveal } from '../features/folders/created-folder-reveal.ts';
import { folderRowKey } from '../lib/tree-rows.ts';
import { scrollerOf, type RowWindowControl } from './row-window.ts';
import type { SidebarScrollAnchor } from './sidebar-scroll-anchor.ts';

export type FolderRevealControl = {
  readonly request: CreatedFolderReveal | null;
  readonly isCurrent: (request: CreatedFolderReveal) => boolean;
  readonly finish: (request: CreatedFolderReveal) => void;
  readonly cancel: (event?: Event) => void;
};

/**
 * Brings the open note and a new folder into view. A new folder outranks the
 * open note, and a person who scrolls outranks the new folder.
 */
export function useTreeReveal({
  accountId,
  workspaceId,
  openKey,
  indexByKey,
  elements,
  rowsInView,
  folderReveal,
  takeSidebarAnchor,
}: {
  readonly accountId: string | null;
  readonly workspaceId: string;
  /** The row of the note on the screen. */
  readonly openKey: string | null;
  readonly indexByKey: ReadonlyMap<string, number>;
  readonly elements: RefObject<Map<string, HTMLElement>>;
  readonly rowsInView: RowWindowControl;
  readonly folderReveal: FolderRevealControl | undefined;
  readonly takeSidebarAnchor: (() => SidebarScrollAnchor | null) | undefined;
}) {
  const { key: routeKey } = useLocation();
  const { listRef, reveal } = rowsInView;
  const revealedFor = useRef<string | null>(null);
  const list = useRef<HTMLElement | null>(null);
  const attachList = useCallback(
    (element: HTMLElement | null): void => {
      list.current = element;
      listRef(element);
    },
    [listRef],
  );
  const control = useRef(folderReveal);
  control.current = folderReveal;
  const controlled = folderReveal !== undefined;
  useEffect(() => {
    const shown = list.current;
    if (!shown || !controlled) return;
    const scroller = scrollerOf(shown) ?? shown;
    // The parent reads its latest request even before new props commit.
    const manual = (event: Event): void => control.current?.cancel(event);
    const events = ['wheel', 'pointerdown', 'touchstart', 'keydown'] as const;
    for (const event of events)
      scroller.addEventListener(event, manual, {
        capture: true,
        passive: true,
      });
    return () => {
      for (const event of events)
        scroller.removeEventListener(event, manual, true);
      // Strict Mode replays effects with connected DOM. A real removal does not.
      if (!shown.isConnected) control.current?.cancel();
    };
  }, [controlled]);
  useLayoutEffect(() => () => control.current?.request?.pause(), []);

  // The action is already loaded by the dialog. No hook or import is deferred.
  useLayoutEffect(() => {
    const request = folderReveal?.request;
    request?.update({
      accountId,
      workspaceId,
      routeKey,
      list: list.current,
      index: indexByKey.get(folderRowKey(request.path)),
      row: () => elements.current.get(folderRowKey(request.path)),
      reveal,
      isCurrent: (candidate) => control.current?.isCurrent(candidate) === true,
      claim: () => {
        revealedFor.current = openKey;
      },
    });
  });

  // Reveal the open note before painting the new tree. Its row may still
  // be outside the rendered window.
  const openIndex = openKey === null ? undefined : indexByKey.get(openKey);
  useLayoutEffect(() => {
    if (openIndex === undefined || revealedFor.current === openKey) return;
    revealedFor.current = openKey;
    const anchor = takeSidebarAnchor?.();
    const index = anchor ? indexByKey.get(anchor.key) : undefined;
    reveal(
      openIndex,
      anchor && index !== undefined ? { index, top: anchor.top } : undefined,
    );
  }, [openKey, openIndex, indexByKey, reveal, takeSidebarAnchor]);
  return attachList;
}
