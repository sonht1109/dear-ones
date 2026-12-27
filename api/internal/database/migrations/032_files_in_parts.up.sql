-- The server stops before this step if there are files in the old format.
ALTER TABLE vault_files
    DROP COLUMN storage_token,
    ADD COLUMN entry_id UUID REFERENCES vault_entries(id) ON DELETE CASCADE,
    ADD COLUMN chunk_count INT NOT NULL,
    ADD COLUMN uploaded_chunks INT NOT NULL DEFAULT 0;

CREATE INDEX idx_vault_files_entry_id ON vault_files (entry_id);

-- Files to remove from the storage. The trigger also sees rows that a cascade deletes.
CREATE TABLE deleted_files (
    id              BIGSERIAL PRIMARY KEY,
    storage_path    TEXT NOT NULL,
    storage_backend TEXT NOT NULL,
    chunk_count     INT NOT NULL,
    deleted_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE FUNCTION remember_deleted_file() RETURNS trigger AS $$
BEGIN
    INSERT INTO deleted_files (storage_path, storage_backend, chunk_count)
    VALUES (OLD.storage_path, OLD.storage_backend, OLD.chunk_count);
    RETURN NULL;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER vault_files_deleted
    AFTER DELETE ON vault_files
    FOR EACH ROW EXECUTE FUNCTION remember_deleted_file();

-- This default hid the value from the environment.
DELETE FROM system_config WHERE key = 'max_file_size_mb' AND value = '200';
