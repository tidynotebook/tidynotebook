import {
  encodeNoteAwareness,
  type AwarenessEntry,
} from '@tidynotebook/storage-server';
import { workspacePresenceColor } from '@tidynotebook/core';
import { readProperty } from '../../values.ts';
import { liveBounds } from '../live-bounds.ts';
import type { Peer } from './state.ts';

function relativePoint(value: unknown): unknown {
  function id(value: unknown): unknown {
    const client = readProperty(value, 'client');
    const clock = readProperty(value, 'clock');
    return typeof client === 'number' &&
      Number.isSafeInteger(client) &&
      client >= 0 &&
      client <= 4294967295 &&
      typeof clock === 'number' &&
      Number.isSafeInteger(clock) &&
      clock >= 0
      ? { client, clock }
      : null;
  }
  const type = id(readProperty(value, 'type'));
  const item = id(readProperty(value, 'item'));
  const tname = readProperty(value, 'tname') === 'text' ? 'text' : null;
  const assoc = readProperty(value, 'assoc') === -1 ? -1 : 0;
  return typeof value === 'object' &&
    value !== null &&
    (type !== null || item !== null || tname !== null)
    ? { type, item, tname, assoc }
    : null;
}

export function canonicalAwareness(
  peer: Peer,
  entry: AwarenessEntry,
): AwarenessEntry {
  const rawCursor = readProperty(entry.state, 'cursor');
  const anchor = relativePoint(readProperty(rawCursor, 'anchor'));
  const head = relativePoint(readProperty(rawCursor, 'head'));
  const slot = peer.colorSlot;
  return {
    clientId: entry.clientId,
    clock: entry.clock,
    state:
      entry.state === null
        ? null
        : {
            accountId: peer.connection.accountId,
            displayName: peer.connection.name,
            slot,
            user: {
              name: peer.connection.name,
              color: workspacePresenceColor(slot),
              colorLight: `color-mix(in srgb, ${workspacePresenceColor(slot)} 24%, transparent)`,
            },
            mode: peer.role === 'viewer' ? 'viewing' : 'editing',
            idle: readProperty(entry.state, 'idle') === true,
            cursor: anchor === null || head === null ? null : { anchor, head },
          },
  };
}

export function writeAwareness(peer: Peer, entry: AwarenessEntry): void {
  const payload = encodeNoteAwareness([entry]);
  if (payload.byteLength > liveBounds.awarenessBytes) return;
  peer.connection.emit({
    kind: 'noteAwareness',
    roomId: peer.roomId,
    payload: Buffer.from(payload).toString('base64'),
  });
}
