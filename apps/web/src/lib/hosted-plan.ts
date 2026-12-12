import type {
  Account,
  HostedPlan,
  HostedPlanAction,
  HostedPlanLabel,
  HostedPlanView,
} from '@tidynotebook/api-client';

const setupPollMs = 1000;
const setupWindowMs = 6000;

type HostedPlanObservation = {
  readonly view: HostedPlanView | null;
  readonly settingUp: boolean;
};

export function observeHostedPlan(
  read: (signal: AbortSignal) => Promise<HostedPlanView | null>,
  receive: (result: HostedPlanObservation) => void,
  waitForSetup: boolean,
): () => void {
  const request = new AbortController();
  let retry: ReturnType<typeof setTimeout> | undefined;
  let deadline: ReturnType<typeof setTimeout> | undefined;

  const stop = (): void => {
    clearTimeout(retry);
    clearTimeout(deadline);
    request.abort();
  };
  const finish = (view: HostedPlanView | null): void => {
    stop();
    receive({ view, settingUp: false });
  };
  const load = async (): Promise<void> => {
    const view = await read(request.signal).catch(() => null);
    if (request.signal.aborted) return;
    if (!waitForSetup || view?.plan !== null) {
      finish(view);
      return;
    }
    if (deadline === undefined) {
      deadline = setTimeout(() => finish(view), setupWindowMs);
      receive({ view, settingUp: true });
    }
    retry = setTimeout(() => void load(), setupPollMs);
  };
  void load();
  return stop;
}

export const planNames: Readonly<Record<HostedPlanLabel['id'], string>> = {
  free: 'Free',
  standard: 'Standard',
  pro: 'Pro',
  pro_seat: 'Pro seat',
  manual: 'Managed access',
  trial: 'Standard trial',
  unavailable: 'Plan and billing',
};

export function planMenuLabel(id: HostedPlanLabel['id']): string {
  return id === 'free' || id === 'standard' || id === 'pro'
    ? `${planNames[id]} plan`
    : planNames[id];
}

export function planActionPath(action: HostedPlanAction): string {
  return `/app-plan/${action.replaceAll('_', '-')}`;
}

export function proPlanAction(plan: HostedPlan): HostedPlanAction | null {
  if (plan.actions.includes('choose_pro')) return 'choose_pro';
  if (plan.actions.includes('change_to_pro')) return 'change_to_pro';
  return null;
}

export const planStorageAnchor = 'plan-storage';

export function storagePressure(
  storage: Account['storage'],
): 'below' | 'near' | 'full' {
  if (storage.limitBytes <= 0 || storage.usedBytes / storage.limitBytes < 0.8)
    return 'below';
  return storage.usedBytes >= storage.limitBytes ? 'full' : 'near';
}

export function priceUsd(cents: number): string {
  return new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: 'USD',
    minimumFractionDigits: cents % 100 === 0 ? 0 : 2,
  }).format(cents / 100);
}

export function billingDate(date: string): string {
  return new Intl.DateTimeFormat(undefined, {
    dateStyle: 'full',
    timeZone: 'UTC',
  }).format(new Date(date));
}
