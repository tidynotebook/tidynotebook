import { createContext } from 'react';
import {
  defaultThemeFamilyId,
  themeFor,
  type Appearance,
  type AppearanceChoice,
  type Theme,
  type ThemeFamily,
} from '@tidynotebook/ui';
import { chooseableFamilies } from '../lib/imported-themes.ts';

/** The appearance choice, the theme family, and the palette in force. */
export type ThemeValue = {
  readonly choice: AppearanceChoice;
  readonly resolved: Appearance;
  /** The identifier of the chosen family, for example `tokyo-night`. */
  readonly familyId: string;
  /** Every family to choose: the registry, then the imported (0143). */
  readonly families: readonly ThemeFamily[];
  /** The palette that the document renders with right now. */
  readonly theme: Theme;
  readonly setChoice: (choice: AppearanceChoice) => void;
  readonly setFamily: (familyId: string) => void;
  /** Why the choice did not reach the account, when that happened. */
  readonly syncError: string | null;
};

const startingTheme = themeFor(defaultThemeFamilyId, 'dark');

export const ThemeContext = createContext<ThemeValue>({
  choice: 'system',
  resolved: 'dark',
  familyId: startingTheme.family,
  families: chooseableFamilies([]),
  theme: startingTheme,
  setChoice: () => {},
  setFamily: () => {},
  syncError: null,
});
