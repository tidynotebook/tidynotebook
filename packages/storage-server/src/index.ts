/**
 * Public entry point of the Tidy Notebook server storage package.
 *
 * This package is Node only. It implements the workspace storage ports that
 * `@tidynotebook/core` owns, and it holds the PostgreSQL schema, the reviewed
 * migrations, and the roles and row access policies that protect the data.
 * A browser package must never import it.
 */
export { createDocumentService } from './document-service.ts';
export {
  openPool,
  poolSizes,
  processConnectionLimit,
  servingPool,
} from './pool.ts';
export {
  isWriteStatement,
  poolStats,
  setPoolObserver,
  takeCheckoutWindows,
  type CheckoutOutcome,
  type CheckoutWindow,
  type PoolName,
  type PoolObserver,
  type PoolStats,
  type QueryFaultKind,
  type QueryVerb,
} from './pool-observer.ts';
export { readOnlyFunctions } from './read-only-functions.ts';
export { ArchiveCommitUnknownError } from './archive-job-fence.ts';
export {
  ArchiveBackendUnconfirmedError,
  taskArchiveRecoveryMs,
} from './task-archive.ts';
export {
  listenerRetryMs,
  listenerTimerSchedule,
  openSyncListener,
  parseSyncHint,
  syncHintChannel,
  syncListenerName,
  type ListenerSchedule,
  type SyncHint,
  type SyncListener,
  type SyncListenerEvents,
  type SyncListenerOptions,
} from './sync-listener.ts';
export { deferHintsSetting, syncHintsSetting } from './sync-hints.ts';
export {
  DatabaseFailure,
  writeRefusalCode,
  defaultConnectionTimeoutMs,
  openWorkspaceStore,
  WorkspaceUnavailableError,
  type DatabaseProbeResult,
  type OwnedPublishedLink,
  type PublicationReport,
  type PublicationCleanupResult,
  type PublicationUnlockAttempt,
  type PublicationUnlockResult,
  type PublishedLinkDraft,
  type PublishedLinkStore,
  type WorkspaceStoreHandle,
  type WorkspaceStoreOptions,
} from './workspace-store/index.ts';
export { readOnlyTransactionCode } from './workspace-store/publication-transaction.ts';
export { markdownLimitCode } from './markdown-limits.ts';
export {
  isDatabaseTimeout,
  isDatabaseUnavailable,
  isLockTimeout,
  isLockedRefusal,
} from './workspace-store/errors.ts';
export {
  openAttachmentStore,
  type AttachmentBytes,
  type ArchivePlanRow,
  type AttachmentStore,
  type AttachmentStoreHandle,
  type AttachmentStoreOptions,
} from './attachments.ts';
export {
  accountImportPrefix,
  archiveImportPrefix,
  attachmentKey,
  BodyLengthError,
  importIntakeFromKey,
  importKey,
  importAttachmentKey,
  importAttemptKey,
  importAttemptPrefix,
  legacyStagingKey,
  probePrefix,
  isObjectKey,
  openFileObjectStore,
  type FileStoreOptions,
  openObjectStore,
  openS3ObjectStore,
  isTemporaryObjectError,
  defaultS3Timeouts,
  s3CallKind,
  type ObjectCallCounter,
  type ObjectCallKind,
  removeStaleObjects,
  deleteArchiveObject,
  type ArchiveDelete,
  type ArchiveIntakeCandidate,
  stagingKey,
  stagingLifetimeMs,
  stagingPrefix,
  workspacePrefix,
  type ObjectStore,
  type MultipartCursor,
  archiveMultipartPageSize,
  type MultipartSession,
  type ObjectStoreKind,
  type ObjectStoreSettings,
  type PendingUpload,
  type S3StoreSettings,
  type S3Timeouts,
  type StaleObjectsRemoved,
  type StoredObject,
  type StoredPart,
  type UploadCompletion,
} from './object-store/index.ts';
export {
  authRole,
  main as runMigrationCommand,
  migrationsFolder,
  requiredSchemaVersion,
  runMigrations,
  runtimeRole,
  testAuthPassword,
  testDatabaseUrl,
  testRuntimePassword,
  type MigrationRun,
} from './migrate.ts';
export {
  migratePortableMarkdown,
  type PortableMarkdownMigrationResult,
} from './portable-markdown-migration.ts';
export {
  migrateNoteDocuments,
  type NoteDocumentMigrationResult,
} from './note-document-migration.ts';
export {
  assertProfileDatabase,
  databaseName,
  developmentPasswords,
  holdsDevelopmentPassword,
  isTestDatabaseName,
  migrationVariables,
  parseProfile,
  testDatabasePrefix,
  withCredentials,
  withDatabaseName,
  type MigrationProfile,
} from './profiles.ts';
export { createTestDatabase, dropTestDatabase } from './admin.ts';
export {
  openIdentityStore,
  type IdentityStoreHandle,
  type IdentityStoreOptions,
  type SessionStanding,
} from './identity-store.ts';
export {
  accountAuditEvents,
  accountIdentities,
  accountPreferences,
  authAccount,
  authSession,
  authUser,
  authRateLimit,
  authVerification,
} from './schema.ts';
export {
  maxAttemptKeyLength,
  openCoordination,
  CoordinationLockTimeoutError,
  type ArchiveCleanupDeadline,
  type ArchiveMultipartQueue,
  type ArchiveDeleteClaim,
  type ArchiveJobReservation,
  type AttemptCount,
  type CoordinationHandle,
} from './coordination.ts';
export {
  provisionAccounts,
  provisionWorkspace,
  type AccountSeed,
  type WorkspaceSeed,
} from './provision.ts';
export { writeChargeBytes } from './workspace-store/sync-quota.ts';

export {
  oauthAccessToken,
  oauthRefreshToken,
  oauthClient,
  oauthResource,
  oauthClientResource,
  oauthConsent,
  oauthClientAssertion,
} from './schema.ts';
export {
  expireOAuthClients,
  oauthReplayCandidate,
  oauthRefreshRequest,
  revokeOAuthReplay,
  revokeOAuthToken,
  oauthClientRoom,
  oauthLockTimeoutMs,
  oauthRequestTransaction,
  oauthStoredResourceMatches,
  oauthConsentTransaction,
  oauthConsentClientExists,
  oauthGrantRoom,
  oauthConsentFacts,
  isOAuthGrantLimit,
  oauthStatementTimeoutMs,
  resolveOAuthToken,
  seedOAuthResource,
  type OAuthTokenIdentity,
  type OAuthTokenLocator,
} from './oauth-store.ts';

export {
  applyDocumentUpdate,
  decodeNoteAwareness,
  decodeNoteSync,
  documentStateVector,
  encodeDocumentDelta,
  encodeNoteAwareness,
  encodeNoteSync,
  updateActors,
  type AwarenessEntry,
} from '@tidynotebook/note-document';

export { openNotificationWork } from './notification-worker.ts';
export { notificationWorkerUrl } from './notification-worker-role.ts';
export { canonicalAddressUsers, type AddressUser } from './auth-addresses.ts';
