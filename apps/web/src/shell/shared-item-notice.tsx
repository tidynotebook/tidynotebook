/** Says that an item of another app waits. The frame loads it after the start. */
import { useEffect, useState, type ReactNode } from 'react';
import { useLocation } from 'react-router';
import { Button, Notice } from '@tidynotebook/ui';
import { queryValue } from '../lib/address-query.ts';
import { sharedItemsChanged, sharePath } from '../pwa/app-entries.ts';
import { sharedItemWaits } from '../pwa/shared-items.ts';
import type { ShellFrameModel } from './use-shell-frame.ts';

/** A save that opens a page of its own removes the item in this time. */
const settleMs = 1500;

export function SharedItemNotice({
  frame: { page, accountId, workspaceId, go },
}: {
  readonly frame: ShellFrameModel;
}): ReactNode {
  const { search } = useLocation();
  const [waits, setWaits] = useState(false);
  useEffect(() => {
    if (accountId === null) return;
    const look = (): void => void sharedItemWaits(accountId).then(setWaits);
    const timer = window.setTimeout(look, settleMs);
    window.addEventListener(sharedItemsChanged, look);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener(sharedItemsChanged, look);
    };
  }, [page, accountId]);
  const addsTask = page === 'tasks' && queryValue(search, 'add') !== null;
  if (!waits || page === 'share' || addsTask) return null;
  return (
    <Notice message="A shared item waits on this device.">
      <Button
        variant="secondary"
        size="compact"
        onClick={() => go(`/w/${workspaceId}${sharePath}`)}
      >
        Open
      </Button>
    </Notice>
  );
}
