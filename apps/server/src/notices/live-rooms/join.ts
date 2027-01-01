import { liveBounds } from '../live-bounds.ts';
import { writeAwareness } from './awareness.ts';
import { isTooHeavy, refreshHead } from './documents.ts';
import {
  bindingConflict,
  collaborationDisabled,
  consentKey,
  currentPeer,
  dropEmptyRoom,
  readNote,
  refreshRoom,
} from './peers.ts';
import { sendPresence } from './presence.ts';
import {
  roomKey,
  serial,
  stop,
  type LiveConnection,
  type LiveNote,
  type LiveState,
  type Peer,
} from './state.ts';

/** Shows a page that joins where the other people are. */
function sendOthers(peer: Peer): void {
  for (const other of peer.room.members)
    if (other !== peer && other.awareness !== null)
      writeAwareness(peer, other.awareness);
}

export async function joinNote(
  state: LiveState,
  connection: LiveConnection,
  note: LiveNote,
): Promise<void> {
  const known = state.peers.get(connection);
  const existing = known?.get(note.roomId);
  if (existing !== undefined) {
    await serial(existing.room, async () => {
      if (
        !existing.room.members.has(existing) ||
        note.clientId !== existing.clientId ||
        roomKey(note) !== existing.room.key
      )
        return;
      if (!(await currentPeer(state, existing))) return;
      existing.sequence = 0;
      connection.emit({
        kind: 'noteJoined',
        roomId: existing.roomId,
        epoch: existing.epoch,
        role: existing.role,
        colorSlot: existing.colorSlot,
      });
      sendOthers(existing);
    });
    return;
  }
  if ((known?.size ?? 0) >= liveBounds.roomsPerConnection)
    return stop(connection, note.roomId, 'capacity');
  let room = state.rooms.get(roomKey(note));
  if (state.rooms.size >= liveBounds.roomsPerProcess && room === undefined)
    return stop(connection, note.roomId, 'capacity');
  const key = roomKey(note);
  const knownHead = room === undefined ? state.heavy.get(key) : room.head;
  const admittedKey = consentKey(state);
  const { resets } = state;
  const reading = { workspaceId: note.workspaceId, changed: false };
  state.joins.add(reading);
  let current: Awaited<ReturnType<typeof readNote>>;
  try {
    current = await readNote(state, connection, note, {
      bind: true,
      ...(knownHead === undefined ? {} : { knownHead }),
    });
  } finally {
    state.joins.delete(reading);
  }
  if (state.ended.has(connection)) return;
  if (state.resets !== resets)
    return stop(connection, note.roomId, 'unavailable');
  if (current === null) return stop(connection, note.roomId, 'forbidden');
  if (current === collaborationDisabled)
    return stop(connection, note.roomId, 'collaboration_off');
  if (current === bindingConflict)
    return stop(connection, note.roomId, 'client_id_conflict');
  room = state.rooms.get(roomKey(note));
  if (room === undefined) {
    // Installed apps end the live state of the page on this reason, and their
    // saves go on. On another reason they join again.
    if (
      current.bytes === null
        ? state.heavy.has(key) && state.heavy.get(key) === current.head
        : isTooHeavy(state, key, current.head, current.bytes)
    )
      return stop(connection, note.roomId, 'collaboration_off');
    if (current.bytes === null)
      return stop(connection, note.roomId, 'unavailable');
    if (state.memory + current.bytes.byteLength > liveBounds.roomMemory)
      return stop(connection, note.roomId, 'capacity');
    room = {
      key,
      members: new Set(),
      document: current.bytes,
      head: current.head,
      refreshing: false,
      retryHeadAfter: 0,
      work: Promise.resolve(),
    };
    state.rooms.set(room.key, room);
    state.memory += room.document.byteLength;
  }
  const target = room;
  const joined = serial(target, async () => {
    if (state.ended.has(connection)) return dropEmptyRoom(state, target);
    if (state.resets !== resets) {
      dropEmptyRoom(state, target);
      return stop(connection, note.roomId, 'unavailable');
    }
    if (state.rooms.get(target.key) !== target)
      return stop(connection, note.roomId, 'unavailable');
    if (
      current.bytes !== null &&
      target.head === knownHead &&
      !refreshHead(state, target, current.head, current.bytes)
    )
      return stop(connection, note.roomId, 'unavailable');
    if (target.members.size >= liveBounds.connectionsPerRoom)
      return stop(connection, note.roomId, 'capacity');
    if ([...target.members].some((entry) => entry.clientId === note.clientId))
      return stop(connection, note.roomId, 'client_id_conflict');
    const peer: Peer = {
      ...note,
      colorSlot: current.colorSlot,
      connection,
      room: target,
      role: current.writable ? current.role : 'viewer',
      sequence: 0,
      awareness: null,
      consentKey: admittedKey,
    };
    target.members.add(peer);
    const entries = state.peers.get(connection) ?? new Map<string, Peer>();
    entries.set(note.roomId, peer);
    state.peers.set(connection, entries);
    connection.emit({
      kind: 'noteJoined',
      roomId: peer.roomId,
      epoch: peer.epoch,
      role: peer.role,
      colorSlot: peer.colorSlot,
    });
    sendOthers(peer);
    await sendPresence(state, note.workspaceId);
  });
  if (reading.changed) refreshRoom(state, target);
  await joined;
}
