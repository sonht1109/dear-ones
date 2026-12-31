package services

import (
	"context"
	"crypto/rand"
	"database/sql"
	"encoding/hex"
	"errors"
	"fmt"
	"log"
	"net/http"
	"strconv"
	"time"

	"github.com/google/uuid"
	"github.com/sonht1109/dear-ones/api/internal/apierr"
	"github.com/sonht1109/dear-ones/api/internal/config"
	"github.com/sonht1109/dear-ones/api/internal/models"
	"github.com/sonht1109/dear-ones/api/internal/repository"
)

type SwitchService struct {
	cfg      *config.Config
	repos    *repository.Repos
	email    *EmailService
	delivery *DeliveryService
}

type UpdateSwitchInput struct {
	CheckInIntervalDays     *int
	Reminder1HoursBefore    *int
	Reminder2HoursBefore    *int
	FinalWarningHoursBefore *int
	AbortWindowHours        *int
	MaxPauseDays            *int
	IsActive                *bool
	PreferredCheckinHour    *int // 0–23, nil = clear preference
	ClearPreferredHour      bool
	Timezone                *string // IANA timezone string, e.g. "America/New_York"
}

// computeDeadline returns now + intervalDays, snapped to the preferred hour of day (in loc) if set.
func computeDeadline(now time.Time, intervalDays int, sw *models.SwitchSettings, loc *time.Location) time.Time {
	base := now.Add(time.Duration(intervalDays) * 24 * time.Hour)
	if !sw.PreferredCheckinHour.Valid {
		return base
	}
	if loc == nil {
		loc = time.UTC
	}
	h := int(sw.PreferredCheckinHour.Int32)
	baseLocal := base.In(loc)
	snapped := time.Date(baseLocal.Year(), baseLocal.Month(), baseLocal.Day(), h, 0, 0, 0, loc)
	// Use the nearest day. If not, a one-day interval could end after a few minutes.
	if base.Sub(snapped) > 12*time.Hour {
		return snapped.AddDate(0, 0, 1)
	}
	return snapped
}

var errSwitchNotActive = apierr.New(http.StatusConflict, "switch_not_active",
	"Your check-in timer does not run, so there is nothing to check in")

// restartTimer starts a full new period.
func restartTimer(sw *models.SwitchSettings, loc *time.Location) {
	now := time.Now()
	sw.Status = "active"
	sw.TriggeredAt.Valid = false
	sw.AbortDeadline.Valid = false
	sw.PausedUntil.Valid = false
	sw.LastCheckinAt.Time, sw.LastCheckinAt.Valid = now, true
	sw.NextCheckinDeadline.Time = computeDeadline(now, sw.CheckInIntervalDays, sw, loc)
	sw.NextCheckinDeadline.Valid = true
	sw.Reminder1SentAt.Valid = false
	sw.Reminder2SentAt.Valid = false
	sw.FinalWarningSentAt.Valid = false
}

// checkIn restarts the timer. It returns nil if the timer does not run.
func checkIn(ctx context.Context, repos *repository.Repos, userID, method, ip string, loc *time.Location) (*models.SwitchSettings, error) {
	sw, changed, err := repos.Switch.Modify(ctx, userID, func(sw *models.SwitchSettings) bool {
		if sw.Status != "active" {
			return false
		}
		restartTimer(sw, loc)
		return true
	})
	if err != nil || !changed {
		return nil, err
	}
	err = repos.Switch.SaveCheckin(ctx, &models.SwitchCheckin{
		ID: uuid.New().String(), UserID: userID, Method: method, IPAddress: ip,
	})
	if err != nil {
		log.Printf("check-in history for user %s: %v", userID, err)
	}
	return sw, nil
}

// validate checks only values that change, so that old settings outside the limits do not block other changes.
func (input UpdateSwitchInput) validate(sw *models.SwitchSettings) error {
	for _, v := range []struct {
		name            string
		value           *int
		current         int
		lowest, highest int
	}{
		{"check_in_interval_days", input.CheckInIntervalDays, sw.CheckInIntervalDays, 1, 365},
		{"reminder1_hours_before", input.Reminder1HoursBefore, sw.Reminder1HoursBefore, 1, 720},
		{"reminder2_hours_before", input.Reminder2HoursBefore, sw.Reminder2HoursBefore, 1, 72},
		{"final_warning_hours_before", input.FinalWarningHoursBefore, sw.FinalWarningHoursBefore, 1, 24},
		{"abort_window_hours", input.AbortWindowHours, sw.AbortWindowHours, 1, 72},
		{"max_pause_days", input.MaxPauseDays, sw.MaxPauseDays, 1, 365},
		{"preferred_checkin_hour", input.PreferredCheckinHour, -1, 0, 23},
	} {
		if v.value != nil && *v.value != v.current && (*v.value < v.lowest || *v.value > v.highest) {
			return apierr.New(http.StatusBadRequest, "invalid_value",
				fmt.Sprintf("%s must be between %d and %d", v.name, v.lowest, v.highest))
		}
	}

	interval, first := valueOr(input.CheckInIntervalDays, sw.CheckInIntervalDays), valueOr(input.Reminder1HoursBefore, sw.Reminder1HoursBefore)
	second, final := valueOr(input.Reminder2HoursBefore, sw.Reminder2HoursBefore), valueOr(input.FinalWarningHoursBefore, sw.FinalWarningHoursBefore)
	changed := interval != sw.CheckInIntervalDays || first != sw.Reminder1HoursBefore ||
		second != sw.Reminder2HoursBefore || final != sw.FinalWarningHoursBefore
	if changed && !(final < second && second < first && first < interval*24) {
		return apierr.New(http.StatusBadRequest, "invalid_reminders",
			"The first reminder must be shorter than the check-in interval, and each later reminder must be closer to the deadline")
	}
	return nil
}

func valueOr(value *int, current int) int {
	if value != nil {
		return *value
	}
	return current
}

// locFromUser returns the time.Location for a user's stored timezone, falling back to UTC.
func locFromUser(user *models.User) *time.Location {
	if user == nil || user.Timezone == "" {
		return time.UTC
	}
	loc, err := time.LoadLocation(user.Timezone)
	if err != nil {
		return time.UTC
	}
	return loc
}

// userLocation fetches the user and returns their time.Location, falling back to UTC.
func (s *SwitchService) userLocation(ctx context.Context, userID string) *time.Location {
	user, _ := s.repos.Users.GetByID(ctx, userID)
	return locFromUser(user)
}

func (s *SwitchService) Get(ctx context.Context, userID string) (*models.SwitchSettings, error) {
	return s.repos.Switch.GetByUserID(ctx, userID)
}

func (s *SwitchService) Update(ctx context.Context, userID string, input UpdateSwitchInput) (*models.SwitchSettings, error) {
	sw, err := s.repos.Switch.GetByUserID(ctx, userID)
	if err != nil || sw == nil {
		return nil, fmt.Errorf("switch settings not found")
	}
	if err := input.validate(sw); err != nil {
		return nil, err
	}

	if input.Timezone != nil && *input.Timezone != "" {
		if _, err := time.LoadLocation(*input.Timezone); err == nil {
			if err := s.repos.Users.UpdateTimezone(ctx, userID, *input.Timezone); err != nil {
				return nil, err
			}
		}
	}
	loc := s.userLocation(ctx, userID)

	sw, _, err = s.repos.Switch.Modify(ctx, userID, func(sw *models.SwitchSettings) bool {
		input.apply(sw, loc)
		return true
	})
	return sw, err
}

func (input UpdateSwitchInput) apply(sw *models.SwitchSettings, loc *time.Location) {
	preferredHourChanged := false
	if input.PreferredCheckinHour != nil {
		sw.PreferredCheckinHour.Int32 = int32(*input.PreferredCheckinHour)
		sw.PreferredCheckinHour.Valid = true
		preferredHourChanged = true
	} else if input.ClearPreferredHour {
		sw.PreferredCheckinHour.Valid = false
		preferredHourChanged = true
	}

	// Re-snap the current deadline when preferred hour changes on an active switch.
	if preferredHourChanged && sw.Status == "active" && sw.LastCheckinAt.Valid {
		sw.NextCheckinDeadline.Time = computeDeadline(sw.LastCheckinAt.Time, sw.CheckInIntervalDays, sw, loc)
		sw.NextCheckinDeadline.Valid = true
	}

	if input.CheckInIntervalDays != nil && *input.CheckInIntervalDays != sw.CheckInIntervalDays {
		sw.CheckInIntervalDays = *input.CheckInIntervalDays
		// Recalculate the deadline based on the last check-in and new interval
		if sw.Status == "active" && sw.LastCheckinAt.Valid {
			sw.NextCheckinDeadline.Time = computeDeadline(sw.LastCheckinAt.Time, sw.CheckInIntervalDays, sw, loc)
			sw.NextCheckinDeadline.Valid = true
		}
	}
	if input.Reminder1HoursBefore != nil {
		sw.Reminder1HoursBefore = *input.Reminder1HoursBefore
	}
	if input.Reminder2HoursBefore != nil {
		sw.Reminder2HoursBefore = *input.Reminder2HoursBefore
	}
	if input.FinalWarningHoursBefore != nil {
		sw.FinalWarningHoursBefore = *input.FinalWarningHoursBefore
	}
	if input.AbortWindowHours != nil {
		sw.AbortWindowHours = *input.AbortWindowHours
	}
	if input.MaxPauseDays != nil {
		sw.MaxPauseDays = *input.MaxPauseDays
	}
	if input.IsActive != nil {
		wasActive := sw.IsActive
		sw.IsActive = *input.IsActive

		if *input.IsActive && !wasActive {
			restartTimer(sw, loc)
		} else if !*input.IsActive && wasActive {
			sw.Status = "inactive"
		}
	}
}

func (s *SwitchService) CheckIn(ctx context.Context, userID, method, ip string) (*models.SwitchSettings, error) {
	sw, err := checkIn(ctx, s.repos, userID, method, ip, s.userLocation(ctx, userID))
	if err == nil && sw == nil {
		return nil, errSwitchNotActive
	}
	return sw, err
}

func (s *SwitchService) Pause(ctx context.Context, userID string, resumeAt time.Time, reason string) (*models.SwitchSettings, error) {
	sw, changed, err := s.repos.Switch.Modify(ctx, userID, func(sw *models.SwitchSettings) bool {
		if sw.Status != "active" && sw.Status != "paused" {
			return false
		}
		// A pause always has an end. If not, the vaults could stay locked forever.
		maxResume := time.Now().Add(time.Duration(sw.MaxPauseDays) * 24 * time.Hour)
		if resumeAt.IsZero() || resumeAt.After(maxResume) {
			resumeAt = maxResume
		}
		sw.Status = "paused"
		sw.PausedUntil.Time, sw.PausedUntil.Valid = resumeAt, true
		return true
	})
	if err == nil && !changed {
		return nil, errSwitchNotActive
	}
	return sw, err
}

func (s *SwitchService) Resume(ctx context.Context, userID string) (*models.SwitchSettings, error) {
	loc := s.userLocation(ctx, userID)
	sw, _, err := s.repos.Switch.Modify(ctx, userID, func(sw *models.SwitchSettings) bool {
		if sw.Status != "paused" {
			return false
		}
		restartTimer(sw, loc)
		return true
	})
	return sw, err
}

func (s *SwitchService) Abort(ctx context.Context, userID string) (*models.SwitchSettings, error) {
	user, err := s.repos.Users.GetByID(ctx, userID)
	if err != nil {
		return nil, err
	}
	sw, changed, err := s.repos.Switch.Modify(ctx, userID, func(sw *models.SwitchSettings) bool {
		if sw.Status != "triggered" {
			return false
		}
		restartTimer(sw, locFromUser(user))
		return true
	})
	if err != nil {
		return nil, err
	}
	if changed && user != nil {
		s.email.SendAsync(ctx, user.Email, user.Language, "trigger_aborted", map[string]string{
			"display_name": user.DisplayName,
			"app_name":     resolveAppName(ctx, s.repos, s.cfg),
		})
	}
	return sw, nil
}

// AbortByToken aborts a triggered switch using a trusted contact's abort token.
func (s *SwitchService) AbortByToken(ctx context.Context, rawToken string) error {
	tokenHash := hashToken(rawToken)
	tc, err := s.repos.Beneficiaries.GetTrustedContactByAbortToken(ctx, tokenHash)
	if err != nil {
		return fmt.Errorf("internal error")
	}
	if tc == nil {
		return fmt.Errorf("invalid or expired abort link")
	}

	sw, err := s.repos.Switch.GetByUserID(ctx, tc.UserID)
	if err != nil || sw == nil {
		return fmt.Errorf("switch not found")
	}
	if sw.Status != "triggered" {
		return fmt.Errorf("switch is no longer in a triggered state")
	}
	if sw.AbortDeadline.Valid && time.Now().After(sw.AbortDeadline.Time) {
		return fmt.Errorf("the abort window has passed")
	}

	// Clear the token so it can't be reused
	s.repos.Beneficiaries.ClearAbortToken(ctx, tc.ID) //nolint:errcheck

	_, err = s.Abort(ctx, tc.UserID)
	return err
}

// RevokeDeliveries immediately invalidates all active delivery tokens for the user's vaults
// and resets the switch back to active so the user can continue using their vault normally.
func (s *SwitchService) RevokeDeliveries(ctx context.Context, userID string) (int64, error) {
	n, err := s.repos.Switch.CancelDeliveries(ctx, userID)
	if err != nil {
		return 0, err
	}
	loc := s.userLocation(ctx, userID)
	_, _, err = s.repos.Switch.Modify(ctx, userID, func(sw *models.SwitchSettings) bool {
		if !sw.IsTriggered() {
			return false
		}
		restartTimer(sw, loc)
		return true
	})
	return n, err
}

func (s *SwitchService) History(ctx context.Context, userID string) ([]*models.SwitchCheckin, error) {
	return s.repos.Switch.GetCheckinHistory(ctx, userID, 50)
}

// RunTest dry-runs the full switch notification cycle for the owner only.
// It uses the same operations as the real scheduler (formatHoursLeft,
// generateEmailCheckinToken) but sends to the owner only
// via [TEST]-prefixed templates and writes no state to the database.
func (s *SwitchService) RunTest(ctx context.Context, userID string) error {
	user, err := s.repos.Users.GetByID(ctx, userID)
	if err != nil || user == nil {
		return fmt.Errorf("user not found")
	}

	sw, err := s.repos.Switch.GetByUserID(ctx, userID)
	if err != nil || sw == nil {
		return fmt.Errorf("switch settings not found")
	}

	appName := resolveAppName(ctx, s.repos, s.cfg)
	now := time.Now()

	// Generate a real one-click check-in token — same as the real scheduler.
	// The link in the reminder emails will actually work.
	token := s.generateEmailCheckinToken(ctx, userID)
	checkinURL := fmt.Sprintf("%s/checkin?token=%s", s.cfg.BaseURL, token)

	// Stage 1: Reminder 1 — fires when deadline is reminder1_hours_before away.
	timeLeft1 := formatHoursLeft(user.Language, time.Duration(sw.Reminder1HoursBefore)*time.Hour)
	s.email.SendAsync(ctx, user.Email, user.Language, "test_checkin_reminder1", map[string]string{
		"display_name": user.DisplayName,
		"time_left":    timeLeft1,
		"checkin_url":  checkinURL,
		"app_name":     appName,
	})

	// Stage 2: Reminder 2 — fires when deadline is reminder2_hours_before away.
	s.email.SendAsync(ctx, user.Email, user.Language, "test_checkin_reminder2", map[string]string{
		"display_name": user.DisplayName,
		"time_left":    formatHoursLeft(user.Language, time.Duration(sw.Reminder2HoursBefore)*time.Hour),
		"checkin_url":  checkinURL,
		"app_name":     appName,
	})

	// Stage 3: Final warning — fires when deadline is final_warning_hours_before away.
	s.email.SendAsync(ctx, user.Email, user.Language, "test_checkin_final_warning", map[string]string{
		"display_name": user.DisplayName,
		"checkin_url":  s.cfg.BaseURL + "/dashboard",
		"app_name":     appName,
	})

	// Stage 4: Trigger — fires when the deadline passes with no check-in.
	fakeAbortDeadline := now.Add(time.Duration(sw.AbortWindowHours) * time.Hour)
	abortURL := s.cfg.BaseURL + "/dashboard?abort=true"
	s.email.SendAsync(ctx, user.Email, user.Language, "test_switch_triggered", map[string]string{
		"display_name":   user.DisplayName,
		"abort_url":      abortURL,
		"abort_deadline": formatDeadline(user.Language, fakeAbortDeadline.In(locFromUser(user))),
		"app_name":       appName,
	})

	// Stage 5: Abort — fires when the owner cancels delivery within the abort window.
	s.email.SendAsync(ctx, user.Email, user.Language, "test_trigger_aborted", map[string]string{
		"display_name": user.DisplayName,
		"app_name":     appName,
	})

	_ = s.repos.AuditLog.Log(ctx, &models.AuditLog{
		ID:        uuid.New().String(),
		UserID:    userID,
		EventType: "switch_test_run",
		EventData: `{}`,
	})

	return nil
}

const schedulerHeartbeatKey = "_scheduler_heartbeat"

// RunChecker is a background goroutine that processes switch state every 5 minutes.
func (s *SwitchService) RunChecker(ctx context.Context) {
	log.Println("switch checker started")
	ticker := time.NewTicker(5 * time.Minute)
	defer ticker.Stop()

	// Run immediately on start
	s.runChecks(ctx)

	for {
		select {
		case <-ctx.Done():
			log.Println("switch checker stopped")
			return
		case <-ticker.C:
			s.runChecks(ctx)
		}
	}
}

func (s *SwitchService) runChecks(ctx context.Context) {
	now := time.Now().UTC()

	// Stop here after an error. If not, the vaults could be delivered because of the downtime.
	if err := s.checkDowntime(ctx, now); err != nil {
		log.Printf("switch checker: downtime check: %v", err)
		return
	}
	if err := s.repos.SystemConfig.Set(ctx, schedulerHeartbeatKey, now.Format(time.RFC3339)); err != nil {
		log.Printf("switch checker: saving the last run: %v", err)
	}

	s.resumePausedSwitches(ctx)
	s.sendReminders1(ctx)
	s.sendReminders2(ctx)
	s.sendFinalWarnings(ctx)
	s.triggerOverdue(ctx)
	s.deliverTriggered(ctx)
	s.delivery.AdvanceTiers(ctx)
}

// checkDowntime gives a new period to each user whose deadline passed while the server was off,
// because that user could not check in or stop the delivery.
func (s *SwitchService) checkDowntime(ctx context.Context, now time.Time) error {
	lastStr, err := s.repos.SystemConfig.Get(ctx, schedulerHeartbeatKey)
	if errors.Is(err, sql.ErrNoRows) {
		return nil // first run
	}
	if err != nil {
		return err
	}
	lastRun, err := time.Parse(time.RFC3339, lastStr)
	if err != nil {
		return nil // the next run writes a correct value
	}

	threshold := time.Hour
	if hours, err := strconv.Atoi(getConfigVal(ctx, s.repos, "downtime_grace_threshold_hours", "")); err == nil {
		threshold = time.Duration(hours) * time.Hour
	}
	gap := now.Sub(lastRun)
	if gap <= threshold {
		return nil
	}
	log.Printf("downtime detected: server was offline for %s (threshold %s), applying grace period", gap.Round(time.Minute), threshold)

	active, err := s.repos.Switch.GetActiveWithDeadlineInRange(ctx, lastRun, now)
	if err != nil {
		return err
	}
	for _, sw := range active {
		if err := s.giveGrace(ctx, sw.UserID, now); err != nil {
			return err
		}
	}

	triggered, err := s.repos.Switch.GetTriggeredWithAbortDeadlineInRange(ctx, lastRun, now)
	if err != nil {
		return err
	}
	for _, sw := range triggered {
		if err := s.startAbortWindow(ctx, sw.UserID, func(sw *models.SwitchSettings) bool {
			return sw.Status == "triggered" && !sw.AbortDeadline.Time.After(now)
		}); err != nil {
			return err
		}
	}
	return nil
}

func (s *SwitchService) giveGrace(ctx context.Context, userID string, now time.Time) error {
	user, err := s.repos.Users.GetByID(ctx, userID)
	if err != nil || user == nil {
		return err
	}
	sw, changed, err := s.repos.Switch.Modify(ctx, userID, func(sw *models.SwitchSettings) bool {
		if sw.Status != "active" || sw.NextCheckinDeadline.Time.After(now) {
			return false
		}
		lastCheckin := sw.LastCheckinAt
		restartTimer(sw, locFromUser(user))
		sw.LastCheckinAt = lastCheckin
		return true
	})
	if err != nil || !changed {
		return err
	}
	s.email.SendAsync(ctx, user.Email, user.Language, "checkin_grace", map[string]string{
		"app_name":      resolveAppName(ctx, s.repos, s.cfg),
		"display_name":  user.DisplayName,
		"interval":      formatDays(user.Language, sw.CheckInIntervalDays),
		"dashboard_url": s.cfg.BaseURL + "/dashboard",
	})
	log.Printf("downtime grace: new deadline for user %s", userID)
	return nil
}

// resumePausedSwitches restarts the timer of each switch when its pause ends.
func (s *SwitchService) resumePausedSwitches(ctx context.Context) {
	switches, err := s.repos.Switch.GetPausedExpired(ctx)
	if err != nil {
		log.Printf("auto-resume: query failed: %v", err)
		return
	}
	for _, sw := range switches {
		// The switch stays paused after an error. The next run tries again.
		if _, err := s.Resume(ctx, sw.UserID); err != nil {
			log.Printf("auto-resume: failed for user %s: %v", sw.UserID, err)
		}
	}
}

func (s *SwitchService) generateEmailCheckinToken(ctx context.Context, userID string) string {
	b := make([]byte, 24)
	if _, err := rand.Read(b); err != nil {
		return ""
	}
	token := hex.EncodeToString(b)
	if err := s.repos.Switch.SetEmailCheckinToken(ctx, userID, token); err != nil {
		return ""
	}
	return token
}

func (s *SwitchService) sendReminders1(ctx context.Context) {
	switches, err := s.repos.Switch.GetPendingReminders1(ctx)
	if err != nil {
		return
	}
	for _, sw := range switches {
		user, err := s.repos.Users.GetByID(ctx, sw.UserID)
		if err != nil || user == nil {
			continue
		}
		timeLeft := formatHoursLeft(user.Language, time.Until(sw.NextCheckinDeadline.Time))
		token := s.generateEmailCheckinToken(ctx, sw.UserID)
		checkinURL := fmt.Sprintf("%s/checkin?token=%s", s.cfg.BaseURL, token)
		err = s.email.Send(user.Email, user.Language, "checkin_reminder1", map[string]string{
			"display_name": user.DisplayName,
			"time_left":    timeLeft,
			"checkin_url":  checkinURL,
			"app_name":     resolveAppName(ctx, s.repos, s.cfg),
		})
		if err != nil {
			// The next run tries again.
			log.Printf("checkin_reminder1: user %s: %v", sw.UserID, err)
			continue
		}
		if err := s.repos.Switch.MarkReminder1Sent(ctx, sw); err != nil {
			log.Printf("failed to mark reminder1 sent for switch %s: %v", sw.ID, err)
		}
	}
}

// CheckInByEmailToken uses a single-use link from a reminder. After the trigger, it stops the delivery.
func (s *SwitchService) CheckInByEmailToken(ctx context.Context, token, ipAddress string) (*models.SwitchSettings, error) {
	sw, err := s.repos.Switch.GetByEmailCheckinToken(ctx, token)
	if err != nil {
		return nil, err
	}
	if sw == nil {
		return nil, apierr.New(http.StatusBadRequest, "invalid_token", "This check-in link is invalid or has already been used")
	}
	if sw.Status == "triggered" {
		sw, err = s.Abort(ctx, sw.UserID)
	} else {
		sw, err = s.CheckIn(ctx, sw.UserID, "email", ipAddress)
	}
	if err != nil {
		return nil, err
	}
	if sw.Status != "active" {
		return nil, errSwitchNotActive
	}
	if err := s.repos.Switch.ClearEmailCheckinToken(ctx, sw.UserID); err != nil {
		log.Printf("check-in link of user %s: %v", sw.UserID, err)
	}
	return sw, nil
}

func (s *SwitchService) sendReminders2(ctx context.Context) {
	switches, err := s.repos.Switch.GetPendingReminders2(ctx)
	if err != nil {
		return
	}
	for _, sw := range switches {
		user, err := s.repos.Users.GetByID(ctx, sw.UserID)
		if err != nil || user == nil {
			continue
		}
		timeLeft := formatHoursLeft(user.Language, time.Until(sw.NextCheckinDeadline.Time))
		token := s.generateEmailCheckinToken(ctx, sw.UserID)
		checkinURL := fmt.Sprintf("%s/checkin?token=%s", s.cfg.BaseURL, token)
		err = s.email.Send(user.Email, user.Language, "checkin_reminder2", map[string]string{
			"display_name": user.DisplayName,
			"time_left":    timeLeft,
			"checkin_url":  checkinURL,
			"app_name":     resolveAppName(ctx, s.repos, s.cfg),
		})
		if err != nil {
			// The next run tries again.
			log.Printf("checkin_reminder2: user %s: %v", sw.UserID, err)
			continue
		}
		if err := s.repos.Switch.MarkReminder2Sent(ctx, sw); err != nil {
			log.Printf("failed to mark reminder2 sent for switch %s: %v", sw.ID, err)
		}
	}
}

func (s *SwitchService) sendFinalWarnings(ctx context.Context) {
	switches, err := s.repos.Switch.GetPendingFinalWarnings(ctx)
	if err != nil {
		return
	}
	for _, sw := range switches {
		user, err := s.repos.Users.GetByID(ctx, sw.UserID)
		if err != nil || user == nil {
			continue
		}
		err = s.email.Send(user.Email, user.Language, "checkin_final_warning", map[string]string{
			"display_name": user.DisplayName,
			"checkin_url":  fmt.Sprintf("%s/dashboard", s.cfg.BaseURL),
			"app_name":     resolveAppName(ctx, s.repos, s.cfg),
		})
		if err != nil {
			// The next run tries again.
			log.Printf("checkin_final_warning: user %s: %v", sw.UserID, err)
			continue
		}

		// Also notify trusted contacts with notify_on_final_warning = true
		contacts, _ := s.repos.Beneficiaries.GetTrustedContacts(ctx, sw.UserID)
		for _, tc := range contacts {
			if tc.NotifyOnFinalWarning {
				s.email.SendAsync(ctx, tc.Email, tc.Language, "trusted_contact_final_warning", map[string]string{
					"contact_name": tc.Name,
					"owner_name":   user.DisplayName,
					"app_name":     resolveAppName(ctx, s.repos, s.cfg),
				})
			}
		}

		if err := s.repos.Switch.MarkFinalWarningSent(ctx, sw); err != nil {
			log.Printf("failed to mark final warning sent for switch %s: %v", sw.ID, err)
		}
	}
}

func (s *SwitchService) triggerOverdue(ctx context.Context) {
	switches, err := s.repos.Switch.GetOverdueActive(ctx)
	if err != nil {
		log.Printf("switch checker: reading overdue timers: %v", err)
		return
	}
	for _, sw := range switches {
		// The owner can check in at this moment, so look at the deadline again.
		err := s.startAbortWindow(ctx, sw.UserID, func(sw *models.SwitchSettings) bool {
			return sw.Status == "active" && sw.NextCheckinDeadline.Valid && sw.NextCheckinDeadline.Time.Before(time.Now())
		})
		if err != nil {
			log.Printf("switch checker: trigger for user %s: %v", sw.UserID, err)
		}
	}
}

// startAbortWindow triggers the switch, and tells the owner and the trusted contacts how to stop the delivery.
func (s *SwitchService) startAbortWindow(ctx context.Context, userID string, isDue func(*models.SwitchSettings) bool) error {
	user, err := s.repos.Users.GetByID(ctx, userID)
	if err != nil || user == nil {
		return err
	}
	sw, changed, err := s.repos.Switch.Modify(ctx, userID, func(sw *models.SwitchSettings) bool {
		if !isDue(sw) {
			return false
		}
		now := time.Now()
		sw.Status = "triggered"
		sw.TriggeredAt.Time, sw.TriggeredAt.Valid = now, true
		sw.AbortDeadline.Time, sw.AbortDeadline.Valid = now.Add(time.Duration(sw.AbortWindowHours)*time.Hour), true
		return true
	})
	if err != nil || !changed {
		return err
	}
	abortDeadline := sw.AbortDeadline.Time
	appName := resolveAppName(ctx, s.repos, s.cfg)

	s.email.SendAsync(ctx, user.Email, user.Language, "switch_triggered", map[string]string{
		"display_name":   user.DisplayName,
		"abort_url":      s.cfg.BaseURL + "/dashboard?abort=true",
		"abort_deadline": formatDeadline(user.Language, abortDeadline.In(locFromUser(user))),
		"app_name":       appName,
	})

	contacts, err := s.repos.Beneficiaries.GetTrustedContacts(ctx, userID)
	if err != nil {
		log.Printf("switch checker: trusted contacts of user %s: %v", userID, err)
	}
	for _, tc := range contacts {
		vars := map[string]string{
			"contact_name": tc.Name,
			"owner_name":   user.DisplayName,
			"app_name":     appName,
			"abort_url":    "",
		}
		if tc.CanAbort {
			if rawToken, err := generateDeliveryToken(); err == nil {
				tc.AbortTokenHash = models.NullString{NullString: sql.NullString{String: hashToken(rawToken), Valid: true}}
				tc.AbortTokenExpires = models.NullTime{NullTime: sql.NullTime{Time: abortDeadline, Valid: true}}
				if err := s.repos.Beneficiaries.UpdateTrustedContact(ctx, tc); err == nil {
					vars["abort_url"] = fmt.Sprintf("%s/abort?token=%s", s.cfg.BaseURL, rawToken)
				}
			}
		}
		s.email.SendAsync(ctx, tc.Email, tc.Language, "trusted_contact_triggered", vars)
	}
	log.Printf("switch triggered for user %s, abort deadline: %s", userID, abortDeadline.Format(time.RFC3339))
	return nil
}

func (s *SwitchService) deliverTriggered(ctx context.Context) {
	switches, err := s.repos.Switch.GetTriggeredPastAbortWindow(ctx)
	if err != nil {
		log.Printf("switch checker: reading triggered timers: %v", err)
		return
	}
	for _, sw := range switches {
		if !retryNow(time.Since(sw.AbortDeadline.Time), time.Now()) {
			continue
		}
		err := s.delivery.DeliverVaults(ctx, sw.UserID)
		if err != nil {
			// The switch stays triggered, so the next run sends the missing links.
			log.Printf("delivery is not complete for user %s: %v", sw.UserID, err)
		} else if _, _, err := s.repos.Switch.Modify(ctx, sw.UserID, func(sw *models.SwitchSettings) bool {
			if sw.Status != "triggered" {
				return false
			}
			sw.Status = "delivered"
			return true
		}); err != nil {
			log.Printf("failed to mark switch delivered for user %s: %v", sw.UserID, err)
		}
		s.delivery.cancelIfOwnerIsBack(ctx, sw.UserID)
	}
}

// retryNow slows the retries down to one per hour after the first day.
func retryNow(late time.Duration, now time.Time) bool {
	return late < 24*time.Hour || now.Minute() < 5
}
