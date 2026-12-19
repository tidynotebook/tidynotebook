import {
  getHostedPlan,
  type HostedPlanAction,
  type HostedPlanView,
} from '@tidynotebook/api-client';
import {
  Button,
  Card,
  ExternalLinkIcon,
  Inline,
  Notice,
  SectionHeading,
  Stack,
} from '@tidynotebook/ui';
import { useEffect, useState, type ReactNode } from 'react';
import { useSession } from '../../app/session.ts';
import {
  observeHostedPlan,
  planActionPath,
  priceUsd,
  proPlanAction,
} from '../../lib/hosted-plan.ts';
import { useOpenPortal } from './open-portal.ts';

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

export function HostedPlanActionButton({
  action,
  label,
  variant = 'primary',
}: {
  readonly action: HostedPlanAction;
  readonly label: string;
  readonly variant?: 'primary' | 'secondary' | 'ghost';
}): ReactNode {
  const portal = useOpenPortal();
  return (
    <Stack gap={2} className="min-w-0 items-start">
      <Button
        variant={variant}
        icon={<ExternalLinkIcon />}
        disabled={portal.busy}
        onClick={() => {
          void portal.open(planActionPath(action), true);
        }}
      >
        {label}
      </Button>
      {portal.error === '' ? null : (
        <Notice tone="problem" message={portal.error} />
      )}
    </Stack>
  );
}

export function HostedPlanUpgrade(): ReactNode {
  const { view } = useHostedPlan();
  if (view?.plan?.actions.includes('upgrade') !== true) return null;
  return (
    <HostedPlanActionButton
      action="upgrade"
      label="Upgrade"
      variant="secondary"
    />
  );
}

export function HostedPlanSeatAction(): ReactNode {
  const { view } = useHostedPlan();
  if (view?.plan?.actions.includes('seats') !== true) return null;
  return (
    <HostedPlanActionButton
      action="seats"
      label="Manage seats"
      variant="secondary"
    />
  );
}

export function CollaborationPlanPrompt(): ReactNode {
  const { view } = useHostedPlan();
  const plan = view?.plan;
  const action = plan ? proPlanAction(plan) : null;
  return (
    <Stack as="section" aria-label="Invite people with Pro" gap={2}>
      <SectionHeading label="Invite people with Pro" divider />
      <Card responsive>
        <Inline
          wrap
          align="start"
          justify="between"
          gap={3}
          padX={{ fine: 0, coarse: 4 }}
          padY={{ fine: 1, coarse: 3 }}
        >
          <Stack className="min-w-0 flex-1 basis-56" gap={1}>
            <p className="text-body text-strong">
              Invite people to this workspace and edit notes together.
            </p>
            {plan?.proMonthlyPriceCents === undefined ? null : (
              <p className="text-secondary text-muted">
                Pro costs {priceUsd(plan.proMonthlyPriceCents)} USD per seat per
                month, plus tax.
              </p>
            )}
          </Stack>
          {action === null ? null : (
            <HostedPlanActionButton action={action} label="See Pro plan" />
          )}
        </Inline>
      </Card>
    </Stack>
  );
}
