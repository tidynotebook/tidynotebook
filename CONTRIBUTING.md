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

## Version

The app, the plugins, the MCP server and the API have one version. The `version`
in the root `package.json` is the source. Only the commit of a release changes
it, so the number in `main` is always the number of the last release. A unit
test fails when one place has a different number.

A release has these steps:

1. Write the number in all places:

   ```sh
   node tools/release/app-version.mjs write 1.2.3
   ```

   Then give the entry of the release in `CHANGELOG.md` its date, and write
   `release_notes` in `integrations/tidy-notebook/plugin.json`. The notes start
   with `1.2.3: `. Check the plugins, and merge all this as one pull request:

   ```sh
   node tools/release/connector-package.mjs --check
   ```

2. Wait until the **CI** and **Main image** workflows of this commit are
   complete.
   Merge nothing else into `main` until the comparison in step 6 passes. It
   accepts only the build of the release, and not a later build of `main`.
3. When the plugin package changed, validate it in the Claude portal, as in
   [integrations/README.md](integrations/README.md#upload-a-version). The tag
   cannot move, so correct each finding before it.
4. Check the release. The command prints the commands that make the tag. The tag
   must be on the commit that changes the number, and the release workflow
   refuses each other commit.

   ```sh
   node tools/release/core-release.mjs prepare v1.2.3
   ```

5. After the **Release core** workflow, check the images. The command prints the
   commands that make the GitHub Release. Self-hosted servers get the release
   only after this step. Then run the command again.

   ```sh
   node tools/release/core-release.mjs verify v1.2.3
   ```

6. After the deployment of the server and the docs, compare the version of all
   places with the live ones. The MCP server tells its version only after a
   sign-in. Use a test account: the sign-in adds an entry to **API keys and
   apps** in its Settings. Revoke this entry after the check.

   ```sh
   node tools/release/platform-versions.mjs --sign-in
   ```

7. Upload the plugins, as in
   [integrations/README.md](integrations/README.md#upload-a-version).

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
