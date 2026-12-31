import type { HostedPlanAction } from '@tidynotebook/api-client';
import {
  Button,
  Card,
  CardPart,
  ExternalLinkIcon,
  FormProblem,
  Inline,
  Notice,
  SectionHeading,
  Stack,
} from '@tidynotebook/ui';
import type { ReactNode } from 'react';
import { planActionPath } from '../../lib/hosted-plan.ts';
import { priceUsd, proPlanAction } from '../../lib/plan-billing.ts';
import { useOpenPortal } from './open-portal.ts';
import { useHostedPlan } from './use-hosted-plan.ts';

export function HostedPlanActionButton({
  action,
  label,
  variant = 'primary',
  align = 'end',
}: {
  readonly action: HostedPlanAction;
  readonly label: string;
  readonly variant?: 'primary' | 'secondary' | 'ghost';
  /**
   * The side on which the button stays when an error appears below it. In a
   * card, the button goes below the text on a phone, to the start.
   */
  readonly align?: 'start' | 'end' | 'card';
}): ReactNode {
  const portal = useOpenPortal();
  return (
    <Stack
      gap={2}
      align={align === 'start' ? 'start' : 'end'}
      className={`min-w-0 ${align === 'card' ? 'narrow-coarse:items-start' : ''}`}
    >
      <Button
        variant={variant}
        icon={<ExternalLinkIcon />}
        busyText={portal.busyText}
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

/** The failure of a form, with the upgrade when the plan is the cause. */
export function PlanProblem({
  message,
  upgrade,
}: {
  readonly message: string;
  readonly upgrade: boolean;
}): ReactNode {
  return (
    <FormProblem message={message}>
      {upgrade ? <HostedPlanUpgrade /> : null}
    </FormProblem>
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
        <CardPart>
          <Inline wrap align="start" justify="between" gap={3}>
            <Stack className="min-w-0 flex-1 basis-56" gap={1}>
              <p className="text-body text-strong">
                Invite people to this workspace and edit notes together.
              </p>
              {plan?.proMonthlyPriceCents === undefined ? null : (
                <p className="text-secondary text-muted">
                  Pro costs {priceUsd(plan.proMonthlyPriceCents)} USD per seat
                  per month, plus tax.
                </p>
              )}
            </Stack>
            {action === null ? null : (
              <HostedPlanActionButton
                action={action}
                label="See Pro plan"
                align="card"
              />
            )}
          </Inline>
        </CardPart>
      </Card>
    </Stack>
  );
}
