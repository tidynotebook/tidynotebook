/** The tables of the words of the live notes. */
import { sql } from 'drizzle-orm';
import {
  bigint,
  foreignKey,
  index,
  integer,
  pgTable,
  primaryKey,
  text,
  uuid,
} from 'drizzle-orm/pg-core';
import { tsvector } from './column-types.ts';
import { files, workspaces } from './schema.ts';

/**
 * The words of one live note as the search index of a device keeps them, from
 * `countTerms` of `@tidynotebook/core`.
 *
 * Each note has a row, also a note with no text and a note that the grammar
 * refuses. A server of an earlier release saves a note and leaves the row, so
 * the row names the revision that it was read from, and it counts only while
 * that revision is the head of the note.
 */
export const noteTerms = pgTable(
  'note_terms',
  {
    workspaceId: uuid('workspace_id')
      .notNull()
      .references(() => workspaces.id),
    fileId: uuid('file_id').notNull(),
    revisionId: uuid('revision_id').notNull(),
    /** How many words the text of the note has. */
    length: integer('length').notNull(),
    /** What the note holds apart from its words, for the filters of a query. */
    holds: text('holds').array().notNull(),
    /** The place and the weight of a term are its count and its kind. */
    terms: tsvector('terms').notNull(),
    /**
     * The terms of the name and of the folders. PostgreSQL keeps most values of
     * `terms` apart from the row, so a read of these alone is much faster.
     */
    names: tsvector('names')
      .notNull()
      .generatedAlwaysAs(sql`ts_filter(terms, '{a,b}')`),
  },
  (table) => [
    primaryKey({ columns: [table.workspaceId, table.fileId] }),
    foreignKey({
      name: 'note_terms_file_fk',
      columns: [table.workspaceId, table.fileId],
      foreignColumns: [files.workspaceId, files.id],
    }).onDelete('cascade'),
    // Direct writes, as for `search_index`.
    index('note_terms_terms_idx')
      .using('gin', table.workspaceId, table.terms)
      .with({ fastupdate: false }),
  ],
);

/**
 * The different words of a workspace with their notes, to find a part of a word
 * and a word with a typing error, and to know how rare a word is.
 *
 * Only `notesapp_settle_search_words` writes them. A save never does, so two
 * saves with the same new word do not wait for each other.
 */
export const searchWords = pgTable(
  'search_words',
  {
    workspaceId: uuid('workspace_id')
      .notNull()
      .references(() => workspaces.id, { onDelete: 'cascade' }),
    word: text('word').notNull(),
    /** How many notes hold the word. */
    notes: integer('notes').notNull(),
  },
  (table) => [primaryKey({ columns: [table.workspaceId, table.word] })],
);

/**
 * The words that a change of `note_terms` brought or took away, and that
 * `search_words` does not show yet. A trigger writes them in the transaction
 * of the change, so no change of a server of any release is lost.
 */
export const searchWordChanges = pgTable(
  'search_word_changes',
  {
    workspaceId: uuid('workspace_id')
      .notNull()
      .references(() => workspaces.id, { onDelete: 'cascade' }),
    position: bigint('position', { mode: 'bigint' })
      .generatedAlwaysAsIdentity()
      .notNull(),
    added: text('added').array().notNull(),
    removed: text('removed').array().notNull(),
  },
  (table) => [primaryKey({ columns: [table.workspaceId, table.position] })],
);
