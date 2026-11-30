# 0248. Tasks opens on Today

- Status: Accepted
- Date: 2026-11-30

## Context

A person needs to see work due today at startup. The rail already selects one sidebar view at a time.

## Decision

This changes the view list and default in record [0105](0105-the-sidebar-shows-one-view-at-a-time.md). Tasks comes first in the rail. Startup selects Today unless the person chose to open the daily note. Today shows overdue work first. Inbox holds open tasks without deadlines. The rail counts assigned work due today or overdue in the selected scope.

## Consequences

The all-workspaces preference extends Today, Upcoming and Assigned. Inbox and Completed keep the open workspace. Browser checks cover startup with each daily note preference.

[Tasks and reminders](../design/030-tasks-and-reminders.md)
