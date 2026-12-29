import { useLayoutEffect, type RefObject } from 'react';
import type { DialogWidth } from './dialog-classes.ts';
import { followPhoneSheetViewport } from './phone-sheet-viewport.ts';
import type { OpenDialogFrame } from './use-dialog-frame.ts';

/**
 * Starts an effect when its module is there, unless the dialog closed. When the
 * module does not load, `instead` starts, and the error goes on to the error
 * reporter.
 */
function whenLoaded<Module>(
  loading: Promise<Module>,
  start: (module: Module) => (() => void) | undefined,
  instead?: () => () => void,
): () => void {
  let disposed = false;
  let stop: (() => void) | undefined;
  void loading.then(
    (module) => {
      if (!disposed) stop = start(module);
    },
    (error: unknown) => {
      if (!disposed) stop = instead?.();
      throw error;
    },
  );
  return () => {
    disposed = true;
    stop?.();
  };
}

/** Shows a phone sheet and its scrim, which are transparent until it moves in. */
function showPhoneSheet(root: HTMLElement, panel: HTMLElement): () => void {
  const scrim = root.querySelector<HTMLElement>('[data-sheet-scrim]');
  panel.dataset.sheetReady = '';
  if (scrim) scrim.style.opacity = '1';
  return () => {
    delete panel.dataset.sheetReady;
    if (scrim) scrim.style.opacity = '';
  };
}

/** Where the panel of an open dialog is, and what moves it. */
export function useDialogPlace({
  open,
  phone,
  width,
  rootRef,
  panelRef,
  closeRef,
  frame: { place, follows },
}: {
  readonly open: boolean;
  readonly phone: boolean;
  readonly width: DialogWidth;
  readonly rootRef: RefObject<HTMLElement | null>;
  readonly panelRef: RefObject<HTMLElement | null>;
  readonly closeRef: RefObject<() => void>;
  readonly frame: OpenDialogFrame;
}): void {
  const sheet = open && phone && width !== 'screen';
  const centred =
    open &&
    !phone &&
    (width === 'small' || width === 'medium' || width === 'large');

  useLayoutEffect(() => {
    const root = rootRef.current;
    const panel = panelRef.current;
    if (!open || place === undefined || !root || !panel) return;
    place.open = true;
    return () => {
      const scrim = root.querySelector('[data-sheet-scrim]');
      place.open = false;
      place.top = panel.getBoundingClientRect().top;
      place.shade = scrim ? Number(getComputedStyle(scrim).opacity) : 0;
    };
  }, [open, place, rootRef, panelRef]);

  useLayoutEffect(() => {
    const root = rootRef.current;
    const panel = panelRef.current;
    if (!sheet || !root || !panel) return;
    return followPhoneSheetViewport(root, panel, width === 'settings');
  }, [sheet, width, rootRef, panelRef]);

  useLayoutEffect(() => {
    const root = rootRef.current;
    const panel = panelRef.current;
    if (!sheet || !root || !panel) return;
    const before = follows ? place : undefined;
    return whenLoaded(
      import('./phone-sheet-drag.ts'),
      (module) =>
        module.followPhoneSheetDrag(
          root,
          panel,
          () => closeRef.current(),
          before,
        ),
      () => showPhoneSheet(root, panel),
    );
  }, [sheet, width, rootRef, panelRef, closeRef, place, follows]);

  useLayoutEffect(() => {
    const root = rootRef.current;
    const panel = panelRef.current;
    if (!centred || !root || !panel) return;
    // The held top is a comfort, so a dialog works without this module.
    const top = import('./dialog-top.ts').catch(() => null);
    return whenLoaded(top, (module) =>
      module?.holdDialogTop(root, panel, follows ? place?.top : undefined),
    );
  }, [centred, rootRef, panelRef, place, follows]);
}
