# Connect an AI assistant

Connect Claude, Codex or another MCP client to your notes and tasks. The
assistant signs in through your browser. You choose what it can do.

## Server address

- **Cloud:** `https://mcp.tidynotebook.com/mcp`
- **Self-hosted:** ask your operator for the MCP address. The operator must
  [turn on MCP](self-hosting.md#turn-on-mcp).

API keys do not work with MCP. The client uses OAuth sign-in.

## Connect Claude Code

```bash
claude mcp add --transport http --scope user tidy-notebook https://mcp.tidynotebook.com/mcp
claude mcp login tidy-notebook
```

Then run `claude` and enter `/mcp` to check the connection.

## Connect Codex

```bash
codex mcp add tidy-notebook --url https://mcp.tidynotebook.com/mcp
codex mcp login tidy-notebook
```

Then run `codex` and enter `/mcp` to check the connection.

## Other clients

Add a remote MCP server with the address above. Use HTTP transport and OAuth.

## Choose the access

When the browser opens, sign in and choose the access for **Notes** and
**Tasks**:

| Access             | The assistant can                                             |
| ------------------ | ------------------------------------------------------------- |
| **No access**      | Nothing in this area.                                         |
| **Read**           | List, read and search. See history and changes.               |
| **Read and write** | Also create, edit, move, complete, move to Trash and publish. |

Access covers all your workspaces, within your role in each one. The assistant
cannot invite people, delete permanently, or change settings, keys or members.

The client chooses its own name. **Not verified** means that the client
registered itself.

To test the connection, ask the assistant to list your Tidy Notebook
workspaces.

## Revoke access

In **Settings** > **API keys and apps**, select **Revoke** on the app. A password
reset also revokes every app.

## Tips

- After a server update, start a new session to load new tools.
- Ask for "today's daily note" to open or make it.
- Ask the assistant to read a note again if an edit is refused because the note
  changed.

See [MCP tools](mcp-tools.md) for every tool and its inputs.
