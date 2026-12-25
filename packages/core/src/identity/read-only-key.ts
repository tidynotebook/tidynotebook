/**
 * The operations that a read-only API key can use.
 *
 * This is the one list, by operation id of the contract. The server refuses
 * every other operation with `read_only_key` before its handler runs, so a new
 * operation is refused for a read-only key unless this list names it.
 * `apps/server/src/auth/read-only-key-operations.test.ts` holds the list to
 * the contract.
 */
export const readOnlyKeyOperations = [
  // The account, its workspaces, and the settings that a program needs to find
  // a note.
  'getAccount',
  'listWorkspaces',
  'getDailyNoteSettings',
  'getTemplateSettings',
  'listReadOnlyFolders',
  'listFavorites',
  // Notes, their files and their history.
  'listFiles',
  'getFile',
  'searchFiles',
  'listBacklinks',
  'listTags',
  'listTaggedNotes',
  'exportNote',
  'getAttachmentRevision',
  'listHistory',
  'getRevision',
  'listWorkspaceChanges',
  // To-dos.
  'listTasks',
  'getTask',
  'countTasks',
  'listCompletions',
  'listTaskAssignees',
  // The reads of a sync. The start stores a read point, which expires, and
  // changes no note. A workspace keeps a fixed number of open read points.
  'startSnapshot',
  'getSnapshotPage',
  'getSnapshotRevisions',
  'getChanges',
  // The export of a workspace, and the check that comes before it.
  'inspectWorkspaceExport',
  'exportWorkspace',
] as const;

/** Whether a read-only API key can use one operation of the contract. */
export function readOnlyKeyKeeps(operationId: string): boolean {
  return readOnlyKeyOperations.some((kept) => kept === operationId);
}
