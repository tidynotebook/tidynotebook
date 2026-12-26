/**
 * Public entry point of the Tidy Notebook sync package.
 *
 * This package owns the local persistence port and the pure rules of offline
 * work. It runs in the browser, so it imports no Node module, no browser
 * database, and no server package. `@tidynotebook/storage-browser` implements the
 * port with IndexedDB; the sync engine of Task 11 uses the same port.
 */
export type { CheckpointComparison } from './checkpoints.ts';
export { saveCheckpointMessage, shouldCheckpoint } from './checkpoints.ts';
export type { NoteCreationStore } from './create-note.ts';
export { createNote } from './create-note.ts';
export type {
  AttachmentPin,
  CheckpointRecord,
  CheckpointSource,
  AccessRecoveryCopy,
  Draft,
  DraftWork,
  FileMove,
  HeldPath,
  LeaseState,
  LocalAcceptedFile,
  LocalCachedNote,
  LocalConflict,
  LocalContent,
  LegacyReceipt,
  LegacySave,
  LocalChange,
  LocalCursor,
  LocalFileKind,
  LocalFileSummary,
  LocalReceipt,
  LocalWorkspaceFiles,
  ListedDates,
  LocalStorageErrorKind,
  LocalStore,
  FileSaveSnapshot,
  Partition,
  Preference,
  QueueEntry,
  QueueState,
  RecoveryInput,
  RecoveryReason,
  RecoveryRecord,
  ReviewCause,
  ReviewRecord,
  NoteDocument,
  ParkedSaveKey,
  ParkedWork,
  ServerNote,
  HeldFile,
  SnapshotFacts,
  SnapshotFile,
  StagedSnapshot,
  WaitingWords,
  UnconfirmedName,
} from './local-port.ts';
export {
  accountWide,
  isLocalStorageError,
  LocalStorageError,
} from './local-port.ts';
export type { AppAccessNews, OpenedFile } from './held-saves.ts';
export { appAccessNews } from './held-saves.ts';
export type { ObservedCovers, ObservedSave } from './parked.ts';
export { observedOf, supersededSaves, supersedes } from './parked.ts';
export type {
  RemoteChange,
  ServerDocumentWork,
  RemoteFileChange,
  SnapshotRevision,
} from './local-port.ts';
export type {
  CommitResult,
  DayNotes,
  Problem,
  PullChanges,
  PushOutcome,
  QueueNetwork,
  ServiceOutcome,
  SyncContext,
  SyncNotice,
} from './queue.ts';
export {
  parkRefusedSave,
  pushQueue,
  SnapshotRestartNeeded,
  SyncFailedError,
} from './queue.ts';
export {
  backoffBaseMs,
  backoffCapMs,
  backoffDelay,
  isRetryableStatus,
  maxAttempts,
  sendWithRetry,
} from './send.ts';
export { downloadLimitCode, transportFailedCode } from './failure-codes.ts';
export type {
  ChangeRecord,
  PullOutcome,
  RevisionData,
  SnapshotItemData,
  SnapshotNetwork,
} from './snapshot.ts';
export {
  pagesPerTurn,
  pullNew,
  pullPages,
  snapshotFetchConcurrency,
} from './snapshot.ts';
export type { LeaseStore, WorkerLease } from './lease.ts';
export {
  createLeaseKeeper,
  timerSchedule,
  type LeaseKeeper,
  type Schedule,
} from './lease-keeper.ts';
export {
  createInterestTable,
  interestHeartbeatMs,
  interestTtlMs,
  subscriptionSet,
  type InterestTable,
  type TabInterest,
} from './interests.ts';
export {
  engineInterval,
  maxSubscribedWorkspaces,
  offerRetryMs,
  unansweredRetryMs,
} from './notice-policy.ts';
export {
  createNoticeCoordinator,
  createOfferRetry,
  type CoordinatorPorts,
  type NoticeCoordinator,
  type NoticeHandlers,
  type NoticeSocket,
  type StreamEnd,
} from './notice-coordinator.ts';

export {
  acquireWorkerLease,
  isLeaseExpired,
  readWorkerLease,
  releaseWorkerLease,
} from './lease.ts';
export type { ProtocolFit, ServedProtocol } from './protocol.ts';
export {
  legacySyncProtocolVersions,
  protocolFit,
  routeNotFoundCode,
  servedProtocolOfProblem,
} from './protocol.ts';
export type {
  EngineOptions,
  EngineOperations,
  LeaseGate,
  ProtocolNetwork,
  SyncEngine,
} from './engine.ts';
export { createSyncEngine } from './engine.ts';
export type { LocalBacklink } from './local-backlinks.ts';
export { localBacklinks } from './local-backlinks.ts';
export type {
  ListedNote,
  LocalSearchFile,
  NoteIndex,
  NoteList,
  NoteSort,
  NoteUse,
} from './note-index.ts';
export type { RelatedNote } from './note-related.ts';
export { createNoteIndex } from './note-index.ts';
export type { TagNotes } from './tag-list.ts';
export { tagList } from './tag-list.ts';

export { base64, bytesOfBase64 } from './bytes.ts';

export { lowestSeen, taskCommandDigest } from './task-digest.ts';
export type {
  QueuedTaskCommand,
  SettledAnswer,
  TaskQueueEntry,
  TaskQueueStore,
  TaskDirectoryMember,
  TaskAnswer,
} from './task-queue.ts';
export {
  lostTaskRefusal,
  writableRepeat,
  type LostTask,
} from './task-returns.ts';
export type { FailedTries } from './failed-tries.ts';
export type { SessionNetwork } from './session-check.ts';
export { pushTaskQueue } from './task-queue.ts';
