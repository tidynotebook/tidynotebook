/** The palette rows for the block at the cursor, and the message of a copy. */
import { Toast } from '@tidynotebook/ui';
import {
  useCallback,
  useEffect,
  useState,
  type ReactNode,
  type RefObject,
} from 'react';
import {
  blockUnitAt,
  repairTable,
  repairTableSpec,
  runBlockAction,
  type EditorView,
} from '@tidynotebook/editor';
import {
  blockCopyMessage,
  blockDeletedMessage,
  blockRows,
  repairTableRow,
} from '../../lib/block-rows.ts';
import { copyNoticeMs } from '../../lib/copy-note.ts';
import type { PaletteAction } from '../../lib/palette-items.ts';
import { copyText } from '../../platform.ts';

export function useBlockActions(
  viewRef: RefObject<EditorView | null>,
  removed: (message: string) => void,
): {
  readonly rows: () => readonly PaletteAction[];
  readonly toast: ReactNode;
} {
  const [notice, setNotice] = useState<{ readonly message: string } | null>(
    null,
  );
  useEffect(() => {
    if (notice === null) return;
    const timer = window.setTimeout(() => setNotice(null), copyNoticeMs);
    return () => window.clearTimeout(timer);
  }, [notice]);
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
        delete: () => {
          if (viewRef.current === null) return;
          const noun = runBlockAction(viewRef.current, 'delete');
          if (noun !== null) removed(blockDeletedMessage(noun));
        },
      },
    );
    return repairTableSpec(state) === null ? blocks : [repair, ...blocks];
  }, [viewRef, removed]);
  return {
    rows,
    toast:
      notice === null ? null : (
        <Toast message={notice.message} onDismiss={() => setNotice(null)} />
      ),
  };
}
