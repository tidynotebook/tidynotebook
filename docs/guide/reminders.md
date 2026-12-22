# Turn on reminders

Let the app send notifications to browsers, also when the app is closed.
Reminders through services such as Slack or Telegram work without this page.

## Before you start

- Your server has [HTTPS](domain.md). Browsers permit notifications only there.
- The server can reach the internet. The makers of the browsers deliver the
  notifications.

## Turn on browser notifications

The app needs a pair of keys. They prove to the browser that a notification comes
from your server.

1. **Download the script that makes the keys**

   Run this in the `tidynotebook` folder.

   ```bash
   curl -fsSLO https://raw.githubusercontent.com/tidynotebook/tidynotebook/main/tools/ops/create-secrets.sh
   ```

2. **Make the keys**

   ```bash
   sudo bash create-secrets.sh --push-keys "$PWD/data/secrets"
   ```

   The script writes two files into `data/secrets`. It never replaces a key that
   exists.

3. **Show the public key**

   ```bash
   sudo cat data/secrets/push_vapid_public_key
   ```

4. **Add the keys to `.env`**

   Paste the public key in the first line. In the last line, put your own email
   address. The makers of the browsers use it if there is a problem with your
   server.

   ```dotenv
   TIDYNOTEBOOK_PUSH_VAPID_PUBLIC_KEY=your-public-key
   TIDYNOTEBOOK_PUSH_VAPID_PRIVATE_KEY_FILE=/secrets/push_vapid_private_key
   TIDYNOTEBOOK_PUSH_SUBJECT=mailto:you@example.com
   ```

5. **Start the app again**

   ```bash
   docker compose --profile https up -d
   ```

   If you use your own proxy, leave out `--profile https`.

6. **Send a test**

   In the app, open **Settings**, then **Notifications**. Add this browser, and
   send a test. See [Get a reminder](tasks.md#get-a-reminder).

Keep the two keys. If you make new ones, each person must add their browsers
again.

## Use a service on your own network

By default, the app sends reminders only to public addresses. To use your own
Bark, Gotify, ntfy or webhook server on a private address, name its host in
`.env`:

```dotenv
TIDYNOTEBOOK_NOTIFY_PRIVATE_HOSTS=ntfy.home.example.com
```

Separate more than one name with commas. Then start the app again. The service
needs HTTPS with a certificate that the server trusts. The app does not follow
a redirect to another address.

## If something goes wrong

<details>
<summary>The app does not offer “This browser”</summary>

All three lines must be in `.env`, and the address of the app must start with
`https`. The log names a wrong value:

```bash
docker compose logs app
```

</details>

<details>
<summary>Reminders are late or do not arrive</summary>

Open `/health/reminders` at the address of your server. If it answers with an
error, look in the log. See [Monitor the server](operations.md).

A reminder that cannot be sent stops 12 hours after its time.

</details>
