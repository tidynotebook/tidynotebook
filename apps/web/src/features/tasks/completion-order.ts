import type { TaskCompletion } from '@tidynotebook/core';

/**
 * Puts the newest completion first. The server and this device can write one
 * moment in different time zones, so the texts have no order.
 */
export const newestFirst = (a: TaskCompletion, b: TaskCompletion): number =>
  Date.parse(b.completedAt) - Date.parse(a.completedAt) ||
  b.id.localeCompare(a.id);
