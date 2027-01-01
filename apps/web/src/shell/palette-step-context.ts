import { createContext, useContext } from 'react';

/** Opens the command palette at the second step of one of its actions. */
export const PaletteStepContext = createContext<(actionId: string) => void>(
  () => {},
);

export function usePaletteStep(): (actionId: string) => void {
  return useContext(PaletteStepContext);
}
