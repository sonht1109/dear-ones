package handlers

import (
	"github.com/sonht1109/dear-ones/api/internal/config"
	"github.com/sonht1109/dear-ones/api/internal/services"
)

// Handlers bundles all HTTP handler groups.
type Handlers struct {
	Auth            *AuthHandler
	Users           *UsersHandler
	Vaults          *VaultsHandler
	Entries         *EntriesHandler
	Beneficiaries   *BeneficiariesHandler
	TrustedContacts *TrustedContactsHandler
	Switch          *SwitchHandler
	Files           *FilesHandler
	Portal          *PortalHandler
	BeneficiaryAccess   *BeneficiaryAccessHandler
	Admin           *AdminHandler
	Health          *HealthHandler
	Passkeys        *PasskeysHandler
}

func New(cfg *config.Config, svcs *services.Services) *Handlers {
	return &Handlers{
		Auth:            &AuthHandler{cfg: cfg, svc: svcs.Auth},
		Users:           &UsersHandler{svc: svcs.Auth, svcs: svcs},
		Vaults:          &VaultsHandler{svc: svcs.Vaults, fileSvc: svcs.Files},
		Entries:         &EntriesHandler{vaultSvc: svcs.Vaults, entrySvc: svcs.Entries},
		Beneficiaries:   &BeneficiariesHandler{svc: svcs.Beneficiaries},
		TrustedContacts: &TrustedContactsHandler{svc: svcs.Beneficiaries},
		Switch:          &SwitchHandler{svc: svcs.Switch},
		Files:           &FilesHandler{svc: svcs.Files, vaultSvc: svcs.Vaults},
		Portal:          &PortalHandler{cfg: cfg, svcs: svcs},
		BeneficiaryAccess:   &BeneficiaryAccessHandler{svcs: svcs},
		Admin:           &AdminHandler{svc: svcs.Admin, plans: svcs.Plans},
		Health:          &HealthHandler{},
		Passkeys:        &PasskeysHandler{cfg: cfg, waSvc: svcs.WebAuthn, authSvc: svcs.Auth},
	}
}
