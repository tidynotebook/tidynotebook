import { joinNote } from './live-rooms/join.ts';
import { receiveMessage } from './live-rooms/messages.ts';
import { currentPeer, removePeer, stopPeer } from './live-rooms/peers.ts';
import {
  recheckWatch,
  sendPresence,
  watchPresence,
} from './live-rooms/presence.ts';
import {
  noteOf,
  serial,
  type LiveRooms,
  type LiveRoomsInput,
  type LiveState,
} from './live-rooms/state.ts';

export function createLiveRooms(input: LiveRoomsInput): LiveRooms {
  const state: LiveState = {
    input,
    rooms: new Map(),
    peers: new Map(),
    watches: new Map(),
    ended: new WeakSet(),
    resets: 0,
    memory: 0,
  };
  const { rooms, peers, watches } = state;

  return {
    hasRoom: (key) => rooms.has(key),
    refreshPresence: (workspaceId) => sendPresence(state, workspaceId),
    async handle(connection, kind, message) {
      if (kind === 'watchWorkspacePresence')
        return watchPresence(state, connection, message);
      const { roomId, payload } = message;
      if (typeof roomId !== 'string') return;
      if (kind === 'joinNote') {
        const note = noteOf(message);
        if (note !== null) await joinNote(state, connection, note);
        return;
      }
      const peer = peers.get(connection)?.get(roomId);
      if (peer === undefined) return;
      if (kind === 'leaveNote') return removePeer(state, peer);
      if (typeof payload !== 'string') return;
      const bytes = Buffer.from(payload, 'base64');
      await serial(peer.room, () => receiveMessage(state, peer, kind, bytes));
    },
    remove(connection) {
      state.ended.add(connection);
      watches.delete(connection);
      for (const peer of [...(peers.get(connection)?.values() ?? [])])
        removePeer(state, peer);
    },
    async recheck(connection) {
      const pending = [...(peers.get(connection)?.values() ?? [])].map((peer) =>
        serial(peer.room, async () => {
          if (!peer.room.members.has(peer)) return;
          try {
            await currentPeer(state, peer);
          } catch {
            stopPeer(state, peer, 'unavailable');
          }
        }),
      );
      await recheckWatch(state, connection);
      await Promise.all(pending);
    },
    refreshWorkspace(workspaceId) {
      for (const room of rooms.values()) {
        if (!room.key.startsWith(`${workspaceId}:`) || room.refreshing)
          continue;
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
    },
    reset() {
      state.resets += 1;
      for (const list of peers.values())
        for (const peer of [...list.values()])
          stopPeer(state, peer, 'unavailable');
    },
  };
}
