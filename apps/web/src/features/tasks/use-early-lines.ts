import { useEffect, useLayoutEffect, useRef } from 'react';
import { giveBackTasks } from './coming-task.ts';
import { editorsKey } from './editors-load.ts';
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
    else if (
      !live.current ||
      page.view.role === 'viewer' ||
      (canCreate && !live.current.add.open)
    )
      giveBackTasks(waiting.current.splice(0));
    else if (canCreate && waiting.current.length)
      page.fail(
        `Not added yet: ${waiting.current.map(({ line }) => `"${line.trim()}"`).join(', ')}. The task editor could not load. Check the connection and press Enter to try again.`,
        editorsKey,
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
    void newest.current();
  }, [canCreate, page.add.open, page.view.role]);

  return {
    live,
    /** Loads the editors, and saves the lines that wait for them. */
    load: (): void => {
      void (waiting.current.length ? flush() : page.code.load());
    },
    add: (lines: readonly string[], description: string): void => {
      const { send, saved } = page.add;
      waiting.current.push(
        ...lines
          .filter((line) => line.trim())
          .map((line, index) => ({
            line,
            description: index ? '' : description,
            instant: Date.now(),
            saved: index ? undefined : saved,
          })),
      );
      send({ type: 'added' });
      void flush();
    },
  };
}
