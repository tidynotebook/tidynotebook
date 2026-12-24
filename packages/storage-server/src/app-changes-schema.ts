import { sql } from 'drizzle-orm';
import {
  foreignKey,
  index,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uuid,
} from 'drizzle-orm/pg-core';
import { accounts, changesets } from './schema.ts';

/**
 * The connected app that made a changeset for an account.
 *
 * The name is a copy, because it must stay readable after the person revokes
 * the app and its consent is gone.
 */
export const appChanges = pgTable(
  'app_changes',
  {
    workspaceId: uuid('workspace_id').notNull(),
    changesetId: uuid('changeset_id').notNull(),
    accountId: uuid('account_id')
      .notNull()
      .references(() => accounts.id),
    grantId: text('grant_id').notNull(),
    appName: text('app_name'),
    at: timestamp('at', { withTimezone: true })
      .notNull()
      .default(sql`clock_timestamp()`),
  },
  (table) => [
    primaryKey({ columns: [table.workspaceId, table.changesetId] }),
    foreignKey({
      name: 'app_changes_changeset_fk',
      columns: [table.workspaceId, table.changesetId],
      foreignColumns: [changesets.workspaceId, changesets.id],
    }).onDelete('cascade'),
    index('app_changes_account_idx').on(
      table.accountId,
      table.at,
      table.changesetId,
    ),
  ],
);
