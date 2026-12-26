import { useEffect, useState } from 'react';
import { useSession } from '../../app/session.ts';
import { useLocalStore } from '../../app/store.ts';
import { useWorkspace } from '../../app/workspace.ts';
import { createCoalescedRead } from '../../lib/coalesced-read.ts';
import { baseNameOf, displayNoteName } from '../../lib/note-name.ts';
import { changesFiles } from '../../lib/workspace-files.ts';
import { useFiles } from '../../shell/files-context.ts';
import type { SourceNote } from './note-source.ts';

/** The path of a note of another workspace, which the page does not list. */
function useOtherPath({ workspaceId, fileId }: SourceNote) {
  const { store } = useLocalStore();
  const accountId = useSession().account?.accountId;
  const { state } = useWorkspace();
  const isOther = state.status === 'ready' && state.workspaceId !== workspaceId;
  const [found, setFound] = useState<{ fileId: string; path: string }>();
  useEffect(() => {
    if (!isOther || !store || !accountId) return;
    let stopped = false;
    const read = createCoalescedRead(async () => {
      const all = await store.readWorkspaceFiles(accountId, workspaceId, [
        fileId,
      ]);
      const [file] = all.files;
      if (!stopped && file) setFound({ fileId, path: file.path });
    });
    read.ask();
    const unsubscribe = store.subscribe((change) => {
      if (
        change.accountId === accountId &&
        change.workspaceId === workspaceId &&
        (change.fileId ?? fileId) === fileId &&
        changesFiles(change)
      )
        read.ask();
    });
    return () => {
      stopped = true;
      read.stop();
      unsubscribe();
    };
  }, [isOther, store, accountId, workspaceId, fileId]);
  return found?.fileId === fileId ? found.path : undefined;
}

/** The name of the note of a task, for a note that this device has. */
export function NoteSourceName({ note }: { note: SourceNote }) {
  const { fileId } = note;
  const otherPath = useOtherPath(note);
  const path =
    useFiles().notes.find((item) => item.fileId === fileId)?.path ?? otherPath;
  return (
    <span className="truncate">
      {path ? displayNoteName(baseNameOf(path)) : 'Note'}
    </span>
  );
}
