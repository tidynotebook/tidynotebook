import { verifyActor } from '@tidynotebook/core';
import { canonicalAwareness, writeAwareness } from './awareness.ts';
import { refreshHead } from './documents.ts';
import { sendPresence } from './presence.ts';
import {
  serial,
  stop,
  type LiveConnection,
  type LiveNote,
  type LiveState,
  type Peer,
  type Room,
} from './state.ts';

export const bindingConflict = Symbol('bindingConflict');
export const collaborationDisabled = Symbol('collaboration disabled');

/**
 * Reads the access to a note, and its document when the head is not known.
 *
 * It takes no workspace lock, so a check does not wait for a save, and a write
 * can commit between two of its statements. The notice of that write starts a
 * new check, which corrects an older answer.
 */
export async function readNote(
  state: LiveState,
  connection: LiveConnection,
  note: LiveNote,
  options: {
    bind?: boolean;
    bindIfWritable?: boolean;
    knownHead?: string | null;
  } = {},
) {
  const readable = await state.input.noticeAccess(
    connection.sessionId,
    connection.accountId,
  );
  if (!readable?.includes(note.workspaceId)) return null;
  const actor = verifyActor(connection.accountId, []);
  if (!actor.ok) return null;
  return state.input.store.collaboration(
    actor.value,
    note.workspaceId,
    async (tx) => {
      if ((await tx.liveEnabled?.()) === false) return collaborationDisabled;
      const current = await tx.liveNoteAccess(note.fileId);
      if (current === null || current.epoch !== note.epoch) return null;
      if (
        (options.bind ||
          (options.bindIfWritable &&
            current.writable &&
            current.role !== 'viewer')) &&
        !(await tx.bindNoteClient(note.fileId, note.epoch, note.clientId))
      ) {
        // The binding also refuses when the access or the live collaboration
        // ended after the reads above.
        if ((await tx.liveEnabled?.()) === false) return collaborationDisabled;
        const now = await tx.liveNoteAccess(note.fileId);
        return now === null || now.epoch !== note.epoch
          ? null
          : bindingConflict;
      }
      if (options.knownHead === current.head)
        return { ...current, bytes: null };
      const document = await tx.liveNote(note.fileId);
      return document === null || document.epoch !== note.epoch
        ? null
        : document;
    },
    { workspaceLock: false },
  );
}

/** Removes a room that has no member, with its memory. */
export function dropEmptyRoom(state: LiveState, room: Room): void {
  if (room.members.size > 0 || state.rooms.get(room.key) !== room) return;
  state.rooms.delete(room.key);
  state.memory -= room.document.byteLength;
  state.input.onRoomEmpty?.(room.key);
}

export function removePeer(state: LiveState, peer: Peer): void {
  const held = state.peers.get(peer.connection);
  held?.delete(peer.roomId);
  if (held?.size === 0) state.peers.delete(peer.connection);
  const room = peer.room;
  if (!room.members.delete(peer)) return;
  if (room.members.size === 0) {
    dropEmptyRoom(state, room);
  } else if (peer.awareness !== null) {
    const entry = {
      ...peer.awareness,
      clock: peer.awareness.clock + 1,
      state: null,
    };
    void serial(room, async () => {
      for (const target of room.members) writeAwareness(target, entry);
    }).catch(() => {});
  }
  void sendPresence(state, peer.workspaceId).catch(() => {});
}

export function stopPeer(state: LiveState, peer: Peer, reason: string): void {
  stop(peer.connection, peer.roomId, reason);
  removePeer(state, peer);
}

export function consentKey(state: LiveState): string {
  return state.input.consentKey?.() ?? '';
}

/** Stops a peer that was admitted under other legal documents. */
export function consentCurrent(state: LiveState, peer: Peer): boolean {
  if (peer.consentKey === consentKey(state)) return true;
  stopPeer(state, peer, 'forbidden');
  return false;
}

/** Reads the head of a room again, after the earlier steps of the room. */
export function refreshRoom(state: LiveState, room: Room): void {
  if (room.refreshing) return;
  room.refreshing = true;
  void serial(room, async () => {
    room.refreshing = false;
    for (const peer of room.members) {
      if (await currentPeer(state, peer)) break;
    }
  }).catch(() => {
    for (const peer of room.members) stopPeer(state, peer, 'unavailable');
  });
}

/** Reads the access of a peer again, and stops the peer that lost it. */
export async function currentPeer(
  state: LiveState,
  peer: Peer,
): Promise<boolean> {
  const admittedKey = consentKey(state);
  const current = await readNote(state, peer.connection, peer, {
    knownHead: peer.room.head,
    bindIfWritable: peer.role === 'viewer',
  });
  if (!peer.room.members.has(peer)) return false;
  if (current === collaborationDisabled) {
    stopPeer(state, peer, 'collaboration_off');
    return false;
  }
  if (current === bindingConflict) {
    stopPeer(state, peer, 'client_id_conflict');
    return false;
  }
  if (current === null) {
    peer.connection.emit({
      kind: 'noteAccess',
      roomId: peer.roomId,
      access: 'removed',
    });
    removePeer(state, peer);
    return false;
  }
  peer.consentKey = admittedKey;
  const role = current.writable ? current.role : 'viewer';
  if (peer.role !== role) {
    peer.role = role;
    peer.connection.emit({
      kind: 'noteAccess',
      roomId: peer.roomId,
      access: role,
    });
    if (peer.awareness !== null) {
      peer.awareness = canonicalAwareness(peer, peer.awareness);
      for (const target of peer.room.members)
        if (target !== peer) writeAwareness(target, peer.awareness);
    }
  }
  if (
    current.bytes !== null &&
    !refreshHead(state, peer.room, current.head, current.bytes)
  ) {
    stopPeer(state, peer, 'unavailable');
    return false;
  }
  return true;
}
