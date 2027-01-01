import {
  browserRefusesTracking,
  browserSignals,
  connectAnalytics,
} from '../lib/product-analytics.ts';
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type Dispatch,
  type SetStateAction,
} from 'react';
import {
  failedStatus,
  getAccount,
  type Account,
  type Preferences,
} from '@tidynotebook/api-client';
import { waitsForConsent } from '../lib/legal-wait.ts';
import { createAccountRecheck } from '../lib/locked.ts';
import { pageWaitMs, settlesWithin } from '../lib/start-wait.ts';
import { createTrialRecheck } from '../lib/trial-recheck.ts';
import { problemMessage } from './problem-message.ts';
import { sharePath } from '../pwa/app-entries.ts';
import {
  cachedAccount,
  isAccountLeft,
  keptAccountId,
  openAccount,
  openAccountKey,
  rememberAccount,
} from './kept-account.ts';
import { isConfirmedAccount, showAccount } from './shown-account.ts';
import { readStored } from './stored-value.ts';
import type { SessionStatus } from './session-context.ts';

/**
 * Starts product analytics for the signed-in account while it allows them,
 * and stops it when the account, its choice or its consent period changes.
 */
export function useProductAnalytics(
  accountId: string | null,
  allows: boolean,
  period: string | undefined,
): void {
  useEffect(() => {
    if (
      accountId === null ||
      !allows ||
      period === undefined ||
      browserRefusesTracking(browserSignals())
    )
      return;
    return connectAnalytics(async () =>
      (await import('../lib/analytics.ts')).startBrowserAnalytics(period),
    );
  }, [accountId, allows, period]);
}

/** Reads the account again when its trial ends. */
function useTrialEnd(account: Account | null, recheck: () => void): void {
  const [trialRecheck] = useState(() => createTrialRecheck(recheck));
  useEffect(() => {
    if (
      account?.controls.trialState !== 'active' ||
      account.controls.trialEndsAt === null
    )
      return;
    const end = Date.parse(account.controls.trialEndsAt);
    let timer: number | undefined;
    const check = (): void => {
      window.clearTimeout(timer);
      const now = Date.now();
      if (now >= end)
        timer = window.setTimeout(check, trialRecheck(performance.now()));
      else
        timer = window.setTimeout(
          check,
          Math.min(2147483647, end - Date.now()),
        );
    };
    check();
    window.addEventListener('focus', check);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener('focus', check);
    };
  }, [account, trialRecheck]);
}

/** Tells the client which account the page shows. */
function useShownAccount(
  status: SessionStatus,
  account: Account | null,
  confirmed: boolean,
  recheck: () => void,
): void {
  const accountId = account?.accountId;
  // A layout effect, so the screens below read it in their first effect.
  useLayoutEffect(() => {
    showAccount(
      status === 'signed-in' && accountId !== undefined
        ? { accountId, confirmed, recheck }
        : null,
    );
  }, [status, accountId, confirmed, recheck]);
}

/**
 * The account with the answer of a write. Until the server named the account,
 * the answer can be of the account of the cookie, so it changes nothing.
 */
function withAnswer(
  account: Account | null,
  answer: Partial<Pick<Account, 'preferences' | 'name'>>,
): Account | null {
  return account === null || !isConfirmedAccount(account.accountId)
    ? account
    : { ...account, ...answer };
}

/** Takes the settings and the name that a write of the account returned. */
function useWriteAnswers(setAccount: Dispatch<SetStateAction<Account | null>>) {
  const adoptPreferences = useCallback(
    (preferences: Preferences): void => {
      setAccount((current) => withAnswer(current, { preferences }));
    },
    [setAccount],
  );

  const adoptProfileName = useCallback(
    (name: string): void => {
      setAccount((current) => withAnswer(current, { name }));
    },
    [setAccount],
  );

  return { adoptPreferences, adoptProfileName };
}

/** How long one read of the account again can take. */
const accountReadLimitMs = 5000;

/** Disowns the shared item of a start that finds no session. */
function disownOpenedShare(): void {
  // The sign-in page replaces this address while the module loads.
  const { pathname, search } = window.location;
  if (pathname === sharePath)
    import('../pwa/shared-item-arrival.ts')
      .then(({ disownArrival }) => disownArrival(search))
      .catch(() => {});
}

/**
 * The answer of `read`, or of a new read each time that another tab signed in
 * or out meanwhile, because the answer can then be of the account before that.
 */
async function answerOfOpenAccount(
  read: ReturnType<typeof getAccount<false>>,
  isDropped: () => boolean,
): ReturnType<typeof getAccount<false>> {
  const openBefore = readStored(openAccountKey);
  const answer = await read;
  return isDropped() || readStored(openAccountKey) === openBefore
    ? answer
    : answerOfOpenAccount(getAccount(), isDropped);
}

/** Loads the account once and reloads it whenever `generation` changes. */
export function useSessionLoader(
  generation: number,
  initialAccount: ReturnType<typeof getAccount<false>>,
): {
  readonly status: SessionStatus;
  readonly account: Account | null;
  readonly error: string | null;
  readonly confirmed: boolean;
  readonly ended: boolean;
  readonly adoptPreferences: (preferences: Preferences) => void;
  readonly adoptProfileName: (name: string) => void;
  readonly recheck: () => void;
  /** Drops the account and each read of it that runs. */
  readonly invalidate: () => void;
  readonly reportError: (message: string) => void;
} {
  const [status, setStatus] = useState<SessionStatus>('loading');
  const [account, setAccount] = useState<Account | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [confirmed, setConfirmed] = useState(false);
  const [ended, setEnded] = useState(false);
  // The session epoch. A load of the session and a sign-out move it on, and a
  // read of the account again that started in an earlier one is dropped.
  const epoch = useRef(0);
  // Counts the answers of a recheck, which are newer than the first read.
  const rechecked = useRef(0);

  useEffect(() => {
    let cancelled = false;
    epoch.current += 1;
    const recheckedBefore = rechecked.current;
    const isDropped = (): boolean =>
      cancelled || rechecked.current !== recheckedBefore;
    async function load(): Promise<void> {
      setStatus('loading');
      setError(null);
      setEnded(false);
      setConfirmed(false);
      const read = answerOfOpenAccount(
        generation === 0 ? initialAccount : getAccount(),
        isDropped,
      );
      let isOpen = false;
      if (
        generation === 0 &&
        !(await settlesWithin(read, pageWaitMs(performance.now())))
      ) {
        const kept = await cachedAccount();
        if (cancelled) return;
        if (kept !== null) {
          setAccount(kept);
          setStatus('signed-in');
          isOpen = true;
        }
      }
      const result = await read;
      if (isDropped()) return;
      if (result.error !== undefined || result.data === undefined) {
        const responseStatus = failedStatus(result.response);
        if (responseStatus === 401) {
          if (generation === 0) disownOpenedShare();
          setEnded(keptAccountId() !== null);
          rememberAccount(null);
          setAccount(null);
          setStatus('signed-out');
          return;
        }
        const cached = await cachedAccount();
        if (cancelled) return;
        if (
          cached !== null &&
          // The person can already type in the notes of the device, so only a
          // session that ended closes them.
          (isOpen || responseStatus === 0 || responseStatus >= 500)
        ) {
          setAccount(cached);
          setStatus('signed-in');
          return;
        }
        setAccount(null);
        setStatus('signed-out');
        setError(problemMessage(result.error));
        return;
      }
      openAccount(result.data);
      setAccount(result.data);
      setStatus('signed-in');
      setConfirmed(true);
    }
    void load();
    return () => {
      cancelled = true;
    };
  }, [generation, initialAccount]);

  const answers = useWriteAnswers(setAccount);

  // The cached account follows the settings that a write returned, so a start
  // with no connection reads the settings of the last write.
  useEffect(() => {
    if (status === 'signed-in' && account !== null) rememberAccount(account);
  }, [status, account]);

  // One read at a time, and one more for the notices that came while it ran
  // (`lib/locked.ts`). The recheck lives as long as the application.
  const [recheck] = useState(() =>
    createAccountRecheck<Account>({
      read: async (signal) => {
        const result = await getAccount({ signal });
        return {
          status: result.response?.status ?? 0,
          account: result.data,
        };
      },
      limit: () => AbortSignal.timeout(accountReadLimitMs),
      epoch: () => epoch.current,
      adopt: (read) => {
        // An answer from before a sign-out in another tab.
        if (isConfirmedAccount(read.accountId) && isAccountLeft(read.accountId))
          return;
        rechecked.current += 1;
        openAccount(read);
        setAccount(read);
        setStatus('signed-in');
        setError(null);
        setConfirmed(true);
      },
      signOut: () => {
        rechecked.current += 1;
        setEnded(true);
        rememberAccount(null);
        setAccount(null);
        setStatus('signed-out');
      },
    }),
  );

  useShownAccount(status, account, confirmed, recheck);

  // The person can accept the legal documents in another browser, so the
  // consent page also reads the account again when the person comes back.
  const rechecksOnFocus =
    account !== null &&
    (account.hostedPlan !== undefined || waitsForConsent(account));
  useEffect(() => {
    if (!rechecksOnFocus) return;
    window.addEventListener('focus', recheck);
    return () => window.removeEventListener('focus', recheck);
  }, [rechecksOnFocus, recheck]);

  useTrialEnd(account, recheck);

  const invalidate = useCallback((): void => {
    epoch.current += 1;
    setAccount(null);
  }, []);

  return {
    status,
    account,
    error,
    confirmed,
    ended,
    ...answers,
    recheck,
    reportError: setError,
    invalidate,
  };
}
