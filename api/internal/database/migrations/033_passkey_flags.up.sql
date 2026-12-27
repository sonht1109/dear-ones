-- NULL means that the value is not known yet. The next login with the passkey saves it.
ALTER TABLE passkeys ADD COLUMN backup_eligible BOOLEAN;
ALTER TABLE passkeys ADD COLUMN backup_state BOOLEAN;
