package repository

import (
	"context"
	"database/sql"
	"time"

	"github.com/jmoiron/sqlx"
	"github.com/sonht1109/dear-ones/api/internal/models"
)

type SwitchRepo struct {
	db *sqlx.DB
}

func (r *SwitchRepo) GetByUserID(ctx context.Context, userID string) (*models.SwitchSettings, error) {
	var s models.SwitchSettings
	err := r.db.GetContext(ctx, &s, `SELECT * FROM switch_settings WHERE user_id = $1`, userID)
	if err == sql.ErrNoRows {
		return nil, nil
	}
	return &s, err
}

func (r *SwitchRepo) Create(ctx context.Context, s *models.SwitchSettings) error {
	_, err := r.db.NamedExecContext(ctx, `
		INSERT INTO switch_settings (
			id, user_id, is_active, check_in_interval_days, reminder1_hours_before,
			reminder2_hours_before, final_warning_hours_before, abort_window_hours,
			max_pause_days, status
		) VALUES (
			:id, :user_id, :is_active, :check_in_interval_days, :reminder1_hours_before,
			:reminder2_hours_before, :final_warning_hours_before, :abort_window_hours,
			:max_pause_days, :status
		)`, s)
	return err
}

// Modify changes the switch while no other request can change it. It writes nothing if change returns false.
// If the owner is back after the trigger, it also cancels all deliveries.
func (r *SwitchRepo) Modify(ctx context.Context, userID string, change func(*models.SwitchSettings) bool) (*models.SwitchSettings, bool, error) {
	tx, err := r.db.BeginTxx(ctx, nil)
	if err != nil {
		return nil, false, err
	}
	defer tx.Rollback() //nolint:errcheck

	var s models.SwitchSettings
	if err := tx.GetContext(ctx, &s, `SELECT * FROM switch_settings WHERE user_id = $1 FOR UPDATE`, userID); err != nil {
		return nil, false, err
	}
	wasTriggered := s.IsTriggered()
	if !change(&s) {
		return &s, false, nil
	}
	if wasTriggered && !s.IsTriggered() {
		if _, err := cancelDeliveries(ctx, tx, userID); err != nil {
			return nil, false, err
		}
	}
	_, err = tx.NamedExecContext(ctx, `
		UPDATE switch_settings SET
			is_active = :is_active,
			check_in_interval_days = :check_in_interval_days,
			reminder1_hours_before = :reminder1_hours_before,
			reminder2_hours_before = :reminder2_hours_before,
			final_warning_hours_before = :final_warning_hours_before,
			abort_window_hours = :abort_window_hours,
			max_pause_days = :max_pause_days,
			preferred_checkin_hour = :preferred_checkin_hour,
			status = :status,
			last_checkin_at = :last_checkin_at,
			next_checkin_deadline = :next_checkin_deadline,
			paused_until = :paused_until,
			triggered_at = :triggered_at,
			abort_deadline = :abort_deadline,
			reminder1_sent_at = :reminder1_sent_at,
			reminder2_sent_at = :reminder2_sent_at,
			final_warning_sent_at = :final_warning_sent_at,
			updated_at = NOW()
		WHERE id = :id`, s)
	if err != nil {
		return nil, false, err
	}
	return &s, true, tx.Commit()
}

// CancelDeliveries makes all access links of the user's vaults invalid and locks the tiers again.
func (r *SwitchRepo) CancelDeliveries(ctx context.Context, userID string) (int64, error) {
	tx, err := r.db.BeginTxx(ctx, nil)
	if err != nil {
		return 0, err
	}
	defer tx.Rollback() //nolint:errcheck
	n, err := cancelDeliveries(ctx, tx, userID)
	if err != nil {
		return 0, err
	}
	return n, tx.Commit()
}

func cancelDeliveries(ctx context.Context, tx *sqlx.Tx, userID string) (int64, error) {
	res, err := tx.ExecContext(ctx, `
		UPDATE delivery_tokens dt
		SET is_revoked = true, revoked_at = NOW()
		FROM vault_beneficiaries vb
		JOIN vaults v ON v.id = vb.vault_id
		WHERE dt.vault_beneficiary_id = vb.id
		  AND v.user_id = $1
		  AND dt.is_revoked = false`, userID)
	if err != nil {
		return 0, err
	}
	n, err := res.RowsAffected()
	if err != nil {
		return 0, err
	}
	_, err = tx.ExecContext(ctx, `
		UPDATE vault_beneficiaries SET tier_unlocked_at = NULL
		WHERE vault_id IN (SELECT id FROM vaults WHERE user_id = $1)`, userID)
	return n, err
}

func (r *SwitchRepo) SaveCheckin(ctx context.Context, c *models.SwitchCheckin) error {
	_, err := r.db.NamedExecContext(ctx, `
		INSERT INTO switch_checkins (id, user_id, method, ip_address)
		VALUES (:id, :user_id, :method, :ip_address)`, c)
	return err
}

func (r *SwitchRepo) GetCheckinHistory(ctx context.Context, userID string, limit int) ([]*models.SwitchCheckin, error) {
	checkins := make([]*models.SwitchCheckin, 0)
	err := r.db.SelectContext(ctx, &checkins, `
		SELECT * FROM switch_checkins
		WHERE user_id = $1
		ORDER BY created_at DESC
		LIMIT $2`, userID, limit)
	return checkins, err
}

// The Mark functions do nothing if the owner checked in after the email, because then a new period started.
func (r *SwitchRepo) MarkReminder1Sent(ctx context.Context, s *models.SwitchSettings) error {
	return r.markSent(ctx, "reminder1_sent_at", s)
}

func (r *SwitchRepo) MarkReminder2Sent(ctx context.Context, s *models.SwitchSettings) error {
	return r.markSent(ctx, "reminder2_sent_at", s)
}

func (r *SwitchRepo) MarkFinalWarningSent(ctx context.Context, s *models.SwitchSettings) error {
	return r.markSent(ctx, "final_warning_sent_at", s)
}

func (r *SwitchRepo) markSent(ctx context.Context, column string, s *models.SwitchSettings) error {
	_, err := r.db.ExecContext(ctx,
		`UPDATE switch_settings SET `+column+` = NOW(), updated_at = NOW() WHERE id = $1 AND next_checkin_deadline = $2`,
		s.ID, s.NextCheckinDeadline.Time)
	return err
}

// GetOverdueActive returns all active switches where the deadline has passed.
func (r *SwitchRepo) GetOverdueActive(ctx context.Context) ([]*models.SwitchSettings, error) {
	switches := make([]*models.SwitchSettings, 0)
	err := r.db.SelectContext(ctx, &switches, `
		SELECT * FROM switch_settings
		WHERE status = 'active'
		  AND user_id IN (SELECT id FROM users WHERE is_active)
		  AND next_checkin_deadline IS NOT NULL
		  AND next_checkin_deadline < NOW()`)
	return switches, err
}

// GetPendingReminders1 returns active switches where reminder1 should be sent.
// It skips a reminder that was due before the period started, or that a later reminder replaces.
func (r *SwitchRepo) GetPendingReminders1(ctx context.Context) ([]*models.SwitchSettings, error) {
	switches := make([]*models.SwitchSettings, 0)
	err := r.db.SelectContext(ctx, &switches, `
		SELECT * FROM switch_settings
		WHERE status = 'active'
		  AND user_id IN (SELECT id FROM users WHERE is_active)
		  AND next_checkin_deadline IS NOT NULL
		  AND next_checkin_deadline - (reminder1_hours_before || ' hours')::INTERVAL < NOW()
		  AND (last_checkin_at IS NULL OR next_checkin_deadline - (reminder1_hours_before || ' hours')::INTERVAL > last_checkin_at)
		  AND NOT (reminder2_hours_before <= reminder1_hours_before
		    AND next_checkin_deadline - (reminder2_hours_before || ' hours')::INTERVAL < NOW())
		  AND NOT (final_warning_hours_before <= reminder1_hours_before
		    AND next_checkin_deadline - (final_warning_hours_before || ' hours')::INTERVAL < NOW())
		  AND reminder1_sent_at IS NULL`)
	return switches, err
}

// GetPendingReminders2 returns active switches where reminder2 should be sent.
// It skips a reminder that the final warning replaces.
func (r *SwitchRepo) GetPendingReminders2(ctx context.Context) ([]*models.SwitchSettings, error) {
	switches := make([]*models.SwitchSettings, 0)
	err := r.db.SelectContext(ctx, &switches, `
		SELECT * FROM switch_settings
		WHERE status = 'active'
		  AND user_id IN (SELECT id FROM users WHERE is_active)
		  AND next_checkin_deadline IS NOT NULL
		  AND next_checkin_deadline - (reminder2_hours_before || ' hours')::INTERVAL < NOW()
		  AND NOT (final_warning_hours_before <= reminder2_hours_before
		    AND next_checkin_deadline - (final_warning_hours_before || ' hours')::INTERVAL < NOW())
		  AND reminder2_sent_at IS NULL`)
	return switches, err
}

// GetPendingFinalWarnings returns active switches where the final warning should be sent.
func (r *SwitchRepo) GetPendingFinalWarnings(ctx context.Context) ([]*models.SwitchSettings, error) {
	switches := make([]*models.SwitchSettings, 0)
	err := r.db.SelectContext(ctx, &switches, `
		SELECT * FROM switch_settings
		WHERE status = 'active'
		  AND user_id IN (SELECT id FROM users WHERE is_active)
		  AND next_checkin_deadline IS NOT NULL
		  AND next_checkin_deadline - (final_warning_hours_before || ' hours')::INTERVAL < NOW()
		  AND final_warning_sent_at IS NULL`)
	return switches, err
}

// GetTriggeredPastAbortWindow returns triggered switches where the abort window has expired.
func (r *SwitchRepo) GetTriggeredPastAbortWindow(ctx context.Context) ([]*models.SwitchSettings, error) {
	switches := make([]*models.SwitchSettings, 0)
	err := r.db.SelectContext(ctx, &switches, `
		SELECT * FROM switch_settings
		WHERE status = 'triggered'
		  AND user_id IN (SELECT id FROM users WHERE is_active)
		  AND abort_deadline IS NOT NULL
		  AND abort_deadline < NOW()`)
	return switches, err
}

// GetPausedExpired returns paused switches where the pause has ended.
func (r *SwitchRepo) GetPausedExpired(ctx context.Context) ([]*models.SwitchSettings, error) {
	switches := make([]*models.SwitchSettings, 0)
	err := r.db.SelectContext(ctx, &switches, `
		SELECT * FROM switch_settings
		WHERE status = 'paused'
		  AND user_id IN (SELECT id FROM users WHERE is_active)
		  AND paused_until IS NOT NULL
		  AND paused_until <= NOW()`)
	return switches, err
}

func (r *SwitchRepo) SetEmailCheckinToken(ctx context.Context, userID, token string) error {
	_, err := r.db.ExecContext(ctx, `
		UPDATE switch_settings SET
			email_checkin_token = $1,
			email_checkin_token_expires = NOW() + INTERVAL '24 hours',
			updated_at = NOW()
		WHERE user_id = $2`, token, userID)
	return err
}

func (r *SwitchRepo) GetByEmailCheckinToken(ctx context.Context, token string) (*models.SwitchSettings, error) {
	var s models.SwitchSettings
	err := r.db.GetContext(ctx, &s, `
		SELECT * FROM switch_settings
		WHERE email_checkin_token = $1
		  AND email_checkin_token_expires > NOW()`, token)
	if err == sql.ErrNoRows {
		return nil, nil
	}
	return &s, err
}

func (r *SwitchRepo) ClearEmailCheckinToken(ctx context.Context, userID string) error {
	_, err := r.db.ExecContext(ctx, `
		UPDATE switch_settings SET
			email_checkin_token = NULL,
			email_checkin_token_expires = NULL,
			updated_at = NOW()
		WHERE user_id = $1`, userID)
	return err
}

// GetActiveWithDeadlineInRange returns active switches whose deadline fell within [from, to].
// Used for downtime grace handling to find users who would have been triggered during an outage.
func (r *SwitchRepo) GetActiveWithDeadlineInRange(ctx context.Context, from, to time.Time) ([]*models.SwitchSettings, error) {
	switches := make([]*models.SwitchSettings, 0)
	err := r.db.SelectContext(ctx, &switches, `
		SELECT * FROM switch_settings
		WHERE status = 'active'
		  AND user_id IN (SELECT id FROM users WHERE is_active)
		  AND next_checkin_deadline IS NOT NULL
		  AND next_checkin_deadline >= $1
		  AND next_checkin_deadline <= $2`, from, to)
	return switches, err
}

// GetTriggeredWithAbortDeadlineInRange returns triggered switches whose abort window ended within [from, to].
func (r *SwitchRepo) GetTriggeredWithAbortDeadlineInRange(ctx context.Context, from, to time.Time) ([]*models.SwitchSettings, error) {
	switches := make([]*models.SwitchSettings, 0)
	err := r.db.SelectContext(ctx, &switches, `
		SELECT * FROM switch_settings
		WHERE status = 'triggered'
		  AND user_id IN (SELECT id FROM users WHERE is_active)
		  AND abort_deadline >= $1
		  AND abort_deadline <= $2`, from, to)
	return switches, err
}

func (r *SwitchRepo) CountByStatus(ctx context.Context) (map[string]int, error) {
	rows, err := r.db.QueryContext(ctx,
		`SELECT status, COUNT(*) FROM switch_settings GROUP BY status`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	result := make(map[string]int)
	for rows.Next() {
		var status string
		var count int
		if err := rows.Scan(&status, &count); err != nil {
			return nil, err
		}
		result[status] = count
	}
	return result, rows.Err()
}
