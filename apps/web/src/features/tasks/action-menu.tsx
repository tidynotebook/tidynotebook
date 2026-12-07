import type { Task } from '@notesapp/core';
import { Menu, MoreIcon } from '@notesapp/ui';
import { copyText } from '../../platform.ts';
import { KeyHint } from '../../shell/key-hint.tsx';

export function taskPath(workspaceId: string, list: string, taskId: string) {
  return '/w/' + workspaceId + '/tasks/' + list + '/' + taskId;
}

export function TaskActionMenu({
  task,
  list,
  readOnly,
  row,
  copy,
  trash,
  edit,
  addSource,
  reportLink,
}: {
  task: Task;
  list: string;
  readOnly: boolean;
  row?: boolean;
  copy: () => void;
  trash: () => void;
  edit?: (() => void) | undefined;
  addSource?: (() => void) | undefined;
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
                hint: <KeyHint keys="F2" />,
                onSelect: edit,
              },
            ]
          : []),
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
              ...(addSource
                ? [
                    {
                      id: 'source',
                      label: 'Add source link',
                      onSelect: addSource,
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
