# 0247. Tasks belong to a workspace

- Status: Accepted
- Date: 2026-11-30

## Context

Members need to assign and complete work even when no note is open. A checklist in Markdown has no stable occurrence identity.

## Decision

Each task has one workspace, one current occurrence and at most one assignee. The creator is the default assignee. Complete names the observed occurrence. A repeat advances the same task along its anchored calendar rule and skips missed dates. Reopen names the last completion.

## Consequences

Core tests replay Complete and Reopen after a later occurrence. A retry cannot complete the next occurrence or undo a later completion. Checklist edits keep their existing save path.

[Tasks and reminders](../design/030-tasks-and-reminders.md)
