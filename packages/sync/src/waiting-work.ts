import type { LocalStore } from './local-port.ts';
import { hasSaveToSend } from './queue-order.ts';

/**
 * Whether the queue of one workspace holds a save to send. A pull stops for
 * it. A wake for a notice alone lets the pull read on, so a backlog still
 * drains in long turns. A save that waits after a failure stops no pull.
 */
export async function saveWaits(
  local: LocalStore,
  accountId: string,
  workspaceId: string,
  now: number,
): Promise<boolean> {
  try {
    return hasSaveToSend(await local.pending(accountId, workspaceId), now);
  } catch {
    return false;
  }
}

/**
 * Names the changes of this device that wait to be sent: `null` when none
 * waits, and `unknown` when only another pass can tell.
 */
export async function waitingWork(
  local: LocalStore,
  accountId: string,
  workspaceId: string,
): Promise<string | null> {
  try {
    // A cleared workspace has no cursor, and only a pass reads it again.
    if ((await local.readCursor(accountId, workspaceId)) === null)
      return 'unknown';
    const saves = (await local.pending(accountId, workspaceId)).filter(
      (entry) => entry.state !== 'conflict',
    );
    const tasks = (await local.tasks.list(accountId, workspaceId)).filter(
      (entry) => entry.refusal === null && !entry.accepted,
    );
    const waiting = [
      ...saves.map((entry) => entry.input.mutationId),
      ...tasks.map((entry) => entry.mutationId),
    ];
    return waiting.length === 0 ? null : waiting.join(' ');
  } catch {
    return 'unknown';
  }
}
