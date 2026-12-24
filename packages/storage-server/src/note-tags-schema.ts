/** The table of the tags of the live notes. */
import {
  foreignKey,
  index,
  pgTable,
  primaryKey,
  text,
  uuid,
} from 'drizzle-orm/pg-core';
import { files, workspaces } from './schema.ts';

/**
 * One tag of one live note, or a level above such a tag.
 *
 * A note with `#area/topic` also belongs to `area`, so it has a row for each
 * level, and one key finds every note of a tag.
 *
 * Each note also has one row with an empty key, so a note with no tag shows
 * that its tags were read. A server of an earlier release saves a note and
 * leaves these rows. A row therefore names the revision that it was read from,
 * and it counts only while that revision is the head of the note. The next read
 * of the tags reads a note whose row with the empty key is behind, see
 * `tag-fill.ts`.
 */
export const noteTags = pgTable(
  'note_tags',
  {
    workspaceId: uuid('workspace_id')
      .notNull()
      .references(() => workspaces.id),
    fileId: uuid('file_id').notNull(),
    revisionId: uuid('revision_id').notNull(),
    key: text('key').notNull(),
    /** The tag as the note first writes it, without `#`. */
    name: text('name').notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.workspaceId, table.fileId, table.key] }),
    foreignKey({
      name: 'note_tags_file_fk',
      columns: [table.workspaceId, table.fileId],
      foreignColumns: [files.workspaceId, files.id],
    }).onDelete('cascade'),
    index('note_tags_key_idx').on(table.workspaceId, table.key),
  ],
);
