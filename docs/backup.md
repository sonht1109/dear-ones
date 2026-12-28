# Backup and restore

The scripts work with the Docker Compose setup. The services must run.

## Make a backup

```bash
./docker/backup.sh /path/to/backups
```

The script saves the database and the local attachments in one `.tar.gz` file. It deletes its own backups in this folder after 30 days.

The script does **not** save these items:

- **The `.env` file.** Keep a copy in a different safe place. Without `DO_ENCRYPTION_PEPPER`, nobody can log in.
- **Attachments in S3.** Use the versioning or replication of your storage provider.

Vault contents in the backup are encrypted. The SMTP and S3 passwords from the admin panel are also encrypted, with a key from `DO_ENCRYPTION_PEPPER`. But names, email addresses, vault titles and hints are not. Keep the backup private.

## Restore

```bash
./docker/restore.sh /path/to/dearones_backup_20270101_030000.tar.gz
```

This replaces all current data. If the database step fails, the old database stays as it was. In that case, start the app again with `docker compose up -d`.

## Your own PostgreSQL server

If you turn off the `db` container in `docker-compose.override.yml`, both scripts stop with an error and change nothing. Make these backups yourself:

```bash
umask 077

# Database, if PostgreSQL runs in a container
docker exec CONTAINER pg_dump --no-owner -U USER -d DBNAME > database.sql

# Database, if PostgreSQL runs on a server. The version of pg_dump must not be older than the server.
pg_dump --no-owner -h HOST -U USER -d DBNAME > database.sql

# Attachments on the local disk. For S3, copy the bucket instead.
docker compose exec -T api tar -C /data/files -cf - . > files.tar
```

Keep the files on a different computer, together with a copy of `.env`.

## After a restore

Look at the check-in date of each account. An old backup has old dates, and the switch can start early. Check in immediately.
