import {
  decodeNoteAwareness,
  decodeNoteSync,
  documentStateVector,
  encodeDocumentDelta,
  encodeNoteSync,
  updateActors,
} from '@tidynotebook/storage-server';
import { liveBounds } from '../live-bounds.ts';
import { canonicalAwareness, writeAwareness } from './awareness.ts';
import { applyUpdate, isTooHeavy } from './documents.ts';
import { consentCurrent, currentPeer, stopPeer } from './peers.ts';
import { canWrite, type LiveState, type Peer } from './state.ts';

function sendSync(
  state: LiveState,
  peer: Peer,
  kind: 'state' | 'vector' | 'update',
  bytes: Uint8Array,
): boolean {
  const payload = encodeNoteSync({ kind, bytes });
  if (payload.byteLength > liveBounds.syncBytes) {
    stopPeer(state, peer, 'capacity');
    return false;
  }
  peer.sequence += 1;
  peer.connection.emit({
    kind: 'noteSync',
    roomId: peer.roomId,
    sequence: peer.sequence,
    payload: Buffer.from(payload).toString('base64'),
  });
  return true;
}

function receiveAwareness(
  state: LiveState,
  peer: Peer,
  bytes: Uint8Array,
): void {
  const decoded =
    bytes.byteLength <= liveBounds.awarenessBytes
      ? decodeNoteAwareness(bytes, 1)
      : null;
  const first = decoded?.[0];
  if (first === undefined || first.clientId !== peer.clientId)
    return stopPeer(state, peer, 'invalid_update');
  if (first.clock <= (peer.awareness?.clock ?? -1)) return;
  const entry = canonicalAwareness(peer, first);
  peer.awareness = entry;
  for (const target of peer.room.members)
    if (target !== peer) writeAwareness(target, entry);
}

/** Sends what the peer does not have, and asks for what the room does not have. */
function answerVector(state: LiveState, peer: Peer, vector: Uint8Array): void {
  try {
    const delta = encodeDocumentDelta(peer.room.document, vector);
    if (sendSync(state, peer, 'state', delta))
      sendSync(state, peer, 'vector', documentStateVector(peer.room.document));
  } catch {
    stopPeer(state, peer, 'invalid_update');
  }
}

async function receiveUpdate(
  state: LiveState,
  peer: Peer,
  update: Uint8Array,
): Promise<void> {
  if (!canWrite(peer)) return;
  try {
    const { clientIds } = updateActors(update);
    if (clientIds.some((id) => id !== peer.clientId))
      throw new Error('Unexpected client ID.');
    let refusal = applyUpdate(state, peer.room, update);
    if (
      refusal === 'missing-dependency' &&
      Date.now() >= peer.room.retryHeadAfter
    ) {
      peer.room.retryHeadAfter = Date.now() + liveBounds.recheckHeadMs;
      if (!(await currentPeer(state, peer)) || !canWrite(peer)) return;
      if (!consentCurrent(state, peer)) return;
      refusal = applyUpdate(state, peer.room, update);
    }
    const { key, head, document, members } = peer.room;
    if (refusal === 'too-much-work' && isTooHeavy(state, key, head, document)) {
      for (const member of members)
        stopPeer(state, member, 'collaboration_off');
      return;
    }
    if (refusal !== null) throw new Error('Invalid live update.');
  } catch {
    stopPeer(state, peer, 'invalid_update');
    return;
  }
  for (const target of peer.room.members)
    if (target !== peer) sendSync(state, target, 'update', update);
}

/** Handles one awareness or sync message, in the order of its room. */
export async function receiveMessage(
  state: LiveState,
  peer: Peer,
  kind: string,
  bytes: Uint8Array,
): Promise<void> {
  if (!peer.room.members.has(peer)) return;
  if (!consentCurrent(state, peer)) return;
  if (kind === 'sendNoteAwareness') return receiveAwareness(state, peer, bytes);
  const decoded =
    bytes.byteLength <= liveBounds.syncBytes ? decodeNoteSync(bytes) : null;
  if (decoded === null) return stopPeer(state, peer, 'invalid_update');
  if (decoded.kind === 'vector')
    return answerVector(state, peer, decoded.bytes);
  await receiveUpdate(state, peer, decoded.bytes);
}
