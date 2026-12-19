/** A standalone dialog owns the inset around its title, body and footer. */
import { createContext } from 'react';

export const DialogInsetContext = createContext(false);
export const SectionFormContext = createContext(false);
export const DeferredDialogOpener = createContext<HTMLElement | null>(null);

/** A body control can share its dialog's title row without another header. */
export const DialogHeaderActionsContext = createContext<HTMLElement | null>(
  null,
);

export const PhoneSheetContext = createContext(false);

export const FixedDialogContext = createContext(false);
