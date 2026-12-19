import { createContext } from 'react';
import type {
  Appearance,
  AppearanceChoice,
  Theme,
  ThemeFamily,
} from '@tidynotebook/ui';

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

/**
 * The default theme is in `theme.ts`. A value import of the UI package here
 * gives the development server a second copy of this context after an edit of
 * that package.
 */
export const ThemeContext = createContext<ThemeValue | null>(null);
