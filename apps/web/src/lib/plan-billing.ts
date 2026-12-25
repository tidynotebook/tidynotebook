import type {
  HostedPlan,
  HostedPlanAction,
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

export function proPlanAction(plan: HostedPlan): HostedPlanAction | null {
  if (plan.actions.includes('choose_pro')) return 'choose_pro';
  if (plan.actions.includes('change_to_pro')) return 'change_to_pro';
  return null;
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
