import type { Task } from '@tidynotebook/core';
import type { TaskListModel } from './use-task-list.ts';

/** The person, the device and the zone, or `null` while no store is open. */
export function editorBase({
  accountId,
  view,
}: Pick<TaskListModel, 'accountId'> & {
  readonly view: Pick<TaskListModel['view'], 'account' | 'zone'> & {
    readonly store: { readonly deviceId: string } | null | undefined;
  };
}) {
  return (
    view.store && {
      accountId,
      deviceId: view.store.deviceId,
      self: selfOf({ accountId, view }),
      zone: view.zone,
    }
  );
}

/** The person of this device, for a workspace whose members did not load. */
export const selfOf = ({
  accountId,
  view,
}: Pick<TaskListModel, 'accountId'> & {
  readonly view: Pick<TaskListModel['view'], 'account' | 'zone'>;
}) => ({
  accountId,
  name: view.account?.name || view.account?.email || 'Me',
  timeZone: view.zone,
});

/** The name of the workspace of a task, in the list of all workspaces. */
export const rowWorkspace = (
  { scope }: Pick<TaskListModel, 'scope'>,
  { workspaceId }: Pick<Task, 'workspaceId'>,
) => (scope.all ? scope.names.get(workspaceId) : undefined);
