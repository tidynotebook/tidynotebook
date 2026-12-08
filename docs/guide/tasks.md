# Tasks

Open **Tasks** in the sidebar. **Today** shows tasks that are overdue or due
today. The count on the Tasks button shows how many of these tasks are assigned
to you. Select a task to see its details.

## Add a task

1. Select **Add task** beside the list title or in the command palette. A new line opens at the top of the list.
2. Enter a name, such as `Call the dentist Friday at 2pm p2`. The line highlights each match and shows its value below the description. To remove a match, put the cursor just after it and press Backspace.
3. Press Tab to enter a description or change a property. **Today** supplies today's date. **Inbox** starts with an empty deadline.
4. Press Enter in the name or description to save the task and start another line. Press Esc to discard the open line. A click outside the line closes it if both fields are empty.

A date beside a repeat rule is the first day of the rule. For example,
`Water the plants Friday every week` starts on Friday. `this Friday` means the
same as `Friday`: on a Friday it is today, and the Friday after once the time
of the deadline has passed. `next Friday` on a Friday is the Friday after. A
word with `'s`, such as `tomorrow's`, stays part of the name.

Use the properties to set a deadline, repeat rule, priority, assignee, or reminder. Choose **P1**, **P2**, or **P3** to show a priority beside the task
name. **P4** is the default and leaves the priority off the list.

A task belongs to the workspace in which you make it. Use **Assigned
to me** or **Assigned to others** to find tasks by assignee.

## Find a task

Open **Search** in the header and enter words from the task name or
description. Search finds tasks in the current workspace that this device
has saved. You can use it offline.

## Sort tasks

Select **Sort tasks** beside the list title. Choose **Default**, **Deadline**,
**Priority**, **Date added**, or **Title**. If you choose a field, select
**Reverse order** to reverse it. **Inbox** has no deadline sort. **Completed**
shows the most recent completions first.

The app keeps sections such as **Overdue** and **Today** in their usual order.
When you sort by deadline or priority, tasks without that value stay last.
Your account keeps a separate sort choice for each list.

## Complete a task

Select the check box beside the task name. A repeating task moves to its next
deadline. Open **Completed** to see the occurrences you completed. Select
the check box on the most recent completion to reopen that occurrence. **Load
older completions** needs a connection. If a reopened task leaves the list,
the app shows where to find it.

## Change a task

To change a task in the list, press **F2** on it or select **Edit** in its
actions. On a wide screen, you can also double-click it. The task opens in the same editor as a new task. Type
words such as `tomorrow 5pm`, `p1` or `every Monday` to change the deadline,
priority or repeat rule. Words that were already in the name stay part of the
name. Press **Enter** to save or **Escape** to cancel. A click outside the
editor saves the changes.

Open its details to change the deadline or repeat rule. For a reminder, select
**Add reminder**. Choose **Before deadline** for a task that has a deadline
time, or **At a time** for one occurrence. You can add more than one reminder.
Press **Escape** or select the close button to close the details. When the
details show beside the list, a click on an empty part of the list also closes
them.

An app that creates a task through the API or MCP can attach a link to the
place the task came from, such as an email or an issue. The details show it as
**Source**. Select it to open the link in a new tab, or use the edit button to
change or remove it. To add a link yourself, select **Add source link** in the
task actions. If the link is not a web address, the details do not show it, and
the item is **Edit source link**.

Use **Move to Trash** in the task actions to remove a task from your lists.
You can restore it from **Trash**. You can add, change, and complete tasks
in a workspace already on your device while offline. The changes reach the
server when you connect again.

## Send reminders to a notification service

In **Settings**, open **Notifications** and select **Add channel**. Choose a
service and enter a name for the channel.

If no channel is on, a task of yours with a reminder shows a hint with
**Add a channel**. The **Automatic reminder** setting shows the same hint.
Select the close button to hide a hint on this browser. If the browser blocks
notifications from the site, **Add this browser** says so. Allow
notifications in the site settings of the browser.

- **Bark**. Copy the device key from Bark on your iPhone. The default server is
  `https://api.day.app`. Use another HTTPS address for your own Bark server.
  Allow Time Sensitive Notifications for Bark in iOS Settings. Each task
  reminder uses that level. Tap the notification to open the task.
- **Gotify**. Add an application on your Gotify server. Enter the server's
  HTTPS address and paste the application token. Tap a reminder in the
  Android notification tray to open the task.
- **ntfy**. The form suggests a random topic and uses `https://ntfy.sh`.
  Subscribe to the same topic in ntfy. For a protected topic, enter its
  access token.
- **Pushover**. Enter your user key and the API token for a Pushover
  application. Open the notice and select **Open task**.
  [Pushover Message API](https://pushover.net/api)
- **Telegram**. Create a bot with BotFather and copy its token. Start a chat
  with the bot or add it to a group. Enter the numeric chat ID. For a public
  channel, give the bot permission to post and enter the channel
  `@username`. [Telegram bot tutorial](https://core.telegram.org/bots/tutorial)
- **Discord**. Create an incoming webhook in the Discord channel settings.
  Copy its address. [Discord webhooks](https://support.discord.com/hc/en-us/articles/228383668-Intro-to-Webhooks)
- **Slack**. Enable incoming webhooks in a Slack app. Add a webhook for your
  channel and copy its address.
  [Slack incoming webhooks](https://docs.slack.dev/messaging/sending-messages-using-incoming-webhooks/)
- **Microsoft Teams**. Create a Teams workflow that sends webhook alerts to
  a chat or channel. Select a trigger that allows anyone to call it, then
  copy the workflow's webhook address.
  [Teams Workflows](https://support.microsoft.com/en-gb/workflows/send-messages-in-teams-using-incoming-webhooks)
- **Webhook**. Enter the HTTPS address of your receiver. Add a signing
  secret if the receiver verifies Standard Webhooks signatures.
  See [Receive a webhook](#receive-a-webhook).

Bark, Gotify, ntfy, and Webhook use public addresses by default. For a
private server, ask the operator to allow its host name. See
[Reminder services](configuration.md#reminder-services).

The service can read the notification. Turn off **Show the task name** to
send the deadline with the title **Reminder**. Select **Send a test** and
check the notification app. Select **Add channel** to save the channel.

Use the channel menu to edit or remove it. If you change servers, enter
credentials for the new server.

### Receive a webhook

Tidy Notebook sends a JSON POST with a `task.reminder` event. The
`timestamp` is the scheduled time. The `data` object contains `title`,
`body`, `url`, and `priority`. Keep the webhook address private.

Leave the signing secret empty if your receiver accepts unsigned requests.
If your receiver verifies Standard Webhooks signatures, set the same secret
in Tidy Notebook and in your receiver. Use `whsec_` followed by 24 to 64
random bytes in base64. Signed requests include `webhook-id`,
`webhook-timestamp`, and `webhook-signature`. Verify these headers against
the raw request body. Use `webhook-id` to identify repeat attempts.
[Standard Webhooks specification](https://github.com/standard-webhooks/standard-webhooks/blob/main/spec/standard-webhooks.md)
