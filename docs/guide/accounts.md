# Accounts and invitations

Invite people, let anybody sign up, set up mail, and manage the accounts of
your installation. Only an administrator can do these things.

## Open the accounts page

These controls are inside **Settings**. Only an administrator sees the
**Administration** group.

1. Open **Settings**.
2. Under **Administration**, select **Users**, **Mail**, **Legal documents**
   or **Reports**.
3. On a phone, select **Back** to return to the section list.

The old accounts address opens the **Users** section in Settings.

## Who is an administrator

The first account of an installation is an administrator. An administrator can
make another account an administrator too.

An installation always keeps at least one enabled administrator. The last
administrator cannot lose the role, cannot be disabled, and cannot be deleted.

An administrator manages accounts and does not read notes. You see the address,
the name, the state, the last activity and the storage of each account. You
cannot open a note of another account.

## Who can make an account

By default, a person needs an invitation. You can let anybody sign up instead.

1. Under **Who can make an account**, select **Let anybody sign up**.
2. The choice applies at once. Clear the box to require an invitation again.

The server allows open sign-up only when the installation has all of these:

- a mail server (see **Mail** below)
- the terms
- the privacy notice

If a part is missing, the page names it. While anybody can sign up, you cannot
remove the mail server or a legal document, because sign-up needs them.

This is what a new person does:

1. On the sign-in screen, the person selects **Create an account**.
2. The person enters an email address. The browser does a short check that
   takes a few seconds.
3. The server sends a message with a link to the address.
4. The person opens the link, chooses a password, and accepts the terms and the
   privacy notice. The account exists now, and the person is signed in.

Nobody chooses a password before the link proves the address. A person who
signs up with the address of somebody else cannot set the password of that
account or sign in to it.

A sign-up that nobody finishes goes away after a time that the server sets.

When the server environment sets `TIDYNOTEBOOK_NEW_ACCOUNT_PLAN_LIMITS`, the
server sends at most 60 sign-up messages in 24 hours. After that, the form
shows "Sign-ups are paused for today. Try again tomorrow." The server then
makes no sign-up and sends no message until the 24 hours end. Invitations and
existing accounts do not change.

Some mail providers send many spellings of one address to one mailbox. For
Gmail, the dots and a `+` tag do not change the mailbox, and `googlemail.com`
is `gmail.com`. For Outlook, Hotmail, Live, MSN, iCloud, Fastmail and Proton,
a `+` tag does not change the mailbox. A sign-up for another spelling of the
address of an account makes no account. The form shows the usual answer, and
the message goes to the address of the account. Accounts that exist keep their
addresses and sign in as before.

The person who runs the server can set this choice in the server environment,
with `TIDYNOTEBOOK_REGISTRATION_POLICY`. Then the section shows the choice and
offers no change. See [Configuration reference](configuration.md#accounts).

## Mail

The mail server sends invitations, the links of a sign-up, and the links of a
password reset. Without one, an invitation shows its link once, and nobody can
reset a password alone.

1. Under **Mail**, enter the values that your mail provider gives you:
   **Server**, **Port**, **Security**, **User name** and **Password**. The port
   follows the security that you choose, and you can change it. Leave **User
   name** and **Password** empty for a server that takes mail with no sign-in.
2. In **Sender**, enter an address that the mail server lets you send from, for
   example `Tidy Notebook <no-reply@notes.example.com>`.
3. Select **Save**.
4. Select **Send a test message**. The message goes to your own address. Check
   that it arrives in the inbox and not in spam.

The server keeps the password sealed and never shows it again. To change other
values and keep the password, leave **Password** empty.

If the test message does not go, the page states the kind of the failure, for
example a refused password or a server that does not answer.

Select **Remove** to stop all mail. Then confirm with **Remove mail server**.
Invitations show their link once again.

The person who runs the server can set the mail server in the server
environment. Then the page shows its values and offers no change. You can still
select **Send a test message**. See [Mail](operations.md#mail).

## Legal documents

A public installation names its terms and its privacy notice. When both
exist, each person accepts them:

- The invitation form, and the page of a sign-up link where the person
  chooses a password, link both documents and ask for consent. The sign-up
  form links both documents.
- The sign-in screen and **Settings** link both documents.
- When a new version comes out, each person accepts it at the next visit,
  before the notes open.
- A person who does not accept can export their notes, delete their account,
  or sign out.
- The server enforces this too. Until a person accepts, their browser session
  can only read the account, accept the documents, export, sign out, end
  sessions, remove API keys and connected apps, open the billing portal and
  delete the account. Every other request gets a `403` answer with the code
  `consent_required`. The open application still gets its change notices, but
  it cannot join or edit a note together with others. A person who is in such
  a note leaves it within a few seconds after a new version.
- API keys and connected apps that a person made before the new version keep
  their access. To make a new API key or connect a new app, the person must
  accept the current version first. An app that asks for access again in that
  time gets no access: the browser opens the application, which asks for
  consent. After that, the person starts the connection again in the app.
- This includes you. After you save both documents or a new version, accept
  them before you change other settings.

To add a document:

1. Under **Legal documents**, select **Add** on the row of **Terms** or
   **Privacy notice**. The editor opens in the same section.
2. In **Source**, choose where the document lives:
   - **Text on this server** shows the document on a page of the installation.
   - **Page on another site** links a page that you host elsewhere. Enter its
     **Address**.
3. For a text, start from the template of Tidy Notebook. The template states
   what the product keeps, for how long, and where it sends data. Each blank in
   double braces shows as a field under **Facts of your service**. Type the
   facts of your service, for example who runs it and the law that applies.
   Each fact fills its place in the text at once. You can also change any word
   of the text. **Start again from the template** brings back the original.
4. In **Version**, enter a version, for example the date.
5. Select **Save**.

The server does not save a text that still has a blank. The template is not
legal advice. Ask a person who knows the law of your country to read both
documents.

Change the version when every person must accept the document again. Keep the
version for a fixed typo, and nobody accepts it again.

To change or remove a document later, select **Change** or **Remove** on its
row. The page of each document states its version.

The person who runs the server can name the documents in the server
environment. Then the page shows them and offers no change. See
[Open sign-up](operations.md#open-sign-up).

## Reports of published links

A reader can report a published page. The reader selects **Report this page**
at the foot of the page. Each open report shows under **Reports of published
links**, with its reason and the words of the reader.

- **Open link** opens the page as any reader sees it. You read nothing else of
  the workspace.
- **Take down** stops the link at once and closes every report of it. The owner
  sees that an administrator took the link down, and cannot open it again.
- **Close** closes the report and keeps the link.

## Invitations

An invitation lets one person make an account with the address that you enter.

1. Under **Invitations**, select **Invite a person**.
2. Enter the email address of the person, and select **Invite**.

What happens next depends on the mail server:

- With a mail server, the link goes to that address, from the sender that the
  server names.
- Without a mail server, the dialog shows the link once. Select **Copy link**
  and send it to the person yourself, for example in a message. After you
  select **Done**, the link does not appear again.

The invitation works for one address and for a limited time. The person cannot
change the address when they accept it.

Each waiting invitation shows when it expires. Select **Revoke** to stop one. A
revoked or expired link opens nothing. You can invite the same address again.

## Accounts

This section lists every account of the installation. A row shows the name and
the first facts of the account. Hold the pointer over the facts to see all of
them: the role, the state, the last activity, the storage and the address.

Each row has a menu. It holds the changes for that account:

- **Make administrator** and **Make member** change the role.
- **Disable** signs the account out on every device and stops the next sign-in.
  The notes stay. **Enable** lets the person sign in again.
- **Change limits and access** opens a dialog. It sets the **Storage limit in
  gigabytes** and the other monthly limits of the account, and it sets
  **Access** to **Active** or **Locked**. The limits count every workspace that
  the account owns. An empty limit is no limit. A locked account can only
  export its notes, delete itself, or open billing.
- **Delete account** deletes the account and every note in its workspaces for
  good. Nobody can undo it, not even you.

The menu does not show a change that would leave the installation without an
enabled administrator.

## Your own account

**Settings** has two sections for the devices and the account of your own.

- Under **Sessions**, you see each device that is signed in to your account.
  The device that you use now is first. Select **Sign out** on a row to sign out
  a device that you lost. Select **Sign out every other device** if another
  person can know your password, then change your password.
- Under **Delete account**, you delete your own account. You enter your
  password to confirm. If you are the last administrator, first make another
  account an administrator.

If no administrator can sign in any more, the person who runs the server can
make an account an administrator again. See
[Account commands](operations.md#account-commands).
