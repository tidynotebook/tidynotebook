# Use your own domain

Open Tidy Notebook at an address such as `notes.example.com`, from anywhere, with
HTTPS. HTTPS encrypts the connection, and the browser needs it for offline use
and for notifications.

## Before you start

- The app is [installed](self-hosting.md) on a server.
- You own a domain, and you can change its DNS records.
- The internet can reach ports 80 and 443 of the server. At home, you usually
  open these ports in your router.

## Set it up

1. **Point the domain at your server**

   Where you manage your domain, add an **A** record. The name is `notes`, and
   the value is the public IP address of your server.

2. **Tell the app its new address**

   Open the file `.env` in the `tidynotebook` folder, or make it. Add these lines
   with your own domain. If a line with `TIDYNOTEBOOK_ORIGIN` is there, replace
   it.

   ```dotenv
   TIDYNOTEBOOK_DOMAIN=notes.example.com
   TIDYNOTEBOOK_ORIGIN=https://notes.example.com
   TIDYNOTEBOOK_TRUSTED_PROXIES=uniquelocal
   ```

3. **Start the app with HTTPS**

   ```bash
   docker compose --profile https up -d
   ```

   This also starts Caddy, a small web server that gets the certificate for you.
   From now on, always include `--profile https` when you start or stop the app.

4. **Open your new address**

   Go to `https://notes.example.com` and sign in again. The app no longer answers
   at the old address.

> [!TIP]
> **Your domain works.** You can now open the app on every device, and
> [turn on reminders](reminders.md).

## Do you already have a reverse proxy?

A reverse proxy is a web server that takes the traffic for your apps, such as
nginx, Traefik or your own Caddy. If you have one, do not use
`--profile https`. Put only `TIDYNOTEBOOK_ORIGIN` and
`TIDYNOTEBOOK_TRUSTED_PROXIES` in `.env`, and send the traffic to port 3000.

Make sure that your proxy does these things:

- It keeps the original `Host` header. Caddy and Traefik do this. For nginx, you
  must set it.
- It permits WebSocket connections on `/api/sync/notices`, and keeps them open
  for more than one minute. Then changes show at once on your other devices.
  Without this, they show after about 15 seconds.
- Its IP address is in `TIDYNOTEBOOK_TRUSTED_PROXIES`. Use `uniquelocal` for all
  private addresses. Do this only if nothing but the proxy can reach port 3000.

If the proxy runs on the same server, add `TIDYNOTEBOOK_BIND_HOST=127.0.0.1` to
`.env`. Then nobody can go around the proxy.

<details>
<summary>An example for nginx</summary>

```nginx
server {
  listen 443 ssl;
  server_name notes.example.com;
  ssl_certificate /etc/ssl/notes.example.com.pem;
  ssl_certificate_key /etc/ssl/notes.example.com.key;
  client_max_body_size 0;

  location / {
    proxy_pass http://127.0.0.1:3000;
    proxy_http_version 1.1;
    proxy_set_header Host $host;
    proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
    proxy_set_header X-Forwarded-Proto $scheme;
    proxy_set_header Upgrade $http_upgrade;
    proxy_set_header Connection "upgrade";
    proxy_read_timeout 120s;
  }
}
```

</details>

## If something goes wrong

<details>
<summary>The browser shows a certificate warning, or no page</summary>

Caddy gets the certificate at the first start. It works only when the domain
points at your server, and when ports 80 and 443 are open. The log of Caddy says
what is wrong:

```bash
docker compose --profile https logs caddy
```

A new DNS record can need some time. Wait, then start the app again.

</details>

<details>
<summary>Port 80 or 443 is already in use</summary>

Another web server runs on this server. Use it as the
[reverse proxy](#do-you-already-have-a-reverse-proxy) for the app, or stop it.

</details>

<details>
<summary>I see “This deployment does not serve the requested Host”</summary>

The address in the browser must be exactly the value of `TIDYNOTEBOOK_ORIGIN`.
If you use your own proxy, it must also keep the original `Host` header.

</details>

<details>
<summary>Can the app answer at more than one address?</summary>

Yes. Put the other addresses in `TIDYNOTEBOOK_ADDITIONAL_ORIGINS`, separated by
commas. Write each one in full, and use `https` for all of them. The Caddy of
`compose.yaml` gets a certificate only for `TIDYNOTEBOOK_DOMAIN`, so use your own
proxy for the other addresses.

</details>
