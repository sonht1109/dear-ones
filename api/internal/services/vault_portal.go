package services

import (
	"context"

	"github.com/sonht1109/dear-ones/api/internal/apierr"
	"github.com/sonht1109/dear-ones/api/internal/models"
)

// GetByID retrieves a vault by ID without user ownership check (for internal/portal use).
func (s *VaultService) GetByID(ctx context.Context, id string) (*models.Vault, error) {
	vault, err := s.repos.Vaults.GetByID(ctx, id)
	if err != nil {
		return nil, apierr.ErrInternal
	}
	if vault == nil {
		return nil, apierr.ErrNotFound
	}
	return vault, nil
}
