# 0249. Task times follow the assignee

- Status: Accepted
- Date: 2026-11-30

## Context

A deadline of 09:00 must keep its local meaning when a person travels or assigns the task to another member.

## Decision

Store a local date and optional local time. Resolve them in the assignee account zone. For unassigned work use the creator if still a member, otherwise the owner. Automatic zone reports check the preference version. A manual zone takes precedence over device reports.

## Consequences

A clock gap uses the first valid minute and a repeated time uses the first occurrence. Relative reminders subtract minutes after resolution. Tests cover both clock changes and travel across a deadline.

[Tasks and reminders](../design/030-tasks-and-reminders.md)
