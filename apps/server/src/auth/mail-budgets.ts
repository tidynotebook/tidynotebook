/** The budgets of the mail that a person with no session can cause. */
import type { Logger } from '@tidynotebook/logging';
import type { ServerConfig } from '../config.ts';
import type { AttemptCounter } from '../plugins/attempt-store.ts';
import { budgetedTransport, type Mailer } from './mail.ts';

/**
 * The sign-up messages that a hosted installation sends in one day. The
 * daily plan of its mail service holds 100 messages, and the other messages
 * of strangers, such as password resets, need the rest.
 */
const hostedSignUpMailPerDay = 60;

export function createMailBudgets(input: {
  readonly mail: Mailer;
  readonly attempts: Pick<AttemptCounter, 'count'>;
  readonly config: Pick<ServerConfig, 'rateLimit' | 'accounts'>;
  readonly logger: Logger;
}) {
  const { mail, attempts, config, logger } = input;
  // Every message that a person with no session can cause goes through this
  // one transport, so each counts against the budget of its address. The count
  // is shared by every server process (records 0121 and 0141).
  const strangerMail = budgetedTransport(
    mail,
    async (address) =>
      (
        await attempts.count(
          `stranger-mail:${address}`,
          config.rateLimit.routes.addressMail.windowSeconds * 1000,
          Date.now(),
        )
      ).current <= config.rateLimit.routes.addressMail.max,
    () => logger.emit('mail.budget_exhausted', { scope: 'address' }),
  );
  // A hosted installation sends at most this many sign-up messages in a day.
  // A sign-up over it is refused before it makes an identity user, so no
  // account waits for a verification message that cannot leave.
  const signUpBudget =
    config.accounts.planLimits == null
      ? null
      : async (): Promise<boolean> => {
          const { current } = await attempts.count(
            'hosted-signup-mail',
            86_400_000,
            Date.now(),
          );
          if (current <= hostedSignUpMailPerDay) return true;
          logger.emit('mail.budget_exhausted', {
            scope: 'signup_day',
          });
          return false;
        };
  return { strangerMail, signUpBudget };
}
