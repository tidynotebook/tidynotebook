import type {
  Account,
  HostedPlan,
  HostedPlanAction,
  HostedPlanLabel,
} from '@notesapp/api-client';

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
