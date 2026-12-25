/** The palette rows for the block at the cursor, and the message of a copy. */
import { Toast } from '@tidynotebook/ui';
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type ReactNode,
  type RefObject,
} from 'react';
import {
  blockUnitAt,
  repairTable,
  repairTableSpec,
  runBlockAction,
  textToMove,
  type EditorView,
} from '@tidynotebook/editor';
import {
  blockCopyMessage,
  blockDeletedMessage,
  blockRows,
  notReadMessage,
  repairTableRow,
} from '../../lib/block-rows.ts';
import { copyNoticeMs, movedNoticeMs } from '../../lib/copy-note.ts';
import type { PaletteAction } from '../../lib/palette-items.ts';
import type { LocalStore } from '@tidynotebook/sync';
import { copyText } from '../../platform.ts';
import { moveToNewNote } from '../notes/move-to-new-note.ts';
import { OpenNote } from './open-moved-note.tsx';

export function useBlockActions(
  viewRef: RefObject<EditorView | null>,
  source: {
    readonly store: LocalStore;
    readonly accountId: string;
    readonly workspaceId: string;
  },
  pathRef: { readonly current: string },
  removed: (message: string, path?: string) => void,
): {
  readonly rows: () => readonly PaletteAction[];
  readonly toast: ReactNode;
} {
  const { store, accountId, workspaceId } = source;
  const [notice, setNotice] = useState<{
    readonly message: string;
    readonly path?: string | undefined;
  } | null>(null);
  const isMoving = useRef(false);
  useEffect(() => {
    if (notice === null) return;
    const timer = window.setTimeout(
      () => setNotice(null),
      notice.path === undefined ? copyNoticeMs : movedNoticeMs,
    );
    return () => window.clearTimeout(timer);
  }, [notice]);
  const move = useCallback(async (): Promise<void> => {
    const view = viewRef.current;
    const moving = view === null ? null : textToMove(view);
    if (isMoving.current) return;
    if (moving === null) {
      setNotice({ message: notReadMessage });
      return;
    }
    isMoving.current = true;
    const outcome = await moveToNewNote(store, {
      accountId,
      workspaceId,
      path: pathRef.current,
      moving: {
        text: moving.text,
        replace: (link) => viewRef.current === view && moving.replace(link),
      },
    }).finally(() => {
      isMoving.current = false;
    });
    const { message, fileId, isMoved } = outcome;
    const path =
      fileId === null ? undefined : `/w/${workspaceId}/notes/${fileId}`;
    if (isMoved) removed(message, path);
    else setNotice({ message, path });
  }, [store, accountId, workspaceId, viewRef, pathRef, removed]);
  const rows = useCallback((): readonly PaletteAction[] => {
    const state = viewRef.current?.state;
    const unit = state === undefined ? null : blockUnitAt(state);
    if (state === undefined || unit === null) return [];
    const repair = repairTableRow(() => {
      if (viewRef.current !== null) repairTable(viewRef.current);
    });
    const blocks = blockRows(
      { noun: unit.noun, canDuplicate: unit.duplicate !== null },
      state.readOnly,
      {
        copy: () => {
          const now =
            viewRef.current === null
              ? null
              : blockUnitAt(viewRef.current.state);
          if (now === null) return;
          void copyText(now.text).then((copied) =>
            setNotice({ message: blockCopyMessage(now.noun, copied) }),
          );
        },
        duplicate: () => {
          if (viewRef.current !== null)
            runBlockAction(viewRef.current, 'duplicate');
        },
        move: () => void move(),
        delete: () => {
          if (viewRef.current === null) return;
          const noun = runBlockAction(viewRef.current, 'delete');
          if (noun !== null) removed(blockDeletedMessage(noun));
        },
      },
    );
    return repairTableSpec(state) === null ? blocks : [repair, ...blocks];
  }, [viewRef, move, removed]);
  return {
    rows,
    toast:
      notice === null ? null : (
        <Toast message={notice.message} onDismiss={() => setNotice(null)}>
          {notice.path !== undefined && <OpenNote path={notice.path} />}
        </Toast>
      ),
  };
}
