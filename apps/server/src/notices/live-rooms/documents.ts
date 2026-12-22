import {
  applyDocumentUpdate,
  documentStateVector,
  encodeDocumentDelta,
} from '@tidynotebook/storage-server';
import { liveBounds } from '../live-bounds.ts';
import type { LiveState, Room } from './state.ts';

export function applyUpdate(state: LiveState, room: Room, update: Uint8Array) {
  const next = applyDocumentUpdate(room.document, update);
  if (!next.ok) return next.refusal;
  const delta = next.value.document.byteLength - room.document.byteLength;
  if (state.memory + delta > liveBounds.roomMemory) return 'too-large';
  if (state.rooms.get(room.key) !== room) return 'unavailable';
  room.document = next.value.document;
  state.memory += delta;
  return null;
}

export function refreshHead(
  state: LiveState,
  room: Room,
  head: string | null,
  bytes: Uint8Array,
): boolean {
  const delta = encodeDocumentDelta(bytes, documentStateVector(room.document));
  if (applyUpdate(state, room, delta) !== null) return false;
  room.head = head;
  return true;
}
