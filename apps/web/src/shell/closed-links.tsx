import {
  lazy,
  Suspense,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { useFiles } from './files-context.ts';
import { filledFolders } from './filled-folders.ts';

const ClosedLinksToast = lazy(() =>
  import('./closed-links-toast.tsx').then(
    (part) => ({ default: part.ClosedLinksToast }),
    // Published links states the closed link too.
    () => ({ default: () => null }),
  ),
);

/**
 * Tells a person who can publish that a folder link closed, because another
 * note came in a folder that its notes left. It asks the server only after a
 * change that can close a link.
 */
export function ClosedLinks({
  workspaceId,
}: {
  readonly workspaceId: string;
}): ReactNode {
  const { notes, shown } = useFiles();
  const before = useRef<ReadonlyMap<string, string> | null>(null);
  const [filled, setFilled] = useState<readonly string[]>([]);
  useEffect(() => {
    if (!shown) return;
    const found =
      before.current === null ? [] : filledFolders(before.current, notes);
    before.current = new Map(notes.map(({ fileId, path }) => [fileId, path]));
    if (found.length > 0) setFilled((now) => [...new Set([...now, ...found])]);
  }, [notes, shown]);

  return filled.length === 0 ? null : (
    <Suspense>
      <ClosedLinksToast
        workspaceId={workspaceId}
        folders={filled}
        setFolders={setFilled}
      />
    </Suspense>
  );
}
