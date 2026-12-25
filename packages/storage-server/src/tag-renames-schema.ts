/** The tables of the renames of a tag in all notes of a workspace. */
import { sql } from 'drizzle-orm';
import {
  bigint,
  check,
  customType,
  foreignKey,
  index,
  integer,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uuid,
} from 'drizzle-orm/pg-core';
import type {
  TagRenameNoteState,
  TagRenameReason,
  TagRenameState,
} from '@tidynotebook/core';
import { files, workspaces } from './schema.ts';

const bytes = customType<{ data: Uint8Array; driverData: Buffer }>({
  dataType: () => 'bytea',
  toDriver: (value: Uint8Array) => Buffer.from(value),
  fromDriver: (value: Buffer) => new Uint8Array(value),
});

/**
 * One rename of a tag. The row and its notes stay until `expires_at`, which is
 * the end of the time in which the rename can be undone. The cleanup then
 * deletes them, and an expired row counts as deleted before that.
 */
export const tagRenames = pgTable(
  'tag_renames',
  {
    workspaceId: uuid('workspace_id')
      .notNull()
      .references(() => workspaces.id),
    id: uuid('id').notNull(),
    /** The names without `#`, as the person wrote them. */
    fromName: text('from_name').notNull(),
    fromKey: text('from_key').notNull(),
    toName: text('to_name').notNull(),
    toKey: text('to_key').notNull(),
    state: text('state').notNull().$type<TagRenameState>(),
    startedAt: timestamp('started_at', { withTimezone: true })
      .notNull()
      .defaultNow(),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    /** The step that works now, so two of them never work at one time. */
    stepId: uuid('step_id'),
    stepUntil: timestamp('step_until', { withTimezone: true }),
    /** The bytes that the rename paid and its undo can use in a full account. */
    undoRoom: bigint('undo_room', { mode: 'number' }).notNull().default(0),
  },
  (table) => [
    primaryKey({ columns: [table.workspaceId, table.id] }),
    index('tag_renames_expiry_idx').on(table.expiresAt),
    check(
      'tag_renames_state_check',
      sql`${table.state} in ('renaming', 'renamed', 'undoing', 'undone')`,
    ),
  ],
);

/**
 * One note of a rename. The transaction that saves the note writes its row
 * too, so a stop leaves no note that is renamed and not marked.
 */
export const tagRenameNotes = pgTable(
  'tag_rename_notes',
  {
    workspaceId: uuid('workspace_id').notNull(),
    renameId: uuid('rename_id').notNull(),
    fileId: uuid('file_id').notNull(),
    state: text('state').notNull().$type<TagRenameNoteState>(),
    /** Why the note, or a part of it, stays as it is. */
    reason: text('reason').$type<TagRenameReason>(),
    /** The work that puts the old names back, for `undo_epoch` alone. */
    undoWork: bytes('undo_work'),
    undoEpoch: integer('undo_epoch'),
    /** The places that the rename changed, so an undo of fewer is not one. */
    places: integer('places'),
  },
  (table) => [
    primaryKey({
      columns: [table.workspaceId, table.renameId, table.fileId],
    }),
    index('tag_rename_notes_state_idx').on(
      table.workspaceId,
      table.renameId,
      table.state,
      table.fileId,
    ),
    index('tag_rename_notes_file_idx').on(table.workspaceId, table.fileId),
    foreignKey({
      name: 'tag_rename_notes_rename_fk',
      columns: [table.workspaceId, table.renameId],
      foreignColumns: [tagRenames.workspaceId, tagRenames.id],
    }).onDelete('cascade'),
    foreignKey({
      name: 'tag_rename_notes_file_fk',
      columns: [table.workspaceId, table.fileId],
      foreignColumns: [files.workspaceId, files.id],
    }).onDelete('cascade'),
    check(
      'tag_rename_notes_state_check',
      sql`${table.state} in ('waiting', 'same', 'renamed', 'kept', 'undone', 'left')`,
    ),
  ],
);
