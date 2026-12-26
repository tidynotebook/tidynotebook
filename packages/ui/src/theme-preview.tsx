/** A miniature theme uses the same variables as the page. */
import type { ReactNode } from 'react';
import type { Theme } from './theme.ts';
import { useThemeColours } from './use-theme-colours.ts';
import { Grid } from './page-primitives.tsx';
import { Stack } from './primitives.tsx';
/** Keep every family visible, including on a narrow phone. */
export function ThemeFamilyGrid({
  children,
}: {
  readonly children: ReactNode;
}): ReactNode {
  return (
    <Grid
      as="ul"
      gap={2}
      className="ui-theme-tiles list-none grid-cols-2 sm:grid-cols-3 md:grid-cols-4"
    >
      {children}
    </Grid>
  );
}
export function ThemePreview({
  theme,
  className = '',
}: {
  readonly theme: Theme;
  readonly className?: string;
}): ReactNode {
  const root = useThemeColours<HTMLSpanElement>(theme);
  return (
    <span
      ref={root}
      aria-hidden="true"
      className={`flex h-14 min-w-0 overflow-hidden bg-app forced-color-adjust-none ${className}`}
    >
      <Stack
        as="span"
        gap={1}
        pad={2}
        className="w-1/4 border-r border-edge-subtle bg-surface"
      >
        {[0, 1, 2].map((line) => (
          <span key={line} className="block h-1 rounded-sm bg-muted" />
        ))}
      </Stack>
      <Stack as="span" gap={1} pad={2} className="flex-1">
        <span className="block h-1.5 w-1/2 rounded-sm bg-strong" />
        <span className="block h-1 w-3/4 rounded-sm bg-muted" />
        <span className="block h-1 w-2/3 rounded-sm bg-muted" />
        <span className="block h-1 w-1/4 rounded-sm bg-accent-fill" />
      </Stack>
    </span>
  );
}
