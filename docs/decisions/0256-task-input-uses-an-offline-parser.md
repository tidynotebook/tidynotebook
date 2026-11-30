# 0256. Task input uses an offline parser

- Status: Accepted
- Date: 2026-11-30

## Context

A person can type a deadline, repeat rule, priority or assignee in a task title.
A word such as Friday can also be part of the title. Task entry must work offline.

## Decision

The browser runs a pure parser in `packages/core/src/tasks/parse/`. The first
release uses an English grammar. The caller supplies the reference instant,
assignee time zone, locale date order, workspace members and text ranges to keep.
The parser returns the title and each recognized part with its range and value.
Each part has a **Keep as text** action. MCP tools accept structured task fields.

## Consequences

The add editor and deadline field use the same rules. A person can keep one
word in the title and accept the other parts. A corpus test checks titles,
ranges and values with fixed inputs. Cases include clock changes, ambiguous
dates, duplicate member names, monthly repeats and words kept as text.

[Tasks and reminders](../design/030-tasks-and-reminders.md#natural-language-input)
