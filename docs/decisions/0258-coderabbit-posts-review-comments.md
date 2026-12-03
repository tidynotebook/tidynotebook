# 0258. CodeRabbit posts review comments

- Status: Accepted
- Date: 2026-12-03

## Context

A CodeRabbit request for changes can block a PR after the author fixes the
finding and resolves the thread. If CodeRabbit reaches its review limit, the
PR must wait for a new review.

## Decision

Disable CodeRabbit's request-changes workflow. CodeRabbit still posts review
comments. GitHub requires a passing `Check` and resolution of all review
threads before the owner can merge.

## Consequences

CodeRabbit stops submitting approvals and requests for changes in new
reviews. Authors can still use CodeRabbit commands to resolve its threads.
Review decisions already submitted remain on their PRs.
