package services

import (
	"context"
	"errors"
	"fmt"
	"slices"
	"strings"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/sonht1109/dear-ones/api/internal/config"
	"github.com/sonht1109/dear-ones/api/internal/models"
	"github.com/sonht1109/dear-ones/api/internal/repository"
	"github.com/wneessen/go-mail"
)

func newTestSwitchService(t *testing.T) *SwitchService {
	t.Helper()
	cfg, repos := &config.Config{SMTPFrom: "from@example.com"}, newTestRepos(t)
	email := NewEmailService(cfg, repos)
	email.transport = func(smtpSettings, *mail.Msg) error { return nil }
	return &SwitchService{cfg: cfg, repos: repos, email: email, delivery: &DeliveryService{cfg: cfg, repos: repos, email: email}}
}

func createTestSwitch(t *testing.T, s *SwitchService, status string) *models.SwitchSettings {
	t.Helper()
	sw := &models.SwitchSettings{ID: uuid.New().String(), UserID: createTestUser(t, s.repos), IsActive: true, CheckInIntervalDays: 7,
		Reminder1HoursBefore: 48, Reminder2HoursBefore: 12, FinalWarningHoursBefore: 2, AbortWindowHours: 12,
		MaxPauseDays: 180, Status: status}
	if err := s.repos.Switch.Create(context.Background(), sw); err != nil {
		t.Fatal(err)
	}
	return sw
}

func TestResumePausedSwitches(t *testing.T) {
	s := newTestSwitchService(t)
	ctx := context.Background()

	tests := []struct {
		name       string
		pauseEnds  time.Duration
		wantStatus string
	}{
		{"pause ended", -time.Hour, "active"},
		{"pause still runs", time.Hour, "paused"},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			sw := createTestSwitch(t, s, "paused")
			execTestSQL(t, `UPDATE switch_settings SET paused_until = $2 WHERE user_id = $1`, sw.UserID, time.Now().Add(tt.pauseEnds))

			s.resumePausedSwitches(ctx)

			got, err := s.repos.Switch.GetByUserID(ctx, sw.UserID)
			if err != nil {
				t.Fatal(err)
			}
			if got.Status != tt.wantStatus {
				t.Fatalf("status = %q, want %q", got.Status, tt.wantStatus)
			}
			if tt.wantStatus == "active" && time.Until(got.NextCheckinDeadline.Time) < 6*24*time.Hour {
				t.Fatalf("deadline = %v, want a full new interval", got.NextCheckinDeadline.Time)
			}
		})
	}
}

func TestPauseAlwaysEnds(t *testing.T) {
	s := newTestSwitchService(t)
	limit := 180 * 24 * time.Hour

	for name, resumeAt := range map[string]time.Time{
		"no end date":       {},
		"end date too late": time.Now().Add(2 * limit),
	} {
		t.Run(name, func(t *testing.T) {
			sw := createTestSwitch(t, s, "active")
			got, err := s.Pause(context.Background(), sw.UserID, resumeAt, "")
			if err != nil {
				t.Fatal(err)
			}
			left := time.Until(got.PausedUntil.Time)
			if !got.PausedUntil.Valid || left > limit || left < limit-time.Hour {
				t.Fatalf("pause ends in %v, want about %v", left, limit)
			}
		})
	}
}

func setTestSwitch(t *testing.T, sw *models.SwitchSettings, status string, deadline, abortDeadline time.Time) {
	t.Helper()
	execTestSQL(t, `UPDATE switch_settings SET status = $2, next_checkin_deadline = $3, abort_deadline = $4 WHERE user_id = $1`,
		sw.UserID, status, deadline, abortDeadline)
}

func testSwitchStatus(t *testing.T, s *SwitchService, userID string) *models.SwitchSettings {
	t.Helper()
	sw, err := s.repos.Switch.GetByUserID(context.Background(), userID)
	if err != nil {
		t.Fatal(err)
	}
	return sw
}

// createTestVault adds one recipient for each tier. An empty tier means no tier.
func createTestVault(t *testing.T, s *SwitchService, userID, accessMode string, tierNames ...string) string {
	t.Helper()
	ctx := context.Background()
	v := &models.Vault{ID: uuid.New().String(), UserID: userID, Name: "Vault", Icon: "x", Color: "x", Status: "active",
		CEKEnvelope: "x", PostDeliveryRetention: "keep", SwitchEnabled: true}
	if err := s.repos.Vaults.Create(ctx, v); err != nil {
		t.Fatal(err)
	}
	execTestSQL(t, `UPDATE vaults SET access_mode = $2, cascade_window_days = 5 WHERE id = $1`, v.ID, accessMode)
	for i, tier := range tierNames {
		b := &models.Beneficiary{ID: uuid.New().String(), UserID: userID, Name: "R", Email: fmt.Sprintf("r%d@example.com", i),
			IsActive: true, VerificationMethod: "both"}
		if err := s.repos.Beneficiaries.Create(ctx, b); err != nil {
			t.Fatal(err)
		}
		vb := &models.VaultBeneficiary{ID: uuid.New().String(), VaultID: v.ID, BeneficiaryID: b.ID, BeneficiaryCEKEnvelope: "x"}
		if err := s.repos.Beneficiaries.AssignToVault(ctx, vb); err != nil {
			t.Fatal(err)
		}
		if tier != "" {
			if err := s.repos.Beneficiaries.UpdateVaultBeneficiaryTier(ctx, v.ID, b.ID, &tier, nil); err != nil {
				t.Fatal(err)
			}
		}
	}
	return v.ID
}

// testLinks returns "x" for each recipient who has a link, and "-" for the others.
func testLinks(t *testing.T, s *SwitchService, vaultID string) string {
	t.Helper()
	recipients, err := s.repos.Beneficiaries.ListRecipients(context.Background(), vaultID)
	if err != nil {
		t.Fatal(err)
	}
	slices.SortFunc(recipients, func(a, b *repository.Recipient) int { return strings.Compare(a.Email, b.Email) })
	links := ""
	for _, r := range recipients {
		if r.HasLink {
			links += "x"
		} else {
			links += "-"
		}
	}
	return links
}

func TestDelivery(t *testing.T) {
	s := newTestSwitchService(t)
	ctx := context.Background()
	past := time.Now().Add(-time.Hour)

	tests := []struct {
		name, mode         string
		tiers              []string
		first, afterWindow string
	}{
		{"everyone at once", "simultaneous", []string{"", ""}, "xx", "xx"},
		{"old tiers in a simultaneous vault", "simultaneous", []string{"primary", "secondary"}, "xx", "xx"},
		{"tiers", "cascading", []string{"", "primary", "secondary", "tertiary"}, "xx--", "xxx-"},
		{"no primary tier", "cascading", []string{"secondary", "tertiary"}, "x-", "xx"},
		{"no secondary tier", "cascading", []string{"primary", "tertiary"}, "x-", "xx"},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			sw := createTestSwitch(t, s, "triggered")
			vaultID := createTestVault(t, s, sw.UserID, tt.mode, tt.tiers...)
			setTestSwitch(t, sw, "triggered", past, past)

			s.deliverTriggered(ctx)
			s.delivery.AdvanceTiers(ctx)
			if got := testSwitchStatus(t, s, sw.UserID).Status; got != "delivered" {
				t.Fatalf("status = %q", got)
			}
			if got := testLinks(t, s, vaultID); got != tt.first {
				t.Fatalf("first links = %s, want %s", got, tt.first)
			}

			sixDays := func() {
				execTestSQL(t, `UPDATE vault_beneficiaries SET tier_unlocked_at = tier_unlocked_at - INTERVAL '6 days' WHERE vault_id = $1`, vaultID)
			}
			sixDays()
			s.delivery.AdvanceTiers(ctx)
			if got := testLinks(t, s, vaultID); got != tt.afterWindow {
				t.Fatalf("links after the window = %s, want %s", got, tt.afterWindow)
			}

			// The owner is alive. No tier may get a link after this.
			if _, err := s.RevokeDeliveries(ctx, sw.UserID); err != nil {
				t.Fatal(err)
			}
			sixDays()
			s.runChecks(ctx)
			if got := strings.Trim(testLinks(t, s, vaultID), "-"); got != "" {
				t.Fatal("a recipient has a link after the owner revoked the delivery")
			}
			if got := testSwitchStatus(t, s, sw.UserID).Status; got != "active" {
				t.Fatalf("status after revoke = %q", got)
			}
		})
	}
}

func TestDeliveryStopsWhenARecipientOpensTheVault(t *testing.T) {
	recipient := func(tier string, unlockedDaysAgo int, opened bool) *repository.Recipient {
		r := &repository.Recipient{Tier: tier, Opened: opened}
		if unlockedDaysAgo >= 0 {
			r.TierUnlockedAt.Time, r.TierUnlockedAt.Valid = time.Now().AddDate(0, 0, -unlockedDaysAgo), true
		}
		return r
	}
	tests := []struct {
		name       string
		recipients []*repository.Recipient
		want       string
	}{
		{"window runs", []*repository.Recipient{recipient("primary", 4, false), recipient("secondary", -1, false)}, ""},
		{"window ended", []*repository.Recipient{recipient("primary", 6, false), recipient("secondary", -1, false)}, "secondary"},
		{"one of the tier opened it", []*repository.Recipient{recipient("primary", 6, false), recipient("primary", 6, true), recipient("secondary", -1, false)}, ""},
		{"last tier", []*repository.Recipient{recipient("tertiary", 6, false)}, ""},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			if got := tierToUnlock(tt.recipients, 5, time.Now()); got != tt.want {
				t.Fatalf("got %q, want %q", got, tt.want)
			}
		})
	}
}

func TestFailedDeliveryEmailIsSentAgain(t *testing.T) {
	s := newTestSwitchService(t)
	ctx := context.Background()
	sw := createTestSwitch(t, s, "triggered")
	vaultID := createTestVault(t, s, sw.UserID, "simultaneous", "", "")
	past := time.Now().Add(-time.Hour)
	setTestSwitch(t, sw, "triggered", past, past)

	ok := s.email.transport
	s.email.transport = func(_ smtpSettings, msg *mail.Msg) error {
		if to := msg.GetToString(); len(to) == 1 && strings.Contains(to[0], "r0@") {
			return errors.New("the mail server is down")
		}
		return nil
	}
	s.deliverTriggered(ctx)
	if got, status := testLinks(t, s, vaultID), testSwitchStatus(t, s, sw.UserID).Status; got != "-x" || status != "triggered" {
		t.Fatalf("after a failure: links = %s, status = %q", got, status)
	}
	s.email.transport = ok
	s.deliverTriggered(ctx)
	if got, status := testLinks(t, s, vaultID), testSwitchStatus(t, s, sw.UserID).Status; got != "xx" || status != "delivered" {
		t.Fatalf("after the retry: links = %s, status = %q", got, status)
	}
}

func TestCheckInByEmailLink(t *testing.T) {
	s := newTestSwitchService(t)
	ctx := context.Background()
	soon := time.Now().Add(time.Hour)

	for status, wantErr := range map[string]bool{"active": false, "triggered": false, "paused": true, "delivered": true} {
		t.Run(status, func(t *testing.T) {
			sw := createTestSwitch(t, s, status)
			setTestSwitch(t, sw, status, soon, soon)
			token := uuid.New().String()
			if err := s.repos.Switch.SetEmailCheckinToken(ctx, sw.UserID, token); err != nil {
				t.Fatal(err)
			}
			_, err := s.CheckInByEmailToken(ctx, token, "")
			if (err != nil) != wantErr {
				t.Fatalf("err = %v, want an error: %v", err, wantErr)
			}
			got := testSwitchStatus(t, s, sw.UserID)
			if wantErr && got.Status != status {
				t.Fatalf("status = %q, want no change", got.Status)
			}
			if !wantErr {
				if got.Status != "active" || time.Until(got.NextCheckinDeadline.Time) < 6*24*time.Hour {
					t.Fatalf("status = %q, deadline = %v, want a full new period", got.Status, got.NextCheckinDeadline.Time)
				}
				if _, err := s.CheckInByEmailToken(ctx, token, ""); err == nil {
					t.Fatal("the link must work only once")
				}
			}
		})
	}
}

func TestChecker(t *testing.T) {
	s := newTestSwitchService(t)
	ctx := context.Background()
	past, soon := time.Now().Add(-time.Hour), time.Now().Add(time.Hour)

	tests := []struct {
		name, status    string
		deadline, abort time.Time
		lastRun         time.Duration
		disabled        bool
		want            string
	}{
		{"deadline passed", "active", past, past, time.Minute, false, "triggered"},
		{"deadline passed during downtime", "active", past, past, 10 * time.Hour, false, "active"},
		{"deadline passed, user disabled", "active", past, past, time.Minute, true, "active"},
		{"abort window runs", "triggered", past, soon, time.Minute, false, "triggered"},
		{"abort window ended", "triggered", past, past, time.Minute, false, "delivered"},
		{"abort window ended during downtime", "triggered", past, past, 10 * time.Hour, false, "triggered"},
		{"abort window ended, user disabled", "triggered", past, past, time.Minute, true, "triggered"},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			sw := createTestSwitch(t, s, tt.status)
			setTestSwitch(t, sw, tt.status, tt.deadline, tt.abort)
			if tt.disabled {
				if err := s.repos.Users.SetActive(ctx, sw.UserID, false); err != nil {
					t.Fatal(err)
				}
			}
			if err := s.repos.SystemConfig.Set(ctx, schedulerHeartbeatKey, time.Now().UTC().Add(-tt.lastRun).Format(time.RFC3339)); err != nil {
				t.Fatal(err)
			}
			s.runChecks(ctx)
			if got := testSwitchStatus(t, s, sw.UserID).Status; got != tt.want {
				t.Fatalf("status = %q, want %q", got, tt.want)
			}
		})
	}
}

func TestReminders(t *testing.T) {
	s := newTestSwitchService(t)
	ctx := context.Background()

	tests := []struct {
		name                 string
		first, second, final int
		period, left         time.Duration
		want                 string
	}{
		{"first is due", 48, 12, 2, 168 * time.Hour, 47 * time.Hour, "first"},
		{"second replaces first", 48, 12, 2, 168 * time.Hour, 11 * time.Hour, "second"},
		{"final replaces all", 48, 12, 2, 168 * time.Hour, time.Hour, "final"},
		{"second and final at the same time", 48, 3, 3, 24 * time.Hour, 179 * time.Minute, "final"},
		{"first is longer than the period", 48, 3, 2, 24 * time.Hour, 23 * time.Hour, ""},
		{"second is closer to the deadline than final", 48, 1, 24, 168 * time.Hour, 30 * time.Minute, "second final"},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			sw := createTestSwitch(t, s, "active")
			deadline := time.Now().Add(tt.left)
			execTestSQL(t, `UPDATE switch_settings SET reminder1_hours_before = $2, reminder2_hours_before = $3,
				final_warning_hours_before = $4, next_checkin_deadline = $5, last_checkin_at = $6 WHERE user_id = $1`,
				sw.UserID, tt.first, tt.second, tt.final, deadline, deadline.Add(-tt.period))

			s.sendReminders1(ctx)
			s.sendReminders2(ctx)
			s.sendFinalWarnings(ctx)

			got := testSwitchStatus(t, s, sw.UserID)
			var sent []string
			for _, r := range []struct {
				name string
				at   models.NullTime
			}{{"first", got.Reminder1SentAt}, {"second", got.Reminder2SentAt}, {"final", got.FinalWarningSentAt}} {
				if r.at.Valid {
					sent = append(sent, r.name)
				}
			}
			if strings.Join(sent, " ") != tt.want {
				t.Fatalf("sent = %q, want %q", sent, tt.want)
			}
		})
	}
}

func TestValidateReminders(t *testing.T) {
	valid := models.SwitchSettings{CheckInIntervalDays: 7, Reminder1HoursBefore: 48, Reminder2HoursBefore: 12, FinalWarningHoursBefore: 2, AbortWindowHours: 12}
	old := models.SwitchSettings{CheckInIntervalDays: 1, Reminder1HoursBefore: 48, Reminder2HoursBefore: 3, FinalWarningHoursBefore: 3, AbortWindowHours: 12}
	n := func(v int) *int { return &v }

	for _, tt := range []struct {
		name    string
		sw      models.SwitchSettings
		input   UpdateSwitchInput
		wantErr bool
	}{
		{"correct order", valid, UpdateSwitchInput{Reminder1HoursBefore: n(36)}, false},
		{"first is as long as the interval", valid, UpdateSwitchInput{CheckInIntervalDays: n(2)}, true},
		{"first and second are equal", valid, UpdateSwitchInput{Reminder1HoursBefore: n(12)}, true},
		{"second and final are equal", valid, UpdateSwitchInput{Reminder2HoursBefore: n(2)}, true},
		{"old settings do not block other changes", old, UpdateSwitchInput{Reminder1HoursBefore: n(48), AbortWindowHours: n(24)}, false},
		{"old settings can be corrected", old, UpdateSwitchInput{Reminder1HoursBefore: n(18), Reminder2HoursBefore: n(6)}, false},
	} {
		t.Run(tt.name, func(t *testing.T) {
			if err := tt.input.validate(&tt.sw); (err != nil) != tt.wantErr {
				t.Fatalf("err = %v, want an error: %v", err, tt.wantErr)
			}
		})
	}
}

func TestComputeDeadline(t *testing.T) {
	sw := &models.SwitchSettings{}
	sw.PreferredCheckinHour.Valid = true
	now := time.Date(2026, 1, 10, 23, 0, 0, 0, time.UTC)
	for hour, want := range map[int32]time.Time{
		0:  time.Date(2026, 1, 12, 0, 0, 0, 0, time.UTC),
		20: time.Date(2026, 1, 11, 20, 0, 0, 0, time.UTC),
	} {
		sw.PreferredCheckinHour.Int32 = hour
		if got := computeDeadline(now, 1, sw, time.UTC); !got.Equal(want) {
			t.Errorf("hour %d: got %v, want %v", hour, got, want)
		}
	}
}
