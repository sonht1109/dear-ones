package repository

import (
	"context"
	"database/sql"
	"fmt"

	"github.com/jmoiron/sqlx"
	"github.com/sonht1109/dear-ones/api/internal/models"
)

type UserRepo struct {
	db *sqlx.DB
}

func (r *UserRepo) Create(ctx context.Context, u *models.User) error {
	query := `
		INSERT INTO users (
			id, email, display_name, password_hash,
			argon2_params, mek_salt, mek_envelope,
			email_verify_token, email_verify_expires, role, timezone, language, plan
		) VALUES (
			:id, :email, :display_name, :password_hash,
			:argon2_params, :mek_salt, :mek_envelope,
			:email_verify_token, :email_verify_expires, :role, :timezone, :language, :plan
		)`
	_, err := r.db.NamedExecContext(ctx, query, u)
	return err
}

func (r *UserRepo) GetByID(ctx context.Context, id string) (*models.User, error) {
	var u models.User
	err := r.db.GetContext(ctx, &u, `SELECT * FROM users WHERE id = $1`, id)
	if err == sql.ErrNoRows {
		return nil, nil
	}
	return &u, err
}

func (r *UserRepo) GetByEmail(ctx context.Context, email string) (*models.User, error) {
	var u models.User
	err := r.db.GetContext(ctx, &u, `SELECT * FROM users WHERE email = $1`, email)
	if err == sql.ErrNoRows {
		return nil, nil
	}
	return &u, err
}

func (r *UserRepo) GetByVerifyToken(ctx context.Context, token string) (*models.User, error) {
	var u models.User
	err := r.db.GetContext(ctx, &u,
		`SELECT * FROM users WHERE email_verify_token = $1 AND email_verify_expires > NOW()`, token)
	if err == sql.ErrNoRows {
		return nil, nil
	}
	return &u, err
}

func (r *UserRepo) UpdateDisplayName(ctx context.Context, id, name string) error {
	_, err := r.db.ExecContext(ctx, `UPDATE users SET display_name = $2, updated_at = NOW() WHERE id = $1`, id, name)
	return err
}

func (r *UserRepo) UpdateTimezone(ctx context.Context, id, timezone string) error {
	_, err := r.db.ExecContext(ctx, `UPDATE users SET timezone = $2, updated_at = NOW() WHERE id = $1`, id, timezone)
	return err
}

func (r *UserRepo) UpdateLanguage(ctx context.Context, id, language string) error {
	_, err := r.db.ExecContext(ctx, `UPDATE users SET language = $2, updated_at = NOW() WHERE id = $1`, id, language)
	return err
}

func (r *UserRepo) Delete(ctx context.Context, id string) error {
	tx, err := r.db.BeginTxx(ctx, nil)
	if err != nil {
		return err
	}
	defer tx.Rollback() //nolint:errcheck
	// These tables keep their rows when a user is deleted, but the rows have personal data.
	for _, query := range []string{
		`DELETE FROM audit_log WHERE user_id = $1`,
		`DELETE FROM email_history WHERE LOWER(to_email) IN (
			SELECT LOWER(email) FROM users WHERE id = $1
			UNION SELECT LOWER(email) FROM beneficiaries WHERE user_id = $1
			UNION SELECT LOWER(email) FROM trusted_contacts WHERE user_id = $1)`,
		`DELETE FROM users WHERE id = $1`,
	} {
		if _, err := tx.ExecContext(ctx, query, id); err != nil {
			return err
		}
	}
	return tx.Commit()
}

// ListMFASecrets returns the stored two-factor secrets by user ID.
func (r *UserRepo) ListMFASecrets(ctx context.Context) (map[string]string, error) {
	var rows []struct {
		ID     string `db:"id"`
		Secret string `db:"mfa_secret"`
	}
	err := r.db.SelectContext(ctx, &rows, `SELECT id, mfa_secret FROM users WHERE mfa_secret <> ''`)
	result := make(map[string]string, len(rows))
	for _, row := range rows {
		result[row.ID] = row.Secret
	}
	return result, err
}

// ReplaceMFASecret does nothing if the user changed the secret in the meantime.
func (r *UserRepo) ReplaceMFASecret(ctx context.Context, id, old, sealed string) error {
	_, err := r.db.ExecContext(ctx,
		`UPDATE users SET mfa_secret = $3 WHERE id = $1 AND mfa_secret = $2`, id, old, sealed)
	return err
}

// UseBackupCode returns false if another login changed the codes in the meantime.
func (r *UserRepo) UseBackupCode(ctx context.Context, id, oldCodes, newCodes string) (bool, error) {
	res, err := r.db.ExecContext(ctx,
		`UPDATE users SET mfa_backup_codes = $3, updated_at = NOW() WHERE id = $1 AND mfa_backup_codes = $2`,
		id, oldCodes, newCodes)
	if err != nil {
		return false, err
	}
	n, err := res.RowsAffected()
	return n > 0, err
}

// List returns users with an open plan request first, so that the admin sees them on the first page.
func (r *UserRepo) List(ctx context.Context, limit, offset int) ([]*models.User, int, error) {
	users := make([]*models.User, 0)
	err := r.db.SelectContext(ctx, &users,
		`SELECT * FROM users ORDER BY plan_requested_at IS NULL, created_at DESC LIMIT $1 OFFSET $2`, limit, offset)
	if err != nil {
		return nil, 0, err
	}
	var total int
	err = r.db.GetContext(ctx, &total, `SELECT COUNT(*) FROM users`)
	return users, total, err
}

func (r *UserRepo) CountAdmins(ctx context.Context) (int, error) {
	var count int
	err := r.db.GetContext(ctx, &count, `SELECT COUNT(*) FROM users WHERE role = 'admin'`)
	return count, err
}

func (r *UserRepo) ListAdmins(ctx context.Context) ([]*models.User, error) {
	users := make([]*models.User, 0)
	err := r.db.SelectContext(ctx, &users, `SELECT * FROM users WHERE role = 'admin' AND is_active = true ORDER BY created_at ASC`)
	return users, err
}

func (r *UserRepo) Count(ctx context.Context) (int, error) {
	var count int
	err := r.db.GetContext(ctx, &count, `SELECT COUNT(*) FROM users`)
	return count, err
}

func (r *UserRepo) EmailExists(ctx context.Context, email string) (bool, error) {
	var exists bool
	err := r.db.GetContext(ctx, &exists,
		`SELECT EXISTS(SELECT 1 FROM users WHERE email = $1)`, email)
	return exists, err
}

// SetRole also closes an open plan request of a new admin, because admins have no plan limits.
func (r *UserRepo) SetRole(ctx context.Context, id, role string) error {
	_, err := r.db.ExecContext(ctx, `
		UPDATE users SET
			role = $1::text,
			plan_requested_at = CASE WHEN $1::text = 'admin' THEN NULL ELSE plan_requested_at END,
			updated_at = NOW()
		WHERE id = $2`, role, id)
	return err
}

// RequestPlan returns false if the user already has an open request or the larger plan.
func (r *UserRepo) RequestPlan(ctx context.Context, id, note string) (bool, error) {
	res, err := r.db.ExecContext(ctx, `
		UPDATE users SET plan_requested_at = NOW(), plan_request_note = $2, updated_at = NOW()
		WHERE id = $1 AND plan_requested_at IS NULL AND plan <> 'plus'`, id, note)
	if err != nil {
		return false, err
	}
	n, err := res.RowsAffected()
	return n > 0, err
}

// SetPlan closes an open request. It reports if there was one.
func (r *UserRepo) SetPlan(ctx context.Context, id, plan string) (hadRequest bool, err error) {
	err = r.db.GetContext(ctx, &hadRequest, `
		UPDATE users u SET plan = $2, plan_requested_at = NULL, plan_request_note = '', updated_at = NOW()
		FROM (SELECT id, plan_requested_at FROM users WHERE id = $1 FOR UPDATE) old
		WHERE u.id = old.id
		RETURNING old.plan_requested_at IS NOT NULL`, id, plan)
	return hadRequest, err
}

func (r *UserRepo) SetActive(ctx context.Context, id string, active bool) error {
	_, err := r.db.ExecContext(ctx,
		`UPDATE users SET is_active = $1, updated_at = NOW() WHERE id = $2`, active, id)
	return err
}

func (r *UserRepo) MarkEmailVerified(ctx context.Context, id string) error {
	_, err := r.db.ExecContext(ctx, `
		UPDATE users SET
			email_verified = TRUE,
			email_verify_token = NULL,
			email_verify_expires = NULL,
			updated_at = NOW()
		WHERE id = $1`, id)
	return err
}

func (r *UserRepo) SetVerifyToken(ctx context.Context, id, token string) error {
	_, err := r.db.ExecContext(ctx, `
		UPDATE users SET
			email_verify_token = $1,
			email_verify_expires = NOW() + INTERVAL '24 hours',
			updated_at = NOW()
		WHERE id = $2`, token, id)
	return err
}

func (r *UserRepo) SetEmailChangeToken(ctx context.Context, id, pendingEmail, token string) error {
	_, err := r.db.ExecContext(ctx, `
		UPDATE users SET
			pending_email = $1,
			email_change_token = $2,
			email_change_expires = NOW() + INTERVAL '24 hours',
			updated_at = NOW()
		WHERE id = $3`, pendingEmail, token, id)
	return err
}

func (r *UserRepo) GetByEmailChangeToken(ctx context.Context, token string) (*models.User, error) {
	var u models.User
	err := r.db.GetContext(ctx, &u, `
		SELECT * FROM users
		WHERE email_change_token = $1
		  AND email_change_expires > NOW()`, token)
	if err != nil {
		return nil, err
	}
	return &u, nil
}

func (r *UserRepo) ApplyEmailChange(ctx context.Context, id string) error {
	_, err := r.db.ExecContext(ctx, `
		UPDATE users SET
			email = pending_email,
			pending_email = NULL,
			email_change_token = NULL,
			email_change_expires = NULL,
			updated_at = NOW()
		WHERE id = $1`, id)
	return err
}

func (r *UserRepo) GetByResetToken(ctx context.Context, tokenHash string) (*models.User, error) {
	// Password reset tokens stored in email_verify_token temporarily
	// A dedicated password_reset_tokens table would be cleaner in future
	var u models.User
	err := r.db.GetContext(ctx, &u, `
		SELECT * FROM users
		WHERE email_verify_token = $1
		  AND email_verify_expires > NOW()
		  AND email_verified = TRUE`, tokenHash)
	if err == sql.ErrNoRows {
		return nil, nil
	}
	return &u, err
}

func (r *UserRepo) UpdatePassword(ctx context.Context, id, passwordHash, mekEnvelope string) error {
	_, err := r.db.ExecContext(ctx, `
		UPDATE users SET
			password_hash = $1,
			mek_envelope = $2,
			email_verify_token = NULL,
			email_verify_expires = NULL,
			updated_at = NOW()
		WHERE id = $3`, passwordHash, mekEnvelope, id)
	return err
}

func (r *UserRepo) SetMEKEnvelope(ctx context.Context, id, mekEnvelope string) error {
	_, err := r.db.ExecContext(ctx,
		`UPDATE users SET mek_envelope = $1, updated_at = NOW() WHERE id = $2`,
		mekEnvelope, id)
	return err
}

func (r *UserRepo) SetRecoveryKeyEnvelope(ctx context.Context, id, envelope string) error {
	_, err := r.db.ExecContext(ctx,
		`UPDATE users SET recovery_key_envelope = $1, updated_at = NOW() WHERE id = $2`,
		envelope, id)
	return err
}

func (r *UserRepo) UpdateMFA(ctx context.Context, id string, enabled bool, secret, backupCodes string) error {
	_, err := r.db.ExecContext(ctx, `
		UPDATE users SET
			mfa_enabled = $1,
			mfa_secret = $2,
			mfa_backup_codes = $3,
			updated_at = NOW()
		WHERE id = $4`, enabled, secret, backupCodes, id)
	return err
}

func (r *UserRepo) UpdateLastLogin(ctx context.Context, id string) error {
	_, err := r.db.ExecContext(ctx, `
		UPDATE users SET last_login_at = NOW(), updated_at = NOW() WHERE id = $1`, id)
	return err
}

func (r *UserRepo) UpdateCEKEnvelopes(ctx context.Context, id string, envelopes map[string]string) error {
	// Update all vault CEK envelopes in a transaction when password changes
	tx, err := r.db.BeginTxx(ctx, nil)
	if err != nil {
		return err
	}
	defer tx.Rollback()

	for vaultID, envelope := range envelopes {
		_, err := tx.ExecContext(ctx,
			`UPDATE vaults SET cek_envelope = $1, updated_at = NOW() WHERE id = $2 AND user_id = $3`,
			envelope, vaultID, id)
		if err != nil {
			return fmt.Errorf("updating vault %s CEK envelope: %w", vaultID, err)
		}
	}
	return tx.Commit()
}
