import { createContext } from 'react';
import type { Appearance, AppearanceChoice } from '@tidynotebook/ui';

/** The appearance choice and the theme family in force. */
export type ThemeValue = {
  readonly choice: AppearanceChoice;
  readonly resolved: Appearance;
  /** The identifier of the chosen family, for example `tokyo-night`. */
  readonly familyId: string;
  readonly setChoice: (choice: AppearanceChoice) => void;
  readonly setFamily: (familyId: string) => void;
  /** Why the choice did not reach the account, when that happened. */
  readonly syncError: string | null;
};

export const ThemeContext = createContext<ThemeValue | null>(null);
