# 0250. Reminder delivery uses account channels

- Status: Accepted
- Date: 2026-11-30

## Context

An account can receive one reminder on several devices or services. A process can stop after the service accepts a send.

## Decision

The planner creates one delivery per enabled channel. The sender checks membership, occurrence, schedule generation and channel revision at dispatch. Adapters send through one HTTPS transport that checks and pins the destination address, verifies the original host and refuses redirects. Only ntfy may use an operator-approved private host.

## Consequences

Retries give at least once delivery and can produce a duplicate. The dispatch commit ends cancellation for that attempt. Tests cover cancellation order, expired claims, channel changes and destination checks.

[Tasks and reminders](../design/030-tasks-and-reminders.md)
