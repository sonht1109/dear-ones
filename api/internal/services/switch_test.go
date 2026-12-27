package services

import (
	"context"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/ps-vault/ps-vault/internal/config"
	"github.com/ps-vault/ps-vault/internal/models"
)

func newTestSwitchService(t *testing.T) *SwitchService {
	t.Helper()
	return &SwitchService{cfg: &config.Config{}, repos: newTestRepos(t)}
}

func createTestSwitch(t *testing.T, s *SwitchService, status string) *models.SwitchSettings {
	t.Helper()
	sw := &models.SwitchSettings{ID: uuid.New().String(), UserID: createTestUser(t, s.repos), IsActive: true, CheckInIntervalDays: 7,
		Reminder1DaysBefore: 2, Reminder2HoursBefore: 12, FinalWarningHoursBefore: 2, AbortWindowHours: 12,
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
			sw.PausedUntil.Time = time.Now().Add(tt.pauseEnds)
			sw.PausedUntil.Valid = true
			if err := s.repos.Switch.Update(ctx, sw); err != nil {
				t.Fatal(err)
			}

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
