package repository

import (
	"context"
	"database/sql"
	"errors"
	"time"

	"github.com/jmoiron/sqlx"
	"github.com/lib/pq"
	"github.com/sonht1109/dear-ones/api/internal/models"
)

// ErrFileNotReady means that a file is missing, incomplete or part of another entry.
var ErrFileNotReady = errors.New("file is not ready")

type FileRepo struct {
	db *sqlx.DB
}

const sizeOfFilesByUser = `SELECT COALESCE(SUM(size_bytes), 0) FROM vault_files WHERE user_id = $1`

// CreateWithinLimit saves the file only if all files of the user together stay within maxBytes.
func (r *FileRepo) CreateWithinLimit(ctx context.Context, f *models.VaultFile, maxBytes int64) error {
	return insertWithinLimit(ctx, r.db, f.UserID, sizeOfFilesByUser, f.SizeBytes, maxBytes, func(db sqlx.ExtContext) error {
		_, err := sqlx.NamedExecContext(ctx, db, `
			INSERT INTO vault_files (id, user_id, vault_id, storage_path, storage_backend, size_bytes, chunk_count, uploaded_chunks)
			VALUES (:id, :user_id, :vault_id, :storage_path, :storage_backend, :size_bytes, :chunk_count, :uploaded_chunks)`, f)
		return err
	})
}

func (r *FileRepo) GetByID(ctx context.Context, id string) (*models.VaultFile, error) {
	var f models.VaultFile
	err := r.db.GetContext(ctx, &f, `SELECT * FROM vault_files WHERE id = $1`, id)
	if err == sql.ErrNoRows {
		return nil, nil
	}
	return &f, err
}

func (r *FileRepo) SetUploadedChunks(ctx context.Context, id string, n int) error {
	_, err := r.db.ExecContext(ctx,
		`UPDATE vault_files SET uploaded_chunks = GREATEST(uploaded_chunks, $2) WHERE id = $1`, id, n)
	return err
}

func (r *FileRepo) Delete(ctx context.Context, id string) error {
	_, err := r.db.ExecContext(ctx, `DELETE FROM vault_files WHERE id = $1`, id)
	return err
}

// ListByVault returns the files that belong to an entry of the vault.
func (r *FileRepo) ListByVault(ctx context.Context, vaultID string) ([]*models.VaultFile, error) {
	files := make([]*models.VaultFile, 0)
	err := r.db.SelectContext(ctx, &files,
		`SELECT * FROM vault_files WHERE vault_id = $1 AND entry_id IS NOT NULL ORDER BY created_at DESC`, vaultID)
	return files, err
}

func (r *FileRepo) TotalSize(ctx context.Context) (int64, error) {
	var total int64
	err := r.db.GetContext(ctx, &total, `SELECT COALESCE(SUM(size_bytes), 0) FROM vault_files`)
	return total, err
}

func (r *FileRepo) SizeByUser(ctx context.Context, userID string) (int64, error) {
	var total int64
	err := r.db.GetContext(ctx, &total, sizeOfFilesByUser, userID)
	return total, err
}

// DeleteUnused removes files that no entry uses, for example after a canceled form.
func (r *FileRepo) DeleteUnused(ctx context.Context, before time.Time) error {
	_, err := r.db.ExecContext(ctx,
		`DELETE FROM vault_files WHERE entry_id IS NULL AND created_at < $1`, before)
	return err
}

func (r *FileRepo) ListDeleted(ctx context.Context, afterID int64, limit int) ([]*models.DeletedFile, error) {
	var files []*models.DeletedFile
	err := r.db.SelectContext(ctx, &files,
		`SELECT * FROM deleted_files WHERE id > $1 ORDER BY id LIMIT $2`, afterID, limit)
	return files, err
}

func (r *FileRepo) ForgetDeleted(ctx context.Context, id int64) error {
	_, err := r.db.ExecContext(ctx, `DELETE FROM deleted_files WHERE id = $1`, id)
	return err
}

// setEntryFiles makes ids the exact list of files of the entry and deletes the others.
func setEntryFiles(ctx context.Context, tx *sqlx.Tx, vaultID, entryID string, ids []string) error {
	if ids == nil {
		ids = []string{}
	}
	unique := make(map[string]bool, len(ids))
	for _, id := range ids {
		unique[id] = true
	}
	res, err := tx.ExecContext(ctx, `
		UPDATE vault_files SET entry_id = $1
		WHERE id = ANY($2::uuid[]) AND vault_id = $3
		  AND (entry_id IS NULL OR entry_id = $1)
		  AND uploaded_chunks = chunk_count`, entryID, pq.Array(ids), vaultID)
	if err != nil {
		return err
	}
	if n, err := res.RowsAffected(); err != nil {
		return err
	} else if int(n) != len(unique) {
		return ErrFileNotReady
	}
	_, err = tx.ExecContext(ctx,
		`DELETE FROM vault_files WHERE entry_id = $1 AND NOT (id = ANY($2::uuid[]))`, entryID, pq.Array(ids))
	return err
}
