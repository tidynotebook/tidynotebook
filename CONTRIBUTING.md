# Contributing

Use the scripts in [package.json](package.json) to build and test.
Follow [CODE_OF_CONDUCT.md](CODE_OF_CONDUCT.md) in project spaces.

## Setup

Use the Node and pnpm versions in `package.json`.
Install PostgreSQL 18 as a system package.
Create a git worktree for your branch, then install dependencies there:

```sh
pnpm install --frozen-lockfile
```

Run `pnpm dev` for the application of the worktree. `pnpm dev --help` states
what it does. Its address `/gallery` shows the components of `packages/ui` in
the light and dark theme. Add an example there for a new component.
For visible changes, check the application at phone and desktop widths.
Unit tests sit beside the code. `pnpm verify` runs every check and the unit
tests.
The performance scripts (`pnpm perf:*`) measure an installation that is already
deployed, in a workspace of their own. `--help` of each script names what it
needs. Run `pnpm exec playwright-core install chromium` one time for the scripts
that use a browser. `pnpm perf:bundle` measures the local build.
For a focused unit test, run `pnpm test:unit path/to/file.test.ts`. The tests
run the source, so they need no build. Run `pnpm contract:lint` and
`pnpm generated:check` for API changes.

For MCP tool schema changes, use a new tool name if existing clients cannot
use the new schema. Keep the existing tool for clients that use it. Run these
commands to record compatible changes and check them against the last release.
CI also checks them against `main`, because hosted servers run `main`.

```sh
pnpm --filter @tidynotebook/server... build
node tools/checks/check-mcp-contract.mjs snapshot > tools/checks/mcp-tool-contract-changes.json
pnpm exec prettier --write tools/checks/mcp-tool-contract-changes.json
node tools/checks/check-mcp-contract.mjs
```

A migration must not use `TRUNCATE`, or an `ALTER TABLE` that rewrites the table,
on a table that the application reads. A new type of a column is an example of
such a rewrite. A `repeatable read` transaction that started before the rewrite
sees the table as empty after it. Add a new column or a new table, copy the rows
in batches, and change the readers after that.

## Open a pull request

Open the PR against `main`. Use a conventional commit title, fill in the PR
template, and publish a proof artifact with `node tools/local/proof.mjs`. `Check`
must pass.
Write a new check as an oxlint rule or as a `tools/checks/check-*.mjs` script with a
test.

## License

Tidy Notebook uses [AGPL-3.0-only](LICENSE).
Contributions use the same license. There is no contributor license agreement
or required commit sign-off.

## Security

Use [SECURITY.md](SECURITY.md) to report a security problem.
