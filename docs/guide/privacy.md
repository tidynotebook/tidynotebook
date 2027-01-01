# Privacy and security

See who can read your notes, what the app sends, and how to keep your account
safe.

## Who can read your notes

- **You.**
- **People in a workspace that you share.** They see all the notes in that
  workspace, and nothing in your other workspaces.
- **People who have a published link and its password.** They see only that note
  or folder.
- **AI agents and programs that you connect.** An agent gets the access that you
  give it. An API key gets all the access of your account, and a
  read-only key can read all your notes, your email address and your name.
- **The people who run the server.** On Tidy Notebook cloud, that is us. On your
  own server, that is you or your administrator.

Notes are not end-to-end encrypted. The server must read them so that it can
search them and show them on all your devices. If you do not want us to hold
your notes, you can [run your own server](self-hosting.md).

The app gives administrators no way to open your notes. They see your account
and how much storage you use. But a person who controls the server computer can
get to the data on it.

## What the app sends

- **Usage analytics:** some servers count how people use the app. The counts
  have no note text, no titles, no email address and no network address. If you
  sign up from a link with a tag, such as `?ref=hn`, the count of new accounts has
  that tag. To stop
  this, open **Settings**, then **Profile**, and turn off **Send usage
  analytics**. If you do not see the switch, the server does not collect this.
- **Error reports:** some servers send a report when the app fails. The report
  has no text from your notes.
- **Pictures from other sites:** if a note shows a picture from a different
  website, that website can see your network address. Upload the picture to your
  note to prevent this.
- **Reminders:** if you use another service for reminders, that service gets the
  name of the task. See [Tasks and reminders](tasks.md).

## Keep your account safe

- Use a long password that you use only here. The server cannot show your
  password to anyone, because it does not store the password itself.
- Open **Settings**, then **Devices**, and sign out each device that you do not
  use.
- Open **Settings**, then **API keys and apps**, and revoke each key or app that
  you do not use.
- Open **Published links** and revoke each link that nobody needs.

If you think that someone was in your account, sign out and select **Forgot
password** on the sign-in page. When you choose a new password, the app signs
out all your devices, and revokes all API keys and connected agents.

## Report a security problem

If you find a weakness in Tidy Notebook, follow the steps in
[SECURITY.md](../../SECURITY.md). Please do not write about it in a public issue
first.

If you run a server, see [Self-hosting](self-hosting.md) and
[Backup and restore](backup-and-restore.md) to protect it.
