import { useContext } from 'react';
import { PhoneSheetContext } from './dialog-layout-context.ts';

/** Whether the palette shows as a phone sheet. */
export function useCommandSheet(): boolean {
  return useContext(PhoneSheetContext);
}
