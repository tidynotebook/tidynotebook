# Tidy Notebook

[Tidy Notebook](https://tidynotebook.com) is the open source app for notes and
tasks in Markdown.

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
- **Sharing.** Publish a note or a folder at a read-only link, with a
  password and an optional expiry. Shared workspaces with roles and live editing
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
  [turns on MCP](docs/guide/turn-on-mcp.md).

![A local MCP client asks for access. The person allows read access to notes and read and write access to tasks. The client adds a task, and it appears in the Upcoming list.](docs/assets/demo-mcp.gif)

## Quick start

Run your own server with Docker Compose 2.24 or later:

```bash
mkdir tidynotebook && cd tidynotebook
curl -fsSLO https://github.com/tidynotebook/tidynotebook/releases/latest/download/compose.yaml
docker compose up -d
```

Then open `http://localhost:3000` and create the first account.
[Install on your own server](docs/guide/self-hosting.md) gives each step. The next
pages are [your own domain](docs/guide/domain.md),
[backups](docs/guide/backup-and-restore.md) and [updates](docs/guide/update.md).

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
  [Privacy and security](docs/guide/privacy.md) explains what the
  operator can see.
- The project is young and releases often. Read
  [Releases and images](docs/guide/published-images.md) before you install.

## Documentation

The user guide in [docs/guide/](docs/guide/README.md) covers writing notes
and running a server. It is also at [docs.tidynotebook.com](https://docs.tidynotebook.com).

- [Your first note](docs/guide/getting-started.md) to write your first note.
- [To-dos and reminders](docs/guide/tasks.md) and
  [Daily notes and templates](docs/guide/daily-notes.md).
- [Markdown](docs/guide/markdown.md) for editor features and supported syntax.
- [Offline and history](docs/guide/saving-and-history.md) to understand
  how your work is saved.
- [Import and export](docs/guide/export.md) to move notes in and out.
- [Privacy and security](docs/guide/privacy.md) to understand what the
  application protects and what the server operator can see.

For release changes, see the [Releases](https://github.com/tidynotebook/tidynotebook/releases)
and the [changelog](CHANGELOG.md).

## Contribute and get help

Ask questions and share ideas in
[GitHub Discussions](https://github.com/tidynotebook/tidynotebook/discussions).
Use [GitHub issues](https://github.com/tidynotebook/tidynotebook/issues) to
report a bug.

To contribute code or documentation, start with [Contributing](CONTRIBUTING.md).
It gives the setup, test and review steps.
Run `pnpm docs:build` to build the guide and its dependencies.
The [guide](docs/guide/README.md) covers normal use and installation.
Follow the [Code of conduct](CODE_OF_CONDUCT.md) in project spaces.

Report security problems privately. Follow the [security policy](SECURITY.md).

## License

Tidy Notebook uses the
[GNU Affero General Public License, version 3 only](LICENSE) (AGPL-3.0-only).
Contributions use the same license. There is no contributor license agreement
or required commit sign-off. See [Contributing](CONTRIBUTING.md#license).
