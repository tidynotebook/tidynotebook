/**
 * The one hook that holds a setting of the member in the open workspace.
 *
 * The server is the source of a member setting, and this device keeps the
 * last answer in browser settings, so a start with no connection still knows
 * it. A change shows at once and goes to the server one after another in the
 * order the person made them. Each change is a function of the settings, which
 * runs on the last confirmed answer when its request starts. So a change that
 * the server refuses takes back itself alone, and no later request carries it.
 * A read that found nothing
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

/** Gives the settings with one change in them, and nothing else of its page. */
type Change<T> = (now: T) => T;

export type SaveMemberSettings<T> = (
  change: Change<T>,
) => Promise<string | null>;

/** The settings of one account in one workspace, from one read. */
type Held<T> = {
  /** The last settings that the server confirmed. */
  confirmed: T | null;
  /** The changes with no answer yet, in the order of the person. */
  readonly waiting: Change<T>[];
  /** A read that is slower than a change must not bring old settings back. */
  changed: boolean;
};

const nothingHeld = <T>(confirmed: T | null): Held<T> => ({
  confirmed,
  waiting: [],
  changed: false,
});

/** The confirmed settings with each change that waits, or `null` with none. */
const shownOf = <T>({ confirmed, waiting }: Held<T>): T | null =>
  confirmed === null
    ? null
    : waiting.reduce<T>((now, next) => next(now), confirmed);

/** What a provider of a member setting reads from this hook. */
export type MemberSettings<T> = {
  readonly settings: MemberSettingsState<T>;
  readonly retry?: () => void;
  /**
   * Stores one change. The visible choice moves at once. The answer is the
   * problem of this change, or null.
   */
  readonly save: SaveMemberSettings<T>;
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
  // A new account, workspace or attempt has settings of its own, so a late
  // answer never reaches the ones that follow.
  const held = useRef<Held<T>>(nothingHeld<T>(null));
  // The person can come back to a workspace before its change has an answer.
  const unanswered = useRef(new Map<string, Held<T>>());
  const queue = useRef<Promise<void>>(Promise.resolve());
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
    if (accountId === null) {
      held.current = nothingHeld<T>(null);
      setSettings({ status: 'loading' });
      return;
    }
    const key = memberSettingsKey(source.name, accountId, workspaceId);
    const cached = source.decode(readKeptSetting(key));
    const own = unanswered.current.get(key) ?? nothingHeld(cached);
    held.current = own;
    const start = shownOf(own);
    /** Whether the answer of this read is still the one to show. */
    const fresh = (): boolean => held.current === own && !own.changed;
    setSettings(
      start === null
        ? { status: 'loading' }
        : { status: 'ready', settings: start },
    );
    void source
      .read(workspaceId)
      .then((answer) => {
        if (!fresh()) return;
        if (answer.kind === 'refused') {
          if (cached === null) setSettings({ status: 'unavailable' });
          return;
        }
        own.confirmed = answer.settings;
        writeRecord(accountId, key, source.encode(answer.settings));
        setSettings({ status: 'ready', settings: answer.settings });
      })
      .catch(() => {
        // No answer is a failed read and not an empty setting.
        if (fresh() && cached === null) setSettings({ status: 'unavailable' });
      });
  }, [source, accountId, workspaceId, attempt]);

  const save = useCallback<SaveMemberSettings<T>>(
    (change) => {
      const own = held.current;
      if (accountId === null || own.confirmed === null)
        return Promise.resolve(memberSettingsUnsent);
      const first = own.confirmed;
      const key = memberSettingsKey(source.name, accountId, workspaceId);
      const show = (): void => {
        const settings = shownOf(own);
        if (held.current === own && settings !== null)
          setSettings({ status: 'ready', settings });
      };
      own.changed = true;
      own.waiting.push(change);
      unanswered.current.set(key, own);
      show();
      // One change at a time, in the order the person made them, so the
      // server ends on the last choice and never on an earlier one.
      const sent = queue.current.then(async () => {
        const next = change(own.confirmed ?? first);
        const answer = await source.write(workspaceId, next);
        if (answer.kind === 'refused') return refusalSentence(source, answer);
        // The copy of this device is the copy of the scope of the change.
        writeRecord(accountId, key, source.encode(answer.settings));
        own.confirmed = answer.settings;
        return null;
      });
      // A change that throws must not stop every later change, so the chain
      // never stays in a rejected state, and the person reads why.
      const answer = sent
        .catch(() => memberSettingsUnsent)
        .then((problem) => {
          own.waiting.splice(own.waiting.indexOf(change), 1);
          if (own.waiting.length === 0) unanswered.current.delete(key);
          show();
          return problem;
        });
      queue.current = answer.then(() => {});
      return answer;
    },
    [source, accountId, workspaceId],
  );

  return {
    settings,
    save,
    retry: () => setAttempt((value) => value + 1),
  };
}
