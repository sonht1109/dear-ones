DROP TRIGGER vault_files_deleted ON vault_files;
DROP FUNCTION remember_deleted_file();
DROP TABLE deleted_files;

DELETE FROM vault_files;
ALTER TABLE vault_files
    DROP COLUMN entry_id,
    DROP COLUMN chunk_count,
    DROP COLUMN uploaded_chunks,
    ADD COLUMN storage_token TEXT NOT NULL UNIQUE;
