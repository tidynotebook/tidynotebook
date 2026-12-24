import { useContext } from 'react';
import { defaultThemeFamilyId } from '@tidynotebook/ui';
import { ThemeContext, type ThemeValue } from './theme-context.ts';

/** The value a component outside the providers reads. */
const startingValue: ThemeValue = {
  choice: 'system',
  resolved: 'dark',
  familyId: defaultThemeFamilyId,
  setChoice: () => {},
  setFamily: () => {},
  syncError: null,
};

/** Reads the theme value. */
export function useTheme(): ThemeValue {
  return useContext(ThemeContext) ?? startingValue;
}
