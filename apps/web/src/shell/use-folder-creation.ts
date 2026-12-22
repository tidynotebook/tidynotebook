import { useCallback, useLayoutEffect, useRef, useState } from 'react';
import type {
  CreatedFolderReveal,
  CreatedFolderRevealOwner,
  CreateFolderReveal,
} from '../features/folders/created-folder-reveal.ts';
import { ancestorFolders } from '../lib/note-list.ts';

/** Owns the one creation intent until this tree finishes or cancels it. */
export function useFolderCreation(
  owner: CreatedFolderRevealOwner,
  addEmptyFolder: (folder: string) => void,
  openFolder: (folder: string) => void,
  selectFolder: (folder: string) => void,
) {
  const currentOwner = useRef(owner);
  currentOwner.current = owner;
  const latest = useRef<CreatedFolderReveal | null>(null);
  const [request, setRequest] = useState<CreatedFolderReveal | null>(null);
  const clear = useCallback((done: CreatedFolderReveal): void => {
    if (latest.current !== done) return;
    latest.current = null;
    done.cancel();
    setRequest((current) => (current === done ? null : current));
  }, []);
  useLayoutEffect(() => {
    const previous = latest.current;
    if (previous !== null && previous.owner !== owner) clear(previous);
  }, [owner, clear]);
  const isCurrent = useCallback(
    (candidate: CreatedFolderReveal): boolean =>
      currentOwner.current === owner &&
      candidate.owner === owner &&
      latest.current === candidate,
    [owner],
  );
  const finish = useCallback(
    (done: CreatedFolderReveal): void => {
      if (done.owner === owner) clear(done);
    },
    [owner, clear],
  );
  const cancel = useCallback(
    (event?: Event): void => {
      const pending = latest.current;
      if (pending?.owner !== owner) return;
      if (event) pending.manual(event);
      else clear(pending);
    },
    [owner, clear],
  );
  const reveal = useCallback(
    (folder: string, createReveal: CreateFolderReveal): void => {
      for (const above of ancestorFolders(folder)) openFolder(above);
      selectFolder(folder);
      openFolder(folder);
      if (currentOwner.current !== owner || owner.accountId === null) return;
      latest.current?.cancel();
      const next = createReveal(owner, folder, finish);
      latest.current = next;
      setRequest(next);
    },
    [owner, openFolder, selectFolder, finish],
  );
  const onCreated = (
    folder: string,
    createReveal: CreateFolderReveal,
  ): void => {
    addEmptyFolder(folder);
    reveal(folder, createReveal);
  };
  return {
    request: request?.owner === owner ? request : null,
    isCurrent,
    finish,
    cancel,
    onCreated,
    reveal,
  };
}
