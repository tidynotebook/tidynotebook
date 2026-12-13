# Sign in with Google

Let people sign in and sign up with their Google account. The sign-in page and
the sign-up page then show **Continue with Google**. The feature is off until
you give the server the client ID and the client secret of a Google OAuth
client. Without them, the pages show no Google button.

You can also turn on the account button of Google. In Chrome and Edge, when the
Google account of the browser signed in to your installation with Google
before, the button shows the name, the email address and the picture of that
account, for example **Continue as A Person**. One click then signs in. The
button is off until you turn it on. See
[The Google account button](#the-google-account-button).

## What it does

- A person with an account signs in with Google when Google confirms the
  same email address. The Google identity then joins the account, and the
  password stays valid.
- Google must report the address as verified. If it does not, the server makes
  no account and joins no account.
- A new person gets an account only when **Let anybody sign up** is on. An
  installation that takes accounts by invitation makes no account for a new
  Google identity. A person with an invitation accepts it first, and can then
  use Google.
- A sign-up that is not confirmed yet does not take a Google identity. The
  person opens the link in the sign-up message first.
- A locked account stays locked, and a disabled account cannot sign in.
- The server keeps the name, the email address and the ID of the Google
  account. It keeps no Google token, and it never calls Google for a person
  after the sign-in.

## Create the Google OAuth client

1. Open the [Google Cloud console](https://console.cloud.google.com/) and
   select a project, or make a new one.
2. Open **Google Auth Platform**. If the console asks, select **Get started**.
3. On **Branding**, enter the app name, a support email address and the domain
   of your installation under **Authorized domains**.
4. On **Audience**, select **External**. Then select **Publish app**. While the
   app is in testing, only the test users that you add can sign in.
5. On **Data Access**, the server asks only for `openid`, `email` and
   `profile`. These scopes need no Google review.
6. On **Clients**, select **Create client**. For **Application type**, select
   **Web application**.
7. Under **Authorized redirect URIs**, add the callback of your installation:

   ```text
   https://notes.example.com/api/auth/callback/google
   ```

   Use the value of `TIDYNOTEBOOK_ORIGIN` in place of
   `https://notes.example.com`. The address must match exactly, with `https`
   and no slash at the end.

8. If you will turn on the account button of Google, add the origin of your
   installation under **Authorized JavaScript origins**: the value of
   `TIDYNOTEBOOK_ORIGIN`, such as `https://notes.example.com`. The account
   button works only on an origin in this list.
9. Select **Create**. Copy the client ID and the client secret.

## Give the client to the server

1. Put the client secret in the file `google_client_secret` in the secrets
   directory, then give it to the app user:

   ```bash
   sudo sh -c 'cat > data/secrets/google_client_secret'
   sudo chown 10001:10001 data/secrets/google_client_secret
   sudo chmod 600 data/secrets/google_client_secret
   ```

   Paste the secret, press Enter, then press Ctrl+D.

2. In `.env`, set the client ID and add `docker/compose.google.yaml` to
   `COMPOSE_FILE`:

   ```bash
   TIDYNOTEBOOK_GOOGLE_CLIENT_ID=1234-abcd.apps.googleusercontent.com
   COMPOSE_FILE=docker-compose.yml:docker/compose.google.yaml
   ```

   Keep the other files that `COMPOSE_FILE` already names.

3. Start the server again:

   ```bash
   docker compose up -d
   ```

Then open the sign-in page in a private window and select
**Continue with Google**.

Without Compose, set `TIDYNOTEBOOK_GOOGLE_CLIENT_ID` and
`TIDYNOTEBOOK_GOOGLE_CLIENT_SECRET`, or `TIDYNOTEBOOK_GOOGLE_CLIENT_SECRET_FILE`
with the path to the secret. See the
[Configuration reference](configuration.md#sign-in-with-google).

## The Google account button

The account button comes from Google Identity Services. Google draws it in a
frame, so it follows the branding of Google and the light or dark theme of the
page. The server verifies the ID token of the button with the same Google
client, and the same rules apply as for **Continue with Google**.

- **Who sees the account.** Google shows the name, the email address and the
  picture only when the Google account of the browser signed in to your
  installation with Google before. A person who never did sees the usual
  Google button, and Google asks for consent at the first click.
- **Which browsers.** The page shows the account button only in a browser with
  FedCM, such as Chrome and Edge on a computer. Other browsers, such as Safari
  and Firefox, keep **Continue with Google**. Google can show no account
  there, because these browsers block the cookies of Google in a frame.
- **No pop-up prompt.** The page shows no One Tap window and no window in a
  corner. Google shows its account chooser only after a click.
- **When it fails.** If the script of Google does not load, for example
  because an extension blocks it, the page keeps **Continue with Google**.
- **Privacy.** To draw the button, the browser of each visitor of the sign-in
  and the sign-up pages loads a script and a frame from `accounts.google.com`.
  Google receives the network address and the browser details of the visitor,
  and its own cookies, also when the visitor does not use Google. Tell your
  users in your privacy notice before you turn the button on.

The button is off by default. To turn it on:

1. In the Google Cloud console, open the client on **Clients**. Under
   **Authorized JavaScript origins**, add the value of `TIDYNOTEBOOK_ORIGIN`,
   such as `https://notes.example.com`, and save. Do this first. Without it,
   Google shows an error in place of the button.
2. Set this in `.env` and start the server again:

   ```bash
   TIDYNOTEBOOK_GOOGLE_ACCOUNT_BUTTON=true
   ```

To turn it off, set `false` or remove the line, and start the server again. The
pages then load nothing from Google until a person selects
**Continue with Google**.

## Turn it off

Remove `docker/compose.google.yaml` from `COMPOSE_FILE` and start the server
again. The Google button goes away. A person who used only Google uses
**Forgot password** on the sign-in page to set a password. Delete the OAuth
client in the Google Cloud console when you no longer need it.

## When a sign-in fails

The sign-in page says why. The usual causes:

| Message                                             | What to do                                                                                         |
| --------------------------------------------------- | -------------------------------------------------------------------------------------------------- |
| This installation takes new accounts by invitation. | Send the person an invitation, or turn on **Let anybody sign up**.                                 |
| Google did not confirm this email address.          | The person confirms the address with Google, or signs in with the password.                        |
| Google cannot sign in to it yet.                    | The account of the address exists, but its address is not confirmed. Use the password or the link. |
| The sign-in with Google did not finish.             | Check that the redirect URI in Google matches `TIDYNOTEBOOK_ORIGIN` exactly, then try again.       |

If the account button shows an error from Google, or no button, check that
**Authorized JavaScript origins** holds `TIDYNOTEBOOK_ORIGIN` exactly.

The server also stops at start when only one of the two values is set, or when
the client ID does not end with `.apps.googleusercontent.com`. The log names
the setting.
