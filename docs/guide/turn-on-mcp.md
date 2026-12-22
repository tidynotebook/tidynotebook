# Let AI agents connect

Turn on MCP on your server, so that people can connect Claude, Codex or another
AI agent to their notes. MCP is the way that agents talk to other apps. Each
person chooses what an agent can read and change.

## Before you start

Your server needs [HTTPS](domain.md). An agent that works in the cloud, such as
Claude on the web, also needs to reach your server from the internet.

## Turn it on

1. **Add the address to `.env`**

   Use the address of your app. Do not add `/mcp` here.

   ```dotenv
   TIDYNOTEBOOK_MCP_ORIGIN=https://notes.example.com
   ```

2. **Start the app again**

   ```bash
   docker compose --profile https up -d
   ```

   If you use your own proxy, leave out `--profile https`.

3. **Give people the address for their agent**

   It is the address of your app with `/mcp` at the end:

   ```text
   https://notes.example.com/mcp
   ```

> [!TIP]
> **Agents can connect.** The steps for each agent are in
> [Connect an AI agent](mcp.md).

To turn MCP off, remove the line and start the app again.

## If something goes wrong

<details>
<summary>How do I check that MCP is on?</summary>

Run this command with your own address. The answer `401` is correct: MCP is on, and
it asks for a sign-in. The answer `404` means that it is off.

```bash
curl -s -o /dev/null -w '%{http_code}\n' https://notes.example.com/mcp
```

</details>

<details>
<summary>Can MCP have its own address?</summary>

Yes. Use another host name, for example `https://mcp.example.com`, and point it at
the same server with your own proxy. It cannot be the host name of
`TIDYNOTEBOOK_PUBLISHED_ORIGIN`.

</details>
