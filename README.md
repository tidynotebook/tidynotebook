# Tidy Notebook

**Self-hosted Markdown notes and tasks in one app.** Write linked notes, plan
your day with tasks that understand plain English, and keep everything on a
server that you control. Export it all as ordinary Markdown files at any time.

[Website](https://tidynotebook.com) · [Cloud](https://tidynotebook.com/start) · [User guide](https://docs.tidynotebook.com) · [Releases](https://github.com/tidynotebook/tidynotebook/releases) · [Discussions](https://github.com/tidynotebook/tidynotebook/discussions)

![A note in Tidy Notebook. The writer types a wiki link to another note, picks it from the suggestions, and opens it. The linked note shows the backlink.](docs/assets/demo-notes.gif)

## Features

- **Markdown notes.** Edit the source and see formatted text in one editor.
  Tables, task lists, footnotes, math and Mermaid diagrams. Wiki links such as
  `[[Plan]]` and a list of backlinks on each note. Folders, workspaces and
  search by name and content.
- **Tasks with natural language.** Type `Call the dentist friday at 2pm p2`
  and the task gets its deadline, time and priority. Repeat rules, priorities
  P1 to P4, assignees and reminders. Today, Inbox, Upcoming and Completed
  lists.
- **Daily notes and templates.** One note for each day, with a calendar in the
  sidebar. Templates fill in the date and the time for you.
- **History you can trust.** Every saved version stays in History, and you can
  restore any of them. Deleted notes go to Trash first.
- **Works offline.** Open and edit notes and add tasks with no connection.
  Your changes sync when the connection returns.
- **Sharing.** Publish a note or a folder at a read-only link, with an
  optional password and expiry. Shared workspaces with roles and live editing
  together.
- **Import and export.** Export one note or a whole workspace as plain
  Markdown files with folders and images. Import a zip of Markdown files,
  including an Obsidian vault.
- **Your AI assistant can help.** A built-in MCP server lets Claude, ChatGPT,
  Codex and other MCP clients search, read and edit your notes and tasks, with
  the access that you choose.

![Three tasks typed in plain English. Each one gets its date, time, repeat rule and priority from the text.](docs/assets/demo-tasks.gif)

## Connect an AI assistant

Tidy Notebook has a remote MCP server with OAuth sign-in. You choose the
access for notes and for tasks separately: no access, read, or read and
write. You can revoke an app in Settings at any time.

- Tidy Notebook is listed in the Claude connector directory. Search for
  "Tidy Notebook" in the connectors of Claude.
- Claude Code, Codex, ChatGPT and other MCP clients connect with the MCP
  address. The [guide](docs/guide/mcp.md) gives the steps for each one.
- The cloud MCP address is `https://mcp.tidynotebook.com/mcp`. A self-hosted
  server serves its own address when the operator
  [turns on MCP](docs/guide/self-hosting.md#turn-on-mcp).

![A local MCP client asks for access. The person allows read access to notes and read and write access to tasks. The client adds a task, and it appears in the Upcoming list.](docs/assets/demo-mcp.gif)

## Quick start

Run a local test installation with Docker Compose. You need Docker with
Compose, Git, Bash, `curl`, `jq`, `openssl` and `sudo` on Linux `amd64` or
`arm64`, or on macOS or Windows with Docker Linux containers.

```bash
git clone --branch v0.38.19 --depth 1 \
  https://github.com/tidynotebook/tidynotebook.git notesapp
cd notesapp
tools/ops/quickstart.sh
```

Then [select the stable image](docs/guide/published-images.md#select-the-stable-image),
start it, and open `http://127.0.0.1:3000`. The [quick start](docs/guide/quickstart.md)
gives each step. For a server that keeps real data, follow
[Self-hosting](docs/guide/self-hosting.md) and set up
[backup and restore](docs/guide/backup-and-restore.md).

[Which version to run](docs/guide/which-version.md) explains the stable
release, the image tags and how often to upgrade.

## Self-hosted or cloud

- **Self-hosted** is free and has every feature. It needs no license key and
  sends no usage data by default. Images for `linux/amd64` and `linux/arm64` are on
  `ghcr.io`.
- **[Tidy Notebook cloud](https://tidynotebook.com/start)** is the hosted
  service of the owner. It has a Free plan with no card, and paid plans for
  more storage and sharing. See the [pricing](https://tidynotebook.com/pricing).

Both editions run the same code.

## Limits to know

- There is no native mobile app. The web app works on a phone and you can
  install it from the browser as an app (PWA).
- There is no end-to-end encryption. The server operator can read the notes.
  The [security model](docs/guide/security-model.md) explains what the
  operator can see.
- The project is young and releases often. Read
  [Which version to run](docs/guide/which-version.md) before you install.
- Settings use the prefix `NOTESAPP_`. It is the earlier name of the project.

## Documentation

The user guide in [docs/guide/](docs/guide/README.md) covers writing notes
and running a server. It is also at [docs.tidynotebook.com](https://docs.tidynotebook.com).

- [Getting started](docs/guide/getting-started.md) to write your first note.
- [Tasks](docs/guide/tasks.md), [Daily notes](docs/guide/daily-notes.md) and
  [Templates](docs/guide/templates.md).
- [Markdown](docs/guide/markdown.md) for editor features and supported syntax.
- [Saving and history](docs/guide/saving-and-history.md) and
  [Working offline](docs/guide/offline.md) to understand how your work is saved.
- [Export](docs/guide/export.md) to export and import notes.
- [Security model](docs/guide/security-model.md) to understand what the
  application protects and what the server operator can see.

For release changes, see the [Releases](https://github.com/tidynotebook/tidynotebook/releases)
and the [changelog](CHANGELOG.md).

## Contribute and get help

Ask questions and share ideas in
[GitHub Discussions](https://github.com/tidynotebook/tidynotebook/discussions).
Use [GitHub issues](https://github.com/tidynotebook/tidynotebook/issues) to
report a bug.

To contribute code or documentation, start with [Contributing](CONTRIBUTING.md).
It links to the development process and gives the setup and review steps.
See [Architecture](https://github.com/tidynotebook/tidynotebook/blob/f6a81621c7116d9cdf87f1a5bb3bfd2811a90afe/docs/development/architecture.md) for the earlier code design.
Run `pnpm docs:build` to build the guide and its dependencies.
[Documentation](docs/README.md) links to the current guides and earlier records.
Follow the [Code of conduct](CODE_OF_CONDUCT.md) in project spaces.

Report security problems privately. Follow the [security policy](SECURITY.md).

## License

Tidy Notebook uses the
[GNU Affero General Public License, version 3 only](LICENSE) (AGPL-3.0-only).
Contributions use the same license. There is no contributor license agreement
or required commit sign-off. See [Contributing](CONTRIBUTING.md#license).
