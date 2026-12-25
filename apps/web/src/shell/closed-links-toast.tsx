import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useNavigate } from 'react-router';
import { listPublishedLinks } from '@tidynotebook/api-client';
import { Button, Toast } from '@tidynotebook/ui';
import { useSyncState } from '../app/sync.ts';
import { closedFolderMessage } from '../features/publishing/publishing.ts';
import { publishedLinksTitle } from '../features/publishing/published-links-title.ts';

const noticeMs = 8000;
/** A change starts its upload in this time, so "in step" means that it ended. */
const uploadStartMs = 1500;

/** Says that the link to one of these folders closed. */
export function ClosedLinksToast({
  workspaceId,
  folders,
  onDone,
}: {
  readonly workspaceId: string;
  readonly folders: readonly string[];
  readonly onDone: () => void;
}): ReactNode {
  const navigate = useNavigate();
  const isInStep = useSyncState().state.kind === 'in-step';
  const [message, setMessage] = useState<string | null>(null);
  const [held, setHeld] = useState(false);
  const done = useRef(onDone);
  useEffect(() => {
    done.current = onDone;
  });

  useEffect(() => {
    if (!isInStep) return;
    let cancelled = false;
    const timer = window.setTimeout(() => {
      void listPublishedLinks({ path: { workspaceId } })
        .then(({ data }) =>
          closedFolderMessage(data?.links ?? [], folders, Date.now()),
        )
        .catch(() => null)
        .then((found) => {
          if (cancelled) return;
          if (found === null) done.current();
          else setMessage(found);
        });
    }, uploadStartMs);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [isInStep, folders, workspaceId]);

  useEffect(() => {
    if (message === null || held) return;
    const timer = window.setTimeout(() => done.current(), noticeMs);
    return () => window.clearTimeout(timer);
  }, [message, held]);

  if (message === null) return null;
  return (
    <Toast
      message={message}
      onDismiss={onDone}
      onFocus={() => setHeld(true)}
      onBlur={() => setHeld(false)}
      onPointerEnter={(event) => setHeld(event.pointerType !== 'touch')}
      onPointerLeave={() => setHeld(false)}
    >
      <Button
        variant="secondary"
        size="compact"
        onClick={() => {
          onDone();
          void navigate(`/w/${workspaceId}/published`);
        }}
      >
        {publishedLinksTitle}
      </Button>
    </Toast>
  );
}
