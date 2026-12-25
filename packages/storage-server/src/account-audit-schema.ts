/** The table of the audit trail of the accounts. */
import { sql } from 'drizzle-orm';
import { index, pgTable, text, timestamp, uuid } from 'drizzle-orm/pg-core';
import { accounts } from './schema.ts';

/**
 * A content free record of a protected action of one account.
 *
 * The trail belongs to an account and not to a workspace, so it can hold the
 * record of a workspace deletion and of a password recovery. The first removes
 * every row of the workspace it describes, and the second belongs to no
 * workspace at all.
 */
export const accountAuditEvents = pgTable(
  'account_audit_events',
  {
    id: uuid('id').primaryKey(),
    accountId: uuid('account_id')
      .notNull()
      .references(() => accounts.id),
    action: text('action').notNull(),
    targetKind: text('target_kind').notNull(),
    targetId: uuid('target_id'),
    createdAt: timestamp('created_at', { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    index('account_audit_events_account_idx').on(
      table.accountId,
      table.createdAt,
    ),
    index('account_audit_events_deleted_workspace_idx')
      .on(table.targetId)
      .where(sql`${table.action} = 'workspace.delete'`),
  ],
);
