import { useMemo, useState, useSyncExternalStore } from 'react';
import type { DisplayPreferences } from '@tidynotebook/core';
import { useSession } from '../../app/session.ts';
import { useTheme } from '../../app/theme.ts';
import {
  currentDisplay,
  displaySync,
  paintChange,
  paintedDisplay,
  watchDisplay,
  type DisplayChange,
} from '../../lib/display-settings.ts';
import { familyAmong } from '../../lib/imported-themes.ts';
import { track } from '../../lib/product-analytics.ts';

/** The display settings in force, and the way to change some of them. */
export function useDisplaySettings(): {
  readonly display: DisplayPreferences;
  /** Why the last change is not stored, when that happened. */
  readonly problem: string | null;
  readonly choose: (change: DisplayChange) => void;
} {
  const { account, adoptPreferences } = useSession();
  const { families, familyId } = useTheme();
  const display =
    useSyncExternalStore(watchDisplay, paintedDisplay) ??
    currentDisplay(account?.preferences.display);
  const [problem, setProblem] = useState<string | null>(null);
  const sync = useMemo(
    () => displaySync(adoptPreferences, setProblem),
    [adoptPreferences],
  );

  return {
    display,
    problem,
    choose(change) {
      track('settings.changed', { setting: 'other' });
      if (paintChange(display, change, familyAmong(families, familyId)))
        sync(change);
      else setProblem('The change could not be stored on this device.');
    },
  };
}
