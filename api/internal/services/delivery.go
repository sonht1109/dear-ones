package services

import (
	"context"
	"crypto/rand"
	"encoding/hex"
	"errors"
	"fmt"
	"log"
	"slices"
	"time"

	"github.com/google/uuid"
	"github.com/sonht1109/dear-ones/api/internal/config"
	"github.com/sonht1109/dear-ones/api/internal/models"
	"github.com/sonht1109/dear-ones/api/internal/repository"
)

type DeliveryService struct {
	cfg   *config.Config
	repos *repository.Repos
	email *EmailService
}

// A failed email must not stop the delivery to the other recipients or vaults. The next run tries it again.
func (s *DeliveryService) DeliverVaults(ctx context.Context, userID string) error {
	vaults, err := s.repos.Vaults.ListActiveByUser(ctx, userID)
	if err != nil {
		return fmt.Errorf("listing vaults: %w", err)
	}
	var errs []error
	for _, vault := range vaults {
		if err := s.deliverVault(ctx, vault, true); err != nil {
			errs = append(errs, fmt.Errorf("vault %s: %w", vault.ID, err))
		}
	}
	return errors.Join(errs...)
}

// AdvanceTiers gives access to the next tier of each vault that nobody opened in time.
func (s *DeliveryService) AdvanceTiers(ctx context.Context) {
	vaults, err := s.repos.Vaults.ListCascading(ctx)
	if err != nil {
		log.Printf("tiers: listing vaults: %v", err)
		return
	}
	for _, vault := range vaults {
		if err := s.deliverVault(ctx, vault, false); err != nil {
			log.Printf("tiers: vault %s: %v", vault.ID, err)
		}
		s.cancelIfOwnerIsBack(ctx, vault.UserID)
	}
}

// deliverVault sends a link to each recipient who has access but no link yet.
func (s *DeliveryService) deliverVault(ctx context.Context, vault *models.Vault, includeWithoutTier bool) error {
	owner, err := s.repos.Users.GetByID(ctx, vault.UserID)
	if err != nil {
		return err
	}
	if owner == nil {
		return errors.New("the owner does not exist")
	}
	recipients, err := s.repos.Beneficiaries.ListRecipients(ctx, vault.ID)
	if err != nil {
		return err
	}

	cascading := vault.AccessMode == "cascading"
	if cascading {
		now := time.Now()
		if tier := tierToUnlock(recipients, vault.CascadeWindowDays, now); tier != "" {
			first := !slices.ContainsFunc(recipients, func(r *repository.Recipient) bool { return r.TierUnlockedAt.Valid })
			if err := s.repos.Beneficiaries.UnlockTier(ctx, vault.ID, tier); err != nil {
				return fmt.Errorf("unlocking the %s tier: %w", tier, err)
			}
			for _, r := range recipients {
				if r.Tier == tier {
					r.TierUnlockedAt.Time, r.TierUnlockedAt.Valid = now, true
				}
			}
			if first && vault.NotifyLockedTiers {
				s.notifyLockedTiers(ctx, owner, vault, recipients)
			}
		}
	}

	var errs []error
	for _, r := range recipients {
		withoutTier := !cascading || r.Tier == ""
		if r.HasLink || (withoutTier && !includeWithoutTier) || (!withoutTier && !r.TierUnlockedAt.Valid) {
			continue
		}
		if err := s.sendLink(ctx, owner, r); err != nil {
			errs = append(errs, fmt.Errorf("recipient %s: %w", r.AssignmentID, err))
		}
	}
	return errors.Join(errs...)
}

func (s *DeliveryService) sendLink(ctx context.Context, owner *models.User, r *repository.Recipient) error {
	rawToken, err := generateDeliveryToken()
	if err != nil {
		return err
	}
	dt := &models.DeliveryToken{
		ID:                 uuid.New().String(),
		VaultBeneficiaryID: r.AssignmentID,
		TokenHash:          hashToken(rawToken),
		ExpiresAt:          time.Now().Add(90 * 24 * time.Hour),
	}
	if err := s.repos.Beneficiaries.CreateDeliveryToken(ctx, dt); err != nil {
		return err
	}
	err = s.email.Send(r.Email, r.Language, "beneficiary_delivery", map[string]string{
		"beneficiary_name": r.Name,
		"owner_name":       owner.DisplayName,
		"portal_url":       fmt.Sprintf("%s/portal/%s", s.cfg.BaseURL, rawToken),
		"expires_at":       formatDate(r.Language, dt.ExpiresAt),
		"app_name":         resolveAppName(ctx, s.repos, s.cfg),
	})
	if err != nil {
		// Without this, the next run would think that the recipient has a link.
		return errors.Join(err, s.repos.Beneficiaries.RevokeDeliveryToken(ctx, dt.ID))
	}
	return nil
}

func (s *DeliveryService) notifyLockedTiers(ctx context.Context, owner *models.User, vault *models.Vault, recipients []*repository.Recipient) {
	for _, r := range recipients {
		if r.Tier == "" || r.TierUnlockedAt.Valid {
			continue
		}
		s.email.SendAsync(ctx, r.Email, r.Language, "beneficiary_locked_tier", map[string]string{
			"beneficiary_name": r.Name,
			"owner_name":       owner.DisplayName,
			"tier":             r.Tier,
			"window_days":      fmt.Sprintf("%d", vault.CascadeWindowDays),
			"app_name":         resolveAppName(ctx, s.repos, s.cfg),
		})
	}
}

// cancelIfOwnerIsBack cancels links that were sent at the same moment as the owner stopped the delivery.
func (s *DeliveryService) cancelIfOwnerIsBack(ctx context.Context, userID string) {
	sw, err := s.repos.Switch.GetByUserID(ctx, userID)
	if err != nil {
		log.Printf("delivery: reading the switch of user %s: %v", userID, err)
		return
	}
	if sw == nil || sw.IsTriggered() {
		return
	}
	if _, err := s.repos.Switch.CancelDeliveries(ctx, userID); err != nil {
		log.Printf("delivery: cancelling for user %s: %v", userID, err)
	}
}

var tiers = []string{"primary", "secondary", "tertiary"}

// tierToUnlock returns the next tier that must get access now, or "" if there is none.
// A tier without active recipients is skipped.
func tierToUnlock(recipients []*repository.Recipient, windowDays int, now time.Time) string {
	current := -1
	for _, r := range recipients {
		if r.TierUnlockedAt.Valid {
			current = max(current, slices.Index(tiers, r.Tier))
		}
	}
	for _, r := range recipients {
		if current < 0 || r.Tier != tiers[current] {
			continue
		}
		window := windowDays
		if r.TierWindowDays.Valid {
			window = int(r.TierWindowDays.Int32)
		}
		if r.Opened || (r.TierUnlockedAt.Valid && now.Before(r.TierUnlockedAt.Time.AddDate(0, 0, window))) {
			return ""
		}
	}
	for _, tier := range tiers[current+1:] {
		if slices.ContainsFunc(recipients, func(r *repository.Recipient) bool { return r.Tier == tier }) {
			return tier
		}
	}
	return ""
}

func generateDeliveryToken() (string, error) {
	b := make([]byte, 32)
	if _, err := rand.Read(b); err != nil {
		return "", err
	}
	return hex.EncodeToString(b), nil
}
