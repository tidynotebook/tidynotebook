# Invite people and manage accounts

Give your family or team an account on your server, and manage the accounts. Only
an administrator can do this. The first account is an administrator.

An administrator cannot read the notes of other people. You see only the name,
the email address, the state, the last activity and the storage of an account.

## Invite a person

1. **Open the list of people**

   Open **Settings**. Under **Administration**, select **Users**.

2. **Make the invitation**

   Below **Invitations**, select **Invite a person**. Enter the email address, and
   select **Invite**.

3. **Send the link**

   If you [set up email](email.md), the person gets a message. If not, the app
   shows the link once. Select **Copy link** and send it to the person yourself.

The person opens the link, chooses a password, and can write notes. The link
works for 7 days, and only for that email address.

To stop an invitation, select **Revoke** beside it. If a link is too old, invite
the same address again.

## Change or remove an account

Open **Settings**, then **Users**. Each account has a menu:

- **Make administrator** or **Make member:** choose who can manage the server.
- **Disable:** the person is signed out on all devices and cannot sign in. The
  notes stay. Select **Enable** to undo this.
- **Change limits and access:** set how much storage and traffic the account can
  use. An empty field means no limit. You can also lock the account. The person
  can then only export the notes, delete the account, or open billing.
- **Delete account:** deletes the account and all notes in its workspaces.
  Nobody can undo this.

The server always keeps one administrator who can sign in. The menu does not
offer a change that breaks this rule.

## Help a person who forgot the password

If you [set up email](email.md), the person selects **Forgot password** on the
sign-in page.

If not, set a new password from the server. The command asks for the new
password, and signs the person out on all devices. The API keys and the connected
agents of the person stop too. Then give the new password to the person. Without
email, people cannot change their password themselves.

```bash
docker compose exec app node server/dist/cli/recover-account.js --email person@example.com
```

## Look at reports

A reader of a [published note](published-links.md) can select **Report this
page**. To see the reports, open **Settings**, then **Reports**.

- **Open link:** shows the page as the reader sees it.
- **Take down:** stops the link immediately. The owner sees this and cannot open
  the link again.
- **Close:** keeps the link and removes the report.

## Commands for the server

You can also manage accounts from the terminal, for example when no administrator
can sign in. Run these in the `tidynotebook` folder. A command can first show a
warning about `localStorage`. You can ignore it.

| Task                             | Command                                                                                      |
| -------------------------------- | -------------------------------------------------------------------------------------------- |
| Invite a person                  | `docker compose exec app node server/dist/cli/invite-account.js --email person@example.com`  |
| Make an account an administrator | `docker compose exec app node server/dist/cli/promote-account.js --email person@example.com` |
| Set a new password               | `docker compose exec app node server/dist/cli/recover-account.js --email person@example.com` |
| Create the first account         | `docker compose exec app node server/dist/cli/bootstrap.js --email you@example.com`          |

If the server sends email, the invite command does not show the link. Add
`--print-link` to see it. Send this link only to the person: anybody who has it
can make the account.

## What to do next

- [Let anybody sign up](open-sign-up.md) - Open your server to people without an
  invitation.
- [Sign in with Google](google-sign-in.md) - Let people use their Google account.
