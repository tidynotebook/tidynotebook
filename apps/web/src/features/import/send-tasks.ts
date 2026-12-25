/** Adds the to-dos of an export to a workspace, after its notes. */
import {
  listWorkspaceMembers,
  mutateTasks,
  type CreateTaskInput,
} from '@tidynotebook/api-client';
import { generateUUID } from '@tidynotebook/core';
import { newTaskId, toDos, type ExportedTasks } from './exported-tasks.ts';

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
  /** Sends what is not there yet. A second call goes on after an error. */
  readonly send: (onProgress: (done: number) => void) => Promise<void>;
  readonly report: () => Report;
};

async function membersOf(workspaceId: string): Promise<ReadonlySet<string>> {
  const members = new Set<string>();
  let after: string | null = null;
  do {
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

export function taskSender({
  tasks,
  workspaceId,
  accountId,
  deviceId,
  pause = (time) => new Promise((resolve) => setTimeout(resolve, time)),
}: {
  readonly tasks: ExportedTasks['open'];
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
    const members = await membersOf(workspaceId);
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

  async function sendBatch(batch: readonly CreateTaskInput[]) {
    const items = batch.map((body) => ({
      operation: 'createTask' as const,
      body,
    }));
    for (let attempt = 0; ; attempt += 1) {
      const { data } = await mutateTasks({
        path: { workspaceId },
        body: { items },
      }).catch(() => ({ data: undefined }));
      if (data !== undefined && data.results.length === batch.length)
        return data.results;
      const wait = waits[attempt];
      if (wait === undefined) throw new Error('The to-dos did not arrive.');
      await pause(wait);
    }
  }

  return {
    total: tasks.length,
    report: () => report,
    async send(onProgress) {
      const all = await prepared();
      while (done < all.length) {
        onProgress(done);
        const batch = all.slice(done, done + batchSize);
        for (const [index, answer] of (await sendBatch(batch)).entries()) {
          if (!('result' in answer)) report.refused += 1;
          else if (answer.result.kind !== 'refused') {
            report.added += 1;
            if (unassigned.has(batch[index]?.id ?? '')) report.unassigned += 1;
          } else if (answer.result.reason === 'invalid') report.existing += 1;
          else report.refused += 1;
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
    added === 0 ? 'No to-do is new.' : `Added ${toDos(added)}.`,
    existing === 0
      ? ''
      : `${toDos(existing)} ${existing === 1 ? 'was' : 'were'} in the workspace already.`,
    unassigned === 0
      ? ''
      : `${toDos(unassigned)} ${unassigned === 1 ? 'has' : 'have'} no person now, because the person is not in this workspace.`,
    refused === 0 ? '' : `The server did not take ${toDos(refused)}.`,
    missing === 0 ? '' : `${toDos(missing)} did not come in.`,
  ];
  return parts.filter((part) => part !== '').join(' ');
}
