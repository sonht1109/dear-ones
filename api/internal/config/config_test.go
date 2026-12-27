package config

import (
	"strings"
	"testing"
)

func TestLoad(t *testing.T) {
	random := strings.Repeat("ab", 32)
	tests := []struct {
		name, key, value, wantErr string
	}{
		{"correct", "", "", ""},
		{"old name", "PSVAULT_BASE_URL", "x", "DO_BASE_URL"},
		{"example JWT secret", "DO_JWT_SECRET", "change_me_" + random, "DO_JWT_SECRET"},
		{"short JWT secret", "DO_JWT_SECRET", "abc", "DO_JWT_SECRET"},
		{"example pepper", "DO_ENCRYPTION_PEPPER", "CHANGE_ME_" + random, "DO_ENCRYPTION_PEPPER"},
		{"proxy addresses", "DO_TRUSTED_PROXIES", "192.168.1.5, 10.0.0.0/8", ""},
		{"wrong proxy address", "DO_TRUSTED_PROXIES", "proxy", "DO_TRUSTED_PROXIES"},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			for key, value := range map[string]string{
				"DO_JWT_SECRET": random, "DO_ENCRYPTION_PEPPER": random, "DO_DB_URL": "x",
				"DO_SMTP_HOST": "x", "DO_SMTP_FROM": "x@example.com", "DO_TRUSTED_PROXIES": "",
			} {
				t.Setenv(key, value)
			}
			if tt.key != "" {
				t.Setenv(tt.key, tt.value)
			}
			_, err := Load()
			if tt.wantErr == "" && err != nil {
				t.Fatal(err)
			}
			if tt.wantErr != "" && (err == nil || !strings.Contains(err.Error(), tt.wantErr)) {
				t.Fatalf("err = %v, want an error about %s", err, tt.wantErr)
			}
		})
	}
}
