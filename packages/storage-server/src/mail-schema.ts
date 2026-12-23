/** The table of the mail count. `schema.ts` holds every other table. */
import { sql } from 'drizzle-orm';
import { check, date, integer, pgTable } from 'drizzle-orm/pg-core';

/**
 * The messages that the mail service accepted on one day in UTC. The quota of
 * the service has a day and a calendar month in UTC, and the month is the sum
 * of its days. The runtime role reaches it through two functions.
 */
export const mailDays = pgTable(
  'mail_days',
  {
    day: date('day').primaryKey(),
    sent: integer('sent').notNull(),
  },
  (table) => [check('mail_days_sent_check', sql`${table.sent} > 0`)],
);
