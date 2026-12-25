import {
  useCallback,
  useEffect,
  useState,
  type Dispatch,
  type ReactNode,
  type SetStateAction,
} from 'react';
import { useNavigate } from 'react-router';
import { listPublishedLinks } from '@tidynotebook/api-client';
import { Button, Toast } from '@tidynotebook/ui';
import { useSyncState } from '../app/sync.ts';
import { useWorkspaceRole } from '../app/workspace.ts';
import { useDeleteNotice } from '../features/trash/delete-notice-context.ts';
import { closedFolderMessage } from '../features/publishing/publishing.ts';
import { publishedLinksTitle } from '../features/publishing/published-links-title.ts';

const noticeMs = 8000;
/** A change starts its upload in this time, so "in step" means that it ended. */
const uploadStartMs = 1500;

/**
 * Says that the link to one of these folders closed.
 *
 * It waits for the notice of Trash, which offers **Restore** at the same place.
 * A restore opens the link again, and then there is nothing to say.
 */
export function ClosedLinksToast({
  workspaceId,
  folders,
  setFolders,
}: {
  readonly workspaceId: string;
  readonly folders: readonly string[];
  readonly setFolders: Dispatch<SetStateAction<readonly string[]>>;
}): ReactNode {
  const navigate = useNavigate();
  const isInStep = useSyncState().state.kind === 'in-step';
  const inTrash = useDeleteNotice().notice !== null;
  const [told, setTold] = useState<{
    readonly message: string;
    readonly folders: readonly string[];
  } | null>(null);
  const [held, setHeld] = useState(false);
  const role = useWorkspaceRole(workspaceId);
  const mayPublish = role === 'owner' || role === 'admin';
  const hide = useCallback(() => {
    setTold(null);
    setHeld(false);
  }, []);
  const settle = useCallback(
    (settled: readonly string[]) => {
      hide();
      setFolders((now) => now.filter((folder) => !settled.includes(folder)));
    },
    [hide, setFolders],
  );

  useEffect(() => {
    if (inTrash) hide();
    if (!isInStep || inTrash || !mayPublish) return;
    let cancelled = false;
    const timer = window.setTimeout(() => {
      void listPublishedLinks({ path: { workspaceId } })
        .then(({ data }) =>
          closedFolderMessage(data?.links ?? [], folders, Date.now()),
        )
        .catch(() => null)
        .then((found) => {
          if (cancelled) return;
          if (found === null) settle(folders);
          else setTold({ message: found, folders });
        });
    }, uploadStartMs);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [isInStep, inTrash, mayPublish, folders, workspaceId, hide, settle]);

  useEffect(() => {
    if (told === null || held) return;
    const timer = window.setTimeout(() => settle(told.folders), noticeMs);
    return () => window.clearTimeout(timer);
  }, [told, held, settle]);

  if (told === null) return null;
  const close = (): void => settle(told.folders);
  return (
    <Toast
      message={told.message}
      onDismiss={close}
      onFocus={() => setHeld(true)}
      onBlur={() => setHeld(false)}
      onPointerEnter={(event) => setHeld(event.pointerType !== 'touch')}
      onPointerLeave={() => setHeld(false)}
    >
      <Button
        variant="secondary"
        size="compact"
        onClick={() => {
          close();
          void navigate(`/w/${workspaceId}/published`);
        }}
      >
        {publishedLinksTitle}
      </Button>
    </Toast>
  );
}
