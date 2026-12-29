import { useContext, useMemo } from 'react';
import {
  DialogFrameContext,
  type DialogPanelPlace,
} from './dialog-layout-context.ts';

export type OpenDialogFrame = {
  /** The element that gets the focus back. */
  readonly opener: HTMLElement | null;
  /** The place of the panel in a frame with more than one dialog. */
  readonly place: DialogPanelPlace | undefined;
  /** Whether the panel takes the place of another one of its frame. */
  readonly follows: boolean;
};

/** What a dialog takes over from its frame when it opens. */
export function useDialogFrame(open: boolean): OpenDialogFrame {
  const frame = useContext(DialogFrameContext);
  // Capture before a child's autoFocus runs during the commit.
  return useMemo(() => {
    const active =
      frame?.opener ??
      (typeof document === 'undefined' ? null : document.activeElement);
    return {
      opener: open && active instanceof HTMLElement ? active : null,
      place: frame?.place,
      follows: open && frame?.place.open === true,
    };
  }, [open, frame]);
}
