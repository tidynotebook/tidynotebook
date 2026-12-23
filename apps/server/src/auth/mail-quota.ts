/**
 * The quota of the mail service of a hosted installation.
 *
 * Every message of the server goes through the one gate of this module, so
 * each counts, whatever sends it. The counts follow the calendar of the mail
 * service: a day and a month end at midnight in UTC. Other services can send
 * through the same account of the mail service, and this server does not see
 * their messages, so a refusal of the mail service stays the last word.
 */
import type { Logger } from '@tidynotebook/logging';
import type { MailCount, MailCounter } from '@tidynotebook/storage-server';
import { errorName } from '../logging.ts';
import {
  mailFailureReason,
  MailQuotaError,
  type MailPriority,
  type MailTransport,
} from './mail.ts';

/** The limits of the mail service, and the counts that warn the operator. */
export type MailQuota = {
  /** The messages of one day in UTC, or `null` for no daily limit. */
  readonly dayLimit: number | null;
  /** The messages of one calendar month in UTC. */
  readonly monthLimit: number;
  /** The part of each limit that only a recovery message can use. */
  readonly recoveryShare: number;
  /** The messages of one day that send a warning. */
  readonly dayWarnings: readonly number[];
  /** The parts of the month limit that send a warning. */
  readonly monthWarnings: readonly number[];
};

/**
 * The quota of the hosted installation. Change the plan of the mail service
 * here.
 *
 * The limits are those of Resend Pro. The daily warnings are for Resend Free,
 * which refuses a message after 100 in a day, so they come before that limit
 * while the account is still on that plan.
 */
export const hostedMailQuota: MailQuota = {
  dayLimit: null,
  monthLimit: 50_000,
  recoveryShare: 0.1,
  dayWarnings: [70, 90],
  monthWarnings: [0.5, 0.8],
};

export type MailGate = {
  /**
   * Whether the quota has room for one more message. A count that cannot be
   * read gives room, because the mail service still decides.
   */
  hasRoom(priority?: MailPriority): Promise<boolean>;
  /** The transport that keeps the quota and reports each failed message. */
  guard(transport: MailTransport): MailTransport;
};

/** Whether `count` leaves room for one more message of this priority. */
function roomIn(
  quota: MailQuota,
  count: MailCount,
  priority: MailPriority,
): boolean {
  const share = priority === 'recovery' ? 1 : 1 - quota.recoveryShare;
  return (
    count.month < quota.monthLimit * share &&
    (quota.dayLimit === null || count.day < quota.dayLimit * share)
  );
}

/**
 * Builds the gate of the messages.
 *
 * With no quota the gate counts nothing and still reports a failure, which is
 * the state of an installation that is not hosted.
 */
export function createMailGate(input: {
  readonly quota: MailQuota | null;
  readonly counter: MailCounter;
  readonly logger: Logger;
}): MailGate {
  const { quota, counter, logger } = input;
  const countFailed = (error: unknown): null => {
    logger.emit('mail.count_failed', { errorName: errorName(error) });
    return null;
  };

  const hasRoom = async (
    priority: MailPriority = 'normal',
  ): Promise<boolean> => {
    if (quota === null) return true;
    const count = await counter.mailSent().catch(countFailed);
    if (count === null || roomIn(quota, count, priority)) return true;
    logger.emit('mail.failed', { source: 'budget', reason: 'quota' });
    return false;
  };

  // The database answers each count once, so one process sends each warning,
  // and it sends it once in a period.
  const recordAccepted = async (): Promise<void> => {
    if (quota === null) return;
    const count = await counter.countMail().catch(countFailed);
    if (count === null) return;
    if (quota.dayWarnings.includes(count.day))
      logger.emit('mail.quota_near', { period: 'day', sent: count.day });
    if (
      quota.monthWarnings.some(
        (part) => Math.ceil(quota.monthLimit * part) === count.month,
      )
    )
      logger.emit('mail.quota_near', { period: 'month', sent: count.month });
  };

  return {
    hasRoom,
    guard: (transport) => ({
      supportUrl: transport.supportUrl ?? null,
      async send(message, priority) {
        if (!(await hasRoom(priority))) throw new MailQuotaError();
        try {
          await transport.send(message, priority);
        } catch (error) {
          logger.emit('mail.failed', {
            source: 'provider',
            reason: mailFailureReason(error),
          });
          throw error;
        }
        await recordAccepted();
      },
    }),
  };
}
