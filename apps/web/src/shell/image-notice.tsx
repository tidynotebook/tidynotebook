/**
 * The images that are in no note, when the screen does not show their note.
 * The frame loads it after the start.
 */
import {
  useEffect,
  useLayoutEffect,
  useRef,
  useSyncExternalStore,
  type ReactNode,
} from 'react';
import type { LocalStore } from '@tidynotebook/sync';
import { useRequestSync } from '../app/sync.ts';
import { useWorkspace } from '../app/workspace.ts';
import { ImageNotices } from '../features/editor/image-notices.tsx';
import { imageQueue, imageSourceOf } from '../features/editor/image-queue.ts';
import { baseNameOf, displayNoteName } from '../lib/note-name.ts';
import type { FilesValue } from './files-context.ts';

export function ImageNotice({
  store,
  accountId,
  notes,
}: {
  readonly store: LocalStore;
  readonly accountId: string;
  /** The notes of the workspace, whose names can be newer. */
  readonly notes: FilesValue['notes'];
}): ReactNode {
  const { images, shown } = useSyncExternalStore(
    imageQueue.subscribe,
    imageQueue.state,
  );
  const requestSync = useRequestSync();
  const live = useRef(requestSync);
  live.current = requestSync;
  useEffect(() => {
    const source = imageSourceOf(store, () => live.current());
    imageQueue.findLeft(source, accountId).catch(() => {
      // A page that cannot read its storage shows only its own images.
    });
  }, [store, accountId]);
  const { state: workspaces } = useWorkspace();
  useLayoutEffect(() => {
    if (workspaces.status !== 'ready') return;
    const onlyReads = workspaces.workspaces
      .filter(({ role }) => role === 'viewer')
      .map(({ workspaceId }) => workspaceId);
    imageQueue.setOnlyReads(new Set(onlyReads));
  }, [workspaces]);
  const leftWorkspace = (id: string): boolean =>
    workspaces.status === 'ready' &&
    workspaces.workspaces.every(({ workspaceId }) => workspaceId !== id);
  const elsewhere = images.flatMap((image) => {
    const { note } = image;
    if (note.accountId !== accountId || shown.has(note.fileId)) return [];
    // Without the workspace, a second try gives the same answer. The file stays
    // on the device, because the access can come back.
    const canRetry = image.canRetry && !leftWorkspace(note.workspaceId);
    const path = notes.find(({ fileId }) => fileId === note.fileId)?.path;
    if (path === undefined) return { ...image, canRetry };
    const name = displayNoteName(baseNameOf(path));
    return { ...image, canRetry, note: { ...note, name } };
  });
  return <ImageNotices images={elsewhere} inNote={false} />;
}
