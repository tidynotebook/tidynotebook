# Settings

This page is for the person who writes the notes. It states each section of
Settings, what each control does, and where the application keeps the choice.

## Open Settings

Settings opens over the note or page that you have open. It never replaces
it, so when you close Settings, the note is the same, with its scroll and
cursor.

1. Select your avatar at the right end of the header.
2. Select **Settings**.

You can also press **Ctrl + ,**, or **Cmd + ,** on a Mac. Or open the command
palette and select **Open Settings**.

On a desktop, Settings lists **Profile**, **Security**, **Preferences** and
**Workspace** on the left. The **Administration** group is for administrators.
On a phone, select a section to open it. Select **Back** to return to the list.

Forms and confirmations open inside Settings. They do not add another modal.
Use **Back**, **Cancel**, or **Done** to return to the section. Escape returns
to the section while a form is open.

Press **Escape**, select the close button or select outside Settings to close
it. The browser Back button also closes it. The address of the page shows the
open section, for example `?settings=account`, so a link can open Settings at
a section. Old Settings links open Settings over the last page of the
workspace, or over the list of notes.

The Workspace sections act on the workspace that you have open. A choice of
this kind follows you to every device. A choice of a device stays on this
browser only. Each section below says which kind it is.

## Profile

Open **Profile** for your name, email, account limits and account deletion.

Your name appears with your account. Select **Edit** next to **Name**, type the
name and select **Save name**.

The **Email** row shows the address that you sign in with. You cannot change
it here.

## Start view

Open **General** and select **Open first** to choose what the app shows when
you open it: **Today in Tasks**, **Today's daily note** or **All notes**. The
choice belongs to your account. If you open the app with the address of a note
or of another page, that page opens instead. The date of today's note comes from
the account time zone.

An account that never made this choice opens **Today** in Tasks. It also keeps
the older **Open today's note when the app opens** choice of each workspace.

## Time zone

**Time zone** is on **General**. **Set time zone automatically** uses the time
zone of the device when you open the app or return to it. Turn it off to
choose a time zone yourself. Task deadlines and the note of today use this
time zone.

## Appearance

Open **Appearance and editor** to change how the application looks. The
choice applies at once on this device. Then it goes to your account, so a new
device starts with it.

- **Mode** has three cards: **System**, **Light** and **Dark**. **System**
  follows the device. Each card shows a small picture of the application.
- **Theme** has one card for each theme, with a small picture of the theme in
  the mode that you use. A theme that has only dark colours says **dark
  only**. **Default** is the theme that a new account starts with.
- **Import theme file** adds a theme file with your own colours. The theme
  shows as one more card. See [Your own theme](custom-themes.md).
- **Download** saves the theme that you use as a file. You can change the file
  and import it again.
- An imported theme has **Delete** under its card. If you delete the theme that
  you use, the application uses **Default**.

The avatar menu also has a **Theme** item. It moves from **System** to
**Light** to **Dark**. See [Appearance and shortcuts](appearance-and-shortcuts.md).

## Lists

In **Tasks**, turn on **Show tasks from all workspaces** to include your other
workspaces in Today, Upcoming and Assigned.

## Reminders

Choose an **Automatic reminder** for tasks that have a deadline time.

## Channels

In **Notifications**, select **Add channel** and **Add this browser** to get
reminders on this browser. Allow notifications when the browser asks. On an
iPhone, open the Home Screen app first. Use **Test** to check delivery. Use
the switch beside a channel to pause it, or open its menu to remove it.

## On the lock screen

Turn off **Show the task name** to show the title **Reminder** with the
deadline. This choice applies to your current channels and each new channel.
To change one channel, open its menu and change **Show the task name** there.

## Spelling

**Check spelling** is under **Editor** on **Appearance and editor**. It lets
your browser mark the words that it does not know in a note. It does not check
code or addresses. The settings of your browser choose the languages. This
choice belongs to your account. Old links to the Spelling page open
**Appearance and editor**. See [Spelling](spelling.md).

## Members

Open **Settings**, then **Workspace > Members**. You can see who has access
and which role each person has.

The owner and admins can invite people, change roles, and remove members.
Select **Invite people**, enter up to 20 email addresses, and choose a role.
An invitation expires after seven days. Copy its link from the pending list
if you need to send it again or if email delivery is unavailable. The
recipient must sign in with the invited address or create an account from the
link. A signed-in recipient can also accept or decline in the workspace menu.

Editors can edit notes and restore them. Viewers can read notes and version
history. The owner can delete the workspace. Other members can leave from
the workspace menu if they have another workspace.

## Daily notes

To open the note of today when the app opens, set **Open first** on
**General** to **Today's daily note**.

These settings apply to the workspace that you have open, and they follow you
to every device. See [Daily notes](daily-notes.md) for the date tokens and the
placeholders.

- **Template** opens a searchable list from the Templates folder, with a preview.
  **No template** starts an empty note. A current template outside this folder
  stays available until you change it.
- **Folder** is the folder of the daily notes. Leave it empty to keep them at
  the top of the workspace.
- **Name format** makes the name of each note from date tokens. A slash makes
  a folder. The line under the fields shows the name of the note of today.

Select a folder from the tree. Use **Search folders** to find one in a large
workspace, or **New folder here** to make one. Select **Done** to apply a
template, folder, or format. **Back** and **Cancel** discard the draft. When a
format cannot make a name, the form says what to change.

## Templates

**Templates folder** is the folder that holds your templates. **Insert from
template** in the command palette lists the notes in this folder and in its
subfolders. The
line under the field states how many templates the folder holds.

This setting applies to the workspace that you have open, and it follows you to
every device. See [Templates](templates.md).

## Offline

Your notes are always kept on this device. Images and older versions take more
space. The Offline page has two switches:

- **Images** is for the images of the workspace.
- **Older versions** is for the older versions of each
  note.

This browser keeps each choice for your account and the workspace that you
have open. A switch shows as on only while the application keeps everything of its
kind. An empty group has no available control. Add an image or save a version
to make its control available. A failed change shows a message and reads the
stored state again. If settings cannot be read, select **Try again**. A new image can turn the switch off again. See [Working offline](offline.md).

## Export

Export and import are two rows of one section.

**Export this workspace** downloads every note and image of the workspace as one zip
file. The files keep their folders, and any Markdown editor reads them. See
[Export](export.md).

## Import

**Import workspace** reads a zip file of Markdown files and images into the
workspace that you have open. The files keep their paths and their links.

The page states how many notes and images it imported. An import stops when a
file of the zip has the path of a note that is already there.

## Account

The **Usage** part of **Profile** shows how much of its storage limit your
account uses. Storage and transfer usage use decimal units: 1 GB is 1,000,000,000
bytes. Administrator limit fields also use GB. New accounts without a configured
limit start with 5 GB. Existing stored limits keep their byte values; an old
5 GiB limit therefore shows as 5.4 GB. No account limit is reduced.

When the installation has terms and a privacy notice, this section links them.

## Accounts

The **Users** section holds the sign-up policy, invitations and the list of
accounts. On a phone, select an account to open its details. See
[Accounts and invitations](accounts.md).

## Mail

Only an administrator sees this section. Select **Mail server** to open the
connection and sender form. Select **Done** to save, or **Back** to discard it.
See [Mail settings](accounts.md#mail).

## Legal documents

Only an administrator sees this section. Select **Terms** or **Privacy notice**
to open its editor. Each row states whether its document is added.
See [Legal documents](accounts.md#legal-documents).

## Reports

Only an administrator sees reports about published links. Open a report to
read it and choose an action. See [Reports of published links](accounts.md#reports-of-published-links).

## Billing

**Plan and billing** shows only when the installation has a billing service. Select
**Open billing** to see and change your plan, your payment method and your
invoices. The billing pages open in a new tab and know your account, so you
do not sign in again. A locked account opens billing from the screen that it
signs in to.

## API keys

API keys and connected apps share one section, **API keys and apps**.

Create a separate key for each program that needs your account. Each key has
all your current access and stops at its expiry. A new key appears once, so
copy it when it shows. Select **Revoke** to stop a program at once. See
[API keys and programs](api.md).

## Connected apps

This section shows only when the server permits connected apps. Each row shows
the name that the app claims, its identity, its access and when it was last
used. Read access covers every workspace of your account. Write access also
lets the app change notes. A name alone does not prove who made the app.

Select **Revoke** to stop an app at once. You can connect it again from the
app later. Your account can hold 25 connected apps. Remove one before you
connect another when the list is full.

## Devices

Each device that is signed in to your account has one row. The row shows its
browser, its system, and when it was last active. The device that you use now
says **This device**.

- **Sign out** on a row signs out that device.
- **Sign out every other device** signs out every device but this one. Use it
  when another person can know your password. Then change your password.

To sign out of this device, use the avatar menu.

## Usage analytics

This section is in **Profile**. It shows only when the server sends usage
events. The operator turns this on. A self-hosted server sends no usage
events until its operator turns them on.

- **Send usage analytics** sends events about which features you use, for
  example when you make a note. Turn it off to stop all usage events from your
  account.
- An event does not contain your notes, titles, file names, email address or
  network address.
- When your browser sends Do Not Track or Global Privacy Control, the server
  sends no usage events for that browser.

The [product analytics guide](analytics.md) lists each event.

## Sign out

Sign out is not a section of Settings. Select your avatar, then **Sign out**
at the end of the menu. When some saves have not reached the server yet, a
message asks what to do:

- **Sign out and keep them** keeps the saves on this device for the next
  sign-in.
- **Remove and sign out** removes them from this device for good.

## Delete account

**Delete account** is in the **Danger zone** at the end of **Profile**. It
deletes your account and every note in your workspaces
for good. It also signs you out on every device. Enter your password to
confirm. Export your notes first if you want to keep them.

The last administrator of an installation must first make another account an
administrator.
