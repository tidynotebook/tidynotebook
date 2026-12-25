import type {
  Account,
  HostedPlanAction,
  HostedPlanLabel,
} from '@tidynotebook/api-client';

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

export const planStorageAnchor = 'plan-storage';

export function storagePressure(
  storage: Account['storage'],
): 'below' | 'near' | 'full' {
  if (storage.limitBytes <= 0 || storage.usedBytes / storage.limitBytes < 0.8)
    return 'below';
  return storage.usedBytes >= storage.limitBytes ? 'full' : 'near';
}
