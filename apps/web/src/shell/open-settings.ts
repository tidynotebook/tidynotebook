import { useNavigate, useLocation } from 'react-router';
import { useCallback } from 'react';
import {
  settingsValueOf,
  searchWithSettings,
} from '../lib/settings-address.ts';

/** The history state that counts the entries this tab added for Settings. */
const openedHere = 'settingsOpenedHere';

/** How many entries this tab added for Settings, up to the one of `state`. */
export function settingsEntries(state: unknown): number {
  return Number(stateRecord(state)[openedHere] ?? 0);
}

/** The state of the next entry that this tab adds for Settings. */
export function nextSettingsState(state: unknown): Record<string, unknown> {
  return { ...stateRecord(state), [openedHere]: settingsEntries(state) + 1 };
}

/** The element that opened Settings, so Close gives the focus back to it. */
let opener: HTMLElement | null = null;

export function returnFocus(): void {
  const target = opener;
  opener = null;
  target?.focus();
}

export function forgetOpener(): void {
  opener = null;
}

export function settingsOpenerFocus() {
  // A direct Settings address leaves focus restoration to the dialog.
  return opener?.isConnected === true ? returnFocus : undefined;
}

/** A copy of a history state as a plain record, or an empty one. */
function stateRecord(state: unknown): Record<string, unknown> {
  return state !== null && typeof state === 'object'
    ? Object.fromEntries(Object.entries(state))
    : {};
}

/**
 * Opens Settings over the current page at one section.
 *
 * `page` is the address of a section, or an empty string for the section
 * list. `from` is the control to focus when Settings closes; without it the
 * element that has the focus now takes it back.
 */
export function useOpenSettings(): (
  page?: string,
  from?: HTMLElement | null,
  anchor?: string,
) => void {
  const navigate = useNavigate();
  const location = useLocation();
  const state: unknown = location.state;
  return useCallback(
    (page = '', from?: HTMLElement | null, anchor?: string): void => {
      const active = document.activeElement;
      const open = settingsValueOf(location.search) !== null;
      // A section change keeps the control that first opened Settings.
      if (!open)
        opener =
          from ??
          (active instanceof HTMLElement && active !== document.body
            ? active
            : null);
      void navigate(
        {
          pathname: location.pathname,
          search: searchWithSettings(location.search, page),
          hash: anchor === undefined ? location.hash : `#${anchor}`,
        },
        {
          // A section change inside the open modal replaces its entry, so
          // Back closes Settings and does not walk through its sections.
          replace: open,
          state: open ? state : nextSettingsState(state),
        },
      );
    },
    [navigate, location, state],
  );
}
