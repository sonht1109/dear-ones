package services

import (
	"context"
	"crypto/hmac"
	"crypto/rand"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"log"
	"net/http"
	"strings"
	"sync"
	"time"

	"github.com/golang-jwt/jwt/v5"
	"github.com/google/uuid"
	"github.com/pquerna/otp/totp"
	"github.com/sonht1109/dear-ones/api/internal/apierr"
	"github.com/sonht1109/dear-ones/api/internal/config"
	"github.com/sonht1109/dear-ones/api/internal/models"
	"github.com/sonht1109/dear-ones/api/internal/repository"
	"github.com/sonht1109/dear-ones/api/internal/secrets"
	"golang.org/x/crypto/bcrypt"
)

const (
	accessTokenDuration  = 15 * time.Minute
	refreshTokenDuration = 7 * 24 * time.Hour
	bcryptCost           = 12
)

var errWrongCode = apierr.New(http.StatusForbidden, "invalid_mfa", "Invalid authentication code")

type AuthService struct {
	cfg   *config.Config
	repos *repository.Repos
	email *EmailService
	limit attemptLimiter
}

type RegisterInput struct {
	Email       string
	DisplayName string
	AuthKey     string
	InviteCode  string
	MEKSalt     string // hex — client-generated random salt for Argon2id KEK derivation
	MEKEnvelope string // base64url — MEK encrypted with KEK, produced by client
	IPAddress   string
	UserAgent   string
	Language    string
}

type LoginInput struct {
	Email     string
	AuthKey   string
	MFACode   string
	IPAddress string
	UserAgent string
}

type TokenPair struct {
	AccessToken  string
	RefreshToken string
	User         *models.User
	// Crypto fields returned to client so it can derive MEK
	MEKSalt      string
	MEKEnvelope  string
	Argon2Params string
	// Set when account recovery is in progress
	RecoveryKeyEnvelope string
}

type MFASetupResult struct {
	Secret      string   `json:"secret"`
	OTPURL      string   `json:"otp_url"`
	BackupCodes []string `json:"backup_codes"`
}

// checkSignUp reports if this is the first account, and which invite it uses.
func (s *AuthService) checkSignUp(ctx context.Context, email, inviteCode string) (bool, *models.InviteCode, error) {
	users, err := s.repos.Users.Count(ctx)
	if err != nil {
		log.Printf("register: Users.Count error: %v", err)
		return false, nil, apierr.ErrInternal
	}
	// The first account becomes the admin. No admin exists yet to send an invite.
	if users == 0 {
		if s.cfg.AdminEmail != "" && !strings.EqualFold(email, s.cfg.AdminEmail) {
			return false, nil, apierr.New(http.StatusForbidden, "admin_email_required",
				"The first account must use the email address in DO_ADMIN_EMAIL")
		}
		return true, nil, nil
	}

	switch registrationMode(ctx, s.repos, s.cfg) {
	case "open":
		// An invite is not necessary here, but it can give a plan.
		if inviteCode == "" {
			return false, nil, nil
		}
		invite, err := s.repos.InviteCodes.GetByCode(ctx, inviteCode)
		if err != nil {
			return false, nil, apierr.ErrInternal
		}
		return false, invite, nil
	case "invite":
		if inviteCode == "" {
			return false, nil, apierr.ErrInvalidInvite
		}
		invite, err := s.repos.InviteCodes.GetByCode(ctx, inviteCode)
		if err != nil || invite == nil {
			return false, nil, apierr.ErrInvalidInvite
		}
		return false, invite, nil
	default:
		return false, nil, apierr.ErrRegistrationClosed
	}
}

func (s *AuthService) Register(ctx context.Context, input RegisterInput) (*TokenPair, error) {
	firstUser, invite, err := s.checkSignUp(ctx, input.Email, input.InviteCode)
	if err != nil {
		return nil, err
	}

	// Check email availability
	exists, err := s.repos.Users.EmailExists(ctx, strings.ToLower(input.Email))
	if err != nil {
		log.Printf("register: EmailExists error: %v", err)
		return nil, apierr.ErrInternal
	}
	if exists {
		return nil, apierr.ErrEmailTaken
	}

	passwordHash, err := s.hashAuthKey(input.AuthKey)
	if err != nil {
		log.Printf("register: bcrypt error: %v", err)
		return nil, apierr.ErrInternal
	}

	// Generate email verification token
	verifyToken, err := generateSecureToken(32)
	if err != nil {
		log.Printf("register: generateSecureToken error: %v", err)
		return nil, apierr.ErrInternal
	}

	role, plan := "user", planFree
	if firstUser {
		role, plan = "admin", planPlus
	} else if invite != nil {
		plan = invite.Plan
	}

	if input.MEKSalt == "" || input.MEKEnvelope == "" {
		return nil, apierr.New(http.StatusBadRequest, "missing_crypto",
			"mek_salt and mek_envelope are required")
	}

	user := &models.User{
		ID:           uuid.New().String(),
		Email:        strings.ToLower(input.Email),
		DisplayName:  input.DisplayName,
		PasswordHash: passwordHash,
		Argon2Params: defaultArgon2ParamsJSON(),
		MEKSalt:      input.MEKSalt,
		MEKEnvelope:  input.MEKEnvelope,
		Role:         role,
		IsActive:     true,
		Timezone:     "UTC",
		Language:     languageOr(input.Language),
		Plan:         plan,
	}
	user.EmailVerifyToken.String = verifyToken
	user.EmailVerifyToken.Valid = true
	user.EmailVerifyExpires.Time = time.Now().Add(24 * time.Hour)
	user.EmailVerifyExpires.Valid = true

	// Two people cannot use the same invite at the same time.
	if invite != nil {
		claimed, err := s.repos.InviteCodes.Claim(ctx, invite.ID)
		if err != nil {
			return nil, apierr.ErrInternal
		}
		if !claimed {
			return nil, apierr.ErrInvalidInvite
		}
	}

	if err := s.repos.Users.Create(ctx, user); err != nil {
		if invite != nil {
			if err := s.repos.InviteCodes.Release(ctx, invite.ID); err != nil {
				log.Printf("register: InviteCodes.Release error: %v", err)
			}
		}
		log.Printf("register: Users.Create error: %v", err)
		return nil, apierr.ErrInternal
	}

	// Create default switch settings for this user
	sw := &models.SwitchSettings{
		ID:                      uuid.New().String(),
		UserID:                  user.ID,
		IsActive:                false,
		CheckInIntervalDays:     7,
		Reminder1HoursBefore:    48,
		Reminder2HoursBefore:    12,
		FinalWarningHoursBefore: 2,
		AbortWindowHours:        12,
		MaxPauseDays:            180,
		Status:                  "inactive",
	}
	if err := s.repos.Switch.Create(ctx, sw); err != nil {
		log.Printf("register: Switch.Create error: %v", err)
		return nil, apierr.ErrInternal
	}

	// Send verification email
	verifyURL := fmt.Sprintf("%s/api/v1/auth/verify-email?token=%s", s.cfg.BaseURL, verifyToken)
	s.email.SendAsync(ctx, user.Email, user.Language, "verify_email", map[string]string{
		"display_name": user.DisplayName,
		"verify_url":   verifyURL,
		"app_name":     resolveAppName(ctx, s.repos, s.cfg),
	})

	// Mark invite used
	if invite != nil {
		if err := s.repos.InviteCodes.SetUsedBy(ctx, invite.ID, user.ID); err != nil {
			log.Printf("register: InviteCodes.SetUsedBy error: %v", err)
		}
	}

	// Audit log
	s.auditLog(ctx, user.ID, "user.registered", input.IPAddress, "")

	pair, err := s.issueTokenPair(ctx, user, input.IPAddress, input.UserAgent)
	if err != nil {
		return nil, err
	}
	pair.MEKSalt = user.MEKSalt
	pair.MEKEnvelope = user.MEKEnvelope
	pair.Argon2Params = user.Argon2Params
	return pair, nil
}

func (s *AuthService) Login(ctx context.Context, input LoginInput) (*TokenPair, error) {
	user, err := s.VerifyCredentials(ctx, input.Email, input.AuthKey, input.IPAddress)
	if err != nil {
		return nil, err
	}

	if user.MFAEnabled {
		if input.MFACode == "" {
			return nil, apierr.ErrMFARequired
		}
		if err := s.checkMFA(ctx, user, input.MFACode); err != nil {
			s.auditLog(ctx, user.ID, "auth.mfa_failed", input.IPAddress, "")
			return nil, err
		}
	}

	return s.CompleteLogin(ctx, user, input.IPAddress, input.UserAgent)
}

// LoginParams returns the values that the browser needs to make its keys from the password.
// An unknown email gets a stable false salt, so that the answer does not show if the account exists.
func (s *AuthService) LoginParams(ctx context.Context, email string) (mekSalt, argon2Params string, err error) {
	email = strings.ToLower(strings.TrimSpace(email))
	user, err := s.repos.Users.GetByEmail(ctx, email)
	if err != nil {
		return "", "", apierr.ErrInternal
	}
	if user != nil {
		return user.MEKSalt, sameFormat(user.Argon2Params), nil
	}
	mac := hmac.New(sha256.New, []byte(s.cfg.EncryptionPepper))
	mac.Write([]byte("login-salt:" + email))
	return hex.EncodeToString(mac.Sum(nil)[:16]), sameFormat(defaultArgon2ParamsJSON()), nil
}

// sameFormat removes the format differences of the database, because they show which accounts exist.
func sameFormat(params string) string {
	var values map[string]any
	if err := json.Unmarshal([]byte(params), &values); err != nil {
		return params
	}
	data, err := json.Marshal(values)
	if err != nil {
		return params
	}
	return string(data)
}

// VerifyCredentials checks the email, auth key and email verification, but not MFA.
// Before the password is correct, the answer must not show if the account exists.
func (s *AuthService) VerifyCredentials(ctx context.Context, email, authKey, ip string) (*models.User, error) {
	email = strings.ToLower(strings.TrimSpace(email))
	key := loginKey(email, ip)
	if err := s.limit.check(key); err != nil {
		return nil, err
	}
	user, err := s.repos.Users.GetByEmail(ctx, email)
	if err != nil {
		return nil, apierr.ErrInternal
	}
	if user == nil {
		// Do the same slow work, so that the response time does not show if the account exists.
		bcrypt.CompareHashAndPassword(dummyHash(), pepperAuthKey(authKey, s.cfg.EncryptionPepper))
		s.limit.fail(key)
		return nil, apierr.ErrInvalidCredentials
	}
	if !s.checkAuthKey(user, authKey) {
		s.limit.fail(key)
		s.auditLog(ctx, user.ID, "auth.login_failed", ip, "")
		return nil, apierr.ErrInvalidCredentials
	}
	if !user.IsActive {
		return nil, apierr.ErrAccountDisabled
	}
	if !user.EmailVerified {
		return nil, apierr.ErrEmailNotVerified
	}
	return user, nil
}

// CompleteLogin issues tokens and records a successful login. Call it after all login checks.
func (s *AuthService) CompleteLogin(ctx context.Context, user *models.User, ip, ua string) (*TokenPair, error) {
	s.limit.reset(loginKey(user.Email, ip))
	s.repos.Users.UpdateLastLogin(ctx, user.ID)
	s.auditLog(ctx, user.ID, "auth.login", ip, "")
	go s.recordLoginCheckin(context.Background(), user.ID, ip)

	pair, err := s.issueTokenPair(ctx, user, ip, ua)
	if err != nil {
		return nil, err
	}
	pair.MEKSalt = user.MEKSalt
	pair.MEKEnvelope = user.MEKEnvelope
	pair.Argon2Params = user.Argon2Params
	return pair, nil
}

func (s *AuthService) Logout(ctx context.Context, refreshTokenHash string) error {
	return s.repos.Sessions.DeleteByTokenHash(ctx, refreshTokenHash)
}

func (s *AuthService) Refresh(ctx context.Context, refreshToken, ipAddress, userAgent string) (*TokenPair, error) {
	hash := hashToken(refreshToken)
	session, err := s.repos.Sessions.GetByTokenHash(ctx, hash)
	if err != nil || session == nil {
		return nil, apierr.ErrUnauthorized
	}

	user, err := s.repos.Users.GetByID(ctx, session.UserID)
	if err != nil || user == nil || !user.IsActive {
		return nil, apierr.ErrUnauthorized
	}

	// Two requests with the same token must not make two sessions.
	deleted, err := s.repos.Sessions.DeleteByIDAndUser(ctx, session.ID, user.ID)
	if err != nil {
		return nil, apierr.ErrInternal
	}
	if !deleted {
		return nil, apierr.ErrUnauthorized
	}
	return s.issueTokenPair(ctx, user, ipAddress, userAgent)
}

func (s *AuthService) VerifyEmail(ctx context.Context, token string) error {
	user, err := s.repos.Users.GetByVerifyToken(ctx, token)
	if err != nil {
		return apierr.ErrInternal
	}
	if user == nil {
		return apierr.New(http.StatusBadRequest, "invalid_token", "Invalid or expired verification link")
	}

	if err := s.repos.Users.MarkEmailVerified(ctx, user.ID); err != nil {
		return apierr.ErrInternal
	}

	s.auditLog(ctx, user.ID, "user.email_verified", "", "")
	return nil
}

func (s *AuthService) ResendVerification(ctx context.Context, email string) {
	// Always return silently to prevent email enumeration
	user, err := s.repos.Users.GetByEmail(ctx, strings.ToLower(email))
	if err != nil || user == nil || user.EmailVerified {
		return
	}

	token, err := generateSecureToken(32)
	if err != nil {
		return
	}

	if err := s.repos.Users.SetVerifyToken(ctx, user.ID, token); err != nil {
		return
	}

	verifyURL := fmt.Sprintf("%s/api/v1/auth/verify-email?token=%s", s.cfg.BaseURL, token)
	s.email.SendAsync(ctx, user.Email, user.Language, "verify_email", map[string]string{
		"display_name": user.DisplayName,
		"verify_url":   verifyURL,
		"app_name":     resolveAppName(ctx, s.repos, s.cfg),
	})
}

func (s *AuthService) SetupMFA(ctx context.Context, userID string) (*MFASetupResult, error) {
	user, err := s.repos.Users.GetByID(ctx, userID)
	if err != nil || user == nil {
		return nil, apierr.ErrNotFound
	}

	key, err := totp.Generate(totp.GenerateOpts{
		Issuer:      resolveAppName(ctx, s.repos, s.cfg),
		AccountName: user.Email,
	})
	if err != nil {
		return nil, apierr.ErrInternal
	}

	backupCodes, err := generateBackupCodes(8)
	if err != nil {
		return nil, apierr.ErrInternal
	}

	return &MFASetupResult{
		Secret:      key.Secret(),
		OTPURL:      key.URL(),
		BackupCodes: backupCodes,
	}, nil
}

func (s *AuthService) EnableMFA(ctx context.Context, userID, secret, code string, backupCodes []string) error {
	user, err := s.GetMe(ctx, userID)
	if err != nil {
		return err
	}
	if user.MFAEnabled {
		return apierr.New(http.StatusConflict, "mfa_already_enabled",
			"Two-factor authentication is already on. Turn it off first.")
	}
	// Verify the provided code against the secret before enabling
	if !totp.Validate(code, secret) {
		return errWrongCode
	}

	// Store backup codes as bcrypt hashes (newline-separated)
	var hashedCodes []string
	for _, bc := range backupCodes {
		h, err := bcrypt.GenerateFromPassword([]byte(bc), 10)
		if err != nil {
			return apierr.ErrInternal
		}
		hashedCodes = append(hashedCodes, string(h))
	}

	sealed, err := secrets.Seal(s.cfg.EncryptionPepper, mfaSecretName(userID), secret)
	if err != nil {
		return apierr.ErrInternal
	}
	err = s.repos.Users.UpdateMFA(ctx, userID, true, sealed, strings.Join(hashedCodes, "\n"))
	if err != nil {
		return apierr.ErrInternal
	}

	s.auditLog(ctx, userID, "auth.mfa_enabled", "", "")
	return nil
}

func (s *AuthService) DisableMFA(ctx context.Context, userID, code string) error {
	user, err := s.repos.Users.GetByID(ctx, userID)
	if err != nil || user == nil {
		return apierr.ErrNotFound
	}

	if err := s.confirmMFA(ctx, user, code); err != nil {
		return err
	}

	if err := s.repos.Users.UpdateMFA(ctx, userID, false, "", ""); err != nil {
		return apierr.ErrInternal
	}

	s.auditLog(ctx, userID, "auth.mfa_disabled", "", "")
	return nil
}

func (s *AuthService) ChangePassword(ctx context.Context, userID, currentAuthKey, newAuthKey, newMEKEnvelope, currentRefreshToken string) error {
	user, err := s.repos.Users.GetByID(ctx, userID)
	if err != nil || user == nil {
		return apierr.ErrNotFound
	}

	if err := s.confirmPassword(user, currentAuthKey); err != nil {
		return err
	}

	if newMEKEnvelope == "" {
		return apierr.New(http.StatusBadRequest, "missing_crypto", "new_mek_envelope is required")
	}

	passwordHash, err := s.hashAuthKey(newAuthKey)
	if err != nil {
		return apierr.ErrInternal
	}

	if err := s.repos.Users.UpdatePassword(ctx, userID, passwordHash, newMEKEnvelope); err != nil {
		return apierr.ErrInternal
	}

	if err := s.RevokeAllSessions(ctx, userID, currentRefreshToken); err != nil {
		log.Printf("change password: could not revoke other sessions: %v", err)
	}
	s.auditLog(ctx, userID, "auth.password_changed", "", "")
	return nil
}

// confirmPassword checks the password again for a sensitive action.
func (s *AuthService) confirmPassword(user *models.User, authKey string) error {
	key := confirmKey(user.ID)
	if err := s.limit.check(key); err != nil {
		return err
	}
	if !s.checkAuthKey(user, authKey) {
		s.limit.fail(key)
		return apierr.New(http.StatusForbidden, "invalid_password", "Current password is incorrect")
	}
	s.limit.reset(key)
	return nil
}

// ConfirmPassword returns the user if the password is correct.
func (s *AuthService) ConfirmPassword(ctx context.Context, userID, authKey string) (*models.User, error) {
	user, err := s.GetMe(ctx, userID)
	if err != nil {
		return nil, err
	}
	return user, s.confirmPassword(user, authKey)
}

// DeleteAccount deletes the user and all their data. The file cleaner removes the files from the storage.
func (s *AuthService) DeleteAccount(ctx context.Context, userID, authKey, mfaCode string) error {
	user, err := s.repos.Users.GetByID(ctx, userID)
	if err != nil {
		return apierr.ErrInternal
	}
	if user == nil {
		return apierr.ErrNotFound
	}
	if err := s.confirmPassword(user, authKey); err != nil {
		return err
	}
	if user.MFAEnabled {
		if err := s.confirmMFA(ctx, user, mfaCode); err != nil {
			return err
		}
	}
	if user.Role == "admin" {
		users, err := s.repos.Users.Count(ctx)
		if err != nil {
			return apierr.ErrInternal
		}
		admins, err := s.repos.Users.ListAdmins(ctx)
		if err != nil {
			return apierr.ErrInternal
		}
		if users > 1 && len(admins) < 2 {
			return apierr.New(http.StatusConflict, "last_admin", "You are the only admin. Make another person an admin first.")
		}
	}
	if err := s.repos.Users.Delete(ctx, userID); err != nil {
		log.Printf("delete account: %v", err)
		return apierr.ErrInternal
	}
	// The record has no personal data.
	s.auditLog(ctx, "", "user.deleted", "", "")
	return nil
}

func (s *AuthService) GetMe(ctx context.Context, userID string) (*models.User, error) {
	user, err := s.repos.Users.GetByID(ctx, userID)
	if err != nil || user == nil {
		return nil, apierr.ErrNotFound
	}
	return user, nil
}

// UpdateMe changes only the values that are not empty.
func (s *AuthService) UpdateMe(ctx context.Context, userID, displayName, language string) (*models.User, error) {
	user, err := s.repos.Users.GetByID(ctx, userID)
	if err != nil || user == nil {
		return nil, apierr.ErrNotFound
	}
	if language != "" && languageOr(language) != language {
		return nil, apierr.New(http.StatusBadRequest, "invalid_language", "This language is not supported")
	}
	if displayName != "" {
		user.DisplayName = displayName
		if err := s.repos.Users.UpdateDisplayName(ctx, userID, displayName); err != nil {
			return nil, apierr.ErrInternal
		}
	}
	if language != "" {
		user.Language = language
		if err := s.repos.Users.UpdateLanguage(ctx, userID, language); err != nil {
			return nil, apierr.ErrInternal
		}
	}
	return user, nil
}

func (s *AuthService) RequestEmailChange(ctx context.Context, userID, currentAuthKey, newEmail string) error {
	user, err := s.repos.Users.GetByID(ctx, userID)
	if err != nil || user == nil {
		return apierr.ErrNotFound
	}

	if err := s.confirmPassword(user, currentAuthKey); err != nil {
		return err
	}

	newEmail = strings.ToLower(strings.TrimSpace(newEmail))
	if newEmail == user.Email {
		return apierr.New(http.StatusBadRequest, "same_email", "New email is the same as your current email")
	}

	exists, err := s.repos.Users.EmailExists(ctx, newEmail)
	if err != nil {
		return apierr.ErrInternal
	}
	if exists {
		return apierr.New(http.StatusConflict, "email_taken", "That email address is already in use")
	}

	token, err := generateSecureToken(32)
	if err != nil {
		return apierr.ErrInternal
	}

	if err := s.repos.Users.SetEmailChangeToken(ctx, userID, newEmail, token); err != nil {
		return apierr.ErrInternal
	}

	appName := resolveAppName(ctx, s.repos, s.cfg)
	confirmURL := fmt.Sprintf("%s/confirm-email-change?token=%s", s.cfg.BaseURL, token)

	// Send verification to the new address
	s.email.SendAsync(ctx, newEmail, user.Language, "email_change_verify", map[string]string{
		"app_name":    appName,
		"confirm_url": confirmURL,
		"new_email":   newEmail,
	})

	// Notify old address as a security heads-up
	s.email.SendAsync(ctx, user.Email, user.Language, "email_change_notice", map[string]string{
		"app_name":  appName,
		"new_email": newEmail,
	})

	s.auditLog(ctx, userID, "user.email_change_requested", "", "")
	return nil
}

func (s *AuthService) ConfirmEmailChange(ctx context.Context, token string) error {
	user, err := s.repos.Users.GetByEmailChangeToken(ctx, token)
	if err != nil || user == nil {
		return apierr.New(http.StatusBadRequest, "invalid_token", "Invalid or expired email change link")
	}

	if err := s.repos.Users.ApplyEmailChange(ctx, user.ID); err != nil {
		return apierr.ErrInternal
	}

	s.auditLog(ctx, user.ID, "user.email_changed", "", "")
	return nil
}

func (s *AuthService) ListSessions(ctx context.Context, userID string) ([]*models.Session, error) {
	return s.repos.Sessions.ListByUser(ctx, userID)
}

func (s *AuthService) RevokeSession(ctx context.Context, userID, sessionID string) error {
	deleted, err := s.repos.Sessions.DeleteByIDAndUser(ctx, sessionID, userID)
	if err != nil {
		return apierr.ErrInternal
	}
	if !deleted {
		return apierr.ErrNotFound
	}
	return nil
}

// RevokeAllSessions deletes all sessions for the user except the one identified by the current refresh token.
func (s *AuthService) RevokeAllSessions(ctx context.Context, userID, currentRefreshToken string) error {
	if currentRefreshToken != "" {
		current, err := s.repos.Sessions.GetByTokenHash(ctx, hashToken(currentRefreshToken))
		if err == nil && current != nil {
			return s.repos.Sessions.DeleteAllForUserExcept(ctx, userID, current.ID)
		}
	}
	return s.repos.Sessions.DeleteAllForUser(ctx, userID)
}

func (s *AuthService) ForgotPassword(ctx context.Context, email string) error {
	user, err := s.repos.Users.GetByEmail(ctx, strings.ToLower(email))
	if err != nil || user == nil || !user.EmailVerified {
		return nil // Silent — don't reveal whether email exists
	}

	token, err := generateSecureToken(32)
	if err != nil {
		return nil
	}

	tokenHash := hashToken("reset:" + token)
	if err := s.repos.Users.SetVerifyToken(ctx, user.ID, tokenHash); err != nil {
		return nil
	}

	resetURL := fmt.Sprintf("%s/reset-password?token=%s", s.cfg.BaseURL, token)
	s.email.SendAsync(ctx, user.Email, user.Language, "forgot_password", map[string]string{
		"display_name": user.DisplayName,
		"reset_url":    resetURL,
		"app_name":     resolveAppName(ctx, s.repos, s.cfg),
	})

	s.auditLog(ctx, user.ID, "auth.forgot_password", "", "")
	return nil
}

// ResetParams returns the key parameters for the owner of a password reset link.
func (s *AuthService) ResetParams(ctx context.Context, token string) (mekSalt, argon2Params string, err error) {
	user, err := s.repos.Users.GetByResetToken(ctx, hashToken("reset:"+token))
	if err != nil {
		return "", "", apierr.ErrInternal
	}
	if user == nil {
		return "", "", apierr.New(http.StatusBadRequest, "invalid_token", "This reset link is invalid or has expired.")
	}
	return user.MEKSalt, user.Argon2Params, nil
}

// ResetPassword changes only the login. The old vault envelope stays, so the owner
// must use the recovery key to open the vaults. RecoverComplete does both steps.
func (s *AuthService) ResetPassword(ctx context.Context, token, newAuthKey string) error {
	tokenHash := hashToken("reset:" + token)
	user, err := s.repos.Users.GetByResetToken(ctx, tokenHash)
	if err != nil {
		return apierr.ErrInternal
	}
	if user == nil {
		return apierr.New(http.StatusBadRequest, "invalid_token", "This reset link is invalid or has expired.")
	}

	passwordHash, err := s.hashAuthKey(newAuthKey)
	if err != nil {
		return apierr.ErrInternal
	}

	if err := s.repos.Users.UpdatePassword(ctx, user.ID, passwordHash, user.MEKEnvelope); err != nil {
		return apierr.ErrInternal
	}

	s.repos.Sessions.DeleteAllForUser(ctx, user.ID)
	s.auditLog(ctx, user.ID, "auth.password_reset", "", "")
	return nil
}

// RecoverStart initiates account recovery via recovery key.
// Sends a time-limited token to the user's email; the token is used to fetch the
// recovery_key_envelope so the client can unwrap the MEK without the password.
func (s *AuthService) RecoverStart(ctx context.Context, email string) {
	user, err := s.repos.Users.GetByEmail(ctx, strings.ToLower(email))
	if err != nil || user == nil || !user.EmailVerified || !user.RecoveryKeyEnvelope.Valid {
		return // silent — don't reveal account existence or recovery key status
	}

	token, err := generateSecureToken(32)
	if err != nil {
		return
	}
	tokenHash := hashToken("recover:" + token)
	if err := s.repos.Users.SetVerifyToken(ctx, user.ID, tokenHash); err != nil {
		return
	}

	recoverURL := fmt.Sprintf("%s/recover?token=%s", s.cfg.BaseURL, token)
	s.email.SendAsync(ctx, user.Email, user.Language, "recover_account", map[string]string{
		"display_name": user.DisplayName,
		"recover_url":  recoverURL,
		"app_name":     resolveAppName(ctx, s.repos, s.cfg),
	})
	s.auditLog(ctx, user.ID, "auth.recover_started", "", "")
}

// RecoverValidate returns the crypto material needed for the client to unwrap the MEK
// using the recovery key. The token must be valid and the user must have a recovery key set.
func (s *AuthService) RecoverValidate(ctx context.Context, token string) (*models.User, error) {
	tokenHash := hashToken("recover:" + token)
	user, err := s.repos.Users.GetByResetToken(ctx, tokenHash)
	if err != nil {
		return nil, apierr.ErrInternal
	}
	if user == nil || !user.RecoveryKeyEnvelope.Valid {
		return nil, apierr.New(http.StatusBadRequest, "invalid_token", "This recovery link is invalid or has expired.")
	}
	return user, nil
}

// RecoverComplete re-encrypts the MEK with the new password's KEK and updates the password.
// The client decrypts the MEK using the recovery key, derives a new KEK from the new password,
// re-wraps the MEK, and supplies the new mek_envelope here.
func (s *AuthService) RecoverComplete(ctx context.Context, token, newAuthKey, newMEKEnvelope string) error {
	tokenHash := hashToken("recover:" + token)
	user, err := s.repos.Users.GetByResetToken(ctx, tokenHash)
	if err != nil {
		return apierr.ErrInternal
	}
	// Without a recovery key, a wrong envelope would destroy the vaults.
	if user == nil || !user.RecoveryKeyEnvelope.Valid {
		return apierr.New(http.StatusBadRequest, "invalid_token", "This recovery link is invalid or has expired.")
	}
	if newMEKEnvelope == "" {
		return apierr.New(http.StatusBadRequest, "missing_crypto", "new_mek_envelope is required")
	}

	passwordHash, err := s.hashAuthKey(newAuthKey)
	if err != nil {
		return apierr.ErrInternal
	}

	if err := s.repos.Users.UpdatePassword(ctx, user.ID, passwordHash, newMEKEnvelope); err != nil {
		return apierr.ErrInternal
	}

	s.repos.Sessions.DeleteAllForUser(ctx, user.ID)
	s.auditLog(ctx, user.ID, "auth.recover_completed", "", "")
	return nil
}

// SetRecoveryKey stores the client-supplied recovery_key_envelope for a user.
// The envelope is the MEK encrypted with the user's recovery key (derived from BIP39 mnemonic).
// A change of an existing key needs the password, because a wrong key is noticed only when it is too late.
func (s *AuthService) SetRecoveryKey(ctx context.Context, userID, envelope, currentAuthKey string) error {
	if envelope == "" {
		return apierr.New(http.StatusBadRequest, "missing_envelope", "recovery_key_envelope is required")
	}
	user, err := s.GetMe(ctx, userID)
	if err != nil {
		return err
	}
	if user.RecoveryKeyEnvelope.Valid {
		if err := s.confirmPassword(user, currentAuthKey); err != nil {
			return err
		}
	}
	if err := s.repos.Users.SetRecoveryKeyEnvelope(ctx, userID, envelope); err != nil {
		return apierr.ErrInternal
	}
	s.auditLog(ctx, userID, "auth.recovery_key_set", "", "")
	return nil
}

func (s *AuthService) IssueAccessToken(userID, role string) (string, error) {
	claims := jwt.MapClaims{
		"sub":  userID,
		"role": role,
		"iat":  time.Now().Unix(),
		"exp":  time.Now().Add(accessTokenDuration).Unix(),
	}
	token := jwt.NewWithClaims(jwt.SigningMethodHS256, claims)
	return token.SignedString([]byte(s.cfg.JWTSecret))
}

// --- helpers ---

const cleanInterval = time.Hour

// RunCleaner removes expired sessions, passkey challenges that nobody finished, and old email history.
func (s *AuthService) RunCleaner(ctx context.Context) {
	ticker := time.NewTicker(cleanInterval)
	defer ticker.Stop()
	for {
		s.clean(ctx)
		select {
		case <-ctx.Done():
			return
		case <-ticker.C:
		}
	}
}

// clean only logs an error, because the next run tries again.
func (s *AuthService) clean(ctx context.Context) {
	if err := s.repos.Sessions.DeleteExpired(ctx); err != nil {
		log.Printf("cleaner: sessions: %v", err)
	}
	if err := s.repos.Passkeys.PruneExpiredChallenges(ctx); err != nil {
		log.Printf("cleaner: passkey challenges: %v", err)
	}
	if err := s.repos.EmailHistory.DeleteOld(ctx); err != nil {
		log.Printf("cleaner: email history: %v", err)
	}
}

func (s *AuthService) issueTokenPair(ctx context.Context, user *models.User, ip, ua string) (*TokenPair, error) {
	accessToken, err := s.IssueAccessToken(user.ID, user.Role)
	if err != nil {
		return nil, apierr.ErrInternal
	}

	refreshToken, err := generateSecureToken(48)
	if err != nil {
		return nil, apierr.ErrInternal
	}

	session := &models.Session{
		ID:               uuid.New().String(),
		UserID:           user.ID,
		RefreshTokenHash: hashToken(refreshToken),
		DeviceInfo:       ua,
		IPAddress:        ip,
		ExpiresAt:        time.Now().Add(refreshTokenDuration),
	}
	if err := s.repos.Sessions.Create(ctx, session); err != nil {
		log.Printf("issueTokenPair: Sessions.Create error: %v", err)
		return nil, apierr.ErrInternal
	}

	return &TokenPair{
		AccessToken:  accessToken,
		RefreshToken: refreshToken,
		User:         user,
	}, nil
}

func (s *AuthService) checkMFA(ctx context.Context, user *models.User, code string) error {
	key := mfaKey(user.ID)
	if err := s.limit.check(key); err != nil {
		return err
	}
	if !s.verifyMFACode(ctx, user, strings.TrimSpace(code)) {
		s.limit.fail(key)
		return apierr.ErrInvalidMFA
	}
	s.limit.reset(key)
	return nil
}

// confirmMFA is checkMFA for a logged-in user. The status 401 would tell the web app that the session ended.
func (s *AuthService) confirmMFA(ctx context.Context, user *models.User, code string) error {
	err := s.checkMFA(ctx, user, code)
	if err == apierr.ErrInvalidMFA {
		return errWrongCode
	}
	return err
}

func (s *AuthService) verifyMFACode(ctx context.Context, user *models.User, code string) bool {
	if !user.MFASecret.Valid {
		return false
	}
	secret, err := secrets.Open(s.cfg.EncryptionPepper, mfaSecretName(user.ID), user.MFASecret.String)
	if err != nil {
		log.Printf("two-factor secret of user %s: %v", user.ID, err)
	} else if totp.Validate(code, secret) {
		return s.limit.useCode(user.ID, code)
	}
	// Try backup codes
	if user.MFABackupCodes.Valid {
		lines := strings.Split(user.MFABackupCodes.String, "\n")
		for i, hash := range lines {
			if hash == "" {
				continue
			}
			if err := bcrypt.CompareHashAndPassword([]byte(hash), []byte(code)); err == nil {
				// Invalidate used backup code
				lines[i] = ""
				used, err := s.repos.Users.UseBackupCode(ctx, user.ID, user.MFABackupCodes.String, strings.Join(lines, "\n"))
				return err == nil && used
			}
		}
	}
	return false
}

func (s *AuthService) hashAuthKey(authKey string) (string, error) {
	hash, err := bcrypt.GenerateFromPassword(pepperAuthKey(authKey, s.cfg.EncryptionPepper), bcryptCost)
	return string(hash), err
}

func (s *AuthService) checkAuthKey(user *models.User, authKey string) bool {
	return bcrypt.CompareHashAndPassword(
		[]byte(user.PasswordHash), pepperAuthKey(authKey, s.cfg.EncryptionPepper)) == nil
}

var dummyHash = sync.OnceValue(func() []byte {
	hash, _ := bcrypt.GenerateFromPassword([]byte("dummy"), bcryptCost)
	return hash
})

func (s *AuthService) recordLoginCheckin(ctx context.Context, userID, ip string) {
	// Respect admin toggle — default on.
	if v, err := s.repos.SystemConfig.Get(ctx, "login_counts_as_checkin"); err == nil && v == "false" {
		return
	}

	user, _ := s.repos.Users.GetByID(ctx, userID)
	if _, err := checkIn(ctx, s.repos, userID, "web", ip, locFromUser(user)); err != nil {
		log.Printf("login check-in for user %s: %v", userID, err)
	}
}

func (s *AuthService) auditLog(ctx context.Context, userID, eventType, ip, ua string) {
	s.repos.AuditLog.Log(ctx, &models.AuditLog{
		ID:        uuid.New().String(),
		UserID:    userID,
		EventType: eventType,
		EventData: "{}",
		IPAddress: ip,
		UserAgent: ua,
	})
}

func generateSecureToken(n int) (string, error) {
	b := make([]byte, n)
	if _, err := rand.Read(b); err != nil {
		return "", err
	}
	return hex.EncodeToString(b), nil
}

func generateBackupCodes(n int) ([]string, error) {
	codes := make([]string, n)
	for i := range codes {
		b := make([]byte, 5)
		if _, err := rand.Read(b); err != nil {
			return nil, err
		}
		codes[i] = fmt.Sprintf("%x", b)
	}
	return codes, nil
}

func hashToken(token string) string {
	h := sha256.Sum256([]byte(token))
	return hex.EncodeToString(h[:])
}

func defaultArgon2ParamsJSON() string {
	return `{"memory":65536,"iterations":3,"parallelism":4,"key_length":32}`
}

// pepperAuthKey uses SHA-256 because bcrypt accepts 72 bytes at most.
func pepperAuthKey(authKey, pepper string) []byte {
	h := sha256.Sum256([]byte(authKey + pepper))
	return h[:]
}
