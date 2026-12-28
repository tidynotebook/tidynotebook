import {
  useCallback,
  useEffect,
  useEffectEvent,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type MouseEvent,
} from 'react';
import { useCloseOnBack } from '@tidynotebook/ui';
import type { FramePage } from '../lib/breadcrumb.ts';
import {
  sideBand,
  taskListMinimum,
  toggleSidePanel,
  type PanelSize,
} from './frame-size.ts';
import {
  isSecondTap,
  sidePanelResize,
  sidePanelState,
  sideScreenOf,
} from './side-panel.ts';
import type { useFrameSize } from './use-frame-size.ts';
import { useSidePanelFocus } from './use-side-panel-focus.ts';

/** Whether the page puts content into the panel, and how it says so. */
function useClaims() {
  // A move to the next page gives one claim back and takes another one in the
  // same commit, so a count stays above zero where a flag would end up false.
  const [claims, setClaims] = useState(0);
  const claim = useCallback(() => {
    setClaims((count) => count + 1);
    return () => setClaims((count) => count - 1);
  }, []);
  return { available: claims > 0, claim };
}

/** The side panel of the frame, with the focus that enters and leaves it. */
export function useSidePanel({
  geometry,
  page,
  pathname,
  list,
  taskId,
  closeTask,
}: {
  geometry: ReturnType<typeof useFrameSize>;
  page: FramePage | null;
  pathname: string;
  list: string | undefined;
  taskId: string | undefined;
  /** Takes the selected task out of the address. */
  closeTask: () => void;
}) {
  const [target, setTarget] = useState<HTMLDivElement | null>(null);
  const { available, claim } = useClaims();
  const button = useRef<HTMLButtonElement>(null);
  const closeButton = useRef<HTMLButtonElement>(null);
  const { size, saved, commit } = geometry.right;
  const band = sideBand(
    geometry.bounds.frame,
    page === 'tasks' ? taskListMinimum : geometry.bounds.measure,
    geometry.left.saved.width,
    saved.width,
    geometry.drawer || geometry.left.saved.collapsed,
    geometry.drawer,
  );
  const screen = sideScreenOf(page, list, pathname);
  const [openedOn, setOpenedOn] = useState<string | null>(null);
  const openedHere = openedOn === screen;
  const state = sidePanelState({
    band,
    drawer: geometry.drawer,
    left: geometry.left.size,
    right: size,
    available,
    openedHere,
  });
  const { overlay, visible, sheetOpen } = state;
  const { enter, forget, leave } = useSidePanelFocus({
    target,
    visible,
    overlay,
    closeButton,
  });
  useLayoutEffect(() => {
    setOpenedOn(null);
    forget();
  }, [band, geometry.panelsHidden, forget]);

  /** Closes the panel of this screen. The caller moves the focus. */
  const dismiss = useCallback(() => {
    forget();
    setOpenedOn(null);
  }, [forget]);
  /**
   * Closes the panel and gives the focus back. The sheet of a phone is the
   * whole view of a task, so its close also ends the selection.
   */
  const close = () => {
    setOpenedOn(null);
    leave(button);
    if (sheetOpen && taskId) closeTask();
  };
  const open = useCallback(
    (from: HTMLElement, field?: string) => {
      enter(from, overlay ? null : (field ?? null));
      if (band !== 'wide') setOpenedOn(screen);
      else if (size.collapsed) commit({ ...size, collapsed: false });
    },
    [enter, band, overlay, size, commit, screen],
  );
  const toggle = (from?: HTMLElement | null) => {
    if (sheetOpen) {
      close();
      return;
    }
    if (overlay) {
      const active = from ?? document.activeElement;
      enter(
        active instanceof HTMLElement && active !== document.body
          ? active
          : button.current,
        null,
      );
    } else forget();
    const next = toggleSidePanel(band, size, openedHere);
    if (next.store) commit(next.store);
    else setOpenedOn(next.openedHere ? screen : null);
  };

  const closeSheet = useEffectEvent(close);
  // Back clears the selected task, so it closes the sheet of that task.
  const shownTask = useRef(taskId);
  useLayoutEffect(() => {
    const before = shownTask.current;
    shownTask.current = taskId;
    if (sheetOpen && before && !taskId) closeSheet();
  }, [sheetOpen, taskId]);
  // The sheet stays mounted while it is closed and can keep the scroll
  // position of another task.
  const openedAt = useRef(0);
  useLayoutEffect(() => {
    if (!sheetOpen) return;
    openedAt.current = performance.now();
    if (target) target.scrollTop = 0;
  }, [sheetOpen, target]);
  useEffect(() => {
    if (!sheetOpen) return;
    function escape(event: KeyboardEvent) {
      if (event.key === 'Escape' && !event.defaultPrevented) closeSheet();
    }
    window.addEventListener('keydown', escape);
    return () => window.removeEventListener('keydown', escape);
  }, [sheetOpen]);

  // The sheet of a task closes when Back takes the task out of the address.
  useCloseOnBack(sheetOpen && !taskId, close);

  const { drawer } = geometry;
  const context = useMemo(
    () => ({
      element: target,
      overlay,
      drawer,
      visible,
      open,
      claim,
      closeSheet: dismiss,
    }),
    [target, overlay, drawer, visible, open, claim, dismiss],
  );
  return {
    ...state,
    band,
    page,
    available,
    context,
    setTarget,
    button,
    closeButton,
    toggle,
    dismiss,
    close,
    commit: (next: PanelSize) => {
      const resized = sidePanelResize(band, saved, next);
      commit(resized.store);
      if (resized.close) close();
    },
    dropSecondTap: (event: MouseEvent) => {
      if (!sheetOpen || !isSecondTap(event, openedAt.current)) return;
      event.preventDefault();
      event.stopPropagation();
    },
  };
}
