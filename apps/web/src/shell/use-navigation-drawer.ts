/** Keep drawer focus on the visible opener across phone and desktop layouts. */
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type Dispatch,
  type SetStateAction,
} from 'react';
import { lockPageScroll, useCloseOnBack } from '@tidynotebook/ui';

/**
 * Match Tailwind's md breakpoint so only the phone overlay is modal.
 * Media-query changes release the trap and scroll lock without closing the drawer.
 */
export function useNavigationDrawer(
  drawerOpen: boolean,
  setOpen: Dispatch<SetStateAction<boolean>>,
  narrowFrame = false,
) {
  const [viewport] = useState(() => window.matchMedia('(width < 48rem)'));
  /** Keep one media subscription while open state and focus change. */
  const subscribe = useCallback(
    (changed: () => void) => {
      viewport.addEventListener('change', changed);
      return () => viewport.removeEventListener('change', changed);
    },
    [viewport],
  );
  const phone = useSyncExternalStore(
    subscribe,
    () => viewport.matches,
    () => false,
  );
  const usesDrawer = phone || narrowFrame;
  const modal = drawerOpen && usesDrawer;
  const phoneButton = useRef<HTMLButtonElement | null>(null);
  const desktopButton = useRef<HTMLButtonElement | null>(null);
  const panel = useRef<HTMLElement | null>(null);
  const scrim = useRef<HTMLDivElement | null>(null);
  const drawerWasOpenRef = useRef(false);
  const opener = useRef<HTMLElement | null>(null);
  /** Capture the control before a palette row leaves the document. */
  const rememberOpener = useCallback((target?: HTMLElement | null) => {
    opener.current =
      target ??
      (document.activeElement instanceof HTMLElement &&
      document.activeElement !== document.body
        ? document.activeElement
        : null);
  }, []);
  useEffect(() => {
    if (!drawerOpen) {
      if (drawerWasOpenRef.current)
        [opener.current, desktopButton.current, phoneButton.current]
          .find(
            (target) =>
              target?.isConnected && target.getClientRects().length > 0,
          )
          ?.focus({ preventScroll: true });
      drawerWasOpenRef.current = false;
      return;
    }
    drawerWasOpenRef.current = true;
    const sidebar = panel.current;
    if (sidebar === null) return;
    const tabStops = (): HTMLElement[] =>
      Array.from(
        sidebar.querySelectorAll<HTMLElement>(
          'a[href], button, input, select, textarea, [tabindex]',
        ),
      ).filter(
        (target) =>
          target.tabIndex >= 0 &&
          !target.matches(':disabled') &&
          target.closest('[inert]') === null &&
          target.getClientRects().length > 0 &&
          !['hidden', 'collapse'].includes(
            window.getComputedStyle(target).visibility,
          ),
      );
    let frame = 0;
    /** The drawer is hidden in the first frame of its transition. */
    const takeFocus = () => {
      (tabStops()[0] ?? sidebar).focus({ preventScroll: true });
      if (
        !sidebar.closest('[inert]') &&
        !sidebar.contains(document.activeElement)
      )
        frame = window.requestAnimationFrame(takeFocus);
    };
    if (modal) frame = window.requestAnimationFrame(takeFocus);
    const unlockScroll = modal ? lockPageScroll() : undefined;
    /** Close on Escape. Only the phone overlay keeps Tab inside the drawer. */
    const onKey = (event: KeyboardEvent): void => {
      if (event.defaultPrevented || sidebar.closest('[inert]') !== null) return;
      if (event.key === 'Escape') {
        event.preventDefault();
        setOpen(false);
        return;
      }
      if (!modal || event.key !== 'Tab') return;
      const active = document.activeElement;
      if (!sidebar.contains(active) && active !== document.body) return;
      const targets = tabStops();
      const direction = event.shiftKey
        ? Node.DOCUMENT_POSITION_PRECEDING
        : Node.DOCUMENT_POSITION_FOLLOWING;
      if (
        active !== null &&
        active !== sidebar &&
        sidebar.contains(active) &&
        targets.some(
          (target) => active.compareDocumentPosition(target) & direction,
        )
      )
        return;
      event.preventDefault();
      ((event.shiftKey ? targets.at(-1) : targets[0]) ?? sidebar).focus();
    };
    window.addEventListener('keydown', onKey);
    return () => {
      window.cancelAnimationFrame(frame);
      window.removeEventListener('keydown', onKey);
      unlockScroll?.();
    };
  }, [drawerOpen, modal, setOpen]);

  useCloseOnBack(modal, () => setOpen(false));
  useEffect(() => {
    if (
      !modal ||
      !window.matchMedia('(pointer: coarse)').matches ||
      !panel.current ||
      !scrim.current
    )
      return;
    const element = panel.current,
      backdrop = scrim.current;
    let disposed = false;
    let stop: (() => void) | undefined;
    void import('./drawer-drag.ts')
      .then(({ followDrawerDrag }) => {
        if (!disposed)
          stop = followDrawerDrag(element, backdrop, () => setOpen(false));
      })
      .catch(() => {
        // The Close button still works when the gesture code is unavailable offline.
      });
    return () => {
      disposed = true;
      stop?.();
    };
  }, [modal, setOpen]);
  return {
    phoneButton,
    desktopButton,
    panel,
    scrim,
    rememberOpener,
    modal,
    usesDrawer,
  };
}
