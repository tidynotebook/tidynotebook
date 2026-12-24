/** The budget of the mail that a person with no session can cause. */
import { canonicalEmail } from '@tidynotebook/core';
import type { Logger } from '@tidynotebook/logging';
import type { ServerConfig } from '../config.ts';
import type { AttemptCounter } from '../plugins/attempt-store.ts';
import { budgetedTransport, type BudgetedMailer, type Mailer } from './mail.ts';

/** What a person with no session asks for. Each purpose has its own count. */
export type StrangerMailPurpose = 'sign-up' | 'password-reset';

/**
 * The mailer of the messages of one purpose that a person with no session can
 * cause.
 *
 * Each message counts against the budget of its mailbox. The count is shared
 * by every server process. One purpose never uses the messages of the other.
 *
 * Every spelling of one mailbox shares one budget. A sign-up with another
 * spelling of the address of an account sends its message to that account, so
 * a budget for each spelling would answer whether the account exists.
 */
export function createStrangerMail(input: {
  readonly purpose: StrangerMailPurpose;
  readonly mail: Mailer;
  readonly attempts: Pick<AttemptCounter, 'count'>;
  readonly giveBack: (key: string) => Promise<void>;
  readonly limit: ServerConfig['rateLimit']['routes']['addressMail'];
  readonly logger: Logger;
}): BudgetedMailer {
  const { purpose, mail, attempts, giveBack, logger } = input;
  const { windowSeconds, max } = input.limit;
  const windowMs = windowSeconds * 1000;
  return budgetedTransport(
    mail,
    {
      take: async (address) => {
        const key = `stranger-mail:${purpose}:${canonicalEmail(address) ?? address}`;
        const takenAt = Date.now();
        const { current, ttl } = await attempts.count(key, windowMs, takenAt);
        if (current > max) return null;
        return {
          // A later window does not hold this message, so it gets nothing
          // back.
          giveBack: async () => {
            if (Date.now() < takenAt + ttl) await giveBack(key);
          },
        };
      },
    },
    () => logger.emit('mail.budget_exhausted', { scope: 'address' }),
  );
}
