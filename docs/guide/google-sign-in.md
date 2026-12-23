# Sign in with Google

Let people sign in with their Google account. The sign-in page then shows
**Continue with Google**. Passwords still work.

The button also shows when a person [connects an AI agent](mcp.md) and is not
signed in. After Google, the person chooses the access of the agent. A new person
accepts the terms first.

## Before you start

- Your server has its [own domain](domain.md) with HTTPS.
- You have a Google account to make a client in the Google Cloud console. A
  client tells Google which app asks for the sign-in.

## Make a client at Google

1. **Open the console**

   Open the [Google Cloud console](https://console.cloud.google.com/) and select a
   project, or make a new one. Then open **Google Auth Platform**. If the console
   asks, select **Get started**.

2. **Describe your app**

   On **Branding**, enter a name and a support email address. Below **Authorized
   domains**, add your domain.

3. **Open it to all people**

   On **Audience**, select **External**, then **Publish app**. Without this, only
   test users can sign in.

4. **Make the client**

   On **Clients**, select **Create client**. For **Application type**, select
   **Web application**.

5. **Add the return address**

   Below **Authorized redirect URIs**, add this address with your own domain. It
   must match exactly.

   ```text
   https://notes.example.com/api/auth/callback/google
   ```

6. **Copy the two values**

   Select **Create**. Copy the client ID and the client secret.

The app asks Google only for `openid`, `email` and `profile`. Google does not need
to review an app for these.

## Give the client to your server

Run these commands in the `tidynotebook` folder.

1. **Save the secret in a file**

   The first command waits for you. Paste the client secret, press
   <kbd>Enter</kbd>, then <kbd>Ctrl + D</kbd>.

   ```bash
   sudo sh -c 'cat > data/secrets/google_client_secret'
   sudo chown 10001:10001 data/secrets/google_client_secret
   sudo chmod 600 data/secrets/google_client_secret
   ```

2. **Add two lines to `.env`**

   Put your own client ID in the first line.

   ```dotenv
   TIDYNOTEBOOK_GOOGLE_CLIENT_ID=1234-abcd.apps.googleusercontent.com
   TIDYNOTEBOOK_GOOGLE_CLIENT_SECRET_FILE=/secrets/google_client_secret
   ```

3. **Start the app again**

   ```bash
   docker compose --profile https up -d
   ```

   If you use your own proxy, leave out `--profile https`.

4. **Test it**

   Open the sign-in page in a private window and select **Continue with Google**.

## Who can sign in

- **A person with an account** can use Google when it has the same email
  address. The password still works.
- **A new person** gets an account only if you
  [let anybody sign up](open-sign-up.md). If not, the person must first accept an
  invitation with a password. After that, Google works too.
- **A person who did not finish the sign-up** must first open the link in the
  sign-up message.
- **A disabled account** cannot sign in with Google. A locked account stays
  locked.

Google must say that the email address is verified. The server keeps the name,
the email address and the ID of the Google account. It keeps no key to the
Google account.

## Show the account on the button

Google has a second button that shows the name and the picture of the person, for
example **Continue as Alex**. It is off by default.

With this button, the browser of each visitor to the sign-in page loads a script
from Google. Google then sees the visitor, also when the visitor does not use
Google to sign in. Say this in your privacy notice before you turn it on.

1. **Permit your address at Google**

   In the Google Cloud console, open your client. Below **Authorized JavaScript
   origins**, add the address of your app, such as `https://notes.example.com`.
   Then save.

2. **Turn the button on**

   Add this line to `.env`, and start the app again.

   ```dotenv
   TIDYNOTEBOOK_GOOGLE_ACCOUNT_BUTTON=true
   ```

The button shows only in some browsers, such as Chrome and Edge on a computer. It
shows a name only to a person who used Google on your server before. All other
people see the usual button. The app opens no pop-up window by itself.

## Turn it off

Remove the lines that start with `TIDYNOTEBOOK_GOOGLE` from `.env`, and start the
app again. A person who used only Google can select **Forgot password** on the
sign-in page to set a password. You can then delete the client at Google.

## If something goes wrong

<details>
<summary>“This installation takes new accounts by invitation”</summary>

The person has no account. [Send an invitation](accounts.md#invite-a-person), or
[let anybody sign up](open-sign-up.md).

</details>

<details>
<summary>“Google did not confirm this email address”</summary>

The person must confirm the address at Google, or sign in with the password.

</details>

<details>
<summary>“Google cannot sign in to it yet”</summary>

The account exists, but its email address is not confirmed. The person must open
the link in the sign-up message, or use the password.

</details>

<details>
<summary>“The sign-in with Google did not finish”</summary>

The return address at Google must be the value of `TIDYNOTEBOOK_ORIGIN` and then
`/api/auth/callback/google`. Look for a different domain, `http` in place of
`https`, or a slash at the end.

</details>

<details>
<summary>“This access request is not valid” or “cannot open”</summary>

The request of an AI agent works for 10 minutes. Go back to the agent and connect
again.

</details>

<details>
<summary>The button with the name shows an error, or does not show</summary>

**Authorized JavaScript origins** at Google must have exactly the value of
`TIDYNOTEBOOK_ORIGIN`. If a browser extension stops the script of Google, the page
keeps the usual button.

</details>

<details>
<summary>The app does not start</summary>

The client ID and the secret must both be there, and the client ID must end with
`.apps.googleusercontent.com`. The log names the wrong setting:

```bash
docker compose logs app
```

</details>
