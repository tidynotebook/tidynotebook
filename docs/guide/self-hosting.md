# Install on your own server

Run your own copy of Tidy Notebook with Docker. All your notes stay on your
computer or server.

## Before you start

You need a computer or server that stays on, with
[Docker](https://docs.docker.com/get-started/get-docker/) installed. On a Mac or
Windows, install Docker Desktop. On Linux, install Docker Engine.

To check that Docker is ready, run this command. The version must be 2.24 or
later.

```bash
docker compose version
```

## Install

1. **Download and start the app**

   These commands make a folder, download one file into it, and start the app.

   ```bash
   mkdir tidynotebook
   cd tidynotebook
   curl -fsSLO https://github.com/tidynotebook/tidynotebook/releases/latest/download/compose.yaml
   docker compose up -d
   ```

   The first start downloads the app, so it can take a few minutes. After the
   last command ends, the app needs a few more seconds before it answers. Stay in
   this folder for all the next commands.

2. **Choose where you open the app**

   - **On this computer**

     Open `http://localhost:3000`. Go to step 3.

   - **From another computer or a phone**

     Tell the app its address first. Replace `192.168.1.20` with the IP address of
     your server.

     ```bash
     echo "TIDYNOTEBOOK_ORIGIN=http://192.168.1.20:3000" >> .env
     docker compose up -d
     ```

     Then open that address in your browser. The app now answers only at this
     address.

3. **Create your account**

   The app asks for a setup code. The code makes sure that only you can create
   the first account. This command shows it:

   ```bash
   docker compose logs app | grep 'setup code'
   ```

   Enter your email address, a password of at least 15 characters, and the code.
   Then select **Create account**.

> [!TIP]
> **Your server is ready.** You are the administrator, and you can write your
> first note.

## What to do next

- [Use your own domain](domain.md) - Open the app from anywhere, with HTTPS.
  Offline use and notifications need this.
- [Back up your notes](backup-and-restore.md) - Do this before you put real notes
  on the server.
- [Invite people](accounts.md) - Give your family or team an account.

## Everyday commands

Run these in the `tidynotebook` folder.

| Task             | Command                   |
| ---------------- | ------------------------- |
| Stop the app     | `docker compose down`     |
| Start it again   | `docker compose up -d`    |
| See its state    | `docker compose ps`       |
| See what it does | `docker compose logs app` |

## Where your data is

Your notes, images and passwords are in the `data` folder. They stay there when
you stop the app. Do not delete this folder.

Your settings are in the file `.env`, next to `compose.yaml`. You make this file
when you change your first setting. It can hold passwords, so permit only
yourself to read it:

```bash
chmod 600 .env
```

<details>
<summary>What is in the data folder?</summary>

- `data/postgres` holds the database, with the text of your notes.
- `data/storage` holds images and files.
- `data/secrets` holds the passwords and keys that the app made at the first
  start. The app never replaces a file here.
- `data/caddy` holds the HTTPS certificates, if you
  [use your own domain](domain.md).

If other people can get to the disk of the server, use an encrypted disk.

</details>

## If something goes wrong

<details>
<summary>The page does not open</summary>

Wait a few seconds and try again. Then look at the state of the app. It must say
**healthy**.

```bash
docker compose ps
```

If it does not, the log tells you the reason:

```bash
docker compose logs app
```

</details>

<details>
<summary>I see “This deployment does not serve the requested Host”</summary>

The address in your browser is not the address that the app knows. Do step 2
again, and use the exact address from your browser. For the app,
`http://localhost:3000` and `http://127.0.0.1:3000` are two different addresses.

If `.env` has more than one line with `TIDYNOTEBOOK_ORIGIN`, keep only the
correct one.

</details>

<details>
<summary>Port 3000 is already in use</summary>

Docker says **port is already allocated**. Choose another port, for example 3001:

```bash
echo "TIDYNOTEBOOK_PORT=3001" >> .env
docker compose up -d
```

Then open `http://localhost:3001`. If `.env` has a line with
`TIDYNOTEBOOK_ORIGIN`, change the port in that line too.

</details>

<details>
<summary>The command shows no setup code</summary>

The code shows only until the first account exists. If you have an account, sign
in. If not, wait a few seconds and run the command again.

</details>

<details>
<summary>The app does not accept my password</summary>

The password needs at least 15 characters. The app also refuses a password that
is on a public list of stolen passwords. Choose a new one that you use nowhere
else.

</details>

<details>
<summary>I forgot my password</summary>

Set a new one from the server. The command asks for the new password, and signs
the account out on all devices.

```bash
docker compose exec app node server/dist/cli/recover-account.js --email you@example.com
```

</details>

<details>
<summary>Can I create the first account from the terminal?</summary>

Yes. You do not need the setup code for this. The command asks for a password.

```bash
docker compose exec app node server/dist/cli/bootstrap.js --email you@example.com
```

</details>

<details>
<summary>Can I make sure that no other device reaches the app?</summary>

Yes. By default, the port is open to your network. This setting permits only the
server itself:

```bash
echo "TIDYNOTEBOOK_BIND_HOST=127.0.0.1" >> .env
docker compose up -d
```

</details>
