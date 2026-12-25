import { setImmediate as nextTurn } from 'node:timers/promises';
import type { AwarenessEntry } from '@tidynotebook/storage-server';
import type { CollaborationStore, Role } from '@tidynotebook/core';

type Out = Record<string, unknown>;
export type LiveConnection = {
  readonly accountId: string;
  readonly sessionId: string;
  readonly name: string;
  readonly emit: (message: Out) => void;
};
export type LiveNote = {
  readonly workspaceId: string;
  readonly fileId: string;
  readonly epoch: number;
  readonly clientId: number;
  readonly roomId: string;
};
export type Peer = LiveNote & {
  readonly connection: LiveConnection;
  readonly room: Room;
  role: Role;
  readonly colorSlot: number;
  sequence: number;
  awareness: AwarenessEntry | null;
  consentKey: string;
};
export type Room = {
  readonly key: string;
  readonly members: Set<Peer>;
  document: Uint8Array;
  head: string | null;
  refreshing: boolean;
  retryHeadAfter: number;
  work: Promise<void>;
};

type Watch = {
  readonly generation: number;
  /** The workspaces that the client named, also the ones it cannot read now. */
  readonly requestedIds: ReadonlySet<string>;
  /** The requested workspaces that the connection may read. */
  workspaceIds: ReadonlySet<string>;
};
export type OpenNotePresence = {
  workspaceId: string;
  fileId: string;
  accountId: string;
  colorSlot?: number;
};
export type LiveRooms = {
  readonly handle: (
    connection: LiveConnection,
    kind: string,
    message: Readonly<Record<string, unknown>>,
  ) => Promise<void>;
  readonly remove: (connection: LiveConnection) => void;
  readonly recheck: (connection: LiveConnection) => Promise<void>;
  readonly reset: () => void;
  readonly hasRoom?: (key: string) => boolean;
  readonly refreshWorkspace?: (workspaceId: string) => void;
  readonly refreshPresence?: (workspaceId: string) => Promise<void>;
};

export type LiveRoomsInput = {
  readonly store: CollaborationStore;
  readonly onRoomEmpty?: (key: string) => void;
  /** Most work of one load of a note that takes live letters. */
  readonly liveLoad?: number;
  readonly remotePresence?: () => readonly OpenNotePresence[];
  /** The legal documents that are current now. A peer that was admitted
   * under other documents stops at its next message. */
  readonly consentKey?: () => string;
  readonly noticeAccess: (
    sessionId: string,
    accountId: string,
  ) => Promise<readonly string[] | null>;
};

/** The rooms, peers and presence watches of one server process. */
export type LiveState = {
  readonly input: LiveRoomsInput;
  readonly rooms: Map<string, Room>;
  readonly peers: Map<LiveConnection, Map<string, Peer>>;
  readonly watches: Map<LiveConnection, Watch>;
  /**
   * The connections that ended. A join or a watch that still reads the store
   * then adds nothing, because no later step would remove it.
   */
  readonly ended: WeakSet<LiveConnection>;
  /**
   * The joins that read the store now. A save that commits after such a read
   * can send its notice before the room exists, so the notice marks the join.
   */
  readonly joins: Set<{ readonly workspaceId: string; changed: boolean }>;
  /**
   * The notes that need too much work for live letters, by their room, with the
   * head that was read. A later join then reads no document.
   */
  readonly heavy: Map<string, string | null>;
  /** Counts the resets. A join that a reset overtook adds no peer. */
  resets: number;
  /** The bytes of the documents of all rooms. */
  memory: number;
};

export function noteOf(
  value: Readonly<Record<string, unknown>>,
): LiveNote | null {
  const { workspaceId, fileId, epoch, clientId, roomId } = value;
  return typeof workspaceId === 'string' &&
    typeof fileId === 'string' &&
    typeof epoch === 'number' &&
    typeof clientId === 'number' &&
    typeof roomId === 'string'
    ? { workspaceId, fileId, epoch, clientId, roomId }
    : null;
}

export function roomKey(note: LiveNote): string {
  return `${note.workspaceId}:${note.fileId}:${note.epoch}`;
}

export function canWrite(peer: Peer): boolean {
  return peer.role !== 'viewer';
}

export function stop(
  connection: LiveConnection,
  roomId: string,
  reason: string,
): void {
  connection.emit({ kind: 'noteStopped', roomId, reason });
}

/**
 * Runs one step after the earlier steps of the room. Other requests run between
 * two steps.
 */
export function serial(room: Room, run: () => Promise<void>): Promise<void> {
  const next = room.work.then(run);
  room.work = next.catch(() => {}).then(() => nextTurn());
  return next;
}
