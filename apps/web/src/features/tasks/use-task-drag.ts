import { useEffect, useState, type DragEvent } from 'react';
import type { Task } from '@tidynotebook/core';

/** The media type keeps the drag inside this application. */
const dragMediaType = 'application/x-tidynotebook-tasks';

/** The tasks that a pointer drags to another day. */
export type TaskDrag = {
  readonly tasks: readonly Task[] | null;
  readonly begin: (tasks: readonly Task[], transfer: DataTransfer) => void;
  readonly drop: (date: string) => void;
};

export function useTaskDrag(
  reschedule: (tasks: readonly Task[], date: string) => Promise<unknown>,
): TaskDrag {
  const [tasks, setTasks] = useState<readonly Task[] | null>(null);
  const dragging = tasks !== null;
  useEffect(() => {
    if (!dragging) return;
    const end = () => setTasks(null);
    // A row that left the list during the drag sends no `dragend`, so the
    // next press also ends the drag.
    const events = ['dragend', 'drop', 'pointerdown'] as const;
    for (const name of events) document.addEventListener(name, end);
    return () => {
      for (const name of events) document.removeEventListener(name, end);
    };
  }, [dragging]);
  return {
    tasks,
    begin(dragged, transfer) {
      transfer.effectAllowed = 'move';
      transfer.setData(dragMediaType, String(dragged.length));
      setTasks(dragged);
    },
    drop(date) {
      setTasks(null);
      if (tasks) void reschedule(tasks, date);
    },
  };
}

/** A drop on a day does something only when it moves one of the tasks. */
export const dropMoves = (
  tasks: readonly Pick<Task, 'due'>[] | null,
  date: string,
) => !!tasks?.some((task) => task.due?.date !== date);

/** Makes an element take the dragged tasks for one day. */
export function useDayDrop(drag: TaskDrag | null, date: string) {
  const [over, setOver] = useState(false);
  const accepts = dropMoves(drag?.tasks ?? null, date);
  return {
    over: over && accepts,
    target: {
      onDragOver(event: DragEvent<HTMLElement>) {
        if (!accepts) return;
        event.preventDefault();
        event.dataTransfer.dropEffect = 'move';
        setOver(true);
      },
      onDragLeave(event: DragEvent<HTMLElement>) {
        const to = event.relatedTarget;
        if (!(to instanceof Node && event.currentTarget.contains(to)))
          setOver(false);
      },
      onDrop(event: DragEvent<HTMLElement>) {
        setOver(false);
        if (!accepts) return;
        event.preventDefault();
        drag?.drop(date);
      },
    },
  };
}
