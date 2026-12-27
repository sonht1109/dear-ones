package handlers

import (
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"log"
	"net/http"
	"regexp"
	"time"

	"github.com/ps-vault/ps-vault/internal/apierr"
	"github.com/ps-vault/ps-vault/internal/config"
	"github.com/ps-vault/ps-vault/internal/middleware"
	"github.com/ps-vault/ps-vault/internal/respond"
	"github.com/ps-vault/ps-vault/internal/services"
)

type AuthHandler struct {
	cfg *config.Config
	svc *services.AuthService
}

var authKeyPattern = regexp.MustCompile("^[0-9a-f]{64}$")

var errInvalidAuthKey = apierr.New(http.StatusBadRequest, "invalid_auth_key",
	"The login data is not valid. Reload the page and try again.")

// validAuthKey makes sure that a client sends a derived key and not the password.
func validAuthKey(key string) bool {
	return authKeyPattern.MatchString(key)
}

type registerRequest struct {
	Email       string `json:"email"`
	DisplayName string `json:"display_name"`
	AuthKey     string `json:"auth_key"`
	InviteCode  string `json:"invite_code"`
	MEKSalt     string `json:"mek_salt"`
	MEKEnvelope string `json:"mek_envelope"`
}

type loginRequest struct {
	Email   string `json:"email"`
	AuthKey string `json:"auth_key"`
	MFACode string `json:"mfa_code"`
}

type authResponse struct {
	AccessToken  string      `json:"access_token"`
	User         interface{} `json:"user"`
	MEKSalt      string      `json:"mek_salt"`
	MEKEnvelope  string      `json:"mek_envelope"`
	Argon2Params string      `json:"argon2_params"`
}

func (h *AuthHandler) Register(w http.ResponseWriter, r *http.Request) {
	var req registerRequest
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		respond.Error(w, apierr.ErrInvalidInput)
		return
	}

	if req.Email == "" || req.DisplayName == "" {
		respond.Error(w, apierr.New(http.StatusBadRequest, "missing_fields",
			"Email and display name are required"))
		return
	}
	if !validAuthKey(req.AuthKey) {
		respond.Error(w, errInvalidAuthKey)
		return
	}

	if req.MEKSalt == "" || req.MEKEnvelope == "" {
		respond.Error(w, apierr.New(http.StatusBadRequest, "missing_crypto",
			"mek_salt and mek_envelope are required"))
		return
	}

	pair, err := h.svc.Register(r.Context(), services.RegisterInput{
		Email:       req.Email,
		DisplayName: req.DisplayName,
		AuthKey:     req.AuthKey,
		InviteCode:  req.InviteCode,
		MEKSalt:     req.MEKSalt,
		MEKEnvelope: req.MEKEnvelope,
		IPAddress:   r.RemoteAddr,
		UserAgent:   r.UserAgent(),
	})
	if err != nil {
		log.Printf("register error (type=%T): %+v", err, err)
		respond.Error(w, err)
		return
	}

	resp := authResponse{
		AccessToken:  pair.AccessToken,
		User:         safeUser(pair.User),
		MEKSalt:      pair.MEKSalt,
		MEKEnvelope:  pair.MEKEnvelope,
		Argon2Params: pair.Argon2Params,
	}
	h.setRefreshCookie(w, pair.RefreshToken)
	respond.JSON(w, http.StatusCreated, resp)
}

func (h *AuthHandler) Login(w http.ResponseWriter, r *http.Request) {
	var req loginRequest
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		respond.Error(w, apierr.ErrInvalidInput)
		return
	}

	if !validAuthKey(req.AuthKey) {
		respond.Error(w, errInvalidAuthKey)
		return
	}

	pair, err := h.svc.Login(r.Context(), services.LoginInput{
		Email:     req.Email,
		AuthKey:   req.AuthKey,
		MFACode:   req.MFACode,
		IPAddress: r.RemoteAddr,
		UserAgent: r.UserAgent(),
	})
	if err != nil {
		respond.Error(w, err)
		return
	}

	resp := authResponse{
		AccessToken:  pair.AccessToken,
		User:         safeUser(pair.User),
		MEKSalt:      pair.MEKSalt,
		MEKEnvelope:  pair.MEKEnvelope,
		Argon2Params: pair.Argon2Params,
	}
	h.setRefreshCookie(w, pair.RefreshToken)
	respond.JSON(w, http.StatusOK, resp)
}

// LoginParams gives the browser the salt for an account, before the login.
func (h *AuthHandler) LoginParams(w http.ResponseWriter, r *http.Request) {
	var req struct {
		Email string `json:"email"`
	}
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil || req.Email == "" {
		respond.Error(w, apierr.ErrInvalidInput)
		return
	}
	mekSalt, argon2Params, err := h.svc.LoginParams(r.Context(), req.Email)
	respondKeyParams(w, mekSalt, argon2Params, err)
}

// ResetParams gives the browser the salt for the owner of a reset link.
func (h *AuthHandler) ResetParams(w http.ResponseWriter, r *http.Request) {
	var req struct {
		Token string `json:"token"`
	}
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil || req.Token == "" {
		respond.Error(w, apierr.ErrInvalidInput)
		return
	}
	mekSalt, argon2Params, err := h.svc.ResetParams(r.Context(), req.Token)
	respondKeyParams(w, mekSalt, argon2Params, err)
}

func respondKeyParams(w http.ResponseWriter, mekSalt, argon2Params string, err error) {
	if err != nil {
		respond.Error(w, err)
		return
	}
	respond.JSON(w, http.StatusOK, map[string]string{"mek_salt": mekSalt, "argon2_params": argon2Params})
}

func (h *AuthHandler) RecoverStart(w http.ResponseWriter, r *http.Request) {
	var req struct {
		Email string `json:"email"`
	}
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil || req.Email == "" {
		respond.Error(w, apierr.ErrInvalidInput)
		return
	}
	h.svc.RecoverStart(r.Context(), req.Email)
	respond.JSON(w, http.StatusOK, map[string]string{
		"message": "If an account with that email has a recovery key configured, you will receive a recovery link shortly.",
	})
}

func (h *AuthHandler) RecoverValidate(w http.ResponseWriter, r *http.Request) {
	token := r.URL.Query().Get("token")
	if token == "" {
		respond.Error(w, apierr.New(http.StatusBadRequest, "missing_token", "Recovery token is required"))
		return
	}
	user, err := h.svc.RecoverValidate(r.Context(), token)
	if err != nil {
		respond.Error(w, err)
		return
	}
	respond.JSON(w, http.StatusOK, map[string]string{
		"mek_salt":              user.MEKSalt,
		"argon2_params":         user.Argon2Params,
		"recovery_key_envelope": user.RecoveryKeyEnvelope.String,
	})
}

func (h *AuthHandler) RecoverComplete(w http.ResponseWriter, r *http.Request) {
	var req struct {
		Token          string `json:"token"`
		AuthKey        string `json:"auth_key"`
		NewMEKEnvelope string `json:"new_mek_envelope"`
	}
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		respond.Error(w, apierr.ErrInvalidInput)
		return
	}
	if req.Token == "" || req.NewMEKEnvelope == "" {
		respond.Error(w, apierr.New(http.StatusBadRequest, "missing_fields",
			"token and new_mek_envelope are required"))
		return
	}
	if !validAuthKey(req.AuthKey) {
		respond.Error(w, errInvalidAuthKey)
		return
	}
	if err := h.svc.RecoverComplete(r.Context(), req.Token, req.AuthKey, req.NewMEKEnvelope); err != nil {
		respond.Error(w, err)
		return
	}
	respond.JSON(w, http.StatusOK, map[string]bool{"recovered": true})
}

func (h *AuthHandler) SetRecoveryKey(w http.ResponseWriter, r *http.Request) {
	var req struct {
		RecoveryKeyEnvelope string `json:"recovery_key_envelope"`
	}
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil || req.RecoveryKeyEnvelope == "" {
		respond.Error(w, apierr.ErrInvalidInput)
		return
	}
	userID := middleware.UserIDFromContext(r.Context())
	if err := h.svc.SetRecoveryKey(r.Context(), userID, req.RecoveryKeyEnvelope); err != nil {
		respond.Error(w, err)
		return
	}
	respond.JSON(w, http.StatusOK, map[string]bool{"set": true})
}

func (h *AuthHandler) Logout(w http.ResponseWriter, r *http.Request) {
	if cookie, err := r.Cookie("refresh_token"); err == nil {
		h.svc.Logout(r.Context(), sha256hex(cookie.Value))
	}
	h.clearRefreshCookie(w)
	respond.NoContent(w)
}

func (h *AuthHandler) Refresh(w http.ResponseWriter, r *http.Request) {
	cookie, err := r.Cookie("refresh_token")
	if err != nil {
		respond.Error(w, apierr.ErrUnauthorized)
		return
	}

	pair, err := h.svc.Refresh(r.Context(), cookie.Value, r.RemoteAddr, r.UserAgent())
	if err != nil {
		h.clearRefreshCookie(w)
		respond.Error(w, err)
		return
	}

	resp := authResponse{
		AccessToken: pair.AccessToken,
		User:        safeUser(pair.User),
	}
	h.setRefreshCookie(w, pair.RefreshToken)
	respond.JSON(w, http.StatusOK, resp)
}

func (h *AuthHandler) VerifyEmail(w http.ResponseWriter, r *http.Request) {
	token := r.URL.Query().Get("token")
	if token == "" {
		respond.Error(w, apierr.New(http.StatusBadRequest, "missing_token", "Verification token is required"))
		return
	}

	if err := h.svc.VerifyEmail(r.Context(), token); err != nil {
		respond.Error(w, err)
		return
	}

	http.Redirect(w, r, h.cfg.BaseURL+"/login?verified=true", http.StatusFound)
}

func (h *AuthHandler) ResendVerification(w http.ResponseWriter, r *http.Request) {
	var req struct {
		Email string `json:"email"`
	}
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil || req.Email == "" {
		respond.Error(w, apierr.ErrInvalidInput)
		return
	}
	// Always return 200 to prevent enumeration
	h.svc.ResendVerification(r.Context(), req.Email)
	respond.JSON(w, http.StatusOK, map[string]string{
		"message": "If that email is registered and unverified, a new link has been sent.",
	})
}

func (h *AuthHandler) MFASetup(w http.ResponseWriter, r *http.Request) {
	userID := middleware.UserIDFromContext(r.Context())
	result, err := h.svc.SetupMFA(r.Context(), userID)
	if err != nil {
		respond.Error(w, err)
		return
	}
	respond.JSON(w, http.StatusOK, result)
}

func (h *AuthHandler) MFAVerify(w http.ResponseWriter, r *http.Request) {
	var req struct {
		Secret      string   `json:"secret"`
		Code        string   `json:"code"`
		BackupCodes []string `json:"backup_codes"`
	}
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		respond.Error(w, apierr.ErrInvalidInput)
		return
	}

	userID := middleware.UserIDFromContext(r.Context())
	if err := h.svc.EnableMFA(r.Context(), userID, req.Secret, req.Code, req.BackupCodes); err != nil {
		respond.Error(w, err)
		return
	}
	respond.JSON(w, http.StatusOK, map[string]bool{"enabled": true})
}

func (h *AuthHandler) MFADisable(w http.ResponseWriter, r *http.Request) {
	var req struct {
		Code string `json:"code"`
	}
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		respond.Error(w, apierr.ErrInvalidInput)
		return
	}

	userID := middleware.UserIDFromContext(r.Context())
	if err := h.svc.DisableMFA(r.Context(), userID, req.Code); err != nil {
		respond.Error(w, err)
		return
	}
	respond.JSON(w, http.StatusOK, map[string]bool{"disabled": true})
}

func (h *AuthHandler) ForgotPassword(w http.ResponseWriter, r *http.Request) {
	var req struct {
		Email string `json:"email"`
	}
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil || req.Email == "" {
		respond.Error(w, apierr.ErrInvalidInput)
		return
	}

	// Always return 200 to prevent email enumeration
	h.svc.ForgotPassword(r.Context(), req.Email)
	respond.JSON(w, http.StatusOK, map[string]string{
		"message": "If an account exists with that email, you will receive a reset link shortly.",
	})
}

func (h *AuthHandler) ResetPassword(w http.ResponseWriter, r *http.Request) {
	var req struct {
		Token   string `json:"token"`
		AuthKey string `json:"auth_key"`
	}
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		respond.Error(w, apierr.ErrInvalidInput)
		return
	}
	if req.Token == "" {
		respond.Error(w, apierr.New(http.StatusBadRequest, "missing_fields", "Token is required"))
		return
	}
	if !validAuthKey(req.AuthKey) {
		respond.Error(w, errInvalidAuthKey)
		return
	}

	if err := h.svc.ResetPassword(r.Context(), req.Token, req.AuthKey); err != nil {
		respond.Error(w, err)
		return
	}
	respond.JSON(w, http.StatusOK, map[string]bool{"reset": true})
}

func (h *AuthHandler) ConfirmEmailChange(w http.ResponseWriter, r *http.Request) {
	token := r.URL.Query().Get("token")
	if token == "" {
		respond.Error(w, apierr.New(http.StatusBadRequest, "missing_token", "token is required"))
		return
	}
	if err := h.svc.ConfirmEmailChange(r.Context(), token); err != nil {
		respond.Error(w, err)
		return
	}
	respond.JSON(w, http.StatusOK, map[string]string{"status": "email_changed"})
}

func (h *AuthHandler) setRefreshCookie(w http.ResponseWriter, token string) {
	http.SetCookie(w, &http.Cookie{
		Name:     "refresh_token",
		Value:    token,
		Path:     "/api/v1",
		HttpOnly: true,
		Secure:   h.cfg.Env == "production",
		SameSite: http.SameSiteStrictMode,
		MaxAge:   int((7 * 24 * time.Hour).Seconds()),
	})
}

func (h *AuthHandler) clearRefreshCookie(w http.ResponseWriter) {
	http.SetCookie(w, &http.Cookie{
		Name:     "refresh_token",
		Value:    "",
		Path:     "/api/v1",
		HttpOnly: true,
		MaxAge:   -1,
	})
}

func sha256hex(s string) string {
	h := sha256.Sum256([]byte(s))
	return hex.EncodeToString(h[:])
}
