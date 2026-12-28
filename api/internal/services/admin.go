package services

import (
	"context"
	"crypto/rand"
	"encoding/hex"
	"fmt"
	"net/http"
	"slices"
	"strconv"
	"time"

	"github.com/google/uuid"
	"github.com/sonht1109/dear-ones/api/internal/apierr"
	"github.com/sonht1109/dear-ones/api/internal/config"
	"github.com/sonht1109/dear-ones/api/internal/models"
	"github.com/sonht1109/dear-ones/api/internal/repository"
	"github.com/sonht1109/dear-ones/api/internal/secrets"
	"github.com/sonht1109/dear-ones/api/internal/storage"
)

type AdminService struct {
	cfg   *config.Config
	repos *repository.Repos
	email *EmailService
}

// ─── Dashboard ────────────────────────────────────────────────────────────────

type DashboardStats struct {
	TotalUsers       int            `json:"total_users"`
	TotalVaults      int            `json:"total_vaults"`
	TotalEntries     int            `json:"total_entries"`
	StorageUsedBytes int64          `json:"storage_used_bytes"`
	SwitchStatus     map[string]int `json:"switch_status"`
}

func (s *AdminService) GetDashboard(ctx context.Context) (*DashboardStats, error) {
	users, _ := s.repos.Users.Count(ctx)
	vaults, _ := s.repos.Vaults.Count(ctx)
	entries, _ := s.repos.Entries.Count(ctx)
	storageBytes, _ := s.repos.Files.TotalSize(ctx)
	switchCounts, _ := s.repos.Switch.CountByStatus(ctx)

	return &DashboardStats{
		TotalUsers:       users,
		TotalVaults:      vaults,
		TotalEntries:     entries,
		StorageUsedBytes: storageBytes,
		SwitchStatus:     switchCounts,
	}, nil
}

// ─── Users ────────────────────────────────────────────────────────────────────

type AdminUserSummary struct {
	ID               string          `json:"id"`
	Email            string          `json:"email"`
	DisplayName      string          `json:"display_name"`
	Role             string          `json:"role"`
	IsActive         bool            `json:"is_active"`
	MFAEnabled       bool            `json:"mfa_enabled"`
	VaultCount       int             `json:"vault_count"`
	StorageUsedBytes int64           `json:"storage_used_bytes"`
	Plan             string          `json:"plan"`
	PlanRequestedAt  models.NullTime `json:"plan_requested_at"`
	PlanRequestNote  string          `json:"plan_request_note"`
	LastLoginAt      models.NullTime `json:"last_login_at,omitempty"`
	CreatedAt        time.Time       `json:"created_at"`
}

func (s *AdminService) ListUsers(ctx context.Context, limit, offset int) ([]*AdminUserSummary, int, error) {
	users, total, err := s.repos.Users.List(ctx, limit, offset)
	if err != nil {
		return nil, 0, apierr.ErrInternal
	}

	summaries := make([]*AdminUserSummary, 0, len(users))
	for _, u := range users {
		vaultCount, _ := s.repos.Vaults.CountByUser(ctx, u.ID)
		storageBytes, _ := s.repos.Files.SizeByUser(ctx, u.ID)
		summaries = append(summaries, &AdminUserSummary{
			ID:               u.ID,
			Email:            u.Email,
			DisplayName:      u.DisplayName,
			Role:             u.Role,
			IsActive:         u.IsActive,
			MFAEnabled:       u.MFAEnabled,
			VaultCount:       vaultCount,
			StorageUsedBytes: storageBytes,
			Plan:             u.Plan,
			PlanRequestedAt:  u.PlanRequestedAt,
			PlanRequestNote:  u.PlanRequestNote,
			LastLoginAt:      u.LastLoginAt,
			CreatedAt:        u.CreatedAt,
		})
	}
	return summaries, total, nil
}

func (s *AdminService) SetUserRole(ctx context.Context, requesterID, targetID, role string) error {
	if role != "admin" && role != "user" {
		return apierr.New(http.StatusBadRequest, "invalid_role", "Role must be 'admin' or 'user'")
	}
	if requesterID == targetID {
		return apierr.New(http.StatusBadRequest, "cannot_change_own_role", "You cannot change your own role")
	}
	u, err := s.repos.Users.GetByID(ctx, targetID)
	if err != nil || u == nil {
		return apierr.ErrNotFound
	}
	// Prevent demoting the last admin
	if u.Role == "admin" && role == "user" {
		count, err := s.repos.Users.CountAdmins(ctx)
		if err != nil || count <= 1 {
			return apierr.New(http.StatusBadRequest, "last_admin", "Cannot demote the last admin account")
		}
	}
	return s.repos.Users.SetRole(ctx, targetID, role)
}

func (s *AdminService) SetUserActive(ctx context.Context, requesterID, userID string, active bool) error {
	if requesterID == userID {
		return apierr.New(http.StatusBadRequest, "cannot_disable_self", "You cannot disable your own account")
	}
	u, err := s.repos.Users.GetByID(ctx, userID)
	if err != nil || u == nil {
		return apierr.ErrNotFound
	}
	// The timer stands still for a disabled user. Start a full new period, so that it does not trigger at once.
	if active && !u.IsActive {
		_, _, err := s.repos.Switch.Modify(ctx, userID, func(sw *models.SwitchSettings) bool {
			switch sw.Status {
			case "active":
				restartTimer(sw, locFromUser(u))
			case "triggered":
				sw.AbortDeadline.Time = time.Now().Add(time.Duration(sw.AbortWindowHours) * time.Hour)
			default:
				return false
			}
			return true
		})
		if err != nil {
			return apierr.ErrInternal
		}
	}
	return s.repos.Users.SetActive(ctx, userID, active)
}

func (s *AdminService) ForceLogoutUser(ctx context.Context, userID string) error {
	u, err := s.repos.Users.GetByID(ctx, userID)
	if err != nil || u == nil {
		return apierr.ErrNotFound
	}
	return s.repos.Sessions.DeleteAllForUser(ctx, userID)
}

func (s *AdminService) DeleteUser(ctx context.Context, userID string) error {
	u, err := s.repos.Users.GetByID(ctx, userID)
	if err != nil || u == nil {
		return apierr.ErrNotFound
	}
	if u.Role == "admin" {
		return apierr.New(http.StatusBadRequest, "cannot_delete_admin", "Cannot delete an admin account")
	}
	return s.repos.Users.Delete(ctx, userID)
}

// ─── Audit Log ────────────────────────────────────────────────────────────────

func (s *AdminService) ListAuditLog(ctx context.Context, userID, eventType string, limit, offset int) ([]*models.AuditLog, int, error) {
	return s.repos.AuditLog.ListFiltered(ctx, userID, eventType, limit, offset)
}

// ─── Email Queue ──────────────────────────────────────────────────────────────

func (s *AdminService) ListEmailQueue(ctx context.Context, status string, limit, offset int) ([]*models.EmailQueueEntry, int, error) {
	return s.repos.EmailQueue.List(ctx, status, limit, offset)
}

func (s *AdminService) RetryEmail(ctx context.Context, emailID string) error {
	e, err := s.repos.EmailQueue.GetByID(ctx, emailID)
	if err != nil || e == nil {
		return apierr.ErrNotFound
	}
	if err := s.repos.EmailQueue.ResetForRetry(ctx, emailID); err != nil {
		return apierr.ErrInternal
	}
	// Re-send asynchronously
	go func() {
		ctx2 := context.Background()
		if sendErr := s.email.Send(e.ToEmail, defaultLanguage, e.TemplateName, nil); sendErr != nil {
			s.repos.EmailQueue.UpdateStatus(ctx2, emailID, "failed", sendErr.Error()) //nolint:errcheck
		} else {
			s.repos.EmailQueue.UpdateStatus(ctx2, emailID, "sent", "") //nolint:errcheck
		}
	}()
	return nil
}

// ─── Invites ──────────────────────────────────────────────────────────────────

func (s *AdminService) ListInvites(ctx context.Context) ([]*models.InviteCode, error) {
	return s.repos.InviteCodes.List(ctx)
}

func (s *AdminService) DeleteInvite(ctx context.Context, id string) error {
	return s.repos.InviteCodes.Delete(ctx, id)
}

func (s *AdminService) SendInviteEmail(ctx context.Context, id, toEmail, lang string) error {
	ic, err := s.repos.InviteCodes.GetByID(ctx, id)
	if err != nil || ic == nil {
		return apierr.ErrNotFound
	}
	if ic.UsedAt.Valid {
		return apierr.New(http.StatusBadRequest, "invite_already_used", "This invite code has already been used")
	}
	registerURL := fmt.Sprintf("%s/register?code=%s", s.cfg.BaseURL, ic.Code)
	return s.email.Send(toEmail, lang, "invite_code", map[string]string{
		"app_name":     resolveAppName(ctx, s.repos, s.cfg),
		"invite_code":  ic.Code,
		"register_url": registerURL,
		"expires_at":   formatDate(lang, ic.ExpiresAt),
	})
}

// CreateInvite uses the Free plan if plan is empty.
func (s *AdminService) CreateInvite(ctx context.Context, createdBy, plan string) (*models.InviteCode, error) {
	plan = orDefault(plan, planFree)
	if err := validPlan(plan); err != nil {
		return nil, err
	}
	b := make([]byte, 16)
	if _, err := rand.Read(b); err != nil {
		return nil, apierr.ErrInternal
	}
	code := hex.EncodeToString(b)

	ic := &models.InviteCode{
		ID:        uuid.New().String(),
		Code:      code,
		CreatedBy: createdBy,
		Plan:      plan,
		ExpiresAt: time.Now().Add(7 * 24 * time.Hour),
		CreatedAt: time.Now(),
	}
	if err := s.repos.InviteCodes.Create(ctx, ic); err != nil {
		return nil, apierr.ErrInternal
	}
	return ic, nil
}

// ─── Config ───────────────────────────────────────────────────────────────────

var allowedConfigKeys = map[string]bool{
	"max_file_size_mb":               true,
	"registration_mode":              true,
	"downtime_grace_threshold_hours": true,
	"storage_backend":                true,
	"s3_endpoint":                    true,
	"s3_bucket":                      true,
	"s3_region":                      true,
	"s3_access_key":                  true,
	"s3_secret_key":                  true,
	"app_name_override":              true,
	"app_accent_color":               true,
	"cascade_window_default":         true,
	"smtp_host_override":             true,
	"smtp_port_override":             true,
	"smtp_user_override":             true,
	"smtp_pass_override":             true,
	"smtp_from_override":             true,
	"smtp_tls_override":              true,
	"login_counts_as_checkin":        true,
}

func (s *AdminService) GetConfig(ctx context.Context) (map[string]string, error) {
	values, err := s.repos.SystemConfig.GetAll(ctx)
	if err != nil {
		return nil, err
	}
	for _, key := range secretConfigKeys {
		values[key+"_saved"] = strconv.FormatBool(values[key] != "")
		delete(values, key)
	}
	// Show the values that the server uses. If not, the admin saves wrong defaults with the form.
	values["max_file_size_mb"] = strconv.FormatInt(maxFileSizeMB(ctx, s.repos, s.cfg), 10)
	addDefaultPlanLimits(values)
	values["storage_backend"] = storageBackendName(ctx, s.repos, s.cfg)
	values["s3_endpoint"] = getConfigVal(ctx, s.repos, "s3_endpoint", s.cfg.S3Endpoint)
	values["s3_bucket"] = getConfigVal(ctx, s.repos, "s3_bucket", s.cfg.S3Bucket)
	values["s3_region"] = getConfigVal(ctx, s.repos, "s3_region", s.cfg.S3Region)
	return values, nil
}

// RegistrationMode returns "open" when no account exists, so that the admin can sign up.
func (s *AdminService) RegistrationMode(ctx context.Context) string {
	if n, err := s.repos.Users.Count(ctx); err == nil && n == 0 {
		return "open"
	}
	return registrationMode(ctx, s.repos, s.cfg)
}

// SeedDefaults writes env-var-backed settings into system_config so that
// deployment configuration always wins over migration-seeded defaults.
// Call once at startup, after migrations.
func (s *AdminService) SeedDefaults(ctx context.Context) {
	seeds := map[string]string{
		"registration_mode": s.cfg.RegistrationMode,
	}
	for key, val := range seeds {
		_ = s.repos.SystemConfig.Set(ctx, key, val)
	}
}

// SubmitAccessRequest emails all admin users with a new account request.
// Always returns nil to prevent enumeration.
func (s *AdminService) SubmitAccessRequest(ctx context.Context, name, email, message string) error {
	appName := resolveAppName(ctx, s.repos, s.cfg)
	data := map[string]string{
		"name":     name,
		"email":    email,
		"message":  message,
		"app_name": appName,
	}
	if admins, err := s.repos.Users.ListAdmins(ctx); err == nil {
		for _, admin := range admins {
			s.email.SendAsync(ctx, admin.Email, admin.Language, "access_request", data)
		}
	}
	return nil
}

// CheckConfig reports an error if SetConfig would not accept the value.
func (s *AdminService) CheckConfig(key, value string) error {
	if isPlanLimitKey(key) {
		if _, err := parsePlanLimit(value); err != nil {
			return apierr.New(http.StatusBadRequest, "invalid_value", fmt.Sprintf("Plan limit: %v", err))
		}
		return nil
	}
	if !allowedConfigKeys[key] {
		return apierr.New(http.StatusBadRequest, "unknown_key", fmt.Sprintf("Unknown configuration key: %s", key))
	}
	return nil
}

func (s *AdminService) SetConfig(ctx context.Context, key, value string) error {
	if err := s.CheckConfig(key, value); err != nil {
		return err
	}
	if value != "" && slices.Contains(secretConfigKeys, key) {
		sealed, err := secrets.Seal(s.cfg.EncryptionPepper, key, value)
		if err != nil {
			return apierr.ErrInternal
		}
		value = sealed
	}
	return s.repos.SystemConfig.Set(ctx, key, value)
}

// ─── SMTP Test ────────────────────────────────────────────────────────────────

func (s *AdminService) TestSMTP(ctx context.Context, toEmail, lang string) error {
	err := s.email.Send(toEmail, lang, "test_email", map[string]string{
		"app_name": resolveAppName(ctx, s.repos, s.cfg),
	})
	if err != nil {
		return apierr.New(http.StatusBadGateway, "smtp_error", fmt.Sprintf("SMTP test failed: %v", err))
	}
	return nil
}

// ─── Storage Test ─────────────────────────────────────────────────────────────

func (s *AdminService) TestStorage(ctx context.Context) error {
	ctx, cancel := context.WithTimeout(ctx, 12*time.Second)
	defer cancel()
	backend, err := openStorage(ctx, s.repos, s.cfg, storageBackendName(ctx, s.repos, s.cfg))
	if err == nil {
		err = storage.Test(ctx, backend)
	}
	if err != nil {
		return apierr.New(http.StatusBadGateway, "storage_error", fmt.Sprintf("Storage test failed: %v", err))
	}
	return nil
}
