/**
 * The one hook that holds a setting of the member in the open workspace.
 *
 * The server is the source of a member setting, and this device keeps the
 * last answer in browser settings, so a start with no connection still knows
 * it. A change shows at once, goes to the server one after another in the
 * order the person made them, and falls back to the last confirmed answer
 * with one sentence when the server refuses it. A read that found nothing
 * runs again when the connection or the tab comes back, so the sentence that
 * asks the person to connect and try again keeps its word. The daily note
 * settings and the template settings each give one `MemberSettingsSource`,
 * and this hook holds every other part, so the two cannot drift apart.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { writeRecord } from '../app/kept-account.ts';
import {
  memberSettingsKey,
  memberSettingsUnsent,
  readKeptSetting,
  refusalSentence,
  type MemberSettingsSource,
  type MemberSettingsState,
} from '../lib/member-settings.ts';

/** What a provider of a member setting reads from this hook. */
export type MemberSettings<T> = {
  readonly settings: MemberSettingsState<T>;
  readonly retry?: () => void;
  /**
   * Stores new settings. The visible choice moves at once. The answer is the
   * problem of this change, or null.
   */
  readonly save: (next: T) => Promise<string | null>;
  /** Why the last change of a setting did not reach the server. */
  readonly saveProblem: string | null;
};

/**
 * The settings of the member, read once for each workspace and kept here.
 *
 * `source` must be one stable value, such as a constant of a module, because
 * a new source reads the settings again.
 */
export function useMemberSettings<T>(
  source: MemberSettingsSource<T>,
  accountId: string | null,
  workspaceId: string,
): MemberSettings<T> {
  const [settings, setSettings] = useState<MemberSettingsState<T>>({
    status: 'loading',
  });
  const [saveProblem, setSaveProblem] = useState<string | null>(null);
  // The last settings that the server confirmed, which a refused change
  // falls back to, and the chain that sends one change after another.
  const confirmed = useRef<T | null>(null);
  const queue = useRef<Promise<void>>(Promise.resolve());
  // `scope` names the account and the workspace that a read is for, and an
  // answer of another scope is dropped. `change` counts the changes of the
  // person: a slow read never overwrites a change that came after it, and
  // the answer of a change shows only when no later change follows it.
  const scope = useRef(0);
  const change = useRef(0);
  const [attempt, setAttempt] = useState(0);
  const unavailable = settings.status === 'unavailable';

  // A read that found nothing runs again when the connection or the tab
  // comes back, as the list of notes does.
  useEffect(() => {
    if (!unavailable) return;
    const retry = (): void => {
      setAttempt((value) => value + 1);
    };
    const onVisible = (): void => {
      if (document.visibilityState === 'visible') retry();
    };
    window.addEventListener('online', retry);
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      window.removeEventListener('online', retry);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [unavailable]);

  useEffect(() => {
    scope.current += 1;
    if (accountId === null) {
      setSettings({ status: 'loading' });
      return;
    }
    const current = scope.current;
    const changes = change.current;
    /** Whether the answer of this read is still the one to show. */
    const fresh = (): boolean =>
      current === scope.current && changes === change.current;
    const key = memberSettingsKey(source.name, accountId, workspaceId);
    const cached = source.decode(readKeptSetting(key));
    confirmed.current = cached;
    setSettings(
      cached === null
        ? { status: 'loading' }
        : { status: 'ready', settings: cached },
    );
    setSaveProblem(null);
    void source
      .read(workspaceId)
      .then((answer) => {
        if (!fresh()) return;
        if (answer.kind === 'refused') {
          if (cached === null) setSettings({ status: 'unavailable' });
          return;
        }
        confirmed.current = answer.settings;
        writeRecord(accountId, key, source.encode(answer.settings));
        setSettings({ status: 'ready', settings: answer.settings });
      })
      .catch(() => {
        // No answer is a failed read and not an empty setting.
        if (fresh() && cached === null) setSettings({ status: 'unavailable' });
      });
  }, [source, accountId, workspaceId, attempt]);

  const save = useCallback(
    (next: T): Promise<string | null> => {
      if (accountId === null) return Promise.resolve(memberSettingsUnsent);
      change.current += 1;
      const current = scope.current;
      const changes = change.current;
      /** Whether this change is the newest of its scope. */
      const newest = (): boolean =>
        current === scope.current && changes === change.current;
      const key = memberSettingsKey(source.name, accountId, workspaceId);
      /** States why, and shows the choice the server last confirmed. */
      const refuse = (problem: string): string => {
        if (!newest()) return problem;
        setSaveProblem(problem);
        const fallback = confirmed.current;
        setSettings(
          fallback === null
            ? { status: 'unavailable' }
            : { status: 'ready', settings: fallback },
        );
        return problem;
      };
      setSettings({ status: 'ready', settings: next });
      setSaveProblem(null);
      // One change at a time, in the order the person made them, so the
      // server ends on the last choice and never on an earlier one.
      const sent = queue.current.then(async () => {
        const answer = await source.write(workspaceId, next);
        if (answer.kind === 'refused')
          return refuse(refusalSentence(source, answer));
        // The copy of this device is the copy of the scope of the change.
        writeRecord(accountId, key, source.encode(answer.settings));
        if (current !== scope.current) return null;
        confirmed.current = answer.settings;
        // The newest change shows what the server stored. An earlier one
        // leaves the screen to the change that follows it.
        if (newest()) {
          setSettings({ status: 'ready', settings: answer.settings });
          setSaveProblem(null);
        }
        return null;
      });
      // A change that throws must not stop every later change, so the chain
      // never stays in a rejected state, and the person reads why.
      const answer = sent.catch(() => refuse(memberSettingsUnsent));
      queue.current = answer.then(() => {});
      return answer;
    },
    [source, accountId, workspaceId],
  );

  return {
    settings,
    save,
    saveProblem,
    retry: () => setAttempt((value) => value + 1),
  };
}
