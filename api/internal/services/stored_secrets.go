package services

import (
	"context"
	"log"

	"github.com/sonht1109/dear-ones/api/internal/config"
	"github.com/sonht1109/dear-ones/api/internal/repository"
	"github.com/sonht1109/dear-ones/api/internal/secrets"
)

// secretConfigKeys are encrypted in the database, and the admin panel cannot read them.
var secretConfigKeys = []string{"s3_secret_key", "smtp_pass_override"}

func mfaSecretName(userID string) string {
	return "mfa:" + userID
}

// getSecretConfig prefers the value from the admin panel.
func getSecretConfig(ctx context.Context, repos *repository.Repos, cfg *config.Config, key, fallback string) string {
	stored := getConfigVal(ctx, repos, key, "")
	if stored == "" {
		return fallback
	}
	value, err := secrets.Open(cfg.EncryptionPepper, key, stored)
	if err != nil {
		log.Printf("setting %s: %v", key, err)
		return fallback
	}
	return value
}

// SealStoredSecrets encrypts values that an older version saved as plain text.
// A failure does not stop the server, because plain values still work.
func (s *AdminService) SealStoredSecrets(ctx context.Context) {
	for _, key := range secretConfigKeys {
		value := getConfigVal(ctx, s.repos, key, "")
		if value == "" || secrets.IsSealed(value) {
			continue
		}
		if err := s.SetConfig(ctx, key, value); err != nil {
			log.Printf("encrypting setting %s: %v", key, err)
		}
	}

	users, err := s.repos.Users.ListMFASecrets(ctx)
	if err != nil {
		log.Printf("encrypting two-factor secrets: %v", err)
		return
	}
	for id, secret := range users {
		if secrets.IsSealed(secret) {
			continue
		}
		sealed, err := secrets.Seal(s.cfg.EncryptionPepper, mfaSecretName(id), secret)
		if err == nil {
			err = s.repos.Users.ReplaceMFASecret(ctx, id, secret, sealed)
		}
		if err != nil {
			log.Printf("encrypting the two-factor secret of user %s: %v", id, err)
		}
	}
}
