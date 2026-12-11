# Contributing

Use the scripts in [package.json](package.json) for development checks.
The repository owner selects changes and merges PRs.
Follow [CODE_OF_CONDUCT.md](CODE_OF_CONDUCT.md) in project spaces.

## Setup

Use the Node and pnpm versions in `package.json`.
Install Docker with Compose, Bash, and jq.
Create a git worktree for your branch, then install dependencies there:

```sh
pnpm install --frozen-lockfile
```

For a disposable local application, run `tools/local/application.sh start`.
Run `tools/local/application.sh bootstrap EMAIL` to create the first account.
Use `tools/local/application.sh stop` to remove that deployment and its volumes.
For visible changes, check the application at phone and desktop widths and
include screenshots with the PR.
Unit tests sit beside the code. Integration tests use the services in
`compose.test.yaml`. `pnpm verify` starts these named services, waits for their
health checks, and runs the test-profile migration. Externally managed test
services on the same ports are no longer used. Stop them before running checks.
For a focused unit test, run `node --test path/to/file.test.ts`.
Build the affected package with `pnpm --filter PACKAGE... build` when its tests
import compiled output. Run `pnpm contract:lint` and `pnpm generated:check`
for API changes.

For MCP tool schema changes, use a new tool name if existing clients cannot
use the new schema. Keep the existing tool for clients that use it. Run these
commands to record compatible changes and check them against the last release.

```sh
pnpm --filter @notesapp/server... build
node tools/check-mcp-contract.mjs snapshot > tools/mcp-tool-contract-changes.json
pnpm exec prettier --write tools/mcp-tool-contract-changes.json
node tools/check-mcp-contract.mjs
```

## Project rules

Write each project rule that a tool can check as an oxlint rule or as a
`tools/check-*.mjs` script with a test. Put explanations for people in
`docs/`, the README or this file. The root `AGENTS.md` holds only the few
guidelines that no tool can check. `node tools/check-agent-files.mjs` refuses
other instruction files for coding tools, such as `CLAUDE.md`, `.claude/`,
`.cursor/` or a nested `AGENTS.md`.

## Review and merge

CodeRabbit posts review comments. Automatic approvals and requests for
changes are disabled.

The owner merges PRs with GitHub's **Create a merge commit** option after
`Check` passes and all review threads are resolved. Merge commits keep the
branch commits and record the PR merge in `main`. Squash and rebase merges
are disabled. Main does not require linear history. Force pushes and branch
deletion remain blocked, and no actor can bypass the rules.

The fast-forward workflows and the `ff-merge` and `/ff-merge` comment commands
are retired. Use the GitHub merge action, or `gh pr merge --merge`, instead.
A merge to `main` starts push CI.

## Core releases

With release authorization, run `node tools/core-release.mjs prepare vMAJOR.MINOR.PATCH`.
It requires passing CI on the current `main` commit and prints the tag
commands for that commit. Pushing the version tag builds and publishes the
image. Then run `node tools/core-release.mjs verify vMAJOR.MINOR.PATCH` to
verify public access and provenance, and get the release notes command.
If publication fails after the registry accepts a version, preserve the
tag and the image digest. Recovery of that digest needs a separate reviewed
workflow.

## License

Tidy Notebook uses [AGPL-3.0-only](LICENSE).
Contributions use the same license. There is no contributor license agreement
or required commit sign-off.

## Security

Use [SECURITY.md](SECURITY.md) to report a security problem.
