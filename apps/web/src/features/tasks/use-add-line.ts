import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import type { TaskListModel } from './use-task-list.ts';
import {
  editorLoadFailure,
  loadEditors,
  loadedEditors,
} from './editors-load.ts';
import {
  holdTaskName,
  isTaskNameComing,
  takeComingTaskName,
  type HeldTaskName,
} from './held-task-name.ts';

/**
 * The code of the line that adds tasks, or `null` while the line cannot show.
 * What the person types until then goes to `typed`, just before it shows.
 */
export function useAddLine({ add, view, readOnly, fail }: TaskListModel) {
  // The role and the store of the page can still load.
  const wanted = add.open && view.role !== 'viewer' && !view.failed;
  const possible = !readOnly && !!view.store;
  const [editors, setEditors] = useState(loadedEditors);
  const [isHeld, setHeld] = useState(false);
  const held = useRef<HeldTaskName | null>(null);
  /** The text of a load that failed waits for the next press. */
  const kept = useRef('');
  const answers = useRef({ add, fail });
  answers.current = { add, fail };

  const isReady = possible && editors !== null;
  if (isHeld !== wanted && (isHeld || !isReady || isTaskNameComing()))
    setHeld(wanted);
  useEffect(() => {
    if (!wanted) takeComingTaskName()?.end();
  }, [wanted]);

  useLayoutEffect(() => {
    if (!isHeld) return;
    const name = holdTaskName(() => {
      kept.current = '';
      answers.current.add.close(true);
    });
    held.current = name;
    return () => {
      name.end();
      held.current = null;
    };
  }, [isHeld]);

  useEffect(() => {
    if (!wanted || editors) return;
    let live = true;
    void loadEditors().then((answer) => {
      if (!live) return;
      if (answer.ok) {
        setEditors(answer.value);
        return;
      }
      kept.current += held.current?.end() ?? '';
      answers.current.add.close(true);
      answers.current.fail(editorLoadFailure);
    });
    return () => {
      live = false;
    };
  }, [wanted, editors]);

  useEffect(() => {
    if (!isHeld || !isReady) return;
    let live = true;
    void held.current?.settled().then(() => {
      if (!live || !held.current) return;
      const text = kept.current + held.current.end();
      kept.current = '';
      // No key can come between the end of the hold and the focus of the
      // field, because all of this is one task.
      flushSync(() => {
        answers.current.add.send({ type: 'typed', typed: text });
        setHeld(false);
      });
    });
    return () => {
      live = false;
    };
  }, [isHeld, isReady]);

  return wanted && isReady && !isHeld ? editors : null;
}
