import { useLayoutEffect, type RefObject } from 'react';
import type { DialogWidth } from './dialog-classes.ts';
import { followPhoneSheetViewport } from './phone-sheet-viewport.ts';
import type { OpenDialogFrame } from './use-dialog-frame.ts';

/** A dialog with these properties of the screen is a sheet. */
export const phoneSheetQuery = '(max-width: 1023px) and (pointer: coarse)';

/** A dialog opens without its helper when the helper is this late. */
const helperMs = 300;

/** A module that an open dialog needs. It stays here, so its effect can start before the paint. */
type Helper<Module> = {
  loaded?: Module | undefined;
  load: () => Promise<Module>;
};

const sheetDrag: Helper<typeof import('./phone-sheet-drag.ts')> = {
  load: async () => (sheetDrag.loaded = await import('./phone-sheet-drag.ts')),
};
const dialogTop: Helper<typeof import('./dialog-top.ts')> = {
  load: async () => (dialogTop.loaded = await import('./dialog-top.ts')),
};
export const dialogHelpers = { sheetDrag, dialogTop };

/**
 * Gives the code of a dialog when the helper of this screen is there too, so
 * the first paint has the right place. The dialog does not wait long for it.
 */
export async function withDialogHelper<Code>(
  code: Promise<Code>,
): Promise<Code> {
  const helper = window.matchMedia(phoneSheetQuery).matches
    ? sheetDrag
    : dialogTop;
  const ready = helper.load().catch(() => {});
  const loaded = await code;
  await Promise.race([
    ready,
    new Promise((resolve) => setTimeout(resolve, helperMs)),
  ]);
  return loaded;
}

/**
 * Starts an effect now when its module is there. In the other case it starts
 * later, unless the dialog closed. `instead` starts when the module fails or is
 * late, and at once with `isSeen`, when the person sees the dialog already. An
 * error goes on to the error reporter.
 */
function whenLoaded<Module>(
  helper: Helper<Module>,
  start: (module: Module) => () => void,
  instead?: () => () => void,
  isSeen = false,
): () => void {
  if (helper.loaded) return start(helper.loaded);
  let disposed = false;
  let stop = isSeen ? instead?.() : undefined;
  const show = () => {
    if (!disposed) stop ??= instead?.();
  };
  const late = setTimeout(show, helperMs);
  void helper.load().then(
    (module) => {
      if (disposed) return;
      clearTimeout(late);
      stop?.();
      stop = start(module);
    },
    (error: unknown) => {
      show();
      if (instead) throw error;
    },
  );
  return () => {
    disposed = true;
    clearTimeout(late);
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
    let isShown = false;
    return whenLoaded(
      sheetDrag,
      (module) =>
        module.followPhoneSheetDrag(
          root,
          panel,
          () => closeRef.current(),
          // A sheet that shows already can have a new height since then.
          isShown
            ? { top: panel.getBoundingClientRect().top, shade: 1 }
            : before,
        ),
      () => {
        isShown = true;
        return showPhoneSheet(root, panel);
      },
      before !== undefined,
    );
  }, [sheet, width, rootRef, panelRef, closeRef, place, follows]);

  useLayoutEffect(() => {
    const root = rootRef.current;
    const panel = panelRef.current;
    if (!centred || !root || !panel) return;
    // The held top is a comfort, so a dialog works without this module. One that
    // comes after the paint does not move the panel.
    const before = follows && dialogTop.loaded ? place?.top : undefined;
    return whenLoaded(dialogTop, (module) =>
      module.holdDialogTop(root, panel, before),
    );
  }, [centred, rootRef, panelRef, place, follows]);
}
