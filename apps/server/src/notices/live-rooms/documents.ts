import {
  applyUpdateWithin,
  documentStateVector,
  documentWorkLimits,
  encodeDocumentDelta,
} from '@tidynotebook/storage-server';
import { liveBounds } from '../live-bounds.ts';
import type { LiveState, Room } from './state.ts';

/**
 * Applies one update to the document of a room. A message of a peer gets less
 * work than a save, because a peer can send many. The peer then leaves the
 * room, and its next save carries the text.
 */
export function applyUpdate(
  state: LiveState,
  room: Room,
  update: Uint8Array,
  work: number = liveBounds.updateWork,
) {
  const next = applyUpdateWithin(room.document, update, {
    ...documentWorkLimits,
    update: work,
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
  const { update } = documentWorkLimits;
  if (applyUpdate(state, room, delta, update) !== null) return false;
  room.head = head;
  return true;
}
