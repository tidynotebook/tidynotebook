import type {
  Dispatch,
  NotificationHealth,
  NotificationWork,
} from '@tidynotebook/core';
import { notificationWorkerUrl } from './notification-worker-role.ts';
import { databaseWorkloads } from './database-workloads.ts';
import { openPool, poolSizes } from './pool.ts';
import { operational } from './workspace-store/errors.ts';

export function openNotificationWork(
  runtimeUrl: string,
  kinds: readonly string[] = ['ntfy', 'webpush'],
) {
  const pool = openPool({
    connectionString: notificationWorkerUrl(runtimeUrl),
    poolName: 'notifications',
    max: poolSizes.notifications,
    connectionTimeoutMillis: 1_000,
    statement_timeout: databaseWorkloads.notifications.statementTimeoutMs,
    lock_timeout: databaseWorkloads.notifications.lockTimeoutMs,
    query_timeout: 8_000,
  });
  return {
    async computeSchedules() {
      const answer = await pool.query<{ count: number }>(
        'select public.compute_schedules() as count',
      );
      return answer.rows[0]?.count ?? 0;
    },
    async planDueSchedules() {
      const answer = await pool.query<{ count: number }>(
        'select public.plan_due_schedules() as count',
      );
      return answer.rows[0]?.count ?? 0;
    },
    async claimDelivery(allowReceiptResends = true) {
      const answer = await pool.query<{ token: string | null }>(
        'select public.claim_deliveries($1::text[],$2) as token',
        [kinds, allowReceiptResends],
      );
      return answer.rows[0]?.token ?? null;
    },
    async beginDispatch(token) {
      const answer = await pool.query<{ dispatch: Dispatch | null }>(
        'select public.begin_dispatch($1) as dispatch',
        [token],
      );
      return answer.rows[0]?.dispatch ?? null;
    },
    async startReceiptResend(token) {
      const answer = await pool.query<{ started: boolean }>(
        'select public.start_receipt_resend($1) as started',
        [token],
      );
      return answer.rows[0]?.started === true;
    },
    async cancelReceiptResend(token) {
      await pool.query('select public.cancel_receipt_resend($1)', [token]);
    },
    async recordDeliveryResult(token, result) {
      await pool.query(
        'select public.record_delivery_result($1, $2, $3, $4, $5, $6, $7)',
        [
          token,
          result.kind,
          result.kind === 'retry' ? (result.afterSeconds ?? null) : null,
          'reason' in result ? result.reason : null,
          result.statusCode ?? null,
          result.kind === 'retry' ? (result.failure ?? null) : null,
          result.kind === 'accepted' && result.receiptExpected === true,
        ],
      );
    },
    async recordReceipt(id: string) {
      try {
        await pool.query('select public.record_notification_receipt($1)', [id]);
      } catch (error) {
        throw operational(error);
      }
    },
    async health() {
      const answer = await pool.query<{ health: NotificationHealth }>(
        'select public.notification_delivery_health() as health',
      );
      return answer.rows[0]?.health;
    },
    close: () => pool.end(),
  } satisfies NotificationWork & {
    recordReceipt(id: string): Promise<void>;
    health(): Promise<NotificationHealth | undefined>;
    close(): Promise<void>;
  };
}
