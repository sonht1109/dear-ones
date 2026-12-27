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

You can add many files to each entry. `PSVAULT_MAX_FILE_SIZE_MB` sets the limit for one file. The default is 100 MB. You can also change these values in the admin panel. A value from the admin panel has priority.

After a change, select **Test storage** in the admin panel. The test writes, reads and deletes a small file, so it also finds a wrong bucket name or a missing permission.

- The browser sends each file in parts of 4 MB. If you use your own proxy, it must accept requests of at least 5 MB.
- If you delete an entry or a vault, the server deletes its files from the storage within about 10 minutes. If the storage does not answer, the server tries again later.
- The server deletes an uploaded file after one day if you did not save the entry.
- If you change from local disk to S3, new files go to S3. Old files stay on the local disk and still work. Keep the `file_data` volume, and keep the bucket if you change back.

## Name

The admin can change the name and the color in the admin panel. `PSVAULT_APP_NAME` changes only the name in emails.

`PSVAULT_SOURCE_URL` sets the source code link in the footer. Build the web app again after you change it.
