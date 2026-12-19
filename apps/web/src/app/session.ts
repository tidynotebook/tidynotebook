import { useContext } from 'react';
import { defaultSpellCheck } from '@tidynotebook/core';
import { type SessionValue, SessionContext } from './session-context.ts';

/** Reads the current session value. */
export function useSession(): SessionValue {
  return useContext(SessionContext);
}

/**
 * Whether the editor checks the spelling of a note (record 0103).
 *
 * The setting follows the account. It reads the cached account when there is
 * no connection, and the default before any account arrives.
 */
export function useSpellCheck(): boolean {
  return (
    useContext(SessionContext).account?.preferences.spellCheck ??
    defaultSpellCheck
  );
}
