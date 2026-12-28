import { useLayoutEffect, type RefObject } from 'react';
import type { DialogWidth } from './dialog-classes.ts';
import { followPhoneSheetViewport } from './phone-sheet-viewport.ts';

/** Starts an effect when its module is there, unless the dialog closed. */
function whenLoaded<Module>(
  loading: Promise<Module>,
  start: (module: Module) => (() => void) | undefined,
): () => void {
  let disposed = false;
  let stop: (() => void) | undefined;
  void loading.then((module) => {
    if (!disposed) stop = start(module);
  });
  return () => {
    disposed = true;
    stop?.();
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
}: {
  readonly open: boolean;
  readonly phone: boolean;
  readonly width: DialogWidth;
  readonly rootRef: RefObject<HTMLElement | null>;
  readonly panelRef: RefObject<HTMLElement | null>;
  readonly closeRef: RefObject<() => void>;
}): void {
  const sheet = open && phone && width !== 'screen';
  const centred =
    open &&
    !phone &&
    (width === 'small' || width === 'medium' || width === 'large');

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
    // The sheet is transparent until this module moves it in. When the module
    // does not load, the sheet shows without the drag, and the error goes on to
    // the error reporter.
    const drag = import('./phone-sheet-drag.ts').catch((error: unknown) => {
      panel.dataset.sheetReady = '';
      throw error;
    });
    return whenLoaded(drag, (module) =>
      module.followPhoneSheetDrag(root, panel, () => closeRef.current()),
    );
  }, [sheet, width, rootRef, panelRef, closeRef]);

  useLayoutEffect(() => {
    const root = rootRef.current;
    const panel = panelRef.current;
    if (!centred || !root || !panel) return;
    // The held top is a comfort, so a dialog works without this module.
    const top = import('./dialog-top.ts').catch(() => null);
    return whenLoaded(top, (module) => module?.holdDialogTop(root, panel));
  }, [centred, rootRef, panelRef]);
}
