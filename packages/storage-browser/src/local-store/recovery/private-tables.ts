import type { Tables } from '../../database.ts';

/** Every table that holds private rows, which a reset writes in one go. */
export const privateTables = (tables: Tables) => [
  tables.taskQueue,
  tables.taskReceipts,
  tables.taskLists,
  tables.taskMembers,
  tables.tasks,
  tables.completions,
  tables.stagedTasks,
  tables.drafts,
  tables.checkpoints,
  tables.contents,
  tables.acceptedFiles,
  tables.queue,
  tables.receipts,
  tables.stagedSnapshots,
  tables.snapshotItems,
  tables.cursors,
  tables.preferences,
  tables.recovery,
  tables.documents,
  tables.documentUpdates,
  tables.legacySaves,
  tables.legacyBases,
  tables.legacyDrafts,
  tables.reviews,
];
