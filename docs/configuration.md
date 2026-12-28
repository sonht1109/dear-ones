# Configuration

Set the values in `.env`, then run `docker compose up -d`. The file [.env.example](../.env.example) lists all of them.

## Sign-up

`DO_REGISTRATION_MODE` controls who can make an account:

| Mode | Result |
|---|---|
| `invite` (default) | A person needs an invite code from the admin |
| `open` | Everybody who can open the page can sign up |
| `closed` | No new accounts |

The admin can also change the mode in the admin panel. After a restart, the value from `.env` applies again.

The first account is always possible, and it becomes the admin. If `DO_ADMIN_EMAIL` is set, the first account must use that address.

## Plans

Each user has the Free or the Plus plan. The admin can change the limits of both plans in the admin panel, under **System Configuration**. An empty field means no limit. For a server without limits, clear all fields of the Free plan. The default values are:

| | Free | Plus |
|---|---|---|
| Vaults | 1 | No limit |
| Beneficiaries | 1 | No limit |
| Files | None | 100 MB for each file, 5 GB in total |

- The admin selects a plan for each new invite code. Without an invite code, a new user gets the Free plan.
- A user on the Free plan can ask for an upgrade under **Settings > Account**. The admins get an email, and approve or decline the request in the user list.
- Admins have no plan limits. The limit for one file from `DO_MAX_FILE_SIZE_MB` or the admin panel applies to all users.
- Accounts from versions without plans have the Plus plan.
- A smaller plan stops only new items. The user keeps all vaults, beneficiaries and files, and the delivery still works.

## Database

These values set up the PostgreSQL container. The app uses the same values to connect.

| Variable | Default | Value |
|---|---|---|
| `POSTGRES_USER` | `dearonesadmin` | The username |
| `POSTGRES_PASSWORD` | none | The password. Use only letters and numbers, because it becomes part of an address. |
| `POSTGRES_DB` | `dearones` | The database name |
| `POSTGRES_PORT` | `5433` | The port on this computer for database tools |

Set the username, the password and the name before the first start. PostgreSQL reads them only when it makes a new database. You can change the port at any time.

To use a database tool, connect it to `127.0.0.1` and `POSTGRES_PORT`. Other computers cannot reach this port. From a different computer, use an SSH tunnel: `ssh -L 5433:127.0.0.1:5433 USER@SERVER`.

For a different setup, for example your own PostgreSQL server, put your changes in `docker-compose.override.yml`. Docker Compose reads this file automatically, and Git ignores it. Then set `DO_DB_URL` in `.env`.

## Attachments

Your browser encrypts each file before upload.

| Storage | Setting |
|---|---|
| Local disk (default) | `DO_STORAGE_BACKEND=local` |
| S3-compatible, for example AWS S3, MinIO, Backblaze B2 or Cloudflare R2 | `DO_STORAGE_BACKEND=s3` and the `DO_S3_*` values |

### S3 settings

Local disk needs no more settings. For S3, set all of these values:

| Variable | Value |
|---|---|
| `DO_STORAGE_BACKEND` | `s3` |
| `DO_S3_ENDPOINT` | The address of the storage, without the bucket name |
| `DO_S3_BUCKET` | The bucket name. Make the bucket first, because the app does not make it. |
| `DO_S3_REGION` | The region of the bucket |
| `DO_S3_ACCESS_KEY` | The access key ID |
| `DO_S3_SECRET_KEY` | The secret key |

Examples for the address and the region:

| Storage | `DO_S3_ENDPOINT` | `DO_S3_REGION` |
|---|---|---|
| AWS S3 | `https://s3.amazonaws.com` | For example `us-east-1` |
| Cloudflare R2 | `https://ACCOUNT_ID.r2.cloudflarestorage.com` | `auto` |
| Backblaze B2 | `https://s3.REGION.backblazeb2.com` | The same `REGION` |
| MinIO in the same Docker network | `http://minio:9000` | `us-east-1`, if you did not change it |

Use `http://` only in a private network. Use a private bucket, and an access key that can only read, write and delete files in this bucket.

If a value is missing, the server still starts, but uploads fail. Always run the storage test below.

### Limits and changes

You can add many files to each entry. `DO_MAX_FILE_SIZE_MB` sets the limit for one file. The default is 100 MB. You can also change these values in the admin panel. A value from the admin panel has priority.

After a change, select **Test storage** in the admin panel. The test writes, reads and deletes a small file, so it also finds a wrong bucket name or a missing permission.

- The browser sends each file in parts of 4 MB. If you use your own proxy, it must accept requests of at least 5 MB.
- If you delete an entry or a vault, the server deletes its files from the storage within about 10 minutes. If the storage does not answer, the server tries again later.
- The server deletes an uploaded file after one day if you did not save the entry.
- If you change from local disk to S3, new files go to S3. Old files stay on the local disk and still work. Keep the `file_data` volume, and keep the bucket if you change back.

## Email

The `DO_SMTP_*` values set the mail server. The admin can also set a mail server in the admin panel. If the panel has a host, the server uses all SMTP values from the panel, and none from `.env`. Use **Send test** after a change. The server does not send a password without encryption, so the TLS mode `none` works only for a mail server without a username.

The admin panel never shows a saved password. Leave the field blank to keep it.

**Email History** in the admin panel shows each email of the last 90 days: the recipient, the type, the time, and the error if it failed. It does not save the text of the emails, because they can have secret links. "Sent" means that the mail server accepted the email.

## Languages

The app and the emails are in English and Vietnamese. There is nothing to set in `.env`.

- The app uses the language of the browser at first. Each user can change it in **Settings**, and it is then the language of the account.
- Emails to a user are in the language of the account.
- For each recipient and trusted contact, you select the language of the emails. The first value is your own language.
- The app does not translate what you write: names, hints and entries.

## Proxy

The server counts requests for each client address, to stop people who try many passwords. A proxy must tell it this address with the header `X-Forwarded-For`. Caddy, nginx and Traefik can do this, see the examples in the `docker` folder.

`DO_TRUSTED_PROXIES` lists the proxies that the server believes. The default is this computer and the default networks of Docker (`127.0.0.0/8,::1,172.16.0.0/12`). Your value replaces the default, so keep these networks in it. Change it if:

- Your proxy runs on a different computer. Add its address, for example `192.168.1.5`.
- You use a service such as Cloudflare in front of your proxy. Add its published networks.
- Docker uses other networks on your computer. Add them.

Do not open the port of the app to a network without a proxy. With some Docker versions, for example Docker Desktop, all direct clients then look like Docker itself, and a client can send a false address.

If a proxy is missing in the list, all its users count as one client. The limits then become active too early, but nobody can get around them.

## Name

The admin can change the name and the color in the admin panel. `DO_APP_NAME` changes only the name in emails.

`DO_SOURCE_URL` sets the source code link in the footer. Build the web app again after you change it.
