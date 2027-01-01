/** A standalone dialog owns the inset around its title, body and footer. */
import { createContext } from 'react';

export const DialogInsetContext = createContext(false);
export const SectionFormContext = createContext(false);

/** The panel that is open in a frame, or where the last one was. */
export type DialogPanelPlace = {
  open: boolean;
  /** Whether a person saw the last panel. */
  shown: boolean;
  /** The top edge of the panel on the screen. */
  top: number;
  /** The opacity of the scrim of a phone sheet. */
  shade: number;
};

/**
 * One frame with one dialog after the other, such as a loading state and the
 * dialog that it waits for. The next panel stands where the last one was, so
 * the person sees one dialog that gets its content.
 */
export type DialogFrame = {
  /** The element that gets the focus back, when the frame knows it. */
  readonly opener: HTMLElement | null;
  readonly place: DialogPanelPlace;
};
export const DialogFrameContext = createContext<DialogFrame | null>(null);

export const newDialogPlace = (): DialogPanelPlace => ({
  open: false,
  shown: false,
  top: 0,
  shade: 0,
});

/** A body control can share its dialog's title row without another header. */
export const DialogHeaderActionsContext = createContext<HTMLElement | null>(
  null,
);

export const PhoneSheetContext = createContext(false);

export const FixedDialogContext = createContext(false);
