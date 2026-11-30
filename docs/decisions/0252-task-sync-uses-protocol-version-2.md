# 0252. Task sync uses protocol version 2

- Status: Accepted
- Date: 2026-11-30

## Context

An older device stops at the first empty feed page. Its cursor can already be past changes to tasks when it upgrades.

## Decision

Under record [0086](0086-protocol-upgrades-precede-the-breaking-sync-format.md), a missing version selects version 1. Page whole visible commits and skip task-only commits before applying the page limit. Version 2 includes task records. On upgrade activate a fresh snapshot and retain queued commands, drafts and recovery data.

## Consequences

A client stores each page and cursor together. Tests put a note past a long run of task-only commits and upgrade a device with pending writes. Advertise version 2 when the browser can use the complete path.

[Tasks and reminders](../design/030-tasks-and-reminders.md)
