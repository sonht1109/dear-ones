# Backup and restore

The scripts work with the Docker Compose setup. The services must run.

## Make a backup

```bash
./docker/backup.sh /path/to/backups
```

The script saves the database and the local attachments in one `.tar.gz` file. It deletes its own backups in this folder after 30 days.

The script does **not** save these items:

- **The `.env` file.** Keep a copy in a different safe place. Without `PSVAULT_ENCRYPTION_PEPPER`, nobody can log in.
- **Attachments in S3.** Use the versioning or replication of your storage provider.

Vault contents in the backup are encrypted. But names, email addresses, vault titles, hints and the SMTP and S3 passwords from the admin panel are not. Keep the backup private.

## Restore

```bash
./docker/restore.sh /path/to/dearones_backup_20270101_030000.tar.gz
```

This replaces all current data. If the database step fails, the old database stays as it was. In that case, start the app again with `docker compose up -d`.

After a restore, look at the check-in date of each account. An old backup has old dates, and the switch can start early. Check in immediately.
