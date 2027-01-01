import {
  useEffect,
  useId,
  useLayoutEffect,
  useState,
  type ReactNode,
  type RefObject,
} from 'react';
import { createPortal } from 'react-dom';
import { CloudOffIcon } from '@tidynotebook/ui';
import {
  followOffline,
  offlineNoteLine,
  offlineWordsMs,
} from '../lib/offline-sign.ts';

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
  const [said, setSaid] = useState(false);
  useEffect(() => setButton(opener.current), [opener]);
  useEffect(() => (offline ? followOffline(setShown) : undefined), [offline]);
  useLayoutEffect(() => {
    if (!shown || button === null) return;
    button.setAttribute('aria-describedby', id);
    return () => button.removeAttribute('aria-describedby');
  }, [shown, button, id]);
  useEffect(() => {
    if (!shown) return;
    const timer = setTimeout(() => setSaid(true), offlineWordsMs);
    return () => {
      clearTimeout(timer);
      setSaid(false);
    };
  }, [shown]);
  const slot = button?.parentElement;
  if (!button || !slot) return null;
  return (
    <>
      {shown &&
        createPortal(
          <CloudOffIcon className="absolute top-1/2 -end-offline-sign hidden size-4 -translate-y-1/2 coarse:block md:-end-1.5" />,
          button,
        )}
      {createPortal(
        <>
          {/* A screen reader hears the words of a region that was there before
              them. They go after a time, so the region has nothing to say a
              second time when the drawer closes and it can be heard again. */}
          <span role="status" className="sr-only">
            {shown && !said && offlineNoteLine}
          </span>
          {shown && (
            <span id={id} hidden>
              {offlineNoteLine}
            </span>
          )}
        </>,
        slot,
      )}
    </>
  );
}
