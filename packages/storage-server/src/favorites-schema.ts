/** The table of the favourites of the members. */
import { sql } from 'drizzle-orm';
import {
  check,
  foreignKey,
  jsonb,
  pgTable,
  primaryKey,
  timestamp,
  uuid,
} from 'drizzle-orm/pg-core';
import type { Favorite } from '@tidynotebook/core';
import { memberships } from './schema.ts';

/**
 * The favourites of one member in one workspace, as one ordered list.
 *
 * A row belongs to one membership and leaves with it. The row policy binds it
 * to the account of the transaction, so no other member reads it. An item names
 * a note by its identifier or a folder by its path, with no reference: a note in
 * Trash comes back with its favourite.
 */
export const workspaceFavorites = pgTable(
  'workspace_favorites',
  {
    workspaceId: uuid('workspace_id').notNull(),
    accountId: uuid('account_id').notNull(),
    items: jsonb('items').notNull().$type<readonly Favorite[]>(),
    /** The last batches of changes that the list has. */
    batches: jsonb('batches').notNull().$type<readonly string[]>(),
    updatedAt: timestamp('updated_at', { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    primaryKey({ columns: [table.workspaceId, table.accountId] }),
    foreignKey({
      name: 'workspace_favorites_membership_fk',
      columns: [table.workspaceId, table.accountId],
      foreignColumns: [memberships.workspaceId, memberships.accountId],
    }).onDelete('cascade'),
    check(
      'workspace_favorites_items_check',
      sql`jsonb_typeof(${table.items}) = 'array' and jsonb_array_length(${table.items}) <= 200`,
    ),
    check(
      'workspace_favorites_batches_check',
      sql`jsonb_typeof(${table.batches}) = 'array' and jsonb_array_length(${table.batches}) <= 50`,
    ),
  ],
);
