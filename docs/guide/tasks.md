# Tasks

Open **Tasks** in the sidebar. **Today** shows tasks that are overdue or due
today. The count on the Tasks button shows how many of these tasks are assigned
to you. Select a task to see its details.

## Add a task

1. Select **Add task** beside the list title. Enter a name, such as `Call the dentist Friday at 2pm p2`.
2. Read the title and deadline below the field. To keep a word in the name,
   select its **Keep** button. For example, **Keep Friday in title** puts
   Friday back in the name. You can use Tab to reach each button.
3. Select **Add task** to save. A task without a deadline goes to **Inbox**.
   **Upcoming** groups future deadlines by day.

You can also set the deadline, priority, and assignee with the controls below
the name. Choose **P1**, **P2**, or **P3** to show a priority beside the task
name. **P4** is the default and leaves the priority off the list.

A task belongs to the workspace in which you make it. Use **Assigned
to me** or **Assigned to others** to find tasks by assignee.

## Complete a task

Select the check box beside the task name. A repeating task moves to its next
deadline. Open **Completed** to see the occurrences you completed. Select
the check box on the most recent completion to reopen that occurrence. **Load
older completions** needs a connection.

## Change a task

Open its details to change the deadline or repeat rule. For a reminder, select
**Add reminder**. Choose **Before the deadline** for a task that has a deadline
time, or **At a time** for one occurrence. You can add more than one reminder.

Use **Move to Trash** in the task actions to remove a task from your lists.
You can restore it from **Trash**. You can add, change, and complete tasks
in a workspace already on your device while offline. The changes reach the
server when you connect again.

## Send reminders to ntfy

In **Settings**, open **Notifications**, select **Add channel**, then **Set up ntfy**.
Enter a name. The form suggests a random topic and uses `https://ntfy.sh`
as the default server. You can change either value. Subscribe to the same
topic in your ntfy client. For a protected topic, enter its access token.

For a server on a private network, ask the administrator to add its host name
to `NOTESAPP_NOTIFY_PRIVATE_HOSTS`. The installation must trust the TLS
certificate of the ntfy server.

The ntfy server can read the notification. Turn off **Show the task name** to
send the deadline with the title **Reminder**. Select **Send a test** and
check your ntfy client. Select **Add channel** to save the channel.

Use the channel menu to edit or remove it. If you change servers, enter a
token for the new server if it needs one.
