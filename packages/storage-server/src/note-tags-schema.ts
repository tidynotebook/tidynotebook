/** The table of the tags of the live notes. */
import {
  foreignKey,
  pgTable,
  primaryKey,
  text,
  uuid,
} from 'drizzle-orm/pg-core';
import { files, workspaces } from './schema.ts';

/**
 * The tags of one live note, with each level above them: a note with
 * `#area/topic` also belongs to `area`.
 *
 * One row holds all tags of a note. The row policy and the lock trigger run
 * for each row, so one row for each tag made a move of many tagged notes
 * longer than a statement may take.
 *
 * A note with no tag has a row too, which shows that its tags were read. A
 * server of an earlier release saves a note and leaves the row. The row
 * therefore names the revision that it was read from, and it counts only while
 * that revision is the head of the note. The next read of the tags reads a
 * note whose row is behind, see `tag-fill.ts`.
 */
export const noteTags = pgTable(
  'note_tags',
  {
    workspaceId: uuid('workspace_id')
      .notNull()
      .references(() => workspaces.id),
    fileId: uuid('file_id').notNull(),
    revisionId: uuid('revision_id').notNull(),
    keys: text('keys').array().notNull(),
    /** The name of each key, as the note first writes it, without `#`. */
    names: text('names').array().notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.workspaceId, table.fileId] }),
    foreignKey({
      name: 'note_tags_file_fk',
      columns: [table.workspaceId, table.fileId],
      foreignColumns: [files.workspaceId, files.id],
    }).onDelete('cascade'),
  ],
);
