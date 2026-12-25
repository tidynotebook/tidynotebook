/** The table of the folders that apps can only read. */
import { sql } from 'drizzle-orm';
import {
  check,
  foreignKey,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uuid,
} from 'drizzle-orm/pg-core';
import { workspaces } from './schema.ts';

/**
 * One marked folder of one workspace, by its stored path.
 *
 * The mark belongs to the workspace and names no member. A folder is no stored
 * object, so nothing here refers to a file.
 */
export const readOnlyFolders = pgTable(
  'read_only_folders',
  {
    workspaceId: uuid('workspace_id').notNull(),
    path: text('path').notNull(),
    /** The folder that this mark followed in a rename. */
    movedFrom: text('moved_from'),
    createdAt: timestamp('created_at', { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    primaryKey({ columns: [table.workspaceId, table.path] }),
    foreignKey({
      name: 'read_only_folders_workspace_fk',
      columns: [table.workspaceId],
      foreignColumns: [workspaces.id],
    }).onDelete('cascade'),
    check(
      'read_only_folders_path_check',
      sql`${table.path} <> '' and octet_length(${table.path}) <= 1024`,
    ),
  ],
);
