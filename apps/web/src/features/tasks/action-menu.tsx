import type { Task } from '@tidynotebook/core';
import { Menu, MoreIcon } from '@tidynotebook/ui';
import { copyText } from '../../platform.ts';
import { taskPath } from './task-path.ts';

export function TaskActionMenu({
  task,
  list,
  readOnly,
  row,
  copy,
  trash,
  edit,
  reschedule,
  pick,
  sourceAction,
  reportLink,
}: {
  task: Task;
  list: string;
  readOnly: boolean;
  row?: boolean;
  copy: () => void;
  trash: () => void;
  edit?: (() => void) | undefined;
  reschedule?: (() => void) | undefined;
  /** Starts a selection of many rows with this one. */
  pick?: (() => void) | undefined;
  /** Opens the source link form, for a task without a link it can show. */
  sourceAction?: { label: string; run: () => void } | undefined;
  reportLink: (message: string) => void;
}) {
  return (
    <Menu
      trigger={row ? 'row-action' : 'toolbar'}
      label={row ? 'Actions for ' + task.title : 'Task actions'}
      icon={<MoreIcon />}
      phoneSheet
      sheetTitle="Task actions"
      items={[
        ...(edit && !readOnly
          ? [
              {
                id: 'edit',
                label: 'Edit',
                onSelect: edit,
              },
            ]
          : []),
        ...(reschedule
          ? [{ id: 'reschedule', label: 'Reschedule', onSelect: reschedule }]
          : []),
        ...(pick ? [{ id: 'pick', label: 'Select', onSelect: pick }] : []),
        {
          id: 'link',
          label: 'Copy link to task',
          onSelect: () => {
            const link =
              window.location.origin +
              taskPath(task.workspaceId, list, task.id);
            void copyText(link).then((ok) =>
              reportLink(ok ? '' : 'Copy this link: ' + link),
            );
          },
        },
        ...(!readOnly
          ? [
              ...(sourceAction
                ? [
                    {
                      id: 'source',
                      label: sourceAction.label,
                      onSelect: sourceAction.run,
                    },
                  ]
                : []),
              { id: 'copy', label: 'Make a copy', onSelect: copy },
              {
                id: 'trash',
                label: 'Move to Trash',
                danger: true,
                onSelect: trash,
              },
            ]
          : []),
      ]}
    />
  );
}
