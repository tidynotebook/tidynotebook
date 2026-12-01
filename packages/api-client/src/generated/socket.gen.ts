/*
 * Generated from packages/api-contract/asyncapi.yaml by tools/sdk-codegen.
 * Do not edit by hand. Run `pnpm generate` after a contract change.
 */

import type {
  LiveNoteAccess,
  LiveNoteAwarenessInput,
  LiveNoteAwarenessOutput,
  LiveNoteJoin,
  LiveNoteJoined,
  LiveNoteLeave,
  LiveNoteStopped,
  LiveNoteSyncInput,
  LiveNoteSyncOutput,
  LiveWorkspacePresence,
  LiveWorkspacePresenceWatch,
  OpenSyncNoticesData,
  SyncNoticeAccount,
  SyncNoticeChanged,
  SyncNoticeReady,
  SyncNoticeReconcile,
  SyncNoticeRefused,
  SyncNoticeStop,
  SyncNoticeSubscribe,
  SyncNoticeSubscribed,
} from './types.gen.js';

/** The address of the syncNotices channel, from the upgrade openSyncNotices. */
export const syncNoticesPath = '/api/sync/notices';

/** The one WebSocket subprotocol of the syncNotices channel. */
export const syncNoticesProtocol = 'notesapp.sync.2';

/** Every message that a client sends on the syncNotices channel. */
export type SyncNoticesClientMessage = LiveNoteJoin | LiveNoteLeave | LiveNoteAwarenessInput | LiveNoteSyncInput | SyncNoticeSubscribe | LiveWorkspacePresenceWatch;

/** Every message that the server sends on the syncNotices channel. */
export type SyncNoticesServerMessage = SyncNoticeAccount | SyncNoticeChanged | LiveNoteAccess | LiveNoteAwarenessOutput | LiveNoteJoined | LiveNoteStopped | LiveNoteSyncOutput | SyncNoticeReady | SyncNoticeReconcile | SyncNoticeRefused | SyncNoticeStop | SyncNoticeSubscribed | LiveWorkspacePresence;

const syncNoticesServerKinds: readonly string[] = ["account","changed","noteAccess","noteAwareness","noteJoined","noteStopped","noteSync","ready","reconcile","refused","stop","subscribed","workspacePresence"];

/**
 * The WebSocket address of the syncNotices channel on one origin.
 *
 * An https origin gives a wss address and an http origin gives a ws address.
 */
export function syncNoticesAddress(
  origin: string,
  query?: OpenSyncNoticesData['query'],
): string {
  const address = new URL(syncNoticesPath, origin);
  address.protocol = address.protocol === 'https:' ? 'wss:' : 'ws:';
  if (query !== undefined) address.search = new URLSearchParams(query).toString();
  return address.toString();
}

/** The frame text of one client message of the syncNotices channel. */
export function encodeSyncNoticesMessage(message: SyncNoticesClientMessage): string {
  return JSON.stringify(message);
}

function isSyncNoticesServerMessage(value: unknown): value is SyncNoticesServerMessage {
  if (value === null || typeof value !== 'object' || Array.isArray(value))
    return false;
  const kind: unknown = Object.fromEntries(Object.entries(value)).kind;
  return typeof kind === 'string' && syncNoticesServerKinds.includes(kind);
}

/**
 * The server message of one frame of the syncNotices channel, or `null`.
 *
 * A frame that is not JSON, or that names no server message, answers
 * `null`, and the caller treats the stream as broken.
 */
export function readSyncNoticesMessage(frame: string): SyncNoticesServerMessage | null {
  let value: unknown;
  try {
    value = JSON.parse(frame);
  } catch {
    return null;
  }
  return isSyncNoticesServerMessage(value) ? value : null;
}
