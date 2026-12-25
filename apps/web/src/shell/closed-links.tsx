import {
  lazy,
  Suspense,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { useWorkspaceRole } from '../app/workspace.ts';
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
  const role = useWorkspaceRole(workspaceId);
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

  if (gone.length === 0 || (role !== 'owner' && role !== 'admin')) return null;
  return (
    <Suspense>
      <ClosedLinksToast
        workspaceId={workspaceId}
        folders={gone}
        onDone={(told) =>
          setGone((now) => now.filter((folder) => !told.includes(folder)))
        }
      />
    </Suspense>
  );
}
