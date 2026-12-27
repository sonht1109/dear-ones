# Installation

## Before you start

You need:

- Docker with Docker Compose
- An SMTP account. Reminders and vault links go by email, so email must work.
- A domain with HTTPS, if you use the app from other devices

Use a current version of Chrome, Edge, Firefox or Safari.

## Install

1. Get the code:

   ```bash
   git clone https://github.com/sonht1109/dear-ones.git
   cd dear-ones
   cp .env.example .env
   ```

2. Set these values in `.env`:

   | Variable | Value |
   |---|---|
   | `DO_BASE_URL` | The public address, for example `https://vault.example.com` |
   | `DO_JWT_SECRET` | A random value from `openssl rand -hex 32` |
   | `DO_ENCRYPTION_PEPPER` | A second random value from `openssl rand -hex 32` |
   | `POSTGRES_PASSWORD` | A random value from `openssl rand -hex 32` |
   | `DO_DB_URL` | Put the same database password in this address |
   | `DO_ADMIN_EMAIL` | The email of the first account |
   | `DO_SMTP_*` | Your email server |

3. Start it:

   ```bash
   docker compose up -d --build
   ```

4. Open the app and make the first account. It becomes the admin. You do not need an invite for it.

5. Run the email test in the admin panel. Then run **Test your switch** in the settings.

**Keep a copy of `.env` in a safe place.** If you lose `DO_ENCRYPTION_PEPPER`, nobody can log in.

## HTTPS

The app listens on `127.0.0.1:3000`. Put a reverse proxy with HTTPS in front of it, and send all traffic to this port. The web app sends API calls to the API itself.

Do not use the app with plain HTTP over a network. The browser blocks its encryption functions there.

If the proxy runs on a different computer, set `DO_WEB_BIND=0.0.0.0` and block the port for all others in your firewall. Also add the address of the proxy to `DO_TRUSTED_PROXIES`, see [Configuration](configuration.md#proxy).

The files `Caddyfile`, `nginx.conf` and `traefik.yml` in the `docker` folder are examples for a proxy that runs in the same Docker network.

## If you used P.S. Vault

Dear Ones cannot use a P.S. Vault database, because the login works differently. It stops at the start and does not change that database. Install Dear Ones with an empty database.

## Update

1. [Make a backup](backup.md).
2. Get the new version and start it:

   ```bash
   git pull
   docker compose up -d --build
   ```

The database updates itself at the start.

### Settings with the old name

All settings now start with `DO_` and not with `PSVAULT_`. The server does not start if it finds an old name. Change your `.env` once:

```bash
sed -i 's/PSVAULT_/DO_/' .env
```

`DO_JWT_SECRET` must have 32 characters or more. You can change it at any time. All users must then log in again. Do not change `DO_ENCRYPTION_PEPPER`.
