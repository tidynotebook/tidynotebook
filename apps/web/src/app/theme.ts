import { useContext } from 'react';
import { defaultThemeFamilyId, themeFor } from '@tidynotebook/ui';
import { chooseableFamilies } from '../lib/imported-themes.ts';
import { ThemeContext, type ThemeValue } from './theme-context.ts';

const startingTheme = themeFor(defaultThemeFamilyId, 'dark');

/** The value a component outside the providers reads. */
const startingValue: ThemeValue = {
  choice: 'system',
  resolved: 'dark',
  familyId: startingTheme.family,
  families: chooseableFamilies([]),
  theme: startingTheme,
  setChoice: () => {},
  setFamily: () => {},
  syncError: null,
};

/** Reads the theme value. */
export function useTheme(): ThemeValue {
  return useContext(ThemeContext) ?? startingValue;
}
