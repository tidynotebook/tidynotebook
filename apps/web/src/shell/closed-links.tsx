import {
  lazy,
  Suspense,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { useFiles } from './files-context.ts';

const ClosedLinksToast = lazy(() =>
  import('./closed-links-toast.tsx').then(
    (part) => ({ default: part.ClosedLinksToast }),
    // Published links states the closed link too.
    () => ({ default: () => null }),
  ),
);

/**
 * Tells a person who can publish that a folder link closed, because the notes
 * left the folder. It asks the server only after a folder left the tree.
 */
export function ClosedLinks({
  workspaceId,
}: {
  readonly workspaceId: string;
}): ReactNode {
  const { folders, shown } = useFiles();
  const before = useRef<readonly string[]>([]);
  const [gone, setGone] = useState<readonly string[]>([]);
  useEffect(() => {
    if (!shown) return;
    const held = new Set(folders);
    const left = before.current.filter((folder) => !held.has(folder));
    before.current = folders;
    if (left.length > 0) setGone((now) => [...new Set([...now, ...left])]);
  }, [folders, shown]);

  return gone.length === 0 ? null : (
    <Suspense>
      <ClosedLinksToast
        workspaceId={workspaceId}
        folders={gone}
        setFolders={setGone}
      />
    </Suspense>
  );
}
