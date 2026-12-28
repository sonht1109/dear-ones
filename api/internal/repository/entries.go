package repository

import (
	"context"
	"database/sql"

	"github.com/jmoiron/sqlx"
	"github.com/sonht1109/dear-ones/api/internal/models"
)

type EntryRepo struct {
	db *sqlx.DB
}

func (r *EntryRepo) inTx(ctx context.Context, fn func(tx *sqlx.Tx) error) error {
	tx, err := r.db.BeginTxx(ctx, nil)
	if err != nil {
		return err
	}
	defer tx.Rollback() //nolint:errcheck
	if err := fn(tx); err != nil {
		return err
	}
	return tx.Commit()
}

func (r *EntryRepo) Create(ctx context.Context, e *models.VaultEntry, fileIDs []string) error {
	return r.inTx(ctx, func(tx *sqlx.Tx) error {
		_, err := tx.NamedExecContext(ctx, `
			INSERT INTO vault_entries (id, vault_id, entry_type, title, encrypted_data, is_favorite, sort_order)
			VALUES (:id, :vault_id, :entry_type, :title, :encrypted_data, :is_favorite, :sort_order)`, e)
		if err != nil {
			return err
		}
		return setEntryFiles(ctx, tx, e.VaultID, e.ID, fileIDs)
	})
}

func (r *EntryRepo) GetByID(ctx context.Context, id string) (*models.VaultEntry, error) {
	var e models.VaultEntry
	err := r.db.GetContext(ctx, &e, `SELECT * FROM vault_entries WHERE id = $1`, id)
	if err == sql.ErrNoRows {
		return nil, nil
	}
	return &e, err
}

func (r *EntryRepo) GetByIDAndVault(ctx context.Context, id, vaultID string) (*models.VaultEntry, error) {
	var e models.VaultEntry
	err := r.db.GetContext(ctx, &e,
		`SELECT * FROM vault_entries WHERE id = $1 AND vault_id = $2`, id, vaultID)
	if err == sql.ErrNoRows {
		return nil, nil
	}
	return &e, err
}

func (r *EntryRepo) ListByVault(ctx context.Context, vaultID string) ([]*models.VaultEntry, error) {
	entries := make([]*models.VaultEntry, 0)
	err := r.db.SelectContext(ctx, &entries, `
		SELECT * FROM vault_entries
		WHERE vault_id = $1
		ORDER BY is_favorite DESC, sort_order ASC, created_at DESC`, vaultID)
	return entries, err
}

// Update saves the entry. A nil oldVersion keeps the history as it is, and nil fileIDs keeps the files.
func (r *EntryRepo) Update(ctx context.Context, e *models.VaultEntry, oldVersion *models.VaultEntryVersion, fileIDs *[]string) error {
	return r.inTx(ctx, func(tx *sqlx.Tx) error {
		if oldVersion != nil {
			if err := saveVersion(ctx, tx, oldVersion); err != nil {
				return err
			}
		}
		_, err := tx.NamedExecContext(ctx, `
			UPDATE vault_entries SET
				title = :title,
				encrypted_data = :encrypted_data,
				is_favorite = :is_favorite,
				sort_order = :sort_order,
				updated_at = NOW()
			WHERE id = :id AND vault_id = :vault_id`, e)
		if err != nil || fileIDs == nil {
			return err
		}
		return setEntryFiles(ctx, tx, e.VaultID, e.ID, *fileIDs)
	})
}

func (r *EntryRepo) Delete(ctx context.Context, id, vaultID string) error {
	_, err := r.db.ExecContext(ctx,
		`DELETE FROM vault_entries WHERE id = $1 AND vault_id = $2`, id, vaultID)
	return err
}

func (r *EntryRepo) BulkDelete(ctx context.Context, ids []string, vaultID string) error {
	if len(ids) == 0 {
		return nil
	}
	query, args, err := sqlx.In(`DELETE FROM vault_entries WHERE id IN (?) AND vault_id = ?`, ids, vaultID)
	if err != nil {
		return err
	}
	_, err = r.db.ExecContext(ctx, r.db.Rebind(query), args...)
	return err
}

func (r *EntryRepo) Count(ctx context.Context) (int, error) {
	var count int
	err := r.db.GetContext(ctx, &count, `SELECT COUNT(*) FROM vault_entries`)
	return count, err
}

func saveVersion(ctx context.Context, tx *sqlx.Tx, v *models.VaultEntryVersion) error {
	_, err := tx.NamedExecContext(ctx, `
		INSERT INTO vault_entry_versions (id, entry_id, encrypted_data)
		VALUES (:id, :entry_id, :encrypted_data)`, v)
	if err != nil {
		return err
	}
	// Keep only the last 10 versions
	_, err = tx.ExecContext(ctx, `
		DELETE FROM vault_entry_versions
		WHERE entry_id = $1
		  AND id NOT IN (
			SELECT id FROM vault_entry_versions
			WHERE entry_id = $1
			ORDER BY created_at DESC
			LIMIT 10
		  )`, v.EntryID)
	return err
}

func (r *EntryRepo) GetVersions(ctx context.Context, entryID string) ([]*models.VaultEntryVersion, error) {
	versions := make([]*models.VaultEntryVersion, 0)
	err := r.db.SelectContext(ctx, &versions, `
		SELECT * FROM vault_entry_versions
		WHERE entry_id = $1
		ORDER BY created_at DESC
		LIMIT 10`, entryID)
	return versions, err
}
