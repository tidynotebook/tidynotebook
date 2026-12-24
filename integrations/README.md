# Tidy Notebook plugins

All clients use the same package folder, `tidy-notebook/`. It holds one skill
and the logo files.

- Claude Code reads `.claude-plugin/plugin.json` and `.mcp.json`.
- Codex reads the portable `plugin.json` and `mcp.json` from a local copy.
- Antigravity reads `.antigravity-plugin/plugin.json` and `mcp_config.json`. Its
  Marketplace shows `.antigravity-plugin/README.md`.
- The OpenAI portal gets a ZIP that the release tool makes from the portable
  files.

Edit the portable files, then run `node tools/release/connector-package.mjs --write`
from the repository root. The unit check compares the files of Claude and
Antigravity with the shared metadata. The hosted OpenAI package requests note and task access and
the refresh scope. It uses OAuth dynamic client registration. The consent
screen lets the user choose which access to grant.

## Test a self-hosted installation

Use the full MCP URL from the server operator. From the repository root, run:

```sh
node tools/release/connector-package.mjs --local /tmp/tidy-notebook https://notes.example.com/mcp
claude --plugin-dir /tmp/tidy-notebook
```

For Codex, place the generated folder at `tidy-notebook/` in your
[local marketplace](https://developers.openai.com/plugins/build/plugins#build-your-own-curated-plugin-list).
Add a plugin entry named `tidy-notebook` with source type `local` and path
`./tidy-notebook`. Run `codex plugin marketplace add <marketplace-folder>`,
then `codex plugin add tidy-notebook@<marketplace-name>`. Keep each
self-hosted copy in a separate marketplace from the hosted plugin.
For Antigravity, run `agy plugin install /tmp/tidy-notebook`, then open
`/plugin` in `agy` and select **Sign in**.

Start OAuth from the client and check the access choices on the consent page.
The [MCP guide](https://docs.tidynotebook.com/mcp/) also shows how to connect
the server directly from each CLI.

The local copy uses the portable connection fields supported by Codex CLI.
The hosted package also includes the OpenAI review portal's OAuth settings.

## Prepare the hosted packages

For Claude, use `integrations/tidy-notebook` as the plugin path in the
[Claude developer portal](https://claude.ai/directory/manage). Submit the
hosted MCP connector separately and pair it with the plugin.

For OpenAI, build the ZIP from the repository root:

```sh
node tools/release/connector-package.mjs --openai /tmp/tidy-notebook-openai.zip
```

The command writes the ZIP and prints its SHA-256. The same source always gives
the same bytes. The ZIP has one folder, `tidy-notebook/`, with
`.codex-plugin/plugin.json`, `.mcp.json`, the skill and the logo files. The
command refuses a file that does not belong there. Change the version in
`plugin.json` for each upload.

OpenAI has no field for the tools in the manifest. The portal reads them from
the MCP server. The skill names each tool, and a unit test compares those names
with the server.

An upload does not change the MCP connection of the approved app. If the OAuth
scopes in `mcp.json` differ from that app, also stage and publish the MCP
update in the portal. The app that OpenAI approved with 0.2.6 has only the note
scopes. So 0.2.7 needs this update, with `tasks:read` and `tasks:write`.

The [OpenAI submission guide](https://developers.openai.com/plugins/deploy/submission)
covers identity verification, domain verification, scans and review. Enter
reviewer credentials in the portal. The source package includes five positive
and three negative cases. Run them with an account that holds sample data
and supply an accessible recording of the actual review cases.

For Antigravity, check the package folder first. The command must end with zero
errors. It warns that Antigravity ignores the files of the other clients, which
is correct.

```sh
agy plugin validate integrations/tidy-notebook
```

Then send the
[Marketplace form](https://antigravity.google/docs/build-plugins/#publish-to-the-antigravity-marketplace).
The form has no field for the package, so give the address of the folder on
GitHub in the description. Google reviews each plugin.

## After a tool change

Do these steps when you add, change or remove an MCP tool. Hosted servers run
`main`, so a tool can go live before a release. No CI job updates the
directories.

1. Before the merge, follow the MCP schema rules in
   [CONTRIBUTING.md](../CONTRIBUTING.md#setup). ChatGPT can use the
   old definition [until the new one passes its checks](https://developers.openai.com/plugins/deploy/app-review#continuous-review-and-tool-updates).
2. If the change needs a new OAuth scope, or different sign-in settings or a
   different server URL, plan it separately. For ChatGPT, it needs the MCP
   update from the section above, and
   [all OAuth users must then reconnect](https://developers.openai.com/plugins/deploy/submission#update-your-mcp-server).
3. After the deployment, open the connector in the
   [Claude developer portal](https://claude.ai/directory/manage). On the
   **Edit** tab, select **Refresh from server**, correct the description if
   necessary, and submit the edit. The server change needs no new submission,
   but Anthropic
   [reviews the tool names in the listing](https://claude.com/docs/connectors/building/after-publishing#mcp-server-changes).
4. Open the published plugin in the
   [OpenAI portal](https://platform.openai.com/plugins), select its MCP server,
   then [**Rescan**](https://developers.openai.com/plugins/deploy/submission#scan-your-latest-changes).
   Correct each held tool. OpenAI also scans the server daily.
   If the deployment broke a tool that users have now,
   [roll back the server](https://developers.openai.com/plugins/deploy/app-review#other-changes)
   and do not wait for the review.
5. If the skill or the listing text in the package changed, prepare the hosted
   packages again, as in the section above. OpenAI reviews each new ZIP.
6. Call the changed tool one time in Claude and one time in ChatGPT.

Checked on 23 December 2026: the Claude steps in its documentation and portal,
the OpenAI steps in its documentation only.
