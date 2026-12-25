import { holdTyping } from '@tidynotebook/ui';
import { leaveComingTask, setComingTask } from './coming-task.ts';
import { taskOwner } from './unsaved-tasks.ts';

/** After this time the person gets the focus back, and a message. */
const waitLimitMs = 10_000;

/**
 * Runs `open`, which goes to the add line at `address`. A hidden field takes
 * the keys until the line is there, so they do not change the open note. Each
 * line break is a press on Enter. The field never takes the focus back.
 */
export function holdComingTask(address: string, open: () => void): void {
  const field = document.getElementById('task-title');
  if (field) {
    field.focus();
    open();
    return;
  }
  const path = address.replace(/[?#].*/, '');
  /** The lines before Escape, which ends the command. */
  let left: string | null = null;
  const typing = holdTyping(
    'Task name',
    () => {
      const { value } = typing.field;
      left = value.slice(0, value.lastIndexOf('\n') + 1);
      typing.end();
    },
    document.body,
    'textarea',
  );
  const leave = (): void => leaveComingTask(window.location.pathname);
  const limit = setTimeout(leaveComingTask, waitLimitMs);
  setComingTask({
    path,
    accountId: taskOwner(),
    workspaceId: /^\/w\/([^/]+)/.exec(path)?.[1] ?? '',
    text: () => left ?? typing.field.value,
    settled: typing.settled,
    end() {
      clearTimeout(limit);
      window.removeEventListener('popstate', leave);
      const hadFocus = document.activeElement === typing.field;
      return {
        hadFocus,
        isLeft: left !== null,
        text: left ?? typing.end(),
      };
    },
  });
  window.addEventListener('popstate', leave);
  open();
}
