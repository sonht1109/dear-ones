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

## Attachments

Your browser encrypts each file before upload.

| Storage | Setting |
|---|---|
| Local disk (default) | `DO_STORAGE_BACKEND=local` |
| S3-compatible, for example AWS S3, MinIO, Backblaze B2 or Cloudflare R2 | `DO_STORAGE_BACKEND=s3` and the `DO_S3_*` values |

Use a private bucket, and an access key that can use only this bucket.

You can add many files to each entry. `DO_MAX_FILE_SIZE_MB` sets the limit for one file. The default is 100 MB. You can also change these values in the admin panel. A value from the admin panel has priority.

After a change, select **Test storage** in the admin panel. The test writes, reads and deletes a small file, so it also finds a wrong bucket name or a missing permission.

- The browser sends each file in parts of 4 MB. If you use your own proxy, it must accept requests of at least 5 MB.
- If you delete an entry or a vault, the server deletes its files from the storage within about 10 minutes. If the storage does not answer, the server tries again later.
- The server deletes an uploaded file after one day if you did not save the entry.
- If you change from local disk to S3, new files go to S3. Old files stay on the local disk and still work. Keep the `file_data` volume, and keep the bucket if you change back.

## Email

The `DO_SMTP_*` values set the mail server. The admin can also set a mail server in the admin panel. If the panel has a host, the server uses all SMTP values from the panel, and none from `.env`. Use **Send test** after a change. The server does not send a password without encryption, so the TLS mode `none` works only for a mail server without a username.

The admin panel never shows a saved password. Leave the field blank to keep it.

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
