# Tidy Notebook plugins

The folder `tidy-notebook/` holds one skill, the logo files and the files of
Codex, OpenAI and Antigravity. The release tool makes the folder
`claude/tidy-notebook/` for Claude.

- Claude reads `.claude-plugin/plugin.json` and `.mcp.json` in
  `claude/tidy-notebook/`.
- Codex reads the portable `plugin.json` and `mcp.json` from a local copy.
- Antigravity reads `.antigravity-plugin/plugin.json` and `mcp_config.json`. Its
  Marketplace shows `.antigravity-plugin/README.md`.
- The OpenAI portal gets a ZIP that the release tool makes from the portable
  files.

Edit the portable files, then run `node tools/release/connector-package.mjs --write`
from the repository root. The unit check compares the files of Claude and
Antigravity with the shared metadata. Do not edit `claude/tidy-notebook/` by
hand: the command deletes the folder and makes it again.

The Claude directory reads each file of the plugin folder. It refuses an image
or a font that is not the icon, and a text that names an image file. After the
first version is live, an update must keep the icon as it is or remove it.

The OAuth settings of the OpenAI package are in `openai-connection.json`. The
hosted OpenAI package requests note and task access and the refresh
scope. It uses OAuth dynamic client registration. The consent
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

For Claude, use `integrations/claude/tidy-notebook` as the plugin path in the
[Claude developer portal](https://claude.ai/directory/manage). Submit the
hosted MCP connector separately and pair it with the plugin.

For OpenAI, build the ZIP from the repository root:

```sh
node tools/release/connector-package.mjs --openai /tmp/tidy-notebook-openai.zip
```

The command writes the ZIP and prints its SHA-256. The same source always gives
the same bytes. The ZIP has one folder, `tidy-notebook/`, with
`.codex-plugin/plugin.json`, `.mcp.json`, the skill and the logo files. The
command refuses a file that does not belong there.

OpenAI has no field for the tools in the manifest. The portal reads them from
the MCP server. The skill names each tool, and a unit test compares those names
with the server.

An upload does not change the MCP connection of the approved app. If the OAuth
scopes in `openai-connection.json` differ from that app, also stage and publish the MCP
update in the portal.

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

## Upload a version

The plugins have the version of the app. Do not change it in a `plugin.json` by
hand. `node tools/release/app-version.mjs write` changes it in the commit of a
release, as in [CONTRIBUTING.md](../CONTRIBUTING.md#version). An upload uses the
number of the release of that day, so a directory can skip numbers. The files
had 0.2.7 before the first common version, 0.39.0.

Upload after the server of the release is live. Use the release tag, or the
newest `claude-plugin-` tag of that version if there is one:

```sh
git switch --detach v1.2.3 # or claude-plugin-1.2.3
node tools/release/connector-package.mjs --check
node tools/release/connector-package.mjs --openai /tmp/tidy-notebook-openai.zip
claude plugin validate integrations/claude/tidy-notebook
agy plugin validate integrations/tidy-notebook
```

If a directory refuses a file after the tag, correct the file on `main` and keep
the number. Then make the tag `claude-plugin-1.2.3` on that commit, and upload
to all directories from it. Do this only while `main` still has the number
1.2.3. After a newer release, upload that one. A tag cannot move. If this tag
exists already, add `-2` to the name of the new tag, then `-3`.

For 0.39.0, upload from the tag `claude-plugin-0.39.0-2`, which exists. The
older tags of that version do not have the folder `claude/tidy-notebook/`.

Only a tag with the form `v1.2.3` starts a release.
Make no GitHub Release from a `claude-plugin-` tag, because that starts the
**Release Compose file** workflow.

- **Claude:** there is no file to upload. The
  [directory reads the plugin from GitHub](https://claude.com/docs/plugins/submit).
  The plugin is live since 0.39.0. The portal does not let you change the plugin
  path of a submission, so a new path needs a new submission.

  For a new submission, before the tag and after the merge of the release commit:

  1. Open the [developer portal](https://claude.ai/directory/manage). Select
     **Submit new**, then **Plugin bundle**. Use the repository
     `tidynotebook/tidynotebook`, the plugin path
     `integrations/claude/tidy-notebook` and the branch `main`.
  2. Select **Validate**. Correct each finding that blocks before you make the
     tag. The tag cannot move, so a later correction needs a `claude-plugin-`
     tag.

  After the deployment of the release:

  1. Open the connector and select **Refresh from server**, so that its listing
     has all tools.
  2. Open the submission of the plugin. In **Branch or tag**, put the release
     tag, or the newest `claude-plugin-` tag of that version if there is one, in
     place of `main`. Select
     **Validate** again.
  3. In **Listing details**, compare the text with the `plugin.json` and the
     `README.md` of `claude/tidy-notebook/`.
  4. In **Data handling**, answer from the
     [privacy notice](https://tidynotebook.com/privacy).
  5. In **Compliance**, check the contact email and accept the statements.
  6. In **Review and submit**, turn off **Auto-publish passing versions** and
     submit. In the settings of a submitted plugin, the name of this switch is
     **Publish new versions automatically**.
  7. When the version passes the scan, select **Publish**. The first version
     does not go live without this step.
  8. After the plugin is live,
     [pair it with the connector](https://claude.com/docs/directory/publish#submit-your-plugin-and-your-mcp-server-as-a-connector).

  For each later version, put the new tag in **Tracked branch or tag**. You
  cannot change this field while a reviewer has the plugin. The directory then
  scans the commit of the tag. If automatic publication is on, a version that
  passes goes live with no manual step. Do not leave the field empty: the
  directory then follows `main`.

- **OpenAI:** upload the ZIP. Then open the MCP server of the plugin and compare
  its OAuth scopes with `openai-connection.json`. The app that OpenAI approved with 0.2.6 has
  only the note scopes. So the next upload needs a staged MCP update with
  `tasks:read` and `tasks:write`. Publish the update and the new version
  together. All users must then connect again.
- **Antigravity:** an installed client finds an update by the
  [number in `plugin.json`](https://antigravity.google/docs/build-plugins/). The
  documentation has no steps for an update of the Marketplace listing.

OpenAI shows `release_notes` of `plugin.json`. The commit of the release must
change them, because the ZIP comes from its tag. They start with the number, and
the version check refuses other notes. The text of 0.39.0, for users who have
0.2.6:

> 0.39.0: Work with your tasks: find, add, change, complete and reopen them. List
> the tags of a workspace and find the notes of one tag. Read many notes,
> sections or outlines in one step. Each published link now needs a password, so
> create links in the app. The plugin now has the same version as Tidy Notebook.
> Connect again to allow access to tasks.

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
