package services

import (
	"context"

	"github.com/sonht1109/dear-ones/api/internal/config"
	"github.com/sonht1109/dear-ones/api/internal/repository"
)

// resolveAppName returns the DB-configured app name override if set,
// otherwise falls back to cfg.AppName. Follows the same pattern as maxFileSizeBytes.
func resolveAppName(ctx context.Context, repos *repository.Repos, cfg *config.Config) string {
	if v, err := repos.SystemConfig.Get(ctx, "app_name_override"); err == nil && v != "" {
		return v
	}
	return cfg.AppName
}

// registrationMode returns the mode from the admin panel, or else from the environment.
func registrationMode(ctx context.Context, repos *repository.Repos, cfg *config.Config) string {
	if v, err := repos.SystemConfig.Get(ctx, "registration_mode"); err == nil && v != "" {
		return v
	}
	return cfg.RegistrationMode
}

// Services bundles all service instances.
type Services struct {
	Auth          *AuthService
	Vaults        *VaultService
	Entries       *EntryService
	Beneficiaries *BeneficiaryService
	Switch        *SwitchService
	Email         *EmailService
	Delivery      *DeliveryService
	Admin         *AdminService
	Files         *FileService
	WebAuthn      *WebAuthnService
	Plans         *PlanService
}

func New(cfg *config.Config, repos *repository.Repos) (*Services, error) {
	email := NewEmailService(cfg, repos)

	switchSvc := &SwitchService{cfg: cfg, repos: repos, email: email}
	delivery := &DeliveryService{cfg: cfg, repos: repos, email: email}
	switchSvc.delivery = delivery

	webAuthn, err := NewWebAuthnService(cfg, repos)
	if err != nil {
		return nil, err
	}

	return &Services{
		Auth:          &AuthService{cfg: cfg, repos: repos, email: email},
		Vaults:        &VaultService{repos: repos},
		Entries:       &EntryService{repos: repos},
		Beneficiaries: &BeneficiaryService{cfg: cfg, repos: repos, email: email},
		Switch:        switchSvc,
		Email:         email,
		Delivery:      delivery,
		Admin:         &AdminService{cfg: cfg, repos: repos, email: email},
		Files:         &FileService{cfg: cfg, repos: repos},
		WebAuthn:      webAuthn,
		Plans:         &PlanService{cfg: cfg, repos: repos, email: email},
	}, nil
}
