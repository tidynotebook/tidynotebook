import { useLayoutEffect, type RefObject } from 'react';
import type { DialogWidth } from './dialog-classes.ts';
import { followPhoneSheetViewport } from './phone-sheet-viewport.ts';

/**
 * Starts an effect when its module is there, unless the dialog closed. The
 * effect is a comfort, so a dialog whose module does not load works without it.
 */
function whenLoaded<Module>(
  loading: Promise<Module>,
  start: (module: Module) => () => void,
): () => void {
  let disposed = false;
  let stop: (() => void) | undefined;
  loading.then(
    (module) => {
      if (!disposed) stop = start(module);
    },
    () => {},
  );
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
    return whenLoaded(import('./phone-sheet-drag.ts'), (module) =>
      module.followPhoneSheetDrag(root, panel, () => closeRef.current()),
    );
  }, [sheet, width, rootRef, panelRef, closeRef]);

  useLayoutEffect(() => {
    const root = rootRef.current;
    const panel = panelRef.current;
    if (!centred || !root || !panel) return;
    return whenLoaded(import('./dialog-top.ts'), (module) =>
      module.holdDialogTop(root, panel),
    );
  }, [centred, rootRef, panelRef]);
}
