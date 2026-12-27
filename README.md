# Dear Ones

**Your final message, safely delivered.**

Dear Ones is a vault for the people that you love. You put passwords, accounts, letters and files in it. You check in from time to time. If you stop, the vault goes to the people that you chose.

You run it on your own server.

> Dear Ones is a personal tool. It does not replace a legal will.

## How it works

1. You make a vault and add entries. Your browser encrypts them before upload.
2. You add recipients. The app suggests a different access key for each person and vault: six random words. You give the key to that person, for example on paper.
3. You check in at the interval that you set, from 1 to 365 days.
4. If you miss a check-in, you get three reminders. Then the switch starts.
5. You can still stop it during the abort window.
6. Each recipient gets an email with a private link, and opens the vault with the access key. A recipient does not need an account.

## Features

- Entries: logins, notes, documents, contacts, bank accounts, cards, identity documents, crypto wallets and custom entries
- Encrypted attachments: add many files to any entry, up to 100 MB each (you can change the limit). They are on the local disk or in S3-compatible storage.
- Version history, tags, favorites, and a preview of what the recipient sees
- A different access key and hint for each recipient and vault. The app refuses keys that are easy to guess.
- Trusted contacts, who get a warning and can stop a false alarm
- Pause with an automatic restart
- Two-factor login (TOTP) with backup codes, passkeys, and a recovery key
- Admin panel: users, invites, email, storage, branding and audit log

## Quick start

You need Docker with Docker Compose, and an SMTP account for email.

```bash
git clone https://github.com/sonht1109/dear-ones.git
cd dear-ones
cp .env.example .env    # then set your values
docker compose up -d --build
```

Open `http://localhost:3000` and make the first account. This account is the admin.

Read the [installation guide](docs/installation.md) before you put real data in the vault.

## Documents

- [Installation, HTTPS and updates](docs/installation.md)
- [Configuration](docs/configuration.md)
- [Backup and restore](docs/backup.md)
- [Security and known limits](docs/security.md)

## Development

The API uses Go and PostgreSQL (`api`). The web app uses Next.js (`web`).

```bash
cd web && npm ci && npm run typecheck && npm test && npm run build   # tests need Node 24
cd api && go vet ./... && go test ./...
```

The database tests are skipped if `DO_TEST_DB_URL` is not set. It must point to an empty PostgreSQL database.

Some internal names still start with `psvault`, for example the containers and the database. This makes it easier to take fixes from the original project. All settings start with `DO_`.

## License and origin

Dear Ones is a modified version of [P.S. Vault](https://github.com/anieto/ps-vault) by anieto. The changes started on 2026-12-27. The author of P.S. Vault does not endorse or support this version.

Main changes: a new name and logo, web only (no mobile apps or push service), no death reports, no import from password managers, a login that never sends the password to the server, stronger access keys with a hint for each vault, a safer timer and delivery, and fixes for pause, sign-up, account recovery and backup.

The license is the [GNU Affero General Public License v3.0](LICENSE). If you change the code and other people use your server, you must give them the source code of your version. Set `DO_SOURCE_URL` to show the correct link in the footer.
