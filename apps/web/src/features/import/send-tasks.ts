/** Adds the to-dos of an export to a workspace, after its notes. */
import {
  getTask,
  listWorkspaceMembers,
  mutateTasks,
  type CreateTaskInput,
} from '@tidynotebook/api-client';
import { generateUUID } from '@tidynotebook/core';
import { sendsFor } from '../../app/shown-account.ts';
import { newTaskId, taskCount, type ExportedTasks } from './exported-tasks.ts';

/** The most changes that one request takes. */
const batchSize = 20;
const waits = [1000, 4000];

type Report = {
  readonly added: number;
  /** The to-dos that the workspace had, which did not change. */
  readonly existing: number;
  readonly refused: number;
  /** The to-dos of a person who is not in the workspace. */
  readonly unassigned: number;
};

export type TaskSender = {
  readonly total: number;
  /**
   * Sends what is not there yet. A second call goes on after an error. A stop
   * lets the request that runs now end, because its to-dos can be there.
   */
  readonly send: (
    onProgress: (done: number) => void,
    signal: AbortSignal,
  ) => Promise<void>;
  readonly report: () => Report;
};

/** Stops before a request when the account of the import left this page. */
function mustSendFor(accountId: string | null): void {
  if (!sendsFor(accountId)) throw new Error('The account left this page.');
}

async function membersOf(
  workspaceId: string,
  forAccount: string | null,
): Promise<ReadonlySet<string>> {
  const members = new Set<string>();
  let after: string | null = null;
  do {
    mustSendFor(forAccount);
    const { data }: Awaited<ReturnType<typeof listWorkspaceMembers>> =
      await listWorkspaceMembers({
        path: { workspaceId },
        query: after === null ? {} : { afterAccountId: after },
      });
    if (data === undefined) throw new Error('The members did not load.');
    for (const { accountId } of data.members) members.add(accountId);
    after = data.nextAfterAccountId;
  } while (after !== null);
  return members;
}

/** The server gives one reason for a to-do that exists and for a wrong one. */
async function isThere(workspaceId: string, taskId: string): Promise<boolean> {
  const { data, response } = await getTask({ path: { workspaceId, taskId } });
  if (data === undefined && response?.status !== 404)
    throw new Error('The task did not load.');
  return data !== undefined;
}

export function taskSender({
  tasks,
  held,
  workspaceId,
  accountId,
  deviceId,
  pause = (time) => new Promise((resolve) => setTimeout(resolve, time)),
}: {
  readonly tasks: ExportedTasks['open'];
  /** The to-dos of the workspace that this device knows. */
  readonly held: ReadonlySet<string>;
  readonly workspaceId: string;
  readonly accountId: string | null;
  readonly deviceId: string;
  readonly pause?: (time: number) => Promise<unknown>;
}): TaskSender {
  let inputs: readonly CreateTaskInput[] | undefined;
  let done = 0;
  const report = { added: 0, existing: 0, refused: 0, unassigned: 0 };
  const unassigned = new Set<string>();

  /** The requests keep their identities, so a second try adds nothing twice. */
  async function prepared(): Promise<readonly CreateTaskInput[]> {
    if (inputs !== undefined) return inputs;
    const members = await membersOf(workspaceId, accountId);
    inputs = tasks.map((task) => {
      const { workspaceId: _, ...fields } = task;
      const id = newTaskId(task, workspaceId);
      let { assigneeId = null } = fields;
      if (assigneeId !== null && !members.has(assigneeId)) {
        assigneeId = members.size === 1 ? accountId : null;
        if (assigneeId === null) unassigned.add(id);
      }
      return {
        ...fields,
        id,
        assigneeId,
        mutationId: generateUUID(),
        deviceId,
      };
    });
    return inputs;
  }

  async function sendBatch(
    batch: readonly CreateTaskInput[],
    signal: AbortSignal,
  ) {
    const items = batch.map((body) => ({
      operation: 'createTask' as const,
      body,
    }));
    for (let attempt = 0; ; attempt += 1) {
      mustSendFor(accountId);
      const { data } = await mutateTasks({
        path: { workspaceId },
        body: { items },
      }).catch(() => ({ data: undefined }));
      if (data !== undefined && data.results.length === batch.length)
        return data.results;
      const wait = waits[attempt];
      if (wait === undefined || signal.aborted)
        throw new Error('The tasks did not arrive.');
      await pause(wait);
    }
  }

  return {
    total: tasks.length,
    report: () => report,
    async send(onProgress, signal) {
      const all = await prepared();
      while (done < all.length && !signal.aborted) {
        onProgress(done);
        const batch = all.slice(done, done + batchSize);
        const results = await sendBatch(batch, signal);
        mustSendFor(accountId);
        const outcomes = await Promise.all(
          batch.map(async ({ id }, index) => {
            const answer = results[index];
            if (answer === undefined || !('result' in answer)) return 'refused';
            if (answer.result.kind !== 'refused') return 'added';
            return answer.result.reason === 'invalid' &&
              (held.has(id) || (await isThere(workspaceId, id)))
              ? 'existing'
              : 'refused';
          }),
        );
        for (const [index, outcome] of outcomes.entries()) {
          report[outcome] += 1;
          if (outcome === 'added' && unassigned.has(batch[index]?.id ?? ''))
            report.unassigned += 1;
        }
        done += batch.length;
      }
    },
  };
}

/** What came of the to-dos, for the report of the import. */
export function tasksSentence(
  { added, existing, refused, unassigned }: Report,
  total: number,
): string {
  const missing = total - added - existing - refused;
  const parts = [
    added === 0 ? 'No task is new.' : `Added ${taskCount(added)}.`,
    existing === 0
      ? ''
      : `${taskCount(existing)} ${existing === 1 ? 'was' : 'were'} in the workspace already.`,
    unassigned === 0
      ? ''
      : `${taskCount(unassigned)} ${unassigned === 1 ? 'has' : 'have'} no person now, because the person is not in this workspace.`,
    refused === 0 ? '' : `The server did not take ${taskCount(refused)}.`,
    missing === 0 ? '' : `${taskCount(missing)} did not come in.`,
  ];
  return parts.filter((part) => part !== '').join(' ');
}
