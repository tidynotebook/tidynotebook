# Let anybody sign up

Run a server for the public, where a person can make an account without an
invitation. For a family or a team, [invitations](accounts.md) are safer.

## Before you start

- Your server has its [own domain](domain.md) with HTTPS. If you use a proxy,
  `TIDYNOTEBOOK_TRUSTED_PROXIES` names it. Then the sign-in limits count each
  person separately.
- [Email](email.md) works, and your domain has SPF, DKIM and DMARC records. New
  people must get their sign-up message.
- You make [backups](backup-and-restore.md), and you know that you can restore
  one.

## Open your server

1. **Add your terms**

   Open **Settings**, then **Legal documents**. Beside **Terms**, select **Add**.
   Then choose one:

   - **Text on this server**

     Start with the template, and fill in the facts of your service, for example
     who runs it. You can change every word.

   - **Page on another site**

     Enter the address of a page that you already have.

2. **Give the text a version**

   In **Version**, enter for example the date. Then select **Done**. The app does
   not accept a text that still has a blank.

3. **Add your privacy notice**

   Do the same beside **Privacy notice**. The app then asks you to accept both
   documents yourself.

4. **Open the sign-up**

   Open **Settings**, then **Users**, and turn on **Let anybody sign up**. If
   something is missing, the page tells you what.

5. **Test it**

   In a private window, select **Create an account** and use a new email address.
   Open the link in the message, and choose a password. Then test **Forgot
   password** too.

> [!TIP]
> **Your server is open.** Turn the switch off to go back to invitations. The
> accounts that exist do not change.

The template is not legal advice. Ask a person who knows the law of your country
to read both documents.

## What a new person does

1. The person enters an email address. The browser does a check for a few
   seconds, which makes it slow for a program to sign up many times.
2. The person opens the link in the message. It works for 24 hours.
3. The person chooses a password and accepts the terms and the privacy notice.

Nobody can choose a password for an address before the link proves who owns it.

A second sign-up with another form of the same address makes no new account. For
example, Gmail ignores dots and everything after `+`. The message then goes to
the address of the first account.

## Change a document later

Open **Settings**, then **Legal documents**, and select **Change**. To correct a
typing error, keep the version. If all people must accept the document again,
enter a new version.

With a new version, each person must accept it before the notes open. An app
that is already open asks at once. It keeps the typed text on the device and
sends it after the person accepts. If the device cannot save the text, for
example because it is full, the page says so and the person must keep the tab
open. A person who does not accept can still export the notes, delete the
account, or sign out.

<details>
<summary>What happens to agents and API keys?</summary>

They keep their access. But the person must accept the new version before they
make a new API key or connect a new agent. Until then, the API answers `403` with
the code `consent_required` to requests of the browser.

</details>

## Stop programs that sign up

If programs make false accounts, you can add a check by Cloudflare Turnstile to
the sign-up page. The page then loads a script from Cloudflare, and the server
sends the address of the visitor to Cloudflare.

1. **Make a widget**

   In the Cloudflare dashboard, make a Turnstile widget. Add the host name of your
   app to it. You get a site key and a secret key.

2. **Add the keys to `.env`**

   ```dotenv
   TIDYNOTEBOOK_SIGNUP_TURNSTILE=on
   TIDYNOTEBOOK_TURNSTILE_SITE_KEY=your-site-key
   TIDYNOTEBOOK_TURNSTILE_SECRET_KEY=your-secret-key
   ```

3. **Start the app again**

   Then sign up in a private window to test it. If Cloudflare does not answer,
   nobody can sign up.

You can also permit fewer attempts. See
[Limits for sign-in and sign-up](configuration.md#limits-for-sign-in-and-sign-up).

## Give published notes their own address

Published notes show text from people that you do not know. If they have their own
host name, a harmful page cannot affect the app. This is a good idea for a public
server, but you do not need it.

1. **Point a second name at your server**

   Use a name such as `pages.example.net`. Your own proxy must send it to port
   3000 too. The Caddy of `compose.yaml` serves only one domain.

2. **Add it to `.env`**

   ```dotenv
   TIDYNOTEBOOK_PUBLISHED_ORIGIN=https://pages.example.net
   ```

3. **Start the app again**

   Publish a note, and open its link.

## Put the documents and the choice in a file

You can also set the documents and the sign-up choice in `.env`. The app then
shows them, but nobody can change them there. See
[Legal documents](configuration.md#legal-documents) and
[Accounts](configuration.md#accounts).
