import { useEffect, useRef, useState } from 'react';
import { useSession } from '../../app/session.ts';
import { forgetLostSetting, loseSetting } from '../../lib/lost-setting.ts';
import type { SaveMemberSettings } from '../../shell/member-settings.ts';

/**
 * Saves the choices of one page of Settings, and names the ones that failed.
 *
 * A choice has no line of its own for an error, so the page shows `problem`.
 * After the page closed, the app shows the choice that is not saved.
 */
export function useSettingSaves<T>(save: SaveMemberSettings<T>) {
  const accountId = useSession().account?.accountId ?? null;
  const [failures, setFailures] = useState<ReadonlyMap<string, string>>(
    new Map(),
  );
  const gone = useRef(false);
  useEffect(() => {
    gone.current = false;
    return () => {
      gone.current = true;
    };
  }, []);
  const state = (label: string, failure: string | null): void =>
    setFailures((now) => {
      const others = [...now].filter(([one]) => one !== label);
      return new Map(failure === null ? others : [...others, [label, failure]]);
    });
  const choose = async (
    label: string,
    choice: string,
    change: (now: T) => T,
  ): Promise<void> => {
    forgetLostSetting(label);
    state(label, null);
    const failure = await save(change);
    if (!gone.current) state(label, failure);
    else if (failure === null) forgetLostSetting(label);
    else loseSetting(accountId, label, choice);
  };
  const problem =
    failures.size === 0
      ? null
      : `Not saved: ${[...failures.keys()].join(', ')}. ${[...failures.values()].at(-1) ?? ''}`;
  return { choose, problem };
}
