/**
 * Saves new task commands in the order of their calls.
 *
 * A change of many tasks queues one command for each of them in one moment.
 * The commands that wait go into one transaction with one notice, because a
 * transaction and a notice for each of 500 tasks kept the list old for many
 * seconds.
 */
import {
  taskCommandDigest,
  type QueuedTaskCommand,
  type TaskQueueStore,
} from '@tidynotebook/sync';
import { guard } from '../database.ts';
import type { LocalStoreContext } from './shared.ts';

type Links = {
  readonly follows: string | undefined;
  readonly counted: readonly string[] | undefined;
};

type Write = {
  readonly accountId: string;
  readonly workspaceId: string;
  readonly command: QueuedTaskCommand;
  readonly links: Links;
  readonly saved: () => void;
  readonly failed: (error: unknown) => void;
};

export function createTaskEnqueue(
  { db, tables }: Pick<LocalStoreContext, 'db' | 'tables'>,
  /** Adds one command to the queue, in the transaction of the caller. */
  insert: (
    accountId: string,
    workspaceId: string,
    command: QueuedTaskCommand,
    digest: string,
    links: Links,
  ) => Promise<unknown>,
  changed: (accountId: string, workspaceId: string) => void,
): TaskQueueStore['enqueue'] {
  let waiting: Write[] = [];
  let last = Promise.resolve();

  const save = (writes: readonly Write[]) =>
    guard('storing task commands', async () => {
      const ready = await Promise.all(
        writes.map(async (write) => ({
          ...write,
          digest: await taskCommandDigest(write.workspaceId, write.command),
        })),
      );
      await db.transaction(
        'rw',
        tables.taskQueue,
        tables.taskReceipts,
        async () => {
          for (const {
            accountId,
            workspaceId,
            command,
            digest,
            links,
          } of ready)
            await insert(accountId, workspaceId, command, digest, links);
        },
      );
    });

  async function settle(writes: readonly Write[]) {
    try {
      await save(writes);
    } catch (error) {
      if (writes.length > 1) {
        // One command that cannot be saved must not take the others with it.
        for (const write of writes) await settle([write]);
      } else for (const write of writes) write.failed(error);
      return;
    }
    const partitions = new Map(
      writes.map((write) => [
        JSON.stringify([write.accountId, write.workspaceId]),
        write,
      ]),
    );
    // A list starts its read at the notice, so the notice comes first.
    for (const { accountId, workspaceId } of partitions.values())
      try {
        changed(accountId, workspaceId);
      } catch {
        // The commands are saved. A listener that fails must not stop their
        // callers or the commands after them.
      }
    for (const write of writes) write.saved();
  }

  return (accountId, workspaceId, input, follows, counted) =>
    new Promise((saved, failed) => {
      const command = structuredClone(input);
      if (!waiting.length)
        last = last.then(() => {
          const writes = waiting;
          waiting = [];
          return settle(writes);
        });
      waiting.push({
        accountId,
        workspaceId,
        command,
        links: { follows, counted },
        saved,
        failed,
      });
    });
}
