package repository

import (
	"context"

	"github.com/jmoiron/sqlx"
	"github.com/sonht1109/dear-ones/api/internal/models"
)

type AuditLogRepo struct {
	db *sqlx.DB
}

func (r *AuditLogRepo) Log(ctx context.Context, entry *models.AuditLog) error {
	_, err := r.db.NamedExecContext(ctx, `
		INSERT INTO audit_log (id, user_id, event_type, event_data, ip_address, user_agent)
		VALUES (:id, CAST(NULLIF(:user_id, '') AS uuid), :event_type, :event_data, :ip_address, :user_agent)`, entry)
	return err
}

func (r *AuditLogRepo) List(ctx context.Context, userID string, limit, offset int) ([]*models.AuditLog, int, error) {
	return r.ListFiltered(ctx, userID, "", limit, offset)
}

func (r *AuditLogRepo) ListFiltered(ctx context.Context, userID, eventType string, limit, offset int) ([]*models.AuditLog, int, error) {
	const where = `
		WHERE ($1 = '' OR user_id = CAST(NULLIF($1, '') AS uuid))
		  AND ($2 = '' OR event_type = $2)`
	entries := make([]*models.AuditLog, 0)
	// The user is empty after the account is deleted.
	err := r.db.SelectContext(ctx, &entries, `
		SELECT id, COALESCE(user_id::text, '') AS user_id, event_type, event_data,
		       COALESCE(ip_address, '') AS ip_address, COALESCE(user_agent, '') AS user_agent, created_at
		FROM audit_log`+where+` ORDER BY created_at DESC LIMIT $3 OFFSET $4`, userID, eventType, limit, offset)
	if err != nil {
		return nil, 0, err
	}
	var total int
	err = r.db.GetContext(ctx, &total, `SELECT COUNT(*) FROM audit_log`+where, userID, eventType)
	return entries, total, err
}

type InviteCodeRepo struct {
	db *sqlx.DB
}

func (r *InviteCodeRepo) Create(ctx context.Context, ic *models.InviteCode) error {
	_, err := r.db.NamedExecContext(ctx, `
		INSERT INTO invite_codes (id, code, created_by, plan, expires_at)
		VALUES (:id, :code, :created_by, :plan, :expires_at)`, ic)
	return err
}

func (r *InviteCodeRepo) GetByCode(ctx context.Context, code string) (*models.InviteCode, error) {
	var ic models.InviteCode
	err := r.db.GetContext(ctx, &ic, `
		SELECT * FROM invite_codes
		WHERE code = $1 AND expires_at > NOW() AND used_at IS NULL`, code)
	if err != nil {
		return nil, nil
	}
	return &ic, nil
}

// Claim returns false if the invite is already used or expired.
func (r *InviteCodeRepo) Claim(ctx context.Context, id string) (bool, error) {
	res, err := r.db.ExecContext(ctx,
		`UPDATE invite_codes SET used_at = NOW() WHERE id = $1 AND used_at IS NULL AND expires_at > NOW()`, id)
	if err != nil {
		return false, err
	}
	n, err := res.RowsAffected()
	return n > 0, err
}

func (r *InviteCodeRepo) Release(ctx context.Context, id string) error {
	_, err := r.db.ExecContext(ctx, `UPDATE invite_codes SET used_at = NULL WHERE id = $1`, id)
	return err
}

func (r *InviteCodeRepo) SetUsedBy(ctx context.Context, id, userID string) error {
	_, err := r.db.ExecContext(ctx, `UPDATE invite_codes SET used_by = $2 WHERE id = $1`, id, userID)
	return err
}

func (r *InviteCodeRepo) GetByID(ctx context.Context, id string) (*models.InviteCode, error) {
	var ic models.InviteCode
	err := r.db.GetContext(ctx, &ic, `SELECT * FROM invite_codes WHERE id = $1`, id)
	if err != nil {
		return nil, err
	}
	return &ic, nil
}

func (r *InviteCodeRepo) Delete(ctx context.Context, id string) error {
	_, err := r.db.ExecContext(ctx, `DELETE FROM invite_codes WHERE id = $1`, id)
	return err
}

func (r *InviteCodeRepo) List(ctx context.Context) ([]*models.InviteCode, error) {
	codes := make([]*models.InviteCode, 0)
	err := r.db.SelectContext(ctx, &codes,
		`SELECT * FROM invite_codes ORDER BY created_at DESC LIMIT 100`)
	return codes, err
}

// EmailHistoryRepo provides access to the email_history table.
type EmailHistoryRepo struct {
	db *sqlx.DB
}

func NewEmailHistoryRepo(db *sqlx.DB) *EmailHistoryRepo {
	return &EmailHistoryRepo{db: db}
}

func (r *EmailHistoryRepo) Create(ctx context.Context, e *models.EmailHistoryEntry) error {
	_, err := r.db.NamedExecContext(ctx, `
		INSERT INTO email_history (to_email, template_name, status, error_message)
		VALUES (:to_email, :template_name, :status, :error_message)`, e)
	return err
}

// List returns the newest entries first. An empty status means all.
func (r *EmailHistoryRepo) List(ctx context.Context, status string, limit, offset int) ([]*models.EmailHistoryEntry, int, error) {
	const where = ` FROM email_history WHERE ($1 = '' OR status = $1)`
	var total int
	if err := r.db.GetContext(ctx, &total, `SELECT COUNT(*)`+where, status); err != nil {
		return nil, 0, err
	}
	entries := make([]*models.EmailHistoryEntry, 0)
	err := r.db.SelectContext(ctx, &entries, `SELECT *`+where+` ORDER BY created_at DESC, id LIMIT $2 OFFSET $3`, status, limit, offset)
	return entries, total, err
}

func (r *EmailHistoryRepo) DeleteOld(ctx context.Context) error {
	_, err := r.db.ExecContext(ctx, `DELETE FROM email_history WHERE created_at < NOW() - INTERVAL '90 days'`)
	return err
}
