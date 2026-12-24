import { useLayoutEffect, useRef, type RefObject } from 'react';
import { applyTheme, type Theme } from './theme.ts';

/** Gives one element the colours of a theme, whatever the page shows. */
export function useThemeColours<Element extends HTMLElement>(
  theme: Theme,
): RefObject<Element | null> {
  const root = useRef<Element>(null);
  useLayoutEffect(() => {
    const element = root.current;
    if (element)
      applyTheme(
        {
          setAttribute: (name, value) => element.setAttribute(name, value),
          setProperty: (name, value) => element.style.setProperty(name, value),
        },
        theme,
      );
  }, [theme]);
  return root;
}
