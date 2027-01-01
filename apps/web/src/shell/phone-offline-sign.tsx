import {
  useEffect,
  useId,
  useState,
  type ReactNode,
  type RefObject,
} from 'react';
import { createPortal } from 'react-dom';
import { CloudOffIcon } from '@tidynotebook/ui';
import { followOffline, offlineNoteLine } from '../lib/offline-sign.ts';

/**
 * The sign of a phone that the device is offline.
 *
 * It is a part of the button that opens the drawer and stands in the free space
 * at its end, so it takes no room from the name of the note. The drawer then
 * shows the full status. The smaller button of a mouse has no such space. The
 * code of the sidebar status draws the sign, so the first screen does not load
 * it.
 */
export function PhoneOfflineSign({
  offline,
  opener,
}: {
  readonly offline: boolean;
  readonly opener: RefObject<HTMLElement | null>;
}): ReactNode {
  const id = useId();
  const [button, setButton] = useState<HTMLElement | null>(null);
  const [shown, setShown] = useState(false);
  useEffect(() => setButton(opener.current), [opener]);
  useEffect(() => (offline ? followOffline(setShown) : undefined), [offline]);
  useEffect(() => {
    if (!shown || button === null) return;
    button.setAttribute('aria-describedby', id);
    return () => button.removeAttribute('aria-describedby');
  }, [shown, button, id]);
  const slot = button?.parentElement;
  if (!button || !slot) return null;
  return (
    <>
      {shown &&
        createPortal(
          <CloudOffIcon className="absolute top-1/2 -right-offline-sign hidden size-4 -translate-y-1/2 coarse:block md:-right-1.5" />,
          button,
        )}
      {/* A screen reader hears the words of a region that was there before
          them. Another page keeps the same region and says nothing again. */}
      {createPortal(
        <span role="status" className="sr-only">
          {shown && <span id={id}>{offlineNoteLine}</span>}
        </span>,
        slot,
      )}
    </>
  );
}
