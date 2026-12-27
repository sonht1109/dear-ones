# Configuration

Set the values in `.env`, then run `docker compose up -d`. The file [.env.example](../.env.example) lists all of them.

## Sign-up

`PSVAULT_REGISTRATION_MODE` controls who can make an account:

| Mode | Result |
|---|---|
| `invite` (default) | A person needs an invite code from the admin |
| `open` | Everybody who can open the page can sign up |
| `closed` | No new accounts |

The admin can also change the mode in the admin panel. After a restart, the value from `.env` applies again.

The first account is always possible, and it becomes the admin. If `PSVAULT_ADMIN_EMAIL` is set, the first account must use that address.

## Attachments

Your browser encrypts each file before upload.

| Storage | Setting |
|---|---|
| Local disk (default) | `PSVAULT_STORAGE_BACKEND=local` |
| S3-compatible, for example AWS S3, MinIO, Backblaze B2 or Cloudflare R2 | `PSVAULT_STORAGE_BACKEND=s3` and the `PSVAULT_S3_*` values |

Use a private bucket, and an access key that can use only this bucket.

At this time, an upload fails if the file is larger than about 120 KB. See [known limits](security.md#known-limits).

## Name

The admin can change the name and the color in the admin panel. `PSVAULT_APP_NAME` changes only the name in emails.

`PSVAULT_SOURCE_URL` sets the source code link in the footer. Build the web app again after you change it.
