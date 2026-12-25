import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useNavigate } from 'react-router';
import { listPublishedLinks } from '@tidynotebook/api-client';
import { Button, Toast } from '@tidynotebook/ui';
import { useSyncState } from '../app/sync.ts';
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
  onDone,
}: {
  readonly workspaceId: string;
  readonly folders: readonly string[];
  /** The folders of the message, or the ones that need no message. */
  readonly onDone: (told: readonly string[]) => void;
}): ReactNode {
  const navigate = useNavigate();
  const isInStep = useSyncState().state.kind === 'in-step';
  const inTrash = useDeleteNotice().notice !== null;
  const [told, setTold] = useState<{
    readonly message: string;
    readonly folders: readonly string[];
  } | null>(null);
  const [held, setHeld] = useState(false);
  const done = useRef(onDone);
  useEffect(() => {
    done.current = onDone;
  });

  useEffect(() => {
    if (inTrash) setTold(null);
    if (!isInStep || inTrash) return;
    let cancelled = false;
    const timer = window.setTimeout(() => {
      void listPublishedLinks({ path: { workspaceId } })
        .then(({ data }) =>
          closedFolderMessage(data?.links ?? [], folders, Date.now()),
        )
        .catch(() => null)
        .then((found) => {
          if (cancelled) return;
          if (found === null) done.current(folders);
          else setTold({ message: found, folders });
        });
    }, uploadStartMs);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [isInStep, inTrash, folders, workspaceId]);

  useEffect(() => {
    if (told === null || held) return;
    const timer = window.setTimeout(() => done.current(told.folders), noticeMs);
    return () => window.clearTimeout(timer);
  }, [told, held]);

  if (told === null) return null;
  const close = (): void => onDone(told.folders);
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
