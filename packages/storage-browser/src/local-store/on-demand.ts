/**
 * The areas of the local store that load on demand.
 *
 * They hold the note document engine or serve an action of the person, and the
 * first screen needs neither. Each method loads its module before the module
 * opens a transaction, because an IndexedDB transaction does not stay open
 * during an import.
 */
import type { LocalStoreContext } from './shared.ts';
import type { DeletedWords } from './deleted-words.ts';
import type { DraftsSlice } from './drafts.ts';
import type { VersionsSlice } from './versions.ts';
import type { FileActionsSlice } from './file-actions.ts';
import type { QueueSlice } from './queue.ts';
import type { RecoverySlice } from './recovery.ts';
import type { SnapshotSlice } from './snapshot.ts';

/**
 * Loads the code of the first sync before the sync asks for it. A failed load
 * is not an error here, because each call loads the code again.
 */
export function loadFirstSyncCode(): void {
  Promise.all([import('./queue.ts'), import('./snapshot.ts')]).catch(() => {});
}

function draftsOnDemand(ctx: LocalStoreContext): DraftsSlice {
  const load = async () => (await import('./drafts.ts')).createDraftsSlice(ctx);
  return {
    async saveDraft(...args) {
      return (await load()).saveDraft(...args);
    },
    async readDraft(...args) {
      return (await load()).readDraft(...args);
    },
    async readCachedNote(...args) {
      return (await load()).readCachedNote(...args);
    },
    async rebaseDraft(...args) {
      return (await load()).rebaseDraft(...args);
    },
    async dropDraft(...args) {
      return (await load()).dropDraft(...args);
    },
  };
}

function versionsOnDemand(ctx: LocalStoreContext): VersionsSlice {
  const load = async () =>
    (await import('./versions.ts')).createVersionsSlice(ctx);
  return {
    async checkpoint(...args) {
      return (await load()).checkpoint(...args);
    },
    async listCheckpoints(...args) {
      return (await load()).listCheckpoints(...args);
    },
    async readRevisionText(...args) {
      return (await load()).readRevisionText(...args);
    },
    async waitingWords(...args) {
      return (await load()).waitingWords(...args);
    },
    async readNoteDocument(...args) {
      return (await load()).readNoteDocument(...args);
    },
    async mergeNoteWork(...args) {
      return (await load()).mergeNoteWork(...args);
    },
    async appendNoteWork(...args) {
      return (await load()).appendNoteWork(...args);
    },
  };
}

function fileActionsOnDemand(ctx: LocalStoreContext): FileActionsSlice {
  const load = async () =>
    (await import('./file-actions.ts')).createFileActionsSlice(ctx);
  return {
    async moveFiles(...args) {
      return (await load()).moveFiles(...args);
    },
    async trashFiles(...args) {
      return (await load()).trashFiles(...args);
    },
    async restoreFile(...args) {
      return (await load()).restoreFile(...args);
    },
  };
}

function queueOnDemand(ctx: LocalStoreContext): QueueSlice {
  const load = async () => (await import('./queue.ts')).createQueueSlice(ctx);
  return {
    async pending(...args) {
      return (await load()).pending(...args);
    },
    async acceptedSaves(...args) {
      return (await load()).acceptedSaves(...args);
    },
    async queuedWorkspaces(...args) {
      return (await load()).queuedWorkspaces(...args);
    },
    async markSending(...args) {
      return (await load()).markSending(...args);
    },
    async noteFailedTry(...args) {
      return (await load()).noteFailedTry(...args);
    },
    async markConflict(...args) {
      return (await load()).markConflict(...args);
    },
    async discardQueueEntry(...args) {
      return (await load()).discardQueueEntry(...args);
    },
    async takeParked(...args) {
      return (await load()).takeParked(...args);
    },
    async reparentQueueEntry(...args) {
      return (await load()).reparentQueueEntry(...args);
    },
    async renameUnsentNote(...args) {
      return (await load()).renameUnsentNote(...args);
    },
    async acknowledge(...args) {
      return (await load()).acknowledge(...args);
    },
    async listLocalConflicts(...args) {
      return (await load()).listLocalConflicts(...args);
    },
  };
}

function recoveryOnDemand(ctx: LocalStoreContext): RecoverySlice {
  const load = async () =>
    (await import('./recovery.ts')).createRecoverySlice(ctx);
  return {
    async recover(...args) {
      return (await load()).recover(...args);
    },
    async addRecovery(...args) {
      return (await load()).addRecovery(...args);
    },
    async removeRecovery(...args) {
      return (await load()).removeRecovery(...args);
    },
    async clearPrivateData(...args) {
      return (await load()).clearPrivateData(...args);
    },
    async clearIdleAccounts(...args) {
      return (await load()).clearIdleAccounts(...args);
    },
    async workspaceAccessCopies(...args) {
      return (await load()).workspaceAccessCopies(...args);
    },
    async clearWorkspaceAccess(...args) {
      return (await load()).clearWorkspaceAccess(...args);
    },
  };
}

function snapshotOnDemand(ctx: LocalStoreContext): SnapshotSlice {
  const load = async () =>
    (await import('./snapshot.ts')).createSnapshotSlice(ctx);
  return {
    async stageSnapshot(...args) {
      return (await load()).stageSnapshot(...args);
    },
    async storeSnapshotRevision(...args) {
      return (await load()).storeSnapshotRevision(...args);
    },
    async storeSnapshotRevisions(...args) {
      return (await load()).storeSnapshotRevisions(...args);
    },
    async activateSnapshot(...args) {
      return (await load()).activateSnapshot(...args);
    },
    async savesToCheck(...args) {
      return (await load()).savesToCheck(...args);
    },
    async versionsToCheck(...args) {
      return (await load()).versionsToCheck(...args);
    },
    async followServedHead(...args) {
      return (await load()).followServedHead(...args);
    },
    async readCursorMark(...args) {
      return (await load()).readCursorMark(...args);
    },
    async readCursor(...args) {
      return (await load()).readCursor(...args);
    },
    async applyRemoteChanges(...args) {
      return (await load()).applyRemoteChanges(...args);
    },
    async readCurrentAt(...args) {
      return (await load()).readCurrentAt(...args);
    },
    async keepInTrash(...args) {
      return (await load()).keepInTrash(...args);
    },
    async forgetPurgedFiles(...args) {
      return (await load()).forgetPurgedFiles(...args);
    },
    async dropUnsentNote(...args) {
      return (await load()).dropUnsentNote(...args);
    },
    async cacheServerNote(...args) {
      return (await load()).cacheServerNote(...args);
    },
  };
}

function deletedWordsOnDemand(ctx: LocalStoreContext): DeletedWords {
  const load = async () =>
    (await import('./deleted-words.ts')).createDeletedWords(ctx);
  return {
    async setDeletedHere(...args) {
      return (await load()).setDeletedHere(...args);
    },
    async unlistedNotes(...args) {
      return (await load()).unlistedNotes(...args);
    },
  };
}

/** The on-demand part of the port. */
export function createOnDemandSlices(ctx: LocalStoreContext) {
  return {
    ...draftsOnDemand(ctx),
    ...versionsOnDemand(ctx),
    ...fileActionsOnDemand(ctx),
    ...queueOnDemand(ctx),
    ...recoveryOnDemand(ctx),
    ...snapshotOnDemand(ctx),
    ...deletedWordsOnDemand(ctx),
  };
}
