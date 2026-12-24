import { useState, useSyncExternalStore } from 'react';
import type { DisplayPreferences } from '@tidynotebook/core';
import { unsentDisplay } from '../../app/display-sync.ts';
import { useSession } from '../../app/session.ts';
import { useTheme } from '../../app/theme.ts';
import { afterLast } from '../../lib/after-last.ts';
import {
  currentDisplay,
  paintChange,
  paintedDisplay,
  watchDisplay,
  type DisplayChange,
} from '../../lib/display-settings.ts';
import { accountFamily } from '../../lib/imported-themes.ts';
import { track } from '../../lib/product-analytics.ts';

const countLater = afterLast(300);

/**
 * The display settings in force, and the way to change some of them.
 *
 * `members` names the settings of one section, so only the section of a change
 * tells that it waits for the account.
 */
export function useDisplaySettings(
  members: readonly (keyof DisplayPreferences)[],
): {
  readonly display: DisplayPreferences;
  /** Why the last change is not stored, when that happened. */
  readonly problem: string | null;
  readonly choose: (change: DisplayChange) => void;
} {
  const { account } = useSession();
  const { familyId } = useTheme();
  const accountId = account?.accountId;
  const display =
    useSyncExternalStore(watchDisplay, paintedDisplay) ??
    currentDisplay(account?.preferences.display);
  const waits = useSyncExternalStore(
    unsentDisplay.watch,
    () => accountId !== undefined && unsentDisplay.failed(accountId, members),
  );
  const [refused, setRefused] = useState(false);

  return {
    display,
    problem: refused
      ? 'The change could not be stored on this device.'
      : waits
        ? 'The change is set on this device but not on your account yet. The app sends it again later.'
        : null,
    choose(change) {
      countLater(() => track('settings.changed', { setting: 'other' }));
      const family = accountFamily(account?.preferences.themes ?? [], familyId);
      setRefused(
        !paintChange(display, change, family) ||
          (accountId !== undefined && !unsentDisplay.add(accountId, change)),
      );
    },
  };
}
