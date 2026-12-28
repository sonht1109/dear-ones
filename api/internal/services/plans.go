package services

import (
	"context"
	"database/sql"
	"errors"
	"log"
	"net/http"
	"strings"
	"unicode/utf8"

	"github.com/sonht1109/dear-ones/api/internal/apierr"
	"github.com/sonht1109/dear-ones/api/internal/config"
	"github.com/sonht1109/dear-ones/api/internal/models"
	"github.com/sonht1109/dear-ones/api/internal/repository"
)

const (
	planFree = "free"
	planPlus = "plus"

	maxPlanNoteLength = 500
)

// PlanLimits uses -1 for a value without a limit. With 0 MB for a file, the user cannot upload files.
type PlanLimits struct {
	MaxVaults        int   `json:"max_vaults"`
	MaxBeneficiaries int   `json:"max_beneficiaries"`
	MaxFileSizeMB    int64 `json:"max_file_size_mb"`
	MaxStorageMB     int64 `json:"max_storage_mb"`
}

var noLimits = PlanLimits{
	MaxVaults:        repository.Unlimited,
	MaxBeneficiaries: repository.Unlimited,
	MaxFileSizeMB:    repository.Unlimited,
	MaxStorageMB:     repository.Unlimited,
}

// The limits apply only to new items. Delivery, check-in and changes must never depend on the plan,
// because a plan can change shortly before a delivery.
var planLimits = map[string]PlanLimits{
	planFree: {MaxVaults: 1, MaxBeneficiaries: 1},
	planPlus: {MaxVaults: repository.Unlimited, MaxBeneficiaries: repository.Unlimited, MaxFileSizeMB: 100, MaxStorageMB: 5 << 10},
}

func validPlan(plan string) error {
	if _, ok := planLimits[plan]; !ok {
		return apierr.New(http.StatusBadRequest, "invalid_plan", "Plan must be 'free' or 'plus'")
	}
	return nil
}

func plansEnabled(ctx context.Context, repos *repository.Repos) (bool, error) {
	v, err := repos.SystemConfig.Get(ctx, "plans_enabled")
	if errors.Is(err, sql.ErrNoRows) {
		return false, nil
	}
	return v == "true", err
}

// defaultPlan is the plan of an account or invite if the admin did not choose one. While the limits are off,
// it is the larger plan, so that nobody gets limits when the admin turns them on later.
func defaultPlan(ctx context.Context, repos *repository.Repos) (string, error) {
	enabled, err := plansEnabled(ctx, repos)
	if err != nil {
		return "", err
	}
	if enabled {
		return planFree, nil
	}
	return planPlus, nil
}

// hasPlanLimits is false for admins.
func hasPlanLimits(ctx context.Context, repos *repository.Repos, user *models.User) (bool, error) {
	if user.Role == "admin" {
		return false, nil
	}
	return plansEnabled(ctx, repos)
}

func limitsOf(ctx context.Context, repos *repository.Repos, userID string) (PlanLimits, error) {
	user, err := repos.Users.GetByID(ctx, userID)
	if err != nil {
		return PlanLimits{}, apierr.ErrInternal
	}
	if user == nil {
		return PlanLimits{}, apierr.ErrNotFound
	}
	limited, err := hasPlanLimits(ctx, repos, user)
	if err != nil {
		return PlanLimits{}, apierr.ErrInternal
	}
	if !limited {
		return noLimits, nil
	}
	return limitsOfPlan(user.Plan), nil
}

func limitsOfPlan(plan string) PlanLimits {
	if limits, ok := planLimits[plan]; ok {
		return limits
	}
	return planLimits[planFree]
}

type PlanService struct {
	cfg   *config.Config
	repos *repository.Repos
	email *EmailService
}

type PlanInfo struct {
	Limited          bool            `json:"limited"`
	Plan             string          `json:"plan"`
	RequestedAt      models.NullTime `json:"requested_at"`
	Limits           PlanLimits      `json:"limits"`
	StorageUsedBytes int64           `json:"storage_used_bytes"`
}

func (s *PlanService) Get(ctx context.Context, userID string) (*PlanInfo, error) {
	user, err := s.repos.Users.GetByID(ctx, userID)
	if err != nil {
		return nil, apierr.ErrInternal
	}
	if user == nil {
		return nil, apierr.ErrNotFound
	}
	info := &PlanInfo{Plan: user.Plan, RequestedAt: user.PlanRequestedAt, Limits: noLimits}
	if info.Limited, err = hasPlanLimits(ctx, s.repos, user); err != nil {
		return nil, apierr.ErrInternal
	}
	if info.Limited {
		info.Limits = limitsOfPlan(user.Plan)
	}
	if info.StorageUsedBytes, err = s.repos.Files.SizeByUser(ctx, userID); err != nil {
		return nil, apierr.ErrInternal
	}
	return info, nil
}

// RequestUpgrade saves the request and sends an email to all admins. A second request changes nothing.
func (s *PlanService) RequestUpgrade(ctx context.Context, userID, note string) (*PlanInfo, error) {
	note = strings.TrimSpace(note)
	if utf8.RuneCountInString(note) > maxPlanNoteLength {
		return nil, apierr.New(http.StatusBadRequest, "note_too_long", "The note can have at most 500 characters")
	}
	info, err := s.Get(ctx, userID)
	if err != nil {
		return nil, err
	}
	if !info.Limited || info.Plan == planPlus {
		return nil, apierr.New(http.StatusConflict, "no_upgrade", "Your account already has the largest plan")
	}
	isNew, err := s.repos.Users.RequestPlan(ctx, userID, note)
	if err != nil {
		return nil, apierr.ErrInternal
	}
	if isNew {
		s.notifyAdmins(ctx, userID, note)
	}
	return s.Get(ctx, userID)
}

// notifyAdmins only logs a failure, because the admin panel also shows the request.
func (s *PlanService) notifyAdmins(ctx context.Context, userID, note string) {
	user, err := s.repos.Users.GetByID(ctx, userID)
	if err != nil || user == nil {
		log.Printf("plan request: could not load the user: %v", err)
		return
	}
	admins, err := s.repos.Users.ListAdmins(ctx)
	if err != nil {
		log.Printf("plan request: could not load the admins: %v", err)
		return
	}
	data := map[string]string{
		"app_name":  resolveAppName(ctx, s.repos, s.cfg),
		"name":      user.DisplayName,
		"email":     user.Email,
		"message":   orDefault(note, "—"),
		"admin_url": s.cfg.BaseURL + "/admin",
	}
	for _, admin := range admins {
		s.email.SendAsync(ctx, admin.Email, admin.Language, "plan_request", data)
	}
}

// SetPlan changes the plan of a user. If the user has an open request, this is also the answer to it.
func (s *PlanService) SetPlan(ctx context.Context, userID, plan string) error {
	if err := validPlan(plan); err != nil {
		return err
	}
	user, err := s.repos.Users.GetByID(ctx, userID)
	if err != nil {
		return apierr.ErrInternal
	}
	if user == nil {
		return apierr.ErrNotFound
	}
	hadRequest, err := s.repos.Users.SetPlan(ctx, userID, plan)
	if err != nil {
		return apierr.ErrInternal
	}
	if !hadRequest {
		return nil
	}
	template := "plan_declined"
	if plan == planPlus {
		template = "plan_approved"
	}
	s.email.SendAsync(ctx, user.Email, user.Language, template, map[string]string{
		"app_name":     resolveAppName(ctx, s.repos, s.cfg),
		"display_name": user.DisplayName,
		"vaults_url":   s.cfg.BaseURL + "/vaults",
	})
	return nil
}
