import { useEffect, useEffectEvent } from 'react';
import { useLocation, useNavigate } from 'react-router';
import { queryValue, queryWith } from '../lib/address-query.ts';
import {
  startActionMember,
  startActionOf,
  type StartAction,
} from '../pwa/app-entries.ts';

/**
 * Runs what a shortcut of the installed application names in the address.
 *
 * The member leaves the address before the action runs, so a reload and the
 * back button never run it again. `role` is the one of the person in the
 * workspace, or none before the frame can act. A viewer makes no note.
 */
export function useStartAction(
  role: string | undefined,
  actions: Readonly<Record<StartAction, () => void>>,
): void {
  const { pathname, search } = useLocation();
  const navigate = useNavigate();
  const action = startActionOf(queryValue(search, startActionMember));
  const start = useEffectEvent((wanted: StartAction): void => {
    void Promise.resolve(
      navigate(
        { pathname, search: queryWith(search, startActionMember, null) },
        { replace: true },
      ),
    ).then(() => {
      if (wanted === 'search' || role !== 'viewer') actions[wanted]();
    });
  });
  useEffect(() => {
    if (role !== undefined && action !== null) start(action);
  }, [role, action]);
}
