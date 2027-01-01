import type { AccessRecoveryCopy } from '@tidynotebook/sync';
import type { TypedWords } from '../lib/workspace-recovery.ts';

/** The text of a copy for a person. Without the code it stays as it is kept. */
export async function recoveryText({
  task,
  path,
  text,
}: AccessRecoveryCopy): Promise<string> {
  if (task === undefined) return text;
  const words =
    await import('../features/attention/task-change-words.ts').catch(
      () => null,
    );
  return words?.taskChangeText(task, path) ?? text;
}

/** The typed words of tasks that nobody saved. */
export const recoveryWords: TypedWords = async (...lost) => {
  const words = await import('../features/tasks/lost-task-words.ts');
  return words.wordsOfLostWorkspace(...lost);
};
