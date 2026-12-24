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
import { changesets, oauthConsent } from './schema.ts';

/**
 * The random ID that stands for one grant in `app_changes`.
 *
 * It is the only link from a change to a grant. It goes away with the grant,
 * so the end of a grant removes one row, whatever number of changes it made.
 */
export const appSources = pgTable('app_sources', {
  id: uuid('id').primaryKey().defaultRandom(),
  grantId: text('grant_id')
    .notNull()
    .unique()
    .references(() => oauthConsent.id, { onDelete: 'cascade' }),
});

/**
 * The changesets that a connected app made.
 *
 * `source_id` has no foreign key, because it stays without a meaning after the
 * grant ends. No column holds the app, its name or the account.
 */
export const appChanges = pgTable(
  'app_changes',
  {
    workspaceId: uuid('workspace_id').notNull(),
    changesetId: uuid('changeset_id').notNull(),
    sourceId: uuid('source_id'),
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
    index('app_changes_source_idx').on(
      table.sourceId,
      table.at,
      table.changesetId,
    ),
  ],
);
