/** What the task tools tell an app about a saved or a refused change. */
import {
  findOperation,
  standaloneContractSchema,
  type OperationId,
} from '@tidynotebook/api-contract';
import { inputProblem } from './input-problem.ts';
import { reusedRequestMessage } from './mutation-id.ts';
import { fits, record, ToolFailure } from './read-support.ts';

export type TaskWrite = {
  operation: Extract<
    OperationId,
    | 'createTask'
    | 'updateTask'
    | 'completeTask'
    | 'reopenTask'
    | 'trashTask'
    | 'restoreTask'
  >;
  params: { workspaceId: string; taskId?: string };
  body: Record<string, unknown>;
};

export function batchedWrite(
  { operation, body }: TaskWrite,
  answer: Record<string, unknown>,
) {
  if (answer.error)
    throw new ToolFailure(taskError(answer.error, operation, body));
  return projectWrite(operation, record(answer.result));
}

/** The correction of a body that the contract refuses, or an empty text. */
function bodyProblem(operation: OperationId, body: unknown): string {
  const schema = findOperation(operation)?.request.body;
  return schema
    ? inputProblem(record(standaloneContractSchema(schema)), body)
    : '';
}

export function taskError(
  code: unknown,
  operation: OperationId,
  body: unknown,
): string {
  if (code === 'mutation_reused') return reusedRequestMessage;
  if (code === 'forbidden' || code === 'not_found')
    return 'The task or workspace is unavailable. Check your access.';
  const problem = bodyProblem(operation, body);
  return problem === ''
    ? 'The task request is invalid. Check the field names, values and date formats.'
    : `The task request is invalid. ${problem}`;
}

export function projectWrite(
  operation: TaskWrite['operation'],
  answer: Record<string, unknown>,
) {
  if (answer.kind === 'refused' && answer.reason === 'stale_revision')
    throw new ToolFailure(
      'The task changed. Read it with list_tasks in get mode and use its current revision.',
    );
  const saved = writeResult(answer);
  return operation === 'trashTask' || operation === 'restoreTask'
    ? { ...saved, trashedAt: record(answer.task).trashedAt }
    : saved;
}

function writeResult(answer: Record<string, unknown>) {
  if (answer.kind === 'refused') {
    const messages: Record<string, string> = {
      source_key_owner:
        'Another app owns this source key. You can edit the source URL. Use the app that set the key to change it.',
      source_key_conflict:
        'A task already uses that source key. Choose a different key.',
      reminder_not_found:
        'This reminder is unavailable. Read the task and use a current reminder ID.',
      trashed:
        'The task is in Trash. Restore it with delete_task before changing it.',
      invalid:
        'The task fields do not form a valid task. A repeat needs a deadline, and its until date is on or after its anchor. An automatic or relative reminder needs a deadline with a time, so remove that reminder before you clear the deadline or its time. A task has at most 10 reminders and one automatic reminder. The assignee is a member of the workspace.',
    };
    throw new ToolFailure(
      typeof answer.reason === 'string' &&
        Object.hasOwn(messages, answer.reason)
        ? messages[answer.reason]
        : 'The task changed or this command is unavailable. Read the task again.',
    );
  }
  const task = record(answer.task);
  const summary = {
    taskId: task.id,
    workspaceId: task.workspaceId,
    occurrenceId: task.occurrenceId,
    revision: task.revision,
    state: task.state,
    outcome: answer.kind,
    ...(answer.conflicts ? { conflicts: answer.conflicts } : {}),
    ...(answer.completion
      ? { completionId: record(answer.completion).id }
      : {}),
    ...(answer.completionId ? { completionId: answer.completionId } : {}),
  };
  const body = { ...summary, task };
  if (fits(body)) return body;
  const { description: _description, ...shortTask } = task;
  return { ...summary, task: shortTask, descriptionOmitted: true };
}
