import { getTask } from '@tidynotebook/api-client';
import type { Task } from '@tidynotebook/core';

export async function verifyTaskLink(
  workspaceId: string,
  taskId: string,
  signal: AbortSignal,
  finish: (task: Task | null, retryable: boolean) => void,
) {
  async function read() {
    if (signal.aborted) return;
    let task: Task | null = null;
    let retryable = true;
    try {
      const { data, response } = await getTask({
        path: { workspaceId, taskId },
        signal,
      });
      task = data?.task ?? null;
      retryable = !task && ![401, 403, 404].includes(response?.status ?? 0);
    } catch {
      // A disconnected client checks access again when the connection returns.
    }
    if (signal.aborted) return;
    finish(task, retryable);
    if (retryable)
      window.addEventListener(
        'online',
        () => {
          void read();
        },
        { once: true, signal },
      );
  }
  await read();
}
