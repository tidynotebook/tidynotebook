# Fix a problem

Find what you see in the list, and follow the steps.

Your work is safe while you do this. If the app cannot send a change to the
server, it keeps the change on your device.

## Find the version of the app

Give the version when you report a problem. It tells which copy of the app you
see.

1. Open **Settings**. The version is below the list of pages.
2. Select it to copy it.

The version is also at the end of the menu that opens from the circle at the top
right, and on the page that you see when the app does not load. So a picture of
that menu or page shows it.

An example is `0.39.0+f42ca30f`: the number of the release, then the first
characters of its code version. With `main.` after the plus sign, the copy is not a
release. It can have changes that come after the release with that number.

A page that stays open keeps its version when the server gets a new one. With a
connection, load the page again to see the new version.

## You do not get an email

1. Look in your spam folder.
2. Ask for the email again. For a new account, sign up again with the same
   address. For a new password, select **Forgot password** again.
3. Use the link in the newest email. A link for a new password works for one
   hour.

If you use a server that is not Tidy Notebook cloud, ask its administrator. The
server possibly cannot send email.

## An invitation does not work

If you see **This invitation no longer works**, the invitation is too old,
someone stopped it, or you already used it. If you accepted it before, open Tidy
Notebook: the workspace is in your list. If not, ask the person who invited you
to send a new one.

If the invitation is for a different email address, select **Sign out and
continue**. Then sign in with the address that got the invitation.

## A change does not go to the server

Look at the bottom of the sidebar. You see a message there only when something
is waiting.

- **Offline** or **Waiting to upload:** check your internet connection. The app
  sends your changes when the connection comes back.

If the message stays, select it. Then select **Try again**.

A note that needs your help also shows a button beside its name, such as **Not
saved** or **Needs attention**. On a phone, the button is only a round mark. Select
it to see what to do.

If a message at the top of the page says that a new version is ready or needed,
select **Update now**. The app keeps your text and loads again in each open tab.

Do not clear the data of your browser while something is waiting. This deletes
the changes that are not on the server yet.

## "Not saved"

Your device cannot store your words, for example because it is full. The words are
only on this page, so do not close it.

1. Select **Not saved**, then **Copy text**, and paste the text in a safe place.
2. Make space on your device.
3. Select **Not saved** again, then **Try again**.

## "Two versions of this note"

Your device has text that it could not store in the note, and the note changed on
another device. Compare **This device** with **Saved version**, then choose:

- **Keep this device's text** puts your text in the note. The other text stays in the
  [version history](saving-and-history.md#go-back-to-an-older-version).
- **Use saved version** keeps the note as it is. Your text goes to **Needs
  attention**.

## A save needs attention

This means that the server did not accept a change, or that the app needs your
decision. Your text is still on your device.

A change also comes here when the server fails on it again and again for more
than an hour. Your other changes continue to go to the server in that time.

1. Select the message at the bottom of the sidebar, then **Needs attention**.
2. Read the reason that the app gives.
3. Choose what to do:

   - **Retry** sends the change again.
   - **Save as new note** puts your text in a new note. The first note keeps the
     text too, and the app sends it again when you next open that note.
   - **Copy text** or **Download text** gives you a copy.
   - **Discard** removes the refused save. You cannot undo this. The note keeps
     its text, and the app sends that text again when you next open the note.

A change to a task also comes here when it would replace a newer value that you did
not see. The list shows the name of the task and what you changed.
Select **Apply again** or **Discard**. **Copy text** gives you a copy of the words
that you typed. If the name or the description is too long, copy the text and
add it again in a shorter form. **Apply again** puts only the lines that you
changed in the newest description, so the words of the other person stay.

If the note is too large, make it into two notes and save again.

If another person or device deleted the note permanently, this device keeps the text
that it did not send. There is no **Retry**, because the note is gone. The text is
only on this device until you select **Save as new note** or **Discard**.

## "This note has changes from another device"

You or another person changed the same note in two places, and the app put the
changes together. Select **Review** to read the result. If it is correct, select
**Dismiss**.

To get older text back, see [Offline and history](saving-and-history.md).

## A reminder does not arrive

1. Open **Settings**, then **Notifications**.
2. Send a test. For a browser, select **Test** beside it. For another service,
   open it and select **Send a test**.
3. If the browser test does not arrive, allow notifications for the site in the
   settings of your browser. Also check that your computer or phone does not
   block notifications from the browser.

On an iPhone or iPad, reminders arrive only if you
[install the app](appearance-and-shortcuts.md#install-the-app) and open it from
the Home Screen.

If the test arrives, open the task and check that it has a reminder.

## A page does not load

Select the reload button on the page. If the page still does not load, check your
connection. Your saved notes do not change.

## An AI agent cannot connect

- Check that the address ends in `/mcp`.
- If no sign-in page opens, copy the link that the agent shows. Open it in a
  browser on the same computer.
- If the agent worked before, sign in again. In Claude Code, enter `/mcp`. In
  Codex, run `codex mcp login tidy-notebook`.
- If the agent does not see a new tool, start a new session.

If this does not help, remove the connection and
[add it again](mcp.md).

## A program gets an error from the API

- **401:** the API key is wrong, too old or revoked. Also check the address.
- **403:** your role in the workspace does not permit this, or the key is
  [read-only](api.md#read-only-keys).

The answer also has a `code`. Find it in [API errors](problems.md).

## You need more help

Look for your problem in the
[issues on GitHub](https://github.com/tidynotebook/tidynotebook/issues), or open
a new one. Say what you did, what you saw, and which browser you use. Do not put
private notes or keys in an issue.
