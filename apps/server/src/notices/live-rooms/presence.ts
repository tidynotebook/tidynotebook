import { presenceColorSlot } from '@tidynotebook/core';
import { liveBounds } from '../live-bounds.ts';
import type { LiveConnection, LiveState } from './state.ts';

/**
 * Sends the open notes of a workspace to each connection that watches it, or
 * only to `target`.
 */
export async function sendPresence(
  state: LiveState,
  workspaceId: string,
  target?: LiveConnection,
): Promise<void> {
  const connections = target ? [target] : [...state.watches.keys()];
  for (const connection of connections) {
    const watch = state.watches.get(connection);
    if (!watch?.workspaceIds.has(workspaceId)) continue;
    const allowed = await state.input.noticeAccess(
      connection.sessionId,
      connection.accountId,
    );
    if (
      !allowed?.includes(workspaceId) ||
      state.watches.get(connection) !== watch
    )
      continue;
    const byNote = new Map<string, Map<string, number>>();
    for (const room of state.rooms.values())
      for (const peer of room.members) {
        if (
          peer.workspaceId !== workspaceId ||
          peer.connection.accountId === connection.accountId
        )
          continue;
        const others = byNote.get(peer.fileId) ?? new Map<string, number>();
        others.set(peer.connection.accountId, peer.colorSlot);
        byNote.set(peer.fileId, others);
      }
    for (const peer of state.input.remotePresence?.() ?? []) {
      if (
        peer.workspaceId !== workspaceId ||
        peer.accountId === connection.accountId
      )
        continue;
      const others = byNote.get(peer.fileId) ?? new Map<string, number>();
      if (others.size >= liveBounds.connectionsPerRoom) continue;
      if (!others.has(peer.accountId))
        others.set(
          peer.accountId,
          peer.colorSlot ?? presenceColorSlot(peer.accountId),
        );
      byNote.set(peer.fileId, others);
    }
    connection.emit({
      kind: 'workspacePresence',
      workspaceId,
      generation: watch.generation,
      notes: [...byNote]
        .slice(0, liveBounds.presenceNotes)
        .map(([fileId, accounts]) => ({
          fileId,
          accountCount: accounts.size,
          colorSlots: [...accounts.values()]
            .sort((left, right) => left - right)
            .slice(0, 3),
        })),
    });
  }
}

export async function watchPresence(
  state: LiveState,
  connection: LiveConnection,
  message: Readonly<Record<string, unknown>>,
): Promise<void> {
  const { input, watches } = state;
  const { workspaceIds, generation } = message;
  if (!Array.isArray(workspaceIds) || typeof generation !== 'number') return;
  if ((watches.get(connection)?.generation ?? 0) >= generation) return;
  const allowed = await input.noticeAccess(
    connection.sessionId,
    connection.accountId,
  );
  if (state.ended.has(connection)) return;
  const requestedIds = new Set(
    workspaceIds.filter((id: unknown): id is string => typeof id === 'string'),
  );
  const ids = readableIds(requestedIds, allowed);
  watches.set(connection, { generation, requestedIds, workspaceIds: ids });
  for (const id of ids) await sendPresence(state, id, connection);
}

function readableIds(
  requestedIds: ReadonlySet<string>,
  allowed: readonly string[] | null,
): ReadonlySet<string> {
  return new Set([...requestedIds].filter((id) => allowed?.includes(id)));
}

/**
 * Removes the workspaces that a connection can no longer read, and restores
 * the ones that it can read again.
 */
export async function recheckWatch(
  state: LiveState,
  connection: LiveConnection,
): Promise<void> {
  const { input, watches } = state;
  const watch = watches.get(connection);
  if (watch === undefined) return;
  const allowed = await input.noticeAccess(
    connection.sessionId,
    connection.accountId,
  );
  if (watches.get(connection) !== watch) return;
  const before = watch.workspaceIds;
  watch.workspaceIds = readableIds(watch.requestedIds, allowed);
  for (const id of watch.workspaceIds)
    if (!before.has(id)) await sendPresence(state, id, connection);
}
