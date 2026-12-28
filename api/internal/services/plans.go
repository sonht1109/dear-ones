package services

import (
	"context"
	"fmt"
	"log"
	"net/http"
	"strconv"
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
	MaxVaults        int64 `json:"max_vaults"`
	MaxBeneficiaries int64 `json:"max_beneficiaries"`
	MaxFileSizeMB    int64 `json:"max_file_size_mb"`
	MaxStorageMB     int64 `json:"max_storage_mb"`
}

var noLimits = PlanLimits{
	MaxVaults:        repository.Unlimited,
	MaxBeneficiaries: repository.Unlimited,
	MaxFileSizeMB:    repository.Unlimited,
	MaxStorageMB:     repository.Unlimited,
}

// These values apply until the admin saves other ones.
//
// The limits apply only to new items. Delivery, check-in and changes must never depend on the plan,
// because a plan can change shortly before a delivery.
var defaultPlanLimits = map[string]PlanLimits{
	planFree: {MaxVaults: 1, MaxBeneficiaries: 1},
	planPlus: {MaxVaults: repository.Unlimited, MaxBeneficiaries: repository.Unlimited, MaxFileSizeMB: 100, MaxStorageMB: 5 << 10},
}

// maxPlanLimit keeps the number of bytes in the range of an int64.
const maxPlanLimit = 1_000_000_000

// configFields returns the fields by their configuration key.
func (l *PlanLimits) configFields(plan string) map[string]*int64 {
	prefix := "plan_" + plan + "_"
	return map[string]*int64{
		prefix + "max_vaults":        &l.MaxVaults,
		prefix + "max_beneficiaries": &l.MaxBeneficiaries,
		prefix + "max_file_size_mb":  &l.MaxFileSizeMB,
		prefix + "max_storage_mb":    &l.MaxStorageMB,
	}
}

// parsePlanLimit reads a configuration value. An empty value means that there is no limit.
func parsePlanLimit(value string) (int64, error) {
	if value == "" {
		return repository.Unlimited, nil
	}
	n, err := strconv.ParseInt(value, 10, 64)
	if err != nil || n < 0 || n > maxPlanLimit {
		return 0, fmt.Errorf("%q is not a whole number from 0 to %d", value, maxPlanLimit)
	}
	return n, nil
}

func formatPlanLimit(n int64) string {
	if n < 0 {
		return ""
	}
	return strconv.FormatInt(n, 10)
}

func isPlanLimitKey(key string) bool {
	for plan, limits := range defaultPlanLimits {
		if _, ok := limits.configFields(plan)[key]; ok {
			return true
		}
	}
	return false
}

// addDefaultPlanLimits adds the limits that the admin did not change.
func addDefaultPlanLimits(values map[string]string) {
	for plan, limits := range defaultPlanLimits {
		for key, field := range limits.configFields(plan) {
			if _, ok := values[key]; !ok {
				values[key] = formatPlanLimit(*field)
			}
		}
	}
}

func validPlan(plan string) error {
	if _, ok := defaultPlanLimits[plan]; !ok {
		return apierr.New(http.StatusBadRequest, "invalid_plan", "Plan must be 'free' or 'plus'")
	}
	return nil
}

// hasPlanLimits is false for admins.
func hasPlanLimits(user *models.User) bool {
	return user.Role != "admin"
}

func limitsOf(ctx context.Context, repos *repository.Repos, userID string) (PlanLimits, error) {
	user, err := repos.Users.GetByID(ctx, userID)
	if err != nil {
		return PlanLimits{}, apierr.ErrInternal
	}
	if user == nil {
		return PlanLimits{}, apierr.ErrNotFound
	}
	if !hasPlanLimits(user) {
		return noLimits, nil
	}
	return limitsOfPlan(ctx, repos, user.Plan)
}

func limitsOfPlan(ctx context.Context, repos *repository.Repos, plan string) (PlanLimits, error) {
	limits, ok := defaultPlanLimits[plan]
	if !ok {
		plan = planFree
		limits = defaultPlanLimits[plan]
	}
	values, err := repos.SystemConfig.GetAll(ctx)
	if err != nil {
		return PlanLimits{}, apierr.ErrInternal
	}
	for key, field := range limits.configFields(plan) {
		value, ok := values[key]
		if !ok {
			continue
		}
		if *field, err = parsePlanLimit(value); err != nil {
			log.Printf("plan limit %s: %v", key, err)
			return PlanLimits{}, apierr.ErrInternal
		}
	}
	if limits.MaxStorageMB == 0 {
		limits.MaxFileSizeMB = 0
	}
	return limits, nil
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
	info := &PlanInfo{Limited: hasPlanLimits(user), Plan: user.Plan, RequestedAt: user.PlanRequestedAt, Limits: noLimits}
	if info.Limited {
		if info.Limits, err = limitsOfPlan(ctx, s.repos, user.Plan); err != nil {
			return nil, err
		}
		// Show the limit that really applies to a file.
		serverMB := maxFileSizeMB(ctx, s.repos, s.cfg)
		if info.Limits.MaxFileSizeMB < 0 || info.Limits.MaxFileSizeMB > serverMB {
			info.Limits.MaxFileSizeMB = serverMB
		}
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
		"settings_url": s.cfg.BaseURL + "/settings",
	})
	return nil
}
