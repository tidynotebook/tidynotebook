# Tasks

Tasks have deadlines, repeats, priorities, assignees and reminders. Open
**Tasks** in the sidebar. **Today** shows tasks that are due today or overdue.

## Add a task

Select **Add task**, then type the task in plain words:

```text
Call the dentist Friday at 2pm p2
Water the plants Friday every week
```

The app finds the date, time, repeat and priority (`p1` to `p4`) in the text
and shows what it found. Press **Tab** to add a description or set other
properties. Press **Enter** to save and start the next task.

A task belongs to the workspace where you make it.

## Change or complete a task

- Select the check box to complete a task. A repeating task moves to its next
  deadline.
- Press **F2**, or select **Edit**, to change a task. Type words such as
  `tomorrow 5pm` or `every Monday` to change the deadline or repeat. Select
  **Save** or press **Enter** to keep the changes. Select **Cancel** or press
  **Escape** to discard them.
- Select a task to open its details, where you read the full description, open
  its links, and add reminders and a source link. On a phone, tap the task. Tap
  **Edit** in the details to change it.
- **Completed** lists done tasks. Select the check box of the latest
  completion to reopen it.

**Move to Trash** in the task menu removes a task. You can restore it from
**Trash**.

Use **Sort tasks** to sort a list by deadline, priority, date added or title.

## Get reminders

1. In a task, select **Add reminder**. Choose a time before the deadline, or a
   fixed time.
2. In **Settings**, open **Notifications** and select **Add channel**.

Channels:

| Channel         | What you enter                                    |
| --------------- | ------------------------------------------------- |
| This browser    | Allow notifications when the browser asks.        |
| Bark            | The device key from the Bark app.                 |
| Gotify          | The server address and an application token.      |
| ntfy            | A topic, and a token for a protected topic.       |
| Pushover        | Your user key and an application API token.       |
| Telegram        | A bot token and a chat ID.                        |
| Discord         | A channel webhook address.                        |
| Slack           | An incoming webhook address.                      |
| Microsoft Teams | A workflow webhook address.                       |
| Webhook         | An HTTPS address, and an optional signing secret. |

Select **Send a test** before you save. Turn off **Show the task name** to hide
task names on the lock screen.

Some cloud plans limit the channels. See [Account and billing](account.md#plans).

On iPhone, add the app to the Home Screen first to get browser notifications.

### Webhook format

The webhook channel sends a JSON `POST` with the event `task.reminder`. The
`data` object has `title`, `body`, `url` and `priority`.

With a signing secret, requests follow
[Standard Webhooks](https://github.com/standard-webhooks/standard-webhooks/blob/main/spec/standard-webhooks.md):
check the `webhook-id`, `webhook-timestamp` and `webhook-signature` headers. The
secret is `whsec_` followed by 24 to 64 random bytes in base64.

## Use tasks offline

You can add, change and complete tasks offline in a workspace on this device.
The changes sync when you connect.
