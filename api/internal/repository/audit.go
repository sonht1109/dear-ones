package repository

import (
	"context"
	"database/sql"
	"time"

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

// EmailQueueRepo provides access to the email_queue table.
type EmailQueueRepo struct {
	db *sqlx.DB
}

func NewEmailQueueRepo(db *sqlx.DB) *EmailQueueRepo {
	return &EmailQueueRepo{db: db}
}

func (r *EmailQueueRepo) List(ctx context.Context, status string, limit, offset int) ([]*models.EmailQueueEntry, int, error) {
	entries := make([]*models.EmailQueueEntry, 0)
	var total int
	var err error

	if status != "" {
		err = r.db.SelectContext(ctx, &entries,
			`SELECT * FROM email_queue WHERE status = $1 ORDER BY created_at DESC LIMIT $2 OFFSET $3`,
			status, limit, offset)
		if err == nil {
			r.db.GetContext(ctx, &total, `SELECT COUNT(*) FROM email_queue WHERE status = $1`, status) //nolint:errcheck
		}
	} else {
		err = r.db.SelectContext(ctx, &entries,
			`SELECT * FROM email_queue ORDER BY created_at DESC LIMIT $1 OFFSET $2`, limit, offset)
		if err == nil {
			r.db.GetContext(ctx, &total, `SELECT COUNT(*) FROM email_queue`) //nolint:errcheck
		}
	}
	return entries, total, err
}

func (r *EmailQueueRepo) GetByID(ctx context.Context, id string) (*models.EmailQueueEntry, error) {
	var e models.EmailQueueEntry
	err := r.db.GetContext(ctx, &e, `SELECT * FROM email_queue WHERE id = $1`, id)
	if err == sql.ErrNoRows {
		return nil, nil
	}
	return &e, err
}

func (r *EmailQueueRepo) UpdateStatus(ctx context.Context, id, status, errMsg string) error {
	now := time.Now()
	if status == "sent" {
		_, err := r.db.ExecContext(ctx, `
			UPDATE email_queue
			SET status = $1, sent_at = $2, last_attempt_at = $2, attempts = attempts + 1, error_message = NULL
			WHERE id = $3`, status, now, id)
		return err
	}
	_, err := r.db.ExecContext(ctx, `
		UPDATE email_queue
		SET status = $1, error_message = $2, last_attempt_at = $3, attempts = attempts + 1
		WHERE id = $4`, status, errMsg, now, id)
	return err
}

func (r *EmailQueueRepo) Create(ctx context.Context, e *models.EmailQueueEntry) error {
	_, err := r.db.NamedExecContext(ctx, `
		INSERT INTO email_queue (id, user_id, to_email, subject, template_name, template_data)
		VALUES (:id, :user_id, :to_email, :subject, :template_name, :template_data)`, e)
	return err
}

func (r *EmailQueueRepo) ResetForRetry(ctx context.Context, id string) error {
	_, err := r.db.ExecContext(ctx, `
		UPDATE email_queue SET status = 'pending', error_message = NULL WHERE id = $1`, id)
	return err
}
