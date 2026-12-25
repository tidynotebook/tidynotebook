# Connect an AI agent

Let Claude, ChatGPT, Codex or another AI agent read and write your notes and
to-dos. You sign in with your browser and choose what the agent can do.

You need one address:

- **Tidy Notebook cloud:** `https://mcp.tidynotebook.com/mcp`
- **Your own server:** ask your administrator. If you are the administrator,
  [turn on MCP](turn-on-mcp.md) first.

## Connect your agent

Use the steps for your agent. If you have your own server, use its address in
place of the cloud address.

### Claude Code

1. Enter these two commands in a terminal:

   ```bash
   claude mcp add --transport http \
     --scope user tidy-notebook \
     https://mcp.tidynotebook.com/mcp
   claude mcp login tidy-notebook
   ```

2. Your browser opens. [Choose the access](#choose-what-the-agent-can-do).
3. Start `claude` and enter `/mcp`. You see `tidy-notebook` in the list.

### Codex

1. Enter these two commands in a terminal:

   ```bash
   codex mcp add tidy-notebook \
     --url https://mcp.tidynotebook.com/mcp
   codex mcp login tidy-notebook
   ```

2. Your browser opens. [Choose the access](#choose-what-the-agent-can-do).
3. Start `codex` and enter `/mcp`. You see `tidy-notebook` in the list.

### Claude on the web or desktop

1. In Claude, open **Customize**, then **Connectors**.
2. Find **Tidy Notebook** and connect it. For your own server, add a custom
   connector with your address.
3. Your browser opens. [Choose the access](#choose-what-the-agent-can-do).

### ChatGPT

1. In the settings of ChatGPT, add a custom MCP server.
2. Enter the address, and select OAuth as the way to sign in.
3. Your browser opens. [Choose the access](#choose-what-the-agent-can-do).

The names in these apps can change, and some plans do not include custom
servers. If you do not find an option, look in the help of that app.

### Antigravity

1. Enter this command in a terminal:

   ```bash
   agy mcp add tidy-notebook \
     https://mcp.tidynotebook.com/mcp
   ```

2. Start `agy` and enter `/mcp`. Select `tidy-notebook`, then **Authenticate**.
3. Your browser opens. [Choose the access](#choose-what-the-agent-can-do).

In the Antigravity app, open **Plugins**, then **Installed**, and add a custom
server below **MCP Servers**.

### Gemini on the web

Google permits this only for persons of 18 years or older in the US, with a
personal Google account and the app in English.

1. On a computer, open [gemini.google.com](https://gemini.google.com), then
   **Settings**, then **Connected Apps**.
2. Below **Custom apps**, enter the address and select **Next**.
3. Your browser opens. [Choose the access](#choose-what-the-agent-can-do).

You can then use Tidy Notebook in the Gemini app on your phone too.

### Another agent

Add a remote MCP server with the address. Choose HTTP and OAuth if the agent asks.
You cannot use an API key here.

## Choose what the agent can do

After you sign in, you see the page **Allow account access**.

1. **Check who asks**

   Read the name of the agent and the address below **Your answer goes to**.
   **Not verified** means that the agent gave its own name. Continue only if you
   started this yourself.

2. **Choose the access**

   Choose for **Notes** and for **Tasks**:

   - **No access:** the agent sees nothing.
   - **Read:** the agent can find and read.
   - **Read and write:** the agent can also add and change things, move them to
     Trash, and stop a published link.

3. **Finish**

   Select **Allow** and go back to the agent.

To test it, ask the agent: "List my Tidy Notebook workspaces."

The agent stays connected until you remove it, or until nobody uses it for one
year. You do not have to sign in again in between.

The access is for all your workspaces. An agent cannot delete anything
permanently, invite people, or change your settings. See
[what an agent can do](mcp-tools.md) for the full list.

## Keep a folder read-only for agents

You can choose folders that agents can read but not change:

1. In the sidebar, point to the folder, select the button with three dots, and
   then select **Access for AI apps**.
2. Turn on **AI apps can only read**.

An agent can still find and read the notes in the folder and in the folders below
it. It cannot change, move, delete, restore or publish them, and it cannot add a
note there. You can change everything as before.

- The setting is for all agents and API keys of all members of the workspace.
  Your own script with an API key is refused too.
- If you rename or move the folder in the app, the setting goes with it. The old
  name stays read-only too while a note of the folder is in **Trash**.
- If you move a note from the folder, or from a folder below it, into a new
  folder, the new folder is read-only too, and a message tells you. Select
  **Undo** to let agents change the new folder. The new folder loses this setting
  when its last note leaves.
- If you move a note into a folder that already holds notes, or out of all
  folders, agents can change the note. A message tells you.
- The message comes when the server has the move, and stays until you close it. If you move a note offline, it
  comes after the connection is back.
- The app needs a connection to give the setting to the new name. Until then,
  agents can change notes under the new name. If you close the app before that,
  it continues the next time that you open the workspace on the same device. If
  you sign out before that, the setting stays with the old name.
- After a rename, the old name can be read-only again or stay in the list in
  **Settings**, for example if you make a new folder with that name. Remove it
  there when you do not need it.
- If another device already uses the new name for a folder, that folder becomes
  read-only with all its notes.
- A picture that a note shows from another folder is not protected.
- If another note moves, the app still corrects the links in your read-only
  notes.
- A device that was offline can still know the old name of a folder. A note from
  that device then comes to a folder with the old name, and agents can change it.
  Move the note, or make the old name read-only too.
- An agent can read the folder, so it can copy a text or show a picture from it in
  another note.

To see all read-only folders of a workspace, open **Settings**, then **API keys
and apps**, and look below **Read-only folders**. To let agents change the notes
of a folder again, select **Remove** and then **Remove** in the question.

## See what an agent changed

To see all the notes that one agent changed:

1. Open **Settings**, then **API keys and apps**.
2. Find the agent below **Connected apps** and select **Changes**.
3. Select a note to see its text before and after.

The list has your notes in all your workspaces, but not your tasks. A change from
before Tidy Notebook kept a mark for the agent is not in the list.

- **Undo** puts the note back as it was before the agent changed it. A note that
  the agent created goes to Trash.
- **Undo all** does this for each note of that day.
- **Changed later** means that somebody changed the note after the agent. Open
  its version history to select what to restore. You can also see this when the
  undo of a move wrote the links of the note back.

An undo makes a new version, so you can restore the change of the agent too.

You can also open one note, select **Note actions**, and then select **Version
history**. Each version that an agent made for you shows **through** and the name
that the agent gives itself.

Only you see the list and this mark. Other members of the workspace see only your
name. After you disconnect the agent, the list goes away, and version history
shows **through a connected app**, without the name.

A version from before Tidy Notebook kept this mark shows nothing.

## Disconnect an agent

1. Open **Settings**, then **API keys and apps**.
2. Find the agent below **Connected apps** and select **Revoke**.
3. Select **Revoke access**.

The agent loses its access immediately. A new password also disconnects all
agents. The server also ends a connection when it sees that two parties use it,
because that can be a theft. Then connect the agent again.

If the connection does not work, see
[Fix a problem](troubleshooting.md#an-ai-agent-cannot-connect).
