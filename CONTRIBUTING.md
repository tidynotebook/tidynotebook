# Contributing

Use the scripts in [package.json](package.json) to build and test.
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
Unit tests sit beside the code. `pnpm verify` runs every check and the unit
tests. The performance scripts (`pnpm perf:*`) use the services in
`compose.test.yaml`: `pnpm test:services` starts them, waits for their health
checks, and runs the test-profile migration. Externally managed test services
on the same ports are not used. Stop them first.
For a focused unit test, run `node --test path/to/file.test.ts`.
Build the affected package with `pnpm --filter PACKAGE... build` when its tests
import compiled output. Run `pnpm contract:lint` and `pnpm generated:check`
for API changes.

For MCP tool schema changes, use a new tool name if existing clients cannot
use the new schema. Keep the existing tool for clients that use it. Run these
commands to record compatible changes and check them against the last release.

```sh
pnpm --filter @tidynotebook/server... build
node tools/check-mcp-contract.mjs snapshot > tools/mcp-tool-contract-changes.json
pnpm exec prettier --write tools/mcp-tool-contract-changes.json
node tools/check-mcp-contract.mjs
```

## Open a pull request

Open the PR against `main`. Use a conventional commit title, fill in the PR
template, and add screenshots for visible changes. `Check` must pass.
Write a new check as an oxlint rule or as a `tools/check-*.mjs` script with a
test.

## License

Tidy Notebook uses [AGPL-3.0-only](LICENSE).
Contributions use the same license. There is no contributor license agreement
or required commit sign-off.

## Security

Use [SECURITY.md](SECURITY.md) to report a security problem.
