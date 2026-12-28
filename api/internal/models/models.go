package models

import (
	"database/sql"
	"encoding/json"
	"time"
)

// NullTime marshals as an RFC3339 string or JSON null.
type NullTime struct{ sql.NullTime }

func (t NullTime) MarshalJSON() ([]byte, error) {
	if !t.Valid {
		return []byte("null"), nil
	}
	return json.Marshal(t.Time.UTC().Format(time.RFC3339))
}

// NullString marshals as a JSON string or null.
type NullString struct{ sql.NullString }

func (s NullString) MarshalJSON() ([]byte, error) {
	if !s.Valid {
		return []byte("null"), nil
	}
	return json.Marshal(s.String)
}

// NullInt32 marshals as a JSON number or null.
type NullInt32 struct{ sql.NullInt32 }

func (n NullInt32) MarshalJSON() ([]byte, error) {
	if !n.Valid {
		return []byte("null"), nil
	}
	return json.Marshal(n.Int32)
}

// User represents a registered account.
type User struct {
	ID                  string     `db:"id"                    json:"id"`
	Email               string     `db:"email"                 json:"email"`
	DisplayName         string     `db:"display_name"          json:"display_name"`
	PasswordHash        string     `db:"password_hash"         json:"-"`
	Argon2Params        string     `db:"argon2_params"         json:"-"` // JSON — params for client-side Argon2id KEK derivation
	MEKSalt             string     `db:"mek_salt"              json:"-"` // hex — random salt for Argon2id KEK derivation
	MEKEnvelope         string     `db:"mek_envelope"          json:"-"` // base64url — MEK wrapped with KEK (XChaCha20-Poly1305)
	RecoveryKeyEnvelope NullString `db:"recovery_key_envelope" json:"-"` // base64url — MEK wrapped with recovery key
	EmailVerified       bool       `db:"email_verified"        json:"email_verified"`
	EmailVerifyToken    NullString `db:"email_verify_token"    json:"-"`
	EmailVerifyExpires  NullTime   `db:"email_verify_expires"  json:"-"`
	PendingEmail        NullString `db:"pending_email"         json:"-"`
	EmailChangeToken    NullString `db:"email_change_token"    json:"-"`
	EmailChangeExpires  NullTime   `db:"email_change_expires"  json:"-"`
	MFAEnabled          bool       `db:"mfa_enabled"           json:"mfa_enabled"`
	MFASecret           NullString `db:"mfa_secret"            json:"-"`
	MFABackupCodes      NullString `db:"mfa_backup_codes"      json:"-"`
	Role                string     `db:"role"                  json:"role"`
	IsActive            bool       `db:"is_active"             json:"is_active"`
	Timezone            string     `db:"timezone"              json:"timezone"`
	Language            string     `db:"language"              json:"language"`
	Plan                string     `db:"plan"                  json:"plan"`
	PlanRequestedAt     NullTime   `db:"plan_requested_at"     json:"plan_requested_at"`
	PlanRequestNote     string     `db:"plan_request_note"     json:"plan_request_note"`
	FailedLoginAttempts int        `db:"failed_login_attempts" json:"-"`
	LockedUntil         NullTime   `db:"locked_until"          json:"-"`
	LastLoginAt         NullTime   `db:"last_login_at"         json:"last_login_at,omitempty"`
	CreatedAt           time.Time  `db:"created_at"            json:"created_at"`
	UpdatedAt           time.Time  `db:"updated_at"            json:"updated_at"`
}

// Session represents an active refresh token session.
type Session struct {
	ID               string    `db:"id"                  json:"id"`
	UserID           string    `db:"user_id"             json:"user_id"`
	RefreshTokenHash string    `db:"refresh_token_hash"  json:"-"`
	DeviceInfo       string    `db:"device_info"         json:"device_info"`
	IPAddress        string    `db:"ip_address"          json:"ip_address"`
	ExpiresAt        time.Time `db:"expires_at"          json:"expires_at"`
	CreatedAt        time.Time `db:"created_at"          json:"created_at"`
	LastUsedAt       time.Time `db:"last_used_at"        json:"last_used_at"`
}

// SwitchSettings represents the Emergency Release Switch configuration for a user.
type SwitchSettings struct {
	ID                       string     `db:"id"                          json:"id"`
	UserID                   string     `db:"user_id"                     json:"user_id"`
	IsActive                 bool       `db:"is_active"                   json:"is_active"`
	CheckInIntervalDays      int        `db:"check_in_interval_days"      json:"check_in_interval_days"`
	Reminder1DaysBefore      int        `db:"reminder1_days_before"       json:"reminder1_days_before"`
	Reminder2HoursBefore     int        `db:"reminder2_hours_before"      json:"reminder2_hours_before"`
	FinalWarningHoursBefore  int        `db:"final_warning_hours_before"  json:"final_warning_hours_before"`
	AbortWindowHours         int        `db:"abort_window_hours"          json:"abort_window_hours"`
	MaxPauseDays             int        `db:"max_pause_days"              json:"max_pause_days"`
	PreferredCheckinHour     NullInt32  `db:"preferred_checkin_hour"      json:"preferred_checkin_hour,omitempty"`
	Status                   string     `db:"status"                      json:"status"`
	LastCheckinAt            NullTime   `db:"last_checkin_at"             json:"last_checkin_at,omitempty"`
	NextCheckinDeadline      NullTime   `db:"next_checkin_deadline"       json:"next_checkin_deadline,omitempty"`
	PausedUntil              NullTime   `db:"paused_until"                json:"paused_until,omitempty"`
	TriggeredAt              NullTime   `db:"triggered_at"                json:"triggered_at,omitempty"`
	AbortDeadline            NullTime   `db:"abort_deadline"              json:"abort_deadline,omitempty"`
	Reminder1SentAt          NullTime   `db:"reminder1_sent_at"              json:"reminder1_sent_at,omitempty"`
	Reminder2SentAt          NullTime   `db:"reminder2_sent_at"              json:"reminder2_sent_at,omitempty"`
	FinalWarningSentAt       NullTime   `db:"final_warning_sent_at"          json:"final_warning_sent_at,omitempty"`
	EmailCheckinToken        NullString `db:"email_checkin_token"            json:"-"`
	EmailCheckinTokenExpires NullTime   `db:"email_checkin_token_expires"    json:"-"`
	CreatedAt                time.Time  `db:"created_at"                     json:"created_at"`
	UpdatedAt                time.Time  `db:"updated_at"                     json:"updated_at"`
}

// IsTriggered reports if the vaults are delivered, or if the abort window runs.
func (s *SwitchSettings) IsTriggered() bool {
	return s.Status == "triggered" || s.Status == "delivered"
}

// SwitchCheckin represents a single check-in event.
type SwitchCheckin struct {
	ID        string    `db:"id"         json:"id"`
	UserID    string    `db:"user_id"    json:"user_id"`
	Method    string    `db:"method"     json:"method"`
	IPAddress string    `db:"ip_address" json:"ip_address"`
	CreatedAt time.Time `db:"created_at" json:"created_at"`
}

// Vault represents an encrypted vault container.
type Vault struct {
	ID                          string     `db:"id"                            json:"id"`
	UserID                      string     `db:"user_id"                       json:"user_id"`
	Name                        string     `db:"name"                          json:"name"`
	Description                 NullString `db:"description"                   json:"description,omitempty"`
	Icon                        string     `db:"icon"                          json:"icon"`
	Color                       string     `db:"color"                         json:"color"`
	Status                      string     `db:"status"                        json:"status"`
	DeliveryMessageEnc          NullString `db:"delivery_message_enc"          json:"delivery_message_enc,omitempty"`
	CEKEnvelope                 string     `db:"cek_envelope"                  json:"cek_envelope"`
	CheckInIntervalOverride     NullInt32  `db:"check_in_interval_override"    json:"check_in_interval_override,omitempty"`
	AbortWindowOverride         NullInt32  `db:"abort_window_override"         json:"abort_window_override,omitempty"`
	SwitchEnabled               bool       `db:"switch_enabled"                json:"switch_enabled"`
	AdditionalDeliveryDelayDays int        `db:"additional_delivery_delay_days" json:"additional_delivery_delay_days"`
	PostDeliveryRetention       string     `db:"post_delivery_retention"       json:"post_delivery_retention"`
	PostDeliveryRetentionDays   NullInt32  `db:"post_delivery_retention_days"  json:"post_delivery_retention_days,omitempty"`
	AccessMode                  string     `db:"access_mode"                   json:"access_mode"`
	CascadeWindowDays           int        `db:"cascade_window_days"           json:"cascade_window_days"`
	NotifyLockedTiers           bool       `db:"notify_locked_tiers"           json:"notify_locked_tiers"`
	CreatedAt                   time.Time  `db:"created_at"                    json:"created_at"`
	UpdatedAt                   time.Time  `db:"updated_at"                    json:"updated_at"`
}

// VaultEntry represents a single encrypted entry within a vault.
type VaultEntry struct {
	ID            string    `db:"id"             json:"id"`
	VaultID       string    `db:"vault_id"       json:"vault_id"`
	EntryType     string    `db:"entry_type"     json:"entry_type"`
	Title         string    `db:"title"          json:"title"`
	EncryptedData string    `db:"encrypted_data" json:"encrypted_data"`
	IsFavorite    bool      `db:"is_favorite"    json:"is_favorite"`
	SortOrder     int       `db:"sort_order"     json:"sort_order"`
	CreatedAt     time.Time `db:"created_at"     json:"created_at"`
	UpdatedAt     time.Time `db:"updated_at"     json:"updated_at"`
}

// VaultEntryVersion represents a historical version of an entry.
type VaultEntryVersion struct {
	ID            string    `db:"id"             json:"id"`
	EntryID       string    `db:"entry_id"       json:"entry_id"`
	EncryptedData string    `db:"encrypted_data" json:"encrypted_data"`
	CreatedAt     time.Time `db:"created_at"     json:"created_at"`
}

// Beneficiary represents a person who will receive vault access on trigger.
type Beneficiary struct {
	ID                  string     `db:"id"                   json:"id"`
	UserID              string     `db:"user_id"              json:"user_id"`
	Name                string     `db:"name"                 json:"name"`
	Email               string     `db:"email"                json:"email"`
	Phone               NullString `db:"phone"                json:"phone,omitempty"`
	Relationship        NullString `db:"relationship"         json:"relationship,omitempty"`
	NotesEnc            NullString `db:"notes_enc"            json:"-"`
	NeedsConfirmation   bool       `db:"needs_confirmation"   json:"needs_confirmation"`
	EmailConfirmed      bool       `db:"email_confirmed"      json:"email_confirmed"`
	EmailConfirmToken   NullString `db:"email_confirm_token"  json:"-"` // a hash of the token
	EmailConfirmExpires NullTime   `db:"email_confirm_expires" json:"-"`
	VerificationMethod  string     `db:"verification_method"  json:"verification_method"`
	PhotoData           NullString `db:"photo_data"           json:"photo_data,omitempty"`
	Language            string     `db:"language"             json:"language"`
	PhoneVerified       bool       `db:"phone_verified"       json:"phone_verified"`
	IsActive            bool       `db:"is_active"            json:"is_active"`
	CreatedAt           time.Time  `db:"created_at"           json:"created_at"`
	UpdatedAt           time.Time  `db:"updated_at"           json:"updated_at"`
}

// VaultBeneficiary represents the assignment of a beneficiary to a vault.
type VaultBeneficiary struct {
	ID                     string     `db:"id"                           json:"id"`
	VaultID                string     `db:"vault_id"                     json:"vault_id"`
	BeneficiaryID          string     `db:"beneficiary_id"               json:"beneficiary_id"`
	BeneficiaryCEKEnvelope string     `db:"beneficiary_cek_envelope"     json:"beneficiary_cek_envelope"`
	Hint                   string     `db:"hint"                         json:"hint"`
	AdditionalDelayDays    int        `db:"additional_delay_days"        json:"additional_delay_days"`
	Tier                   NullString `db:"tier"                         json:"tier,omitempty"`
	TierUnlockedAt         NullTime   `db:"tier_unlocked_at"             json:"tier_unlocked_at,omitempty"`
	TierCascadeWindowDays  NullInt32  `db:"tier_cascade_window_days"     json:"tier_cascade_window_days,omitempty"`
	CreatedAt              time.Time  `db:"created_at"                   json:"created_at"`
}

// TrustedContact represents someone notified on trigger but without vault access.
type TrustedContact struct {
	ID                   string     `db:"id"                      json:"id"`
	UserID               string     `db:"user_id"                 json:"user_id"`
	Name                 string     `db:"name"                    json:"name"`
	Email                string     `db:"email"                   json:"email"`
	Phone                NullString `db:"phone"                   json:"phone,omitempty"`
	NotifyOnFinalWarning bool       `db:"notify_on_final_warning" json:"notify_on_final_warning"`
	CanAbort             bool       `db:"can_abort"               json:"can_abort"`
	PhotoData            NullString `db:"photo_data"              json:"photo_data,omitempty"`
	Language             string     `db:"language"                json:"language"`
	AbortTokenHash       NullString `db:"abort_token_hash"        json:"-"`
	AbortTokenExpires    NullTime   `db:"abort_token_expires"     json:"-"`
	CreatedAt            time.Time  `db:"created_at"              json:"created_at"`
	UpdatedAt            time.Time  `db:"updated_at"              json:"updated_at"`
}

// DeliveryToken represents a time-limited access token for the beneficiary portal.
type DeliveryToken struct {
	ID                 string     `db:"id"                   json:"id"`
	VaultBeneficiaryID string     `db:"vault_beneficiary_id" json:"vault_beneficiary_id"`
	TokenHash          string     `db:"token_hash"           json:"-"`
	IsVerified         bool       `db:"is_verified"          json:"is_verified"`
	VerifiedAt         NullTime   `db:"verified_at"          json:"verified_at,omitempty"`
	ExpiresAt          time.Time  `db:"expires_at"           json:"expires_at"`
	AccessCount        int        `db:"access_count"         json:"access_count"`
	LastAccessedAt     NullTime   `db:"last_accessed_at"     json:"last_accessed_at,omitempty"`
	IPAddress          NullString `db:"ip_address"           json:"ip_address,omitempty"`
	IsRevoked          bool       `db:"is_revoked"           json:"is_revoked"`
	RevokedAt          NullTime   `db:"revoked_at"           json:"revoked_at,omitempty"`
	CreatedAt          time.Time  `db:"created_at"           json:"created_at"`
}

// VaultFile represents an encrypted file blob stored on the server.
type VaultFile struct {
	ID             string     `db:"id"              json:"id"`
	UserID         string     `db:"user_id"         json:"user_id"`
	VaultID        string     `db:"vault_id"        json:"vault_id"`
	EntryID        NullString `db:"entry_id"       json:"-"` // empty until an entry is saved with this file
	StoragePath    string     `db:"storage_path"    json:"-"`
	StorageBackend string     `db:"storage_backend" json:"-"`
	SizeBytes      int64      `db:"size_bytes"      json:"size_bytes"` // encrypted size
	ChunkCount     int        `db:"chunk_count"     json:"chunk_count"`
	UploadedChunks int        `db:"uploaded_chunks" json:"-"`
	CreatedAt      time.Time  `db:"created_at"      json:"created_at"`
}

// DeletedFile is a file that the cleaner must remove from the storage.
type DeletedFile struct {
	ID             int64     `db:"id"`
	StoragePath    string    `db:"storage_path"`
	StorageBackend string    `db:"storage_backend"`
	ChunkCount     int       `db:"chunk_count"`
	DeletedAt      time.Time `db:"deleted_at"`
}

// AuditLog represents a single audit event.
type AuditLog struct {
	ID        string    `db:"id"         json:"id"`
	UserID    string    `db:"user_id"    json:"user_id"`
	EventType string    `db:"event_type" json:"event_type"`
	EventData string    `db:"event_data" json:"event_data"` // JSON
	IPAddress string    `db:"ip_address" json:"ip_address"`
	UserAgent string    `db:"user_agent" json:"user_agent"`
	CreatedAt time.Time `db:"created_at" json:"created_at"`
}

// EmailQueueEntry represents a queued, sent, or failed email.
type EmailQueueEntry struct {
	ID            string     `db:"id"              json:"id"`
	UserID        NullString `db:"user_id"         json:"user_id,omitempty"`
	ToEmail       string     `db:"to_email"        json:"to_email"`
	Subject       string     `db:"subject"         json:"subject"`
	TemplateName  string     `db:"template_name"   json:"template_name"`
	TemplateData  string     `db:"template_data"   json:"template_data"`
	Status        string     `db:"status"          json:"status"`
	Attempts      int        `db:"attempts"        json:"attempts"`
	LastAttemptAt NullTime   `db:"last_attempt_at" json:"last_attempt_at,omitempty"`
	SentAt        NullTime   `db:"sent_at"         json:"sent_at,omitempty"`
	ErrorMessage  NullString `db:"error_message"   json:"error_message,omitempty"`
	CreatedAt     time.Time  `db:"created_at"      json:"created_at"`
}

// InviteCode represents a single-use registration invite.
type InviteCode struct {
	ID        string     `db:"id"         json:"id"`
	Code      string     `db:"code"       json:"code"`
	CreatedBy string     `db:"created_by" json:"created_by"`
	Plan      string     `db:"plan"       json:"plan"`
	UsedBy    NullString `db:"used_by"    json:"used_by,omitempty"`
	ExpiresAt time.Time  `db:"expires_at" json:"expires_at"`
	UsedAt    NullTime   `db:"used_at"    json:"used_at,omitempty"`
	CreatedAt time.Time  `db:"created_at" json:"created_at"`
}

// Passkey represents a WebAuthn credential registered by a user.
type Passkey struct {
	ID           string    `db:"id"            json:"id"`
	UserID       string    `db:"user_id"       json:"user_id"`
	Name         string    `db:"name"          json:"name"`
	CredentialID string    `db:"credential_id" json:"-"`
	PublicKey    string    `db:"public_key"    json:"-"`
	AAGUID       string    `db:"aaguid"        json:"aaguid"`
	SignCount    uint32    `db:"sign_count"    json:"-"`
	Transports   string    `db:"transports"    json:"transports"`
	CreatedAt    time.Time `db:"created_at"    json:"created_at"`
	LastUsedAt   NullTime  `db:"last_used_at"  json:"last_used_at,omitempty"`
	// These are empty for a passkey from an older version, until its next login.
	BackupEligible sql.NullBool `db:"backup_eligible" json:"-"`
	BackupState    sql.NullBool `db:"backup_state"    json:"-"`
}

// WebAuthnChallenge holds short-lived ceremony state between begin and finish calls.
type WebAuthnChallenge struct {
	ID          string    `db:"id"           json:"id"`
	UserID      string    `db:"user_id"      json:"user_id"`
	SessionData string    `db:"session_data" json:"-"`
	Type        string    `db:"type"         json:"type"`
	ExpiresAt   time.Time `db:"expires_at"   json:"expires_at"`
	CreatedAt   time.Time `db:"created_at"   json:"created_at"`
}

// BeneficiaryAccessToken is a single-use magic link token that grants a beneficiary
// read-only access to the pre-trigger portal showing their vault assignment status.
type BeneficiaryAccessToken struct {
	ID        string    `db:"id"         json:"id"`
	Email     string    `db:"email"      json:"email"`
	TokenHash string    `db:"token_hash" json:"-"`
	ExpiresAt time.Time `db:"expires_at" json:"expires_at"`
	UsedAt    NullTime  `db:"used_at"    json:"used_at,omitempty"`
	CreatedAt time.Time `db:"created_at" json:"created_at"`
}
