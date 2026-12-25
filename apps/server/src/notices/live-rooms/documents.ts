import {
  documentStateVector,
  documentWorkLimits,
  encodeDocumentDelta,
  saveUpdateWithin,
  type WorkLimits,
} from '@tidynotebook/storage-server';
import { liveBounds } from '../live-bounds.ts';
import type { LiveState, Room } from './state.ts';

/**
 * Applies one update to the document of a room. A refused peer leaves the room,
 * and its next save carries the text.
 */
export function applyUpdate(
  state: LiveState,
  room: Room,
  update: Uint8Array,
  limits: Partial<WorkLimits> = liveBounds.work,
) {
  const next = saveUpdateWithin(room.document, update, {
    ...documentWorkLimits,
    ...limits,
  });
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
  if (applyUpdate(state, room, delta, {}) !== null) return false;
  room.head = head;
  return true;
}
