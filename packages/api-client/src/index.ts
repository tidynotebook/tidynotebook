/**
 * Public entry point of the generated Tidy Notebook HTTP client.
 *
 * Every application HTTP call uses an operation exported here, and every
 * WebSocket address and message comes from the generated socket entry. No
 * consumer may import a file under `src/generated/` directly.
 */
export * from './generated/index.ts';
export * from './generated/socket.gen.ts';
export * from './generated/addresses.gen.ts';
export * from './generated/beacons.gen.ts';
export { observeResponseProgress } from './response-progress.ts';
export { failedStatus } from './usable-answer.ts';
export {
  connectSyncNotices,
  policyCloseCode,
  reconnectSettings,
  type ReconnectSettings,
  type SyncNoticesHandlers,
  type SyncNoticesTransport,
} from './socket.ts';

export function loadSyncNoticesTransport(): Promise<
  typeof import('./socket.ts')
> {
  return import('./socket.ts');
}

export {
  createIngestTransport,
  defaultIngestBytes,
  flushWhenHidden,
  readIngestAnswer,
  sendIngestBatch,
  type DropReason,
  type IngestBatch,
  type IngestTransport,
  type IngestTransportOptions,
  type PageVisibility,
  type SendOutcome,
} from './ingest.ts';

export {
  configureClient,
  normalizeProblem,
  type TokenProvider,
} from './configure.ts';
