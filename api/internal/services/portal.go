package services

import (
	"context"
	"net/http"
	"regexp"
	"strings"
	"unicode/utf8"

	"github.com/google/uuid"
	"github.com/sonht1109/dear-ones/api/internal/apierr"
	"github.com/sonht1109/dear-ones/api/internal/models"
	"github.com/sonht1109/dear-ones/api/internal/repository"
)

const maxHintLength = 200

// The format is version, salt (16 bytes, hex) and the encrypted vault key (72 bytes, base64url).
var accessKeyEnvelope = regexp.MustCompile(`^v1\.[0-9a-f]{32}\.[A-Za-z0-9_-]{96}$`)

// GetDeliveryToken retrieves a delivery token by its hash.
func (s *BeneficiaryService) GetDeliveryToken(ctx context.Context, tokenHash string) (*models.DeliveryToken, error) {
	dt, err := s.repos.Beneficiaries.GetDeliveryToken(ctx, tokenHash)
	if err != nil {
		return nil, apierr.ErrInternal
	}
	return dt, nil
}

// OpenDelivery returns what a recipient may open with an access link.
func (s *BeneficiaryService) OpenDelivery(ctx context.Context, rawToken string) (*models.DeliveryToken, *models.VaultBeneficiary, *models.Vault, error) {
	if rawToken == "" {
		return nil, nil, nil, apierr.ErrUnauthorized
	}
	dt, err := s.GetDeliveryToken(ctx, hashToken(rawToken))
	if err != nil || dt == nil || !dt.IsVerified {
		return nil, nil, nil, apierr.ErrUnauthorized
	}
	vb, err := s.GetVaultBeneficiary(ctx, dt.VaultBeneficiaryID)
	if err != nil || vb == nil {
		return nil, nil, nil, apierr.ErrNotFound
	}
	vault, err := s.repos.Vaults.GetByID(ctx, vb.VaultID)
	if err != nil || vault == nil {
		return nil, nil, nil, apierr.ErrNotFound
	}
	if vault.AccessMode == "cascading" && vb.Tier.Valid && !vb.TierUnlockedAt.Valid {
		return nil, nil, nil, apierr.New(http.StatusForbidden, "tier_not_unlocked", "Your vault access is not yet available")
	}
	return dt, vb, vault, nil
}

// VerifyDeliveryToken marks a delivery token as verified.
func (s *BeneficiaryService) VerifyDeliveryToken(ctx context.Context, tokenID, ip string) error {
	if err := s.repos.Beneficiaries.MarkDeliveryTokenVerified(ctx, tokenID, ip); err != nil {
		return apierr.ErrInternal
	}
	return nil
}

// GetVaultBeneficiary retrieves a vault-beneficiary assignment by ID.
func (s *BeneficiaryService) GetVaultBeneficiary(ctx context.Context, id string) (*models.VaultBeneficiary, error) {
	vb, err := s.repos.Beneficiaries.GetVaultBeneficiaryByID(ctx, id)
	if err != nil {
		return nil, apierr.ErrInternal
	}
	return vb, nil
}

// GetVaultBeneficiaries lists all beneficiaries assigned to a vault (verifies vault ownership).
func (s *BeneficiaryService) GetVaultBeneficiaries(ctx context.Context, vaultID, userID string) ([]*repository.VaultBeneficiaryDetail, error) {
	vault, err := s.repos.Vaults.GetByIDAndUser(ctx, vaultID, userID)
	if err != nil {
		return nil, apierr.ErrInternal
	}
	if vault == nil {
		return nil, apierr.ErrNotFound
	}
	result, err := s.repos.Beneficiaries.GetVaultAssignmentsWithInfo(ctx, vaultID)
	if err != nil {
		return nil, apierr.ErrInternal
	}
	return result, nil
}

// GetVaultsByBeneficiary lists all vaults a beneficiary has access to (verifies beneficiary ownership).
func (s *BeneficiaryService) GetVaultsByBeneficiary(ctx context.Context, beneficiaryID, userID string) ([]*repository.BeneficiaryVaultItem, error) {
	b, err := s.repos.Beneficiaries.GetByIDAndUser(ctx, beneficiaryID, userID)
	if err != nil {
		return nil, apierr.ErrInternal
	}
	if b == nil {
		return nil, apierr.ErrNotFound
	}
	items, err := s.repos.Beneficiaries.GetVaultsByBeneficiary(ctx, beneficiaryID, userID)
	if err != nil {
		return nil, apierr.ErrInternal
	}
	return items, nil
}

// AssignToVault assigns a beneficiary to a vault with their CEK envelope.
func (s *BeneficiaryService) AssignToVault(ctx context.Context, vaultID, beneficiaryID, userID, cekEnvelope, hint string) error {
	if !accessKeyEnvelope.MatchString(cekEnvelope) {
		return apierr.New(http.StatusBadRequest, "invalid_envelope", "The access key data is not valid. Reload the page and try again.")
	}
	hint, err := cleanHint(hint)
	if err != nil {
		return err
	}
	vault, err := s.repos.Vaults.GetByIDAndUser(ctx, vaultID, userID)
	if err != nil {
		return apierr.ErrInternal
	}
	if vault == nil {
		return apierr.ErrNotFound
	}
	b, err := s.repos.Beneficiaries.GetByIDAndUser(ctx, beneficiaryID, userID)
	if err != nil {
		return apierr.ErrInternal
	}
	if b == nil {
		return apierr.ErrNotFound
	}
	return s.repos.Beneficiaries.AssignToVault(ctx, &models.VaultBeneficiary{
		ID:                     uuid.New().String(),
		VaultID:                vaultID,
		BeneficiaryID:          beneficiaryID,
		BeneficiaryCEKEnvelope: cekEnvelope,
		Hint:                   hint,
	})
}

// UpdateHint changes the hint and keeps the access key.
func (s *BeneficiaryService) UpdateHint(ctx context.Context, vaultID, beneficiaryID, userID, hint string) error {
	hint, err := cleanHint(hint)
	if err != nil {
		return err
	}
	vault, err := s.repos.Vaults.GetByIDAndUser(ctx, vaultID, userID)
	if err != nil {
		return apierr.ErrInternal
	}
	if vault == nil {
		return apierr.ErrNotFound
	}
	found, err := s.repos.Beneficiaries.UpdateHint(ctx, vaultID, beneficiaryID, hint)
	if err != nil {
		return apierr.ErrInternal
	}
	if !found {
		return apierr.ErrNotFound
	}
	return nil
}

func cleanHint(hint string) (string, error) {
	hint = strings.TrimSpace(hint)
	if utf8.RuneCountInString(hint) > maxHintLength {
		return "", apierr.New(http.StatusBadRequest, "hint_too_long", "The hint can have at most 200 characters")
	}
	return hint, nil
}

// RemoveFromVault removes a beneficiary from a vault (verifies vault ownership).
func (s *BeneficiaryService) RemoveFromVault(ctx context.Context, vaultID, beneficiaryID, userID string) error {
	vault, err := s.repos.Vaults.GetByIDAndUser(ctx, vaultID, userID)
	if err != nil {
		return apierr.ErrInternal
	}
	if vault == nil {
		return apierr.ErrNotFound
	}
	return s.repos.Beneficiaries.RemoveFromVault(ctx, vaultID, beneficiaryID)
}
