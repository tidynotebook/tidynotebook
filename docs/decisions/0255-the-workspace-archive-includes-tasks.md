# 0255. The workspace archive includes tasks

- Status: Accepted
- Date: 2026-11-30

## Context

A Markdown file can carry note text. Tasks need structured fields and completion history in a portable backup.

## Decision

Extend record [0021](0021-portable-markdown-at-rest.md) for export. Write .tidynotebook/manifest.json and .tidynotebook/tasks.json. Use one consistent read for tasks, reminders and completions. Omit channel secrets and account notification settings. Count both entries against archive limits.

## Consequences

Import checks the app format marker before reserving the manifest entries. Other user files in that directory remain eligible for import. Archive tests check contents, limits and user files.

[Tasks and reminders](../design/030-tasks-and-reminders.md)
