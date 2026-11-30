# 0253. Workspace Trash holds tasks

- Status: Accepted
- Date: 2026-11-30

## Context

Members need to recover a task they removed. Other devices can still have pending changes to that task.

## Decision

Extend record [0026](0026-slim-the-save-and-delete-surfaces.md) with typed task entries. Move to Trash cancels pending reminders. Restore schedules future reminders. Permanent deletion and Empty Trash require Owner or Admin. Purge removes task data and writes a task_purge record for devices.

## Consequences

Tasks stay in Trash until explicit removal. Tests check delayed commands against the trash token and confirm a purge removes the local task from search.

[Tasks and reminders](../design/030-tasks-and-reminders.md)
