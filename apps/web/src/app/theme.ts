import { useContext } from 'react';
import { type ThemeValue, ThemeContext } from './theme-context.ts';

/** Reads the theme value. */
export function useTheme(): ThemeValue {
  return useContext(ThemeContext);
}
