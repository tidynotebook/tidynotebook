/** The budget of the mail that a person with no session can cause. */
import type { Logger } from '@tidynotebook/logging';
import type { ServerConfig } from '../config.ts';
import type { AttemptCounter } from '../plugins/attempt-store.ts';
import { budgetedTransport, type Mailer } from './mail.ts';

/**
 * The mailer of every message that a person with no session can cause.
 *
 * Each message goes through this one transport, so each counts against the
 * budget of its address. The count is shared by every server process.
 */
export function createStrangerMail(input: {
  readonly mail: Mailer;
  readonly attempts: Pick<AttemptCounter, 'count'>;
  readonly giveBack: (key: string) => Promise<void>;
  readonly config: Pick<ServerConfig, 'rateLimit'>;
  readonly logger: Logger;
}): Mailer {
  const { mail, attempts, giveBack, logger } = input;
  const { windowSeconds, max } = input.config.rateLimit.routes.addressMail;
  const key = (address: string): string => `stranger-mail:${address}`;
  return budgetedTransport(
    mail,
    {
      take: async (address) =>
        (await attempts.count(key(address), windowSeconds * 1000, Date.now()))
          .current <= max,
      giveBack: (address) => giveBack(key(address)),
    },
    () => logger.emit('mail.budget_exhausted', { scope: 'address' }),
  );
}
