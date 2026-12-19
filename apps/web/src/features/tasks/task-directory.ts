import type { TaskDirectoryMember } from '@tidynotebook/sync';
import { createContext, useContext } from 'react';
import type { Task } from '@tidynotebook/core';

export type Directory = ReadonlyMap<string, readonly TaskDirectoryMember[]>;

export const empty: Directory = new Map();

export const TaskMembers = createContext<Directory>(empty);

export function useTaskDirectory() {
  return useContext(TaskMembers);
}

export function deadlineZone(
  task: Task,
  directory: Directory,
  accountId: string,
  accountZone: string,
) {
  const members = directory.get(task.workspaceId);
  const recipient = task.assigneeId ?? task.createdBy;
  if (recipient === accountId) return accountZone;
  return (
    members?.find((m) => m.accountId === recipient)?.timeZone ??
    members?.find((m) => m.owner)?.timeZone ??
    'UTC'
  );
}
