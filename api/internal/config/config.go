package config

import (
	"fmt"
	"net/netip"
	"net/url"
	"os"
	"strconv"
	"strings"
)

type Config struct {
	Env  string
	Port string

	BaseURL          string
	AppName          string
	JWTSecret        string
	EncryptionPepper string

	DBType     string
	DBURL      string
	SQLitePath string

	StorageBackend   string
	StorageLocalPath string
	MaxFileSizeMB    int64
	S3Endpoint       string
	S3Bucket         string
	S3Region         string
	S3AccessKey      string
	S3SecretKey      string

	SMTPHost     string
	SMTPPort     int
	SMTPUser     string
	SMTPPass     string
	SMTPTLS      string
	SMTPFrom     string
	SMTPFromName string

	RegistrationMode string
	AdminEmail       string

	TrustedProxies []netip.Prefix

	PUID int
	PGID int
}

func Load() (*Config, error) {
	for _, env := range os.Environ() {
		if name, _, _ := strings.Cut(env, "="); strings.HasPrefix(name, "PSVAULT_") {
			return nil, fmt.Errorf("the setting %s has a new name: DO_%s. Rename all PSVAULT_ settings to DO_",
				name, strings.TrimPrefix(name, "PSVAULT_"))
		}
	}
	cfg := &Config{
		Env:              getEnv("DO_ENV", "production"),
		Port:             getEnv("DO_API_PORT", "8080"),
		BaseURL:          getEnv("DO_BASE_URL", "http://localhost:3000"),
		AppName:          getEnv("DO_APP_NAME", "Dear Ones"),
		JWTSecret:        getEnv("DO_JWT_SECRET", ""),
		EncryptionPepper: getEnv("DO_ENCRYPTION_PEPPER", ""),

		DBType:     getEnv("DO_DB_TYPE", "postgres"),
		DBURL:      getEnv("DO_DB_URL", ""),
		SQLitePath: getEnv("DO_SQLITE_PATH", "/config/psvault.db"),

		StorageBackend:   getEnv("DO_STORAGE_BACKEND", "local"),
		StorageLocalPath: getEnv("DO_STORAGE_LOCAL_PATH", "/data/files"),
		MaxFileSizeMB:    getEnvInt64("DO_MAX_FILE_SIZE_MB", 200),
		S3Endpoint:       getEnv("DO_S3_ENDPOINT", ""),
		S3Bucket:         getEnv("DO_S3_BUCKET", ""),
		S3Region:         getEnv("DO_S3_REGION", ""),
		S3AccessKey:      getEnv("DO_S3_ACCESS_KEY", ""),
		S3SecretKey:      getEnv("DO_S3_SECRET_KEY", ""),

		SMTPHost:     getEnv("DO_SMTP_HOST", ""),
		SMTPPort:     getEnvInt("DO_SMTP_PORT", 587),
		SMTPUser:     getEnv("DO_SMTP_USER", ""),
		SMTPPass:     getEnv("DO_SMTP_PASS", ""),
		SMTPTLS:      getEnv("DO_SMTP_TLS", "starttls"),
		SMTPFrom:     getEnv("DO_SMTP_FROM", ""),
		SMTPFromName: getEnv("DO_SMTP_FROM_NAME", "Dear Ones"),

		RegistrationMode: getEnv("DO_REGISTRATION_MODE", "invite"),
		AdminEmail:       getEnv("DO_ADMIN_EMAIL", ""),

		PUID: getEnvInt("PUID", 99),
		PGID: getEnvInt("PGID", 100),
	}

	for _, value := range strings.Split(getEnv("DO_TRUSTED_PROXIES", defaultTrustedProxies), ",") {
		prefix, err := parseProxy(strings.TrimSpace(value))
		if err != nil {
			return nil, fmt.Errorf("DO_TRUSTED_PROXIES: %w", err)
		}
		cfg.TrustedProxies = append(cfg.TrustedProxies, prefix)
	}

	if err := cfg.validate(); err != nil {
		return nil, err
	}

	return cfg, nil
}

// These are this computer and the default networks of Docker.
const defaultTrustedProxies = "127.0.0.0/8,::1,172.16.0.0/12"

func parseProxy(value string) (netip.Prefix, error) {
	if ip, err := netip.ParseAddr(value); err == nil {
		return netip.PrefixFrom(ip, ip.BitLen()), nil
	}
	return netip.ParsePrefix(value)
}

func isExampleSecret(value string) bool {
	value = strings.ToLower(value)
	return strings.HasPrefix(value, "change_me") || strings.HasPrefix(value, "changeme") || strings.HasPrefix(value, "change-me")
}

func (c *Config) validate() error {
	if c.JWTSecret == "" {
		return fmt.Errorf("DO_JWT_SECRET is required")
	}
	if c.EncryptionPepper == "" {
		return fmt.Errorf("DO_ENCRYPTION_PEPPER is required")
	}
	// A person who knows the JWT secret can log in as every user.
	if isExampleSecret(c.JWTSecret) || len(c.JWTSecret) < 32 {
		return fmt.Errorf("DO_JWT_SECRET must be a random value of 32 characters or more, for example from: openssl rand -hex 32")
	}
	if isExampleSecret(c.EncryptionPepper) {
		return fmt.Errorf("DO_ENCRYPTION_PEPPER must be a random value, for example from: openssl rand -hex 32")
	}
	if c.SMTPHost == "" {
		return fmt.Errorf("DO_SMTP_HOST is required")
	}
	if c.SMTPFrom == "" {
		return fmt.Errorf("DO_SMTP_FROM is required")
	}
	if c.DBType == "postgres" && c.DBURL == "" {
		return fmt.Errorf("DO_DB_URL is required when DO_DB_TYPE=postgres")
	}
	return nil
}

func (c *Config) IsDevelopment() bool {
	return c.Env == "development"
}

// WebAuthnRPID returns the hostname of BaseURL for use as the WebAuthn Relying Party ID.
func (c *Config) WebAuthnRPID() string {
	if u, err := url.Parse(c.BaseURL); err == nil && u.Hostname() != "" {
		return u.Hostname()
	}
	return "localhost"
}

// WebAuthnOrigins returns the allowed WebAuthn origins (the full BaseURL).
func (c *Config) WebAuthnOrigins() []string {
	return []string{c.BaseURL}
}

func getEnv(key, fallback string) string {
	if v := os.Getenv(key); v != "" {
		return v
	}
	return fallback
}

func getEnvInt(key string, fallback int) int {
	if v := os.Getenv(key); v != "" {
		if i, err := strconv.Atoi(v); err == nil {
			return i
		}
	}
	return fallback
}

func getEnvInt64(key string, fallback int64) int64 {
	if v := os.Getenv(key); v != "" {
		if i, err := strconv.ParseInt(v, 10, 64); err == nil {
			return i
		}
	}
	return fallback
}
