# 0251. Consent grants access to each area

- Status: Accepted
- Date: 2026-11-30

## Context

An agent may need tasks without access to notes. Existing grants cover notes.

## Decision

Records [0225](0225-the-server-answers-mcp-on-its-own-origin.md), [0226](0226-the-application-origin-issues-mcp-grants.md) and [0227](0227-a-tool-calls-the-contract-as-the-actor-of-its-grant.md) now allow any granted read area at MCP entry. The initial challenge asks for `notes:read notes:write tasks:read tasks:write`. Notes and Tasks each have a consent row. Write requires read in the same area. A person can reduce the requested access. Each tool checks its area and mixed reads filter records by area.

## Consequences

Existing grants require new consent for task access. Tests exercise task-only and note-only grants, including feed, snapshot and export.

[Tasks and reminders](../design/030-tasks-and-reminders.md)
