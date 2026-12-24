# Set up email

Let the app send invitations, sign-up links and password reset links through
your mail server. The app also works without email. An invitation then shows its
link to you, and you send it yourself.

## Before you start

You need a mail server that sends messages for you, for example the one of your
email provider. The provider gives you a server name, a port, a user name and a
password. This is often called SMTP.

## Set it up in the app

1. **Open the mail settings**

   Open **Settings**. Under **Administration**, select **Mail**. Only an
   administrator sees this group.

2. **Enter the values of your provider**

   Fill in **Server**, **Port**, **Security**, **User name** and **Password**. If
   your mail server needs no sign-in, leave the user name and the password empty.

3. **Choose the sender**

   In **Sender**, enter an address that your provider permits, for example
   `Tidy Notebook <notes@example.com>`. Then select **Save**.

4. **Send a test**

   Select **Send a test message**. It goes to your own address. Look in the inbox
   and in the spam folder. If the message does not go, the page tells you why.

> [!TIP]
> **Email works.** People can now get invitations and reset their own passwords.

The app never shows the password again. To change another value and keep the
password, leave **Password** empty.

To stop all email, select **Remove mail server…** and confirm. Invitations then
show their link to you again.

## Keep messages out of spam

Other mail servers trust your messages more when the domain of the sender has
three DNS records: SPF, DKIM and DMARC. Your mail provider tells you their
values. Add them before you
[let anybody sign up](open-sign-up.md).

## Set it up in a file

You can put the mail server in `.env` in place of the app. The app then shows the
values, but nobody can change them there.

1. **Add the mail server to `.env`**

   Use `tls` with port 465, or `starttls` with port 587.

   ```dotenv
   TIDYNOTEBOOK_SMTP_HOST=smtp.example.com
   TIDYNOTEBOOK_SMTP_PORT=465
   TIDYNOTEBOOK_SMTP_SECURITY=tls
   TIDYNOTEBOOK_SMTP_USERNAME=notes@example.com
   TIDYNOTEBOOK_SMTP_PASSWORD=your-password
   TIDYNOTEBOOK_MAIL_FROM=Tidy Notebook <notes@example.com>
   ```

2. **Start the app again**

   ```bash
   docker compose up -d
   ```

3. **Send a test**

   In the app, open **Settings**, then **Mail**, and select **Send a test
   message**.

<details>
<summary>My mail server needs no sign-in</summary>

Use one address in place of the first five lines. Do not use both forms.

```dotenv
TIDYNOTEBOOK_SMTP_URL=smtp://mail.example.com:25
TIDYNOTEBOOK_MAIL_FROM=Tidy Notebook <notes@example.com>
```

</details>

<details>
<summary>How do I keep the password out of .env?</summary>

Put it in a file that only the app can read. This command waits for you. Paste
the password, press <kbd>Enter</kbd>, then <kbd>Ctrl + D</kbd>.

```bash
sudo sh -c 'cat > data/secrets/smtp_password'
sudo chown 10001:10001 data/secrets/smtp_password
sudo chmod 600 data/secrets/smtp_password
```

Then use this line in place of `TIDYNOTEBOOK_SMTP_PASSWORD`:

```dotenv
TIDYNOTEBOOK_SMTP_PASSWORD_FILE=/secrets/smtp_password
```

</details>
