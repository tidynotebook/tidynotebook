import {
  documentStateVector,
  documentWorkLimits,
  encodeDocumentDelta,
  loadsWithin,
  saveUpdateWithin,
  type WorkLimits,
} from '@tidynotebook/storage-server';
import { liveBounds } from '../live-bounds.ts';
import type { LiveState, Room } from './state.ts';

const liveLoad = (state: LiveState): number =>
  state.input.liveLoad ?? liveBounds.work.stored;

/**
 * Whether a note needs too much work for live letters. Its page then works with
 * normal saves only.
 */
export function isTooHeavy(
  state: LiveState,
  key: string,
  head: string | null,
  document: Uint8Array,
): boolean {
  const { heavy } = state;
  if (heavy.has(key) && heavy.get(key) === head) return true;
  heavy.delete(key);
  if (loadsWithin(document, liveLoad(state))) return false;
  const [oldest] = heavy.keys();
  if (oldest !== undefined && heavy.size >= liveBounds.heavyNotes)
    heavy.delete(oldest);
  heavy.set(key, head);
  return true;
}

/**
 * Applies one update to the document of a room. A refused peer leaves the room,
 * and its next save carries the text.
 */
export function applyUpdate(
  state: LiveState,
  room: Room,
  update: Uint8Array,
  limits: Partial<WorkLimits> = {
    ...liveBounds.work,
    large: Math.min(liveBounds.work.large, liveLoad(state)),
    stored: liveLoad(state),
  },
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
