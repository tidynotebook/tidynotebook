# 0251. Consent grants access to each area

- Status: Accepted
- Date: 2026-11-30

## Context

An agent may need tasks without access to notes. Existing grants cover notes.

## Decision

Records 0225, 0226 and 0227 now allow any granted read area at MCP entry. Notes and Tasks each have a consent row. Write requires read in the same area. A person can reduce the requested access. Each tool checks its area and mixed reads filter records by area.

## Consequences

Existing grants require new consent for task access. Tests exercise task-only and note-only grants, including feed, snapshot and export.

[Tasks and reminders](../design/030-tasks-and-reminders.md)
