import type {
  HostedPlan,
  HostedPlanAction,
  HostedPlanView,
} from '@notesapp/api-client';
import {
  maxApiKeys,
  maxOAuthGrants,
  maxPublishedLinksPerWorkspace,
} from '@notesapp/core';
import {
  Button,
  Card,
  Inline,
  ListRow,
  LoadingState,
  Meter,
  Notice,
  SectionHeading,
  Stack,
} from '@notesapp/ui';
import { useEffect, useLayoutEffect, useState, type ReactNode } from 'react';
import { HostedCheckout } from './hosted-checkout.tsx';
import { useLocation } from 'react-router';
import { useSession } from '../../app.tsx';
import { formatBytes } from '../../lib/accounts.ts';
import {
  billingDate,
  planNames,
  planStorageAnchor,
  priceUsd,
  proPlanAction,
} from '../../lib/hosted-plan.ts';
import { monthEndText, monthNotices } from '../../lib/monthly-limits.ts';
import {
  HostedPlanActionButton,
  useHostedPlan,
} from './hosted-plan-action.tsx';

function planStatus(plan: HostedPlan): string {
  switch (plan.state) {
    case 'payment_due':
      return 'We could not take your last payment. You keep your current plan while we try again.';
    case 'cancelling':
      return plan.endsAt
        ? `Your paid plan ends on ${billingDate(plan.endsAt)}.${
            plan.nextPlan === 'free'
              ? ' After that, you move to Free and can still read and export your notes.'
              : plan.nextPlan === undefined
                ? ''
                : ` After that, you move to ${planNames[plan.nextPlan]}.`
          }`
        : 'Your paid plan ends at the end of the current period.';
    case 'ended':
      return `Your ${plan.previousPlan === undefined ? 'paid' : planNames[plan.previousPlan]} plan ended. You can still read and export your notes.`;
    case 'pending':
      return 'Your plan change is in progress. Your current access stays in place until the change applies.';
    case 'active':
      if (plan.renewsAt !== undefined)
        return `Renews on ${billingDate(plan.renewsAt)}.`;
      return plan.id === 'free' ? 'No payment due.' : '';
  }
}

function paymentLine(plan: HostedPlan): string {
  if (plan.payment === undefined)
    return plan.id === 'free' ? '$0 USD per month' : '';
  const { amountCents, interval, plan: paidPlan, seats } = plan.payment;
  const price = `${priceUsd(amountCents)} USD per ${interval}`;
  return `${plan.id === 'pro_seat' ? `${planNames[paidPlan]} billing. ` : ''}${price}${
    paidPlan === 'pro'
      ? ` for ${String(seats)} ${seats === 1 ? 'seat' : 'seats'}`
      : ''
  }, plus tax`;
}

function mainAction(
  plan: HostedPlan,
): { readonly action: HostedPlanAction; readonly label: string } | null {
  if (plan.actions.includes('payment'))
    return { action: 'payment', label: 'Update payment method' };
  if (plan.actions.includes('upgrade'))
    return { action: 'upgrade', label: 'Upgrade' };
  if (plan.actions.includes('billing'))
    return {
      action: 'billing',
      label: plan.state === 'pending' ? 'View billing' : 'Manage billing',
    };
  if (plan.actions.includes('coverage'))
    return { action: 'coverage', label: 'View coverage' };
  return null;
}

function CurrentPlan({
  plan,
  full,
  openCheckout,
  checkoutPending,
}: {
  readonly plan: HostedPlan;
  readonly full: boolean;
  readonly openCheckout?: (() => void) | undefined;
  readonly checkoutPending: boolean;
}): ReactNode {
  const main = mainAction(plan);
  const action = checkoutPending && main?.action === 'upgrade' ? null : main;
  const price = paymentLine(plan);
  const status = planStatus(plan);
  const pro =
    plan.id === 'standard' && plan.state === 'active'
      ? proPlanAction(plan)
      : null;
  return (
    <Stack as="section" gap={2} aria-label="Current plan">
      <SectionHeading label="Current plan" divider />
      <Card responsive>
        <Inline
          align="start"
          justify="between"
          wrap
          gap={3}
          padX={{ fine: 0, coarse: 4 }}
          padY={{ fine: 1, coarse: 3 }}
        >
          <Stack gap={1} className="min-w-0 flex-1 basis-56">
            <p className="text-title-page tracking-heading text-strong">
              {planNames[plan.id]}
            </p>
            {price === '' ? null : (
              <p className="text-body text-muted">{price}</p>
            )}
            {plan.id === 'pro_seat' ? (
              <p className="text-secondary text-muted">
                A workspace owner covers your Pro seat. You can edit with others
                in the workspace that covers it.
              </p>
            ) : null}
            {status === '' ? null : (
              <p
                className={`text-secondary ${plan.state === 'payment_due' ? 'text-danger' : 'text-muted'}`}
              >
                {status}
              </p>
            )}
            {full && plan.state === 'ended' ? (
              <p className="text-secondary text-muted">
                Free up storage to save more.
              </p>
            ) : null}
          </Stack>
          {action === null && pro === null ? null : (
            <Inline wrap gap={2}>
              {action === null ? null : action.action === 'upgrade' &&
                openCheckout !== undefined ? (
                <Button onClick={openCheckout}>{action.label}</Button>
              ) : (
                <HostedPlanActionButton
                  action={action.action}
                  label={action.label}
                />
              )}
              {pro === null ? null : (
                <HostedPlanActionButton
                  action={pro}
                  label="See Pro plan"
                  variant="ghost"
                />
              )}
            </Inline>
          )}
        </Inline>
      </Card>
    </Stack>
  );
}

function usageText(value: number, max: number): string {
  return `${formatBytes(value, true)} of ${formatBytes(max, true)}`;
}

function usageRow(label: string, value: number, max: number | null): ReactNode {
  return max === null || max <= 0 ? (
    <ListRow as="div" label={label} value={`${formatBytes(value)}, no limit`} />
  ) : (
    <Meter label={label} value={value} max={max} text={usageText(value, max)} />
  );
}

function Usage({ view }: { readonly view: HostedPlanView }): ReactNode {
  const { controls, month, storage } = view;
  const seats = view.plan?.id === 'pro' ? view.seats : null;
  const ownedLimit = controls.planLimits?.ownedWorkspaces;
  const { hash } = useLocation();
  useLayoutEffect(() => {
    if (hash === `#${planStorageAnchor}`)
      document
        .getElementById(planStorageAnchor)
        ?.scrollIntoView({ block: 'start' });
  }, [hash]);
  return (
    <Stack as="section" gap={2} aria-label="Usage">
      <SectionHeading label="Usage" divider />
      <Card responsive>
        <Meter
          id={planStorageAnchor}
          label="Storage"
          value={storage.usedBytes}
          max={storage.limitBytes}
          text={usageText(storage.usedBytes, storage.limitBytes)}
        />
        {usageRow(
          'Note text and history',
          view.textBytes,
          controls.textLimitBytes,
        )}
        <ListRow
          as="div"
          label="Owned workspaces"
          value={
            ownedLimit === undefined
              ? `${String(view.ownedWorkspaces)}, no limit`
              : `${String(view.ownedWorkspaces)} of ${String(ownedLimit)}`
          }
        />
        {seats === null ? null : (
          <Meter
            label="Seats"
            value={seats.membersUsed + seats.pendingInvites + 1}
            max={seats.memberLimit + 1}
            text={`${String(seats.membersUsed + seats.pendingInvites + 1)} of ${String(seats.memberLimit + 1)} used, including ${String(seats.pendingInvites)} pending ${seats.pendingInvites === 1 ? 'invite' : 'invites'}`}
          />
        )}
        {usageRow(
          'Downloads this month',
          month.downloadBytes,
          controls.downloadLimitBytes,
        )}
        {controls.planLimits?.publishing === false
          ? null
          : usageRow(
              'Published transfer this month',
              month.publishedTransferBytes,
              controls.publishedTransferLimitBytes,
            )}
      </Card>
      <p className="text-secondary text-muted">
        Note text and history count toward storage. Monthly transfer resets{' '}
        {monthEndText(month.endsAt)} at 00:00 UTC.
      </p>
      {monthNotices(month, undefined, 'unknown').map((notice) => (
        <Notice key={notice} message={notice} />
      ))}
    </Stack>
  );
}

function Features({ view }: { readonly view: HostedPlanView }): ReactNode {
  const { controls } = view;
  return (
    <Stack as="section" gap={2} aria-label="Plan features">
      <SectionHeading label="Plan features" divider />
      <Card responsive>
        <ListRow
          as="div"
          label="API keys and connected agents"
          help={
            maxApiKeys === maxOAuthGrants
              ? `Up to ${String(maxApiKeys)} of each`
              : `Up to ${String(maxApiKeys)} keys and ${String(maxOAuthGrants)} connected agents`
          }
        />
        <ListRow
          as="div"
          label="Notes and files"
          help="Sync, history, import and export. Up to 1 MiB per note and 20 MiB per attachment."
        />
        <ListRow
          as="div"
          label="Task reminders"
          help={
            controls.planLimits?.externalReminders === false
              ? 'Browser push'
              : 'Browser push and ntfy'
          }
        />
        <ListRow
          as="div"
          label="Public note links"
          help={
            controls.planLimits?.publishing === false
              ? 'Available on Standard and Pro'
              : `Up to ${String(maxPublishedLinksPerWorkspace)} per workspace`
          }
        />
        <ListRow
          as="div"
          label="Workspace sharing and live editing"
          help={
            view.plan?.id === 'pro_seat'
              ? 'In the workspace that covers your seat'
              : controls.features.collaboration
                ? 'Included'
                : 'Available on Pro'
          }
        />
      </Card>
    </Stack>
  );
}

export function HostedPlanSettings(): ReactNode {
  const canOpenBilling = useSession().account?.installationRole === 'member';
  const { view, retry } = useHostedPlan();
  const [checkoutVisible, setCheckoutVisible] = useState(false);
  const [paid, setPaid] = useState(false);
  const pending =
    paid && (view?.plan?.id === 'free' || view?.plan?.state === 'pending');
  useEffect(() => {
    if (!pending) return;
    const refresh = window.setInterval(retry, 3000);
    const stop = window.setTimeout(
      () => window.clearInterval(refresh),
      120_000,
    );
    return () => {
      window.clearInterval(refresh);
      window.clearTimeout(stop);
    };
  }, [pending, retry]);
  if (view === undefined)
    return <LoadingState label="Loading plan and billing" />;
  if (view?.plan == null) {
    return (
      <Notice message="Plan details are unavailable.">
        <Button variant="secondary" onClick={retry}>
          Try again
        </Button>
        {canOpenBilling ? (
          <HostedPlanActionButton
            action="billing"
            label="Open billing"
            variant="secondary"
          />
        ) : null}
      </Notice>
    );
  }
  return (
    <Stack gap={{ fine: 6, coarse: 4 }}>
      <CurrentPlan
        plan={view.plan}
        openCheckout={
          view.checkout === true ? () => setCheckoutVisible(true) : undefined
        }
        checkoutPending={pending}
        full={
          view.storage.usedBytes >= view.storage.limitBytes ||
          (view.controls.textLimitBytes !== null &&
            view.textBytes >= view.controls.textLimitBytes)
        }
      />
      {checkoutVisible &&
      view.checkout === true &&
      view.plan.actions.includes('upgrade') ? (
        <HostedCheckout
          onClose={() => setCheckoutVisible(false)}
          onPaid={() => {
            setCheckoutVisible(false);
            setPaid(true);
            retry();
          }}
        />
      ) : null}
      {pending ? (
        <Notice message="Your payment is being confirmed.">
          <Button variant="secondary" onClick={retry}>
            Check plan
          </Button>
        </Notice>
      ) : null}
      <Usage view={view} />
      <Features view={view} />
    </Stack>
  );
}
