import { useSession } from '../../app/session.ts';
import { useState, useEffect } from 'react';
import { type HostedPlanView, getHostedPlan } from '@tidynotebook/api-client';
import { observeHostedPlan } from '../../lib/plan-billing.ts';

export function useHostedPlan({
  enabled = true,
  waitForSetup = false,
}: {
  readonly enabled?: boolean;
  readonly waitForSetup?: boolean;
} = {}) {
  const { account } = useSession();
  const accountId = account?.accountId;
  const plan = enabled ? account?.hostedPlan : undefined;
  const key =
    plan === undefined
      ? null
      : `${accountId}:${String(account?.controls.revision)}:${plan.id}:${String(plan.canUpgrade)}`;
  const [generation, setGeneration] = useState(0);
  const [result, setResult] = useState<{
    readonly key: string;
    readonly view: HostedPlanView | null;
    readonly settingUp: boolean;
  }>();
  useEffect(() => {
    if (key === null) return;
    return observeHostedPlan(
      async (signal) => (await getHostedPlan({ signal })).data ?? null,
      (observation) => setResult({ key, ...observation }),
      waitForSetup,
    );
  }, [key, generation, plan, waitForSetup]);
  return {
    view: result?.key === key ? result.view : undefined,
    settingUp: result?.key === key && result.settingUp,
    retry: () => setGeneration((current) => current + 1),
  };
}
