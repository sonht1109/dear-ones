package handlers

import (
	"archive/zip"
	"encoding/json"
	"fmt"
	"net/http"
	"time"

	"github.com/go-chi/chi/v5"
	"github.com/ps-vault/ps-vault/internal/apierr"
	"github.com/ps-vault/ps-vault/internal/config"
	"github.com/ps-vault/ps-vault/internal/middleware"
	"github.com/ps-vault/ps-vault/internal/respond"
	"github.com/ps-vault/ps-vault/internal/services"
)

type PortalHandler struct {
	cfg  *config.Config
	svcs *services.Services
}

// Verify handles beneficiary identity verification before granting portal access.
func (h *PortalHandler) Verify(w http.ResponseWriter, r *http.Request) {
	var req struct {
		Token string `json:"token"`
	}
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		respond.Error(w, apierr.ErrInvalidInput)
		return
	}
	if req.Token == "" {
		respond.Error(w, apierr.New(http.StatusBadRequest, "missing_token", "Access token is required"))
		return
	}

	tokenHash := sha256hex(req.Token)
	dt, err := h.svcs.Beneficiaries.GetDeliveryToken(r.Context(), tokenHash)
	if err != nil || dt == nil {
		respond.Error(w, apierr.New(http.StatusUnauthorized, "invalid_token",
			"This access link is invalid or has expired"))
		return
	}

	// The hint is only a help. The recipient can open the vault without it.
	hint := ""
	if vb, err := h.svcs.Beneficiaries.GetVaultBeneficiary(r.Context(), dt.VaultBeneficiaryID); err == nil && vb != nil {
		hint = vb.Hint
	}

	if dt.IsVerified {
		respond.JSON(w, http.StatusOK, map[string]interface{}{
			"verified":        true,
			"access_token":    req.Token,
			"hint":            hint,
		})
		return
	}

	if err := h.svcs.Beneficiaries.VerifyDeliveryToken(r.Context(), dt.ID, r.RemoteAddr); err != nil {
		respond.Error(w, apierr.ErrInternal)
		return
	}

	respond.JSON(w, http.StatusOK, map[string]interface{}{
		"verified":        true,
		"access_token":    req.Token,
		"hint":            hint,
	})
}

// GetVault returns vault metadata for the beneficiary portal.
func (h *PortalHandler) GetVault(w http.ResponseWriter, r *http.Request) {
	token := r.URL.Query().Get("token")
	if token == "" {
		respond.Error(w, apierr.ErrUnauthorized)
		return
	}

	tokenHash := sha256hex(token)
	dt, err := h.svcs.Beneficiaries.GetDeliveryToken(r.Context(), tokenHash)
	if err != nil || dt == nil || !dt.IsVerified {
		respond.Error(w, apierr.ErrUnauthorized)
		return
	}

	vb, err := h.svcs.Beneficiaries.GetVaultBeneficiary(r.Context(), dt.VaultBeneficiaryID)
	if err != nil || vb == nil {
		respond.Error(w, apierr.ErrNotFound)
		return
	}

	// Tier gating: if a tier is assigned but not yet unlocked, block access.
	if vb.Tier.Valid && !vb.TierUnlockedAt.Valid {
		respond.Error(w, apierr.New(http.StatusForbidden, "tier_not_unlocked",
			"Your vault access is not yet available"))
		return
	}

	vault, err := h.svcs.Vaults.GetByID(r.Context(), vb.VaultID)
	if err != nil || vault == nil {
		respond.Error(w, apierr.ErrNotFound)
		return
	}

	respond.JSON(w, http.StatusOK, map[string]interface{}{
		"vault":                    vault,
		"beneficiary_cek_envelope": vb.BeneficiaryCEKEnvelope,
		"expires_at":               dt.ExpiresAt,
	})
}

// GetEntries returns all entries for a portal vault.
func (h *PortalHandler) GetEntries(w http.ResponseWriter, r *http.Request) {
	token := r.URL.Query().Get("token")
	if token == "" {
		respond.Error(w, apierr.ErrUnauthorized)
		return
	}

	tokenHash := sha256hex(token)
	dt, err := h.svcs.Beneficiaries.GetDeliveryToken(r.Context(), tokenHash)
	if err != nil || dt == nil || !dt.IsVerified {
		respond.Error(w, apierr.ErrUnauthorized)
		return
	}

	vb, err := h.svcs.Beneficiaries.GetVaultBeneficiary(r.Context(), dt.VaultBeneficiaryID)
	if err != nil || vb == nil {
		respond.Error(w, apierr.ErrNotFound)
		return
	}

	if vb.Tier.Valid && !vb.TierUnlockedAt.Valid {
		respond.Error(w, apierr.New(http.StatusForbidden, "tier_not_unlocked",
			"Your vault access is not yet available"))
		return
	}

	entries, err := h.svcs.Entries.List(r.Context(), vb.VaultID)
	if err != nil {
		respond.Error(w, apierr.ErrInternal)
		return
	}

	respond.JSON(w, http.StatusOK, entries)
}

// UsersHandler handles user profile operations.
type UsersHandler struct {
	svc  *services.AuthService
	svcs *services.Services
}

func (h *UsersHandler) Me(w http.ResponseWriter, r *http.Request) {
	userID := middleware.UserIDFromContext(r.Context())
	user, err := h.svc.GetMe(r.Context(), userID)
	if err != nil {
		respond.Error(w, err)
		return
	}
	respond.JSON(w, http.StatusOK, safeUser(user))
}

func (h *UsersHandler) Update(w http.ResponseWriter, r *http.Request) {
	var req struct {
		DisplayName string `json:"display_name"`
	}
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		respond.Error(w, apierr.ErrInvalidInput)
		return
	}
	if req.DisplayName == "" {
		respond.Error(w, apierr.New(http.StatusBadRequest, "missing_fields", "display_name is required"))
		return
	}

	userID := middleware.UserIDFromContext(r.Context())
	user, err := h.svc.UpdateMe(r.Context(), userID, req.DisplayName)
	if err != nil {
		respond.Error(w, err)
		return
	}
	respond.JSON(w, http.StatusOK, safeUser(user))
}

func (h *UsersHandler) ChangeEmail(w http.ResponseWriter, r *http.Request) {
	var req struct {
		NewEmail       string `json:"new_email"`
		CurrentAuthKey string `json:"current_auth_key"`
	}
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		respond.Error(w, apierr.ErrInvalidInput)
		return
	}
	if req.NewEmail == "" || !validAuthKey(req.CurrentAuthKey) {
		respond.Error(w, apierr.New(http.StatusBadRequest, "missing_fields", "new_email and current_auth_key are required"))
		return
	}
	userID := middleware.UserIDFromContext(r.Context())
	if err := h.svc.RequestEmailChange(r.Context(), userID, req.CurrentAuthKey, req.NewEmail); err != nil {
		respond.Error(w, err)
		return
	}
	respond.JSON(w, http.StatusOK, map[string]string{"status": "verification_sent"})
}

func (h *UsersHandler) ChangePassword(w http.ResponseWriter, r *http.Request) {
	var req struct {
		CurrentAuthKey string `json:"current_auth_key"`
		NewAuthKey     string `json:"new_auth_key"`
		NewMEKEnvelope string `json:"new_mek_envelope"`
	}
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		respond.Error(w, apierr.ErrInvalidInput)
		return
	}
	if !validAuthKey(req.CurrentAuthKey) || !validAuthKey(req.NewAuthKey) || req.NewMEKEnvelope == "" {
		respond.Error(w, apierr.New(http.StatusBadRequest, "missing_fields",
			"current_auth_key, new_auth_key, and new_mek_envelope are required"))
		return
	}

	userID := middleware.UserIDFromContext(r.Context())
	var refreshToken string
	if cookie, err := r.Cookie("refresh_token"); err == nil {
		refreshToken = cookie.Value
	}
	if err := h.svc.ChangePassword(r.Context(), userID, req.CurrentAuthKey, req.NewAuthKey, req.NewMEKEnvelope, refreshToken); err != nil {
		respond.Error(w, err)
		return
	}
	respond.JSON(w, http.StatusOK, map[string]bool{"changed": true})
}

func (h *UsersHandler) Delete(w http.ResponseWriter, r *http.Request) {
	respond.NoContent(w)
}

func (h *UsersHandler) ListSessions(w http.ResponseWriter, r *http.Request) {
	userID := middleware.UserIDFromContext(r.Context())
	sessions, err := h.svc.ListSessions(r.Context(), userID)
	if err != nil {
		respond.Error(w, apierr.ErrInternal)
		return
	}
	respond.JSON(w, http.StatusOK, sessions)
}

func (h *UsersHandler) RevokeSession(w http.ResponseWriter, r *http.Request) {
	userID := middleware.UserIDFromContext(r.Context())
	sessionID := chi.URLParam(r, "sessionID")
	if err := h.svc.RevokeSession(r.Context(), userID, sessionID); err != nil {
		respond.Error(w, err)
		return
	}
	respond.NoContent(w)
}

func (h *UsersHandler) RevokeAllSessions(w http.ResponseWriter, r *http.Request) {
	userID := middleware.UserIDFromContext(r.Context())
	var currentToken string
	if cookie, err := r.Cookie("refresh_token"); err == nil {
		currentToken = cookie.Value
	}
	if err := h.svc.RevokeAllSessions(r.Context(), userID, currentToken); err != nil {
		respond.Error(w, apierr.ErrInternal)
		return
	}
	respond.NoContent(w)
}

func (h *UsersHandler) Export(w http.ResponseWriter, r *http.Request) {
	ctx := exportContext(w, r)
	userID := middleware.UserIDFromContext(ctx)

	user, err := h.svc.GetMe(ctx, userID)
	if err != nil {
		respond.Error(w, err)
		return
	}

	filename := fmt.Sprintf("psvault-export-%s.zip", time.Now().UTC().Format("2006-01-02"))
	w.Header().Set("Content-Type", "application/zip")
	w.Header().Set("Content-Disposition", fmt.Sprintf(`attachment; filename="%s"`, filename))
	w.Header().Set("Cache-Control", "no-store")
	w.WriteHeader(http.StatusOK)

	zw := zip.NewWriter(w)
	defer zw.Close()

	writeJSON := func(name string, v interface{}) {
		b, _ := json.MarshalIndent(v, "", "  ")
		if f, e := zw.Create(name); e == nil {
			f.Write(b) //nolint:errcheck
		}
	}

	// account.json — safe user profile
	passkeys, _ := h.svcs.WebAuthn.ListPasskeys(ctx, userID)
	passkeyInfo := make([]map[string]interface{}, 0, len(passkeys))
	for _, pk := range passkeys {
		passkeyInfo = append(passkeyInfo, map[string]interface{}{
			"id": pk.ID, "name": pk.Name, "created_at": pk.CreatedAt, "last_used_at": pk.LastUsedAt,
		})
	}
	writeJSON("account.json", map[string]interface{}{
		"export_version": "1",
		"exported_at":    time.Now().UTC().Format(time.RFC3339),
		"id":             user.ID,
		"email":          user.Email,
		"display_name":   user.DisplayName,
		"timezone":       user.Timezone,
		"mfa_enabled":    user.MFAEnabled,
		"email_verified": user.EmailVerified,
		"created_at":     user.CreatedAt,
		"passkeys":       passkeyInfo,
		"note":           "Vault contents are end-to-end encrypted. Decryption requires your password.",
	})

	// switch.json
	if sw, e := h.svcs.Switch.Get(ctx, userID); e == nil {
		writeJSON("switch.json", sw)
	}

	// beneficiaries.json
	if beneficiaries, e := h.svcs.Beneficiaries.List(ctx, userID); e == nil {
		writeJSON("beneficiaries.json", beneficiaries)
	}

	// trusted_contacts.json
	if contacts, e := h.svcs.Beneficiaries.ListTrustedContacts(ctx, userID); e == nil {
		writeJSON("trusted_contacts.json", contacts)
	}

	// audit_log.json — last 1000 events
	auditEntries, _, _ := h.svcs.Admin.ListAuditLog(ctx, userID, "", 1000, 0)
	if auditEntries != nil {
		writeJSON("audit_log.json", auditEntries)
	}

	// vaults/ — encrypted vault data + files
	vaults, _ := h.svcs.Vaults.List(ctx, userID)
	for _, vault := range vaults {
		data, e := h.svcs.Vaults.GetExportData(ctx, vault.ID, userID)
		if e != nil {
			continue
		}
		safeName := sanitizeFilename(vault.Name)
		prefix := fmt.Sprintf("vaults/%s_%s", safeName, vault.ID[:8])

		writeJSON(prefix+"/info.json", map[string]interface{}{
			"id":           data.Vault.ID,
			"name":         data.Vault.Name,
			"icon":         data.Vault.Icon,
			"cek_envelope": data.Vault.CEKEnvelope,
			"created_at":   data.Vault.CreatedAt,
		})

		writeJSON(prefix+"/entries.json", data.Entries)

		writeFilesToZip(ctx, w, zw, prefix+"/", h.svcs.Files, data.Files)
	}
}

func sanitizeFilename(s string) string {
	out := make([]byte, 0, len(s))
	for _, c := range []byte(s) {
		if (c >= 'a' && c <= 'z') || (c >= 'A' && c <= 'Z') || (c >= '0' && c <= '9') || c == '-' || c == '_' {
			out = append(out, c)
		} else {
			out = append(out, '_')
		}
	}
	if len(out) == 0 {
		return "vault"
	}
	return string(out)
}
