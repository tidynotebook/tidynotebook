import { useLayoutEffect, type RefObject } from 'react';
import type { DialogWidth } from './dialog-classes.ts';
import { followPhoneSheetViewport } from './phone-sheet-viewport.ts';
import type { OpenDialogFrame } from './use-dialog-frame.ts';

/** A module that an open dialog needs. It stays here, so its effect can start before the paint. */
type Helper<Module> = {
  loaded?: Module;
  readonly load: () => Promise<Module>;
};

const sheetDrag: Helper<typeof import('./phone-sheet-drag.ts')> = {
  load: async () => (sheetDrag.loaded = await import('./phone-sheet-drag.ts')),
};
const dialogTop: Helper<typeof import('./dialog-top.ts')> = {
  load: async () => (dialogTop.loaded = await import('./dialog-top.ts')),
};

/** Loads the helpers with the code of a dialog, which opens without them too. */
export async function loadDialogHelpers(): Promise<void> {
  await Promise.allSettled([sheetDrag.load(), dialogTop.load()]);
}

/**
 * Starts an effect now when its module is there. In the other case it starts
 * later, unless the dialog closed. When the module does not load, `instead`
 * starts, and the error goes on to the error reporter. With `meanwhile`, it
 * starts before that, because the person sees the dialog already.
 */
function whenLoaded<Module>(
  helper: Helper<Module>,
  start: (module: Module) => () => void,
  instead?: () => () => void,
  meanwhile = false,
): () => void {
  if (helper.loaded) return start(helper.loaded);
  let disposed = false;
  let stop = meanwhile ? instead?.() : undefined;
  void helper.load().then(
    (module) => {
      if (disposed) return;
      stop?.();
      stop = start(module);
    },
    (error: unknown) => {
      if (!disposed) stop ??= instead?.();
      if (instead) throw error;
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
      // A sheet whose drag code did not come yet was never visible.
      place.shown = !scrim || panel.dataset.sheetReady !== undefined;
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
    const before = follows && place?.shown ? place : undefined;
    return whenLoaded(
      sheetDrag,
      (module) =>
        module.followPhoneSheetDrag(
          root,
          panel,
          () => closeRef.current(),
          before,
        ),
      () => {
        if (before) {
          before.top = panel.getBoundingClientRect().top;
          before.shade = 1;
        }
        return showPhoneSheet(root, panel);
      },
      before !== undefined,
    );
  }, [sheet, width, rootRef, panelRef, closeRef, place, follows]);

  useLayoutEffect(() => {
    const root = rootRef.current;
    const panel = panelRef.current;
    if (!centred || !root || !panel) return;
    // The held top is a comfort, so a dialog works without this module.
    return whenLoaded(dialogTop, (module) =>
      module.holdDialogTop(root, panel, follows ? place?.top : undefined),
    );
  }, [centred, rootRef, panelRef, place, follows]);
}
