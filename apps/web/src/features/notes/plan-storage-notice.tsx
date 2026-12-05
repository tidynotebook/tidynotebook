import { CloseIcon, IconButton, Notice } from '@notesapp/ui';
import { useEffect, useLayoutEffect, useState, type ReactNode } from 'react';
import { useLocation } from 'react-router';
import { useSession } from '../../app.tsx';
import { storageLine } from '../../lib/accounts.ts';
import { planStorageAnchor, storagePressure } from '../../lib/hosted-plan.ts';
import { searchWithSettings } from '../../lib/settings-address.ts';
import { useOpenSettings } from '../../shell/settings-modal.tsx';

function keptDismissal(key: string): string | null {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

function storeDismissal(key: string, value: string | null): void {
  try {
    if (value === null) window.localStorage.removeItem(key);
    else window.localStorage.setItem(key, value);
  } catch {
    // The current page still keeps its dismissal if storage is unavailable.
  }
}

export function PlanStorageNotice(): ReactNode {
  const { account, recheck, error } = useSession();
  const openSettings = useOpenSettings();
  const { pathname, search } = useLocation();
  const plan = account?.hostedPlan;
  const usable =
    account !== null &&
    plan !== undefined &&
    plan.id !== 'unavailable' &&
    error === null;
  const key = `notesapp.plan-storage.${account?.accountId ?? ''}`;
  const state = account === null ? 'below' : storagePressure(account.storage);
  const crossing = `${plan?.id ?? ''}:${String(account?.storage.limitBytes ?? 0)}`;
  const [dismissed, setDismissed] = useState(() => ({
    key,
    value: usable ? keptDismissal(key) : null,
  }));
  useLayoutEffect(() => {
    if (!usable) return;
    const prior = keptDismissal(key);
    if (state === 'below' || (prior !== null && prior !== crossing)) {
      storeDismissal(key, null);
      setDismissed({ key, value: null });
    } else if (prior !== null) {
      setDismissed({ key, value: prior });
    }
  }, [usable, key, crossing, state]);
  const hosted = plan !== undefined;
  useEffect(() => {
    if (!hosted) return;
    const refresh = (): void => {
      if (document.visibilityState === 'visible') recheck();
    };
    const timer = window.setInterval(refresh, 60_000);
    return () => window.clearInterval(timer);
  }, [hosted, recheck]);

  if (
    !usable ||
    state !== 'near' ||
    (dismissed.key === key && dismissed.value === crossing)
  )
    return null;
  const percent = Math.floor(
    (100 * account.storage.usedBytes) / account.storage.limitBytes,
  );
  return (
    <Notice
      className="flex-nowrap! [&>span:first-child]:self-start [&>span:first-child]:pt-1"
      message={
        <>
          <span className="text-label narrow-coarse:block">
            Storage is {String(percent)}% full.
          </span>{' '}
          <span className="text-secondary text-muted">
            {storageLine(account.storage)}.
          </span>{' '}
          <a
            href={`${pathname}${searchWithSettings(search, 'billing')}#${planStorageAnchor}`}
            className="inline-flex min-h-7 items-center whitespace-nowrap text-secondary text-accent no-underline hover:underline coarse:min-h-touch-target"
            onClick={(event) => {
              if (
                event.metaKey ||
                event.ctrlKey ||
                event.altKey ||
                event.shiftKey
              )
                return;
              event.preventDefault();
              openSettings('billing', event.currentTarget, planStorageAnchor);
            }}
          >
            View usage
          </a>
        </>
      }
    >
      <IconButton
        glyph={<CloseIcon />}
        label="Dismiss storage notice"
        onClick={(event) => {
          const heading = event.currentTarget
            .closest('main')
            ?.querySelector('h1');
          heading?.setAttribute('tabindex', '-1');
          heading?.focus({ preventScroll: true });
          storeDismissal(key, crossing);
          setDismissed({ key, value: crossing });
        }}
      />
    </Notice>
  );
}
