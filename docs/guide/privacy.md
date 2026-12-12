# Privacy and security

What Tidy Notebook protects, who can read your notes, and what the app sends.

## Who can read your notes

- **You**, and the members of workspaces that you share.
- **The server operator.** Notes are not end-to-end encrypted, so the server
  can index and search them. On cloud, the operator is Tidy Notebook. On a
  self-hosted server, it is whoever runs the server.
- **Readers of a published link**, for that note or folder only.
- **Apps that you connect**, with the access that you grant.

An administrator of a server sees account details and storage use, but cannot
open your notes. Nobody can read your password. The server stores only a hash.

## What the app sends

- **Usage analytics:** only if the operator turns it on. Events hold no note
  text, titles, file names, email address or network address. Turn off **Send
  usage analytics** in **Settings** > **Profile**. Do Not Track and Global
  Privacy Control also stop it. See [Product analytics](analytics.md).
- **Error reports:** only if the operator turns them on. A report holds no note
  text and no error message.
- **External images:** an image from another site loads from that site, which
  can see your network address.
- **Link previews:** a published link shows only the product name in a chat
  preview.

## How the app protects you

- Sessions use `HttpOnly`, `SameSite` cookies.
- Note content is cleaned before it shows. Scripts in notes never run.
- Database rules keep each row in its own workspace.
- Logs hold no note text, search terms, cookies or credentials.
- A reset link works once, for 1 hour, and signs out every session.

## For operators

Encrypt the disks, serve HTTPS, name your proxy, and keep your backup keys.
See [Self-hosting](self-hosting.md) and [Backup and restore](backup-and-restore.md).

MCP is off until you set `TIDYNOTEBOOK_MCP_ORIGIN`. It accepts only OAuth tokens,
not sessions or API keys.

## Report a vulnerability

Read [SECURITY.md](../../SECURITY.md). An operator who reads notes on their own
server, or an attack that needs host or database access, is not a
vulnerability.
