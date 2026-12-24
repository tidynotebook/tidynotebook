/**
 * The display settings that wait for the account.
 *
 * The device keeps them by account ID, so a change of one person never goes
 * to the account of another one, and a change made with no connection goes
 * after the next start of the app too.
 */
import { displayPreferencesOf } from '@tidynotebook/core';
import type { DisplayChange } from './display-settings.ts';

type Unsent = ReadonlyMap<string, DisplayChange>;

function membersOf(
  { textSize, lineWidth, writingFont, accent, listSpacing }: DisplayChange,
  keeps: (name: keyof DisplayChange) => boolean,
): DisplayChange {
  return {
    ...(textSize !== undefined && keeps('textSize') && { textSize }),
    ...(lineWidth !== undefined && keeps('lineWidth') && { lineWidth }),
    ...(writingFont !== undefined && keeps('writingFont') && { writingFont }),
    ...(accent !== undefined && keeps('accent') && { accent }),
    ...(listSpacing !== undefined && keeps('listSpacing') && { listSpacing }),
  };
}

/** Reads the kept changes, and drops each value that is no choice. */
function unsentOf(source: string | null): Unsent {
  try {
    const value: unknown = JSON.parse(source ?? '{}');
    if (value === null || typeof value !== 'object') return new Map();
    return new Map(
      Object.entries(value).map(([accountId, change]: [string, unknown]) => {
        const known = displayPreferencesOf(change);
        const kept = new Map<string, unknown>(
          change !== null && typeof change === 'object'
            ? Object.entries(change)
            : [],
        );
        return [
          accountId,
          membersOf(known, (name) => kept.get(name) === known[name]),
        ];
      }),
    );
  } catch {
    return new Map();
  }
}

/** The account refuses a value that its server does not know. */
export type DisplayAnswer = 'stored' | 'refused' | 'failed';

export type UnsentDisplay = {
  /** Keeps a change now and sends it soon. False when this device cannot keep it. */
  readonly add: (accountId: string, change: DisplayChange) => boolean;
  /** Sends what waits for the account that is signed in. */
  readonly resend: () => void;
  /** True when the last request failed and one of these members waits. */
  readonly failed: (
    accountId: string,
    names: readonly (keyof DisplayChange)[],
  ) => boolean;
  readonly watch: (changed: () => void) => () => void;
};

/**
 * Sends the changes to the account, one request at a time.
 *
 * A person steps through sizes faster than a request answers, so the changes
 * between two requests go together and the last value of each member counts.
 * Only the changed members go: a browser can hold the choices of another
 * person, and they do not belong to this account.
 */
export function createUnsentDisplay({
  read,
  write,
  signedIn,
  isConfirmed,
  send,
  afterChanges,
  onReturn,
}: {
  readonly read: () => string | null;
  readonly write: (source: string) => boolean;
  /** The account of this browser now, which another tab can change. */
  readonly signedIn: () => string | null;
  /** Whether the server named the account, so the cookie is of this one. */
  readonly isConfirmed: (accountId: string) => boolean;
  readonly send: (change: DisplayChange) => Promise<DisplayAnswer>;
  /** Runs the last call after the changes of the person stop. */
  readonly afterChanges: (run: () => void) => void;
  /** Hears the next chance to send. Answers the function that stops it. */
  readonly onReturn: (listener: () => void) => () => void;
}): UnsentDisplay {
  const running = new Set<string>();
  const newer = new Set<string>();
  const failures = new Set<string>();
  const watchers = new Set<() => void>();
  let stopWaiting: (() => void) | null = null;
  let changing: string | null = null;

  const waiting = (accountId: string): DisplayChange =>
    unsentOf(read()).get(accountId) ?? {};

  function keep(accountId: string, change: DisplayChange): boolean {
    const all = new Map(unsentOf(read()));
    if (Object.keys(change).length === 0) all.delete(accountId);
    else all.set(accountId, change);
    return write(JSON.stringify(Object.fromEntries(all)));
  }

  function report(accountId: string, failed: boolean): void {
    if (failed) failures.add(accountId);
    else failures.delete(accountId);
    for (const changed of watchers) changed();
  }

  /**
   * Sends a change and answers the members that the account stored.
   *
   * A server refuses a full change for one member that it does not know, so
   * each member then goes alone and the refused one holds back no other.
   */
  async function deliver(
    accountId: string,
    change: DisplayChange,
  ): Promise<DisplayChange> {
    const answer = await send(change).catch(() => 'failed');
    if (answer === 'stored') return change;
    const names = Object.keys(change);
    if (answer !== 'refused' || names.length < 2) return {};
    let stored: DisplayChange = {};
    for (const name of names) {
      if (signedIn() !== accountId || !isConfirmed(accountId)) break;
      const member = membersOf(change, (other) => other === name);
      if ((await send(member).catch(() => 'failed')) === 'stored')
        stored = { ...stored, ...member };
    }
    return stored;
  }

  async function run(accountId: string): Promise<void> {
    if (running.has(accountId)) return;
    running.add(accountId);
    while (signedIn() === accountId) {
      const change = waiting(accountId);
      if (Object.keys(change).length === 0) {
        report(accountId, false);
        break;
      }
      if (!isConfirmed(accountId)) {
        report(accountId, true);
        break;
      }
      newer.delete(accountId);
      const stored = await deliver(accountId, change);
      const left = waiting(accountId);
      if (
        !keep(
          accountId,
          membersOf(left, (n) => left[n] !== stored[n]),
        )
      )
        break;
      const arrived = Object.keys(stored).length === Object.keys(change).length;
      if (changing === accountId) break;
      if (arrived || newer.has(accountId)) continue;
      report(accountId, true);
      stopWaiting ??= onReturn(resend);
      break;
    }
    running.delete(accountId);
  }

  function resend(): void {
    stopWaiting?.();
    stopWaiting = null;
    const accountId = signedIn();
    if (accountId !== null) void run(accountId);
  }

  return {
    add(accountId, change) {
      if (!keep(accountId, { ...waiting(accountId), ...change })) return false;
      newer.add(accountId);
      changing = accountId;
      afterChanges(() => {
        changing = null;
        void run(accountId);
      });
      return true;
    },
    resend,
    failed(accountId, names) {
      if (!failures.has(accountId)) return false;
      const change = waiting(accountId);
      return names.some((name) => change[name] !== undefined);
    },
    watch(changed) {
      watchers.add(changed);
      return () => watchers.delete(changed);
    },
  };
}
