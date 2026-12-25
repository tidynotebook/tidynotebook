import { useEffect, useLayoutEffect, useRef } from 'react';
import { giveBackTask } from './coming-task.ts';
import type { TaskListModel } from './use-task-list.ts';

/** A line that the person ended with Enter in the small editor. */
export type WaitingLine = {
  readonly line: string;
  readonly description: string;
  readonly instant: number;
  /** Runs after its save. */
  readonly saved: (() => void) | undefined;
};

/** The lines that wait for the store or for the code that saves them. */
export function useEarlyLines(page: TaskListModel) {
  const live = useRef<TaskListModel | null>(null);
  const waiting = useRef<WaitingLine[]>([]);
  const canCreate = !page.readOnly && !!page.view.store;

  async function flush(): Promise<void> {
    if (!waiting.current.length) return;
    const editors = canCreate ? await page.code.load() : null;
    if (editors) editors.saveLines(page, live, waiting.current.splice(0));
    else if (!live.current)
      giveBackTask(
        waiting.current
          .splice(0)
          .map(({ line }) => line + '\n')
          .join(''),
      );
  }
  const newest = useRef(flush);
  useLayoutEffect(() => {
    live.current = page;
    newest.current = flush;
  });
  useEffect(
    () => () => {
      live.current = null;
      void newest.current();
    },
    [],
  );
  useEffect(() => {
    if (canCreate) void newest.current();
  }, [canCreate]);

  return {
    live,
    add(lines: readonly string[]): void {
      const { send, saved, words } = page.add;
      waiting.current.push(
        ...lines
          .filter((line) => line.trim())
          .map((line, index) => ({
            line,
            // The first task has all the words of another page.
            description: index ? '' : words.description,
            instant: Date.now(),
            saved: index ? undefined : saved,
          })),
      );
      send({ type: 'added' });
      void flush();
    },
  };
}
