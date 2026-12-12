# Troubleshooting

## The verification or reset email does not arrive

Check your spam folder. Sign up again, or select **Forgot password** again, to
get a new link. If the server sends no email, ask your administrator.

## An invitation is not valid

The link expired, was used, or was revoked. Ask for a new invitation.

## A save needs attention

The sidebar shows **1 save needs attention** when the server refuses a save.
Open **Needs attention** and choose one action:

- **Retry:** send the save again.
- **Save as new note:** keep the text in a new note.
- **Copy text:** copy the text.
- **Discard:** delete the text from this device.

If the reason is a size limit, make the note smaller, for example split a long
paragraph. Your next save then goes through.

## The note shows "This note has changes from another device"

Your save merged with edits from another device. Select **Review** to see the
result, or **Dismiss**.

## Saves wait with a connection

**No connection. Saves wait on this device.** means that this device is online
but cannot reach the server. Keep the tab open. The saves send when the server
answers.

If the app asks you to update, select **Update now**. A newer server can need a
newer app.

## A page shows an error

Select **Reload**. Your saved work does not change. Check the connection of
your device if a part of the page did not load.

## An AI assistant cannot connect

- Use the full MCP address, ending in `/mcp`.
- If the browser does not open, open the sign-in link that the client shows, on
  the same computer.
- If access expired or was revoked, sign in again: `/mcp` in Claude Code, or
  `codex mcp login tidy-notebook` in Codex.
- If an old entry has the wrong address, remove it (`claude mcp remove` or
  `codex mcp remove`) and add it again.
- After a server update, start a new session to see new tools.

## An API request returns 401 or 403

`401`: the key is wrong, expired or revoked, or the address is wrong. `403`:
your role in the workspace does not allow the action.

## Browser notifications do not arrive

Allow notifications for the site in your browser. On iPhone, open the app from
the Home Screen. Use **Send a test** on the channel in **Settings** >
**Notifications**.
