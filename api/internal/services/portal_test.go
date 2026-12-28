package services

import (
	"context"
	"strings"
	"testing"

	"github.com/google/uuid"
	"github.com/sonht1109/dear-ones/api/internal/config"
	"github.com/sonht1109/dear-ones/api/internal/models"
)

func TestAccessKeyAndHintPerVault(t *testing.T) {
	repos := newTestRepos(t)
	s := &BeneficiaryService{cfg: &config.Config{}, repos: repos}
	ctx := context.Background()
	owner, stranger := createTestUser(t, repos), createTestUser(t, repos)

	b := &models.Beneficiary{ID: uuid.New().String(), UserID: owner, Name: "Jane", Email: "jane@example.com",
		IsActive: true, VerificationMethod: "both"}
	if err := repos.Beneficiaries.Create(ctx, b); err != nil {
		t.Fatal(err)
	}
	var vaults []string
	for range 2 {
		v := &models.Vault{ID: uuid.New().String(), UserID: owner, Name: "Vault", Icon: "x", Color: "x", Status: "active",
			CEKEnvelope: "x", PostDeliveryRetention: "keep"}
		if err := repos.Vaults.Create(ctx, v); err != nil {
			t.Fatal(err)
		}
		vaults = append(vaults, v.ID)
	}

	envelope := func(c string) string {
		return "v1." + strings.Repeat("0", 32) + "." + strings.Repeat(c, 96)
	}
	for name, args := range map[string][3]string{
		"plain key":      {owner, "green tractor", ""},
		"no salt":        {owner, strings.Repeat("a", 96), ""},
		"long hint":      {owner, envelope("a"), strings.Repeat("đ", 201)},
		"someone else's": {stranger, envelope("a"), ""},
	} {
		if err := s.AssignToVault(ctx, vaults[0], b.ID, args[0], args[1], args[2]); err == nil {
			t.Errorf("%s: want an error", name)
		}
	}

	for i, hint := range []string{" " + strings.Repeat("đ", 200) + " ", "second"} {
		if err := s.AssignToVault(ctx, vaults[i], b.ID, owner, envelope("a"), hint); err != nil {
			t.Fatal(err)
		}
	}
	tier := "primary"
	if err := s.SetBeneficiaryTier(ctx, vaults[0], b.ID, owner, &tier, nil); err != nil {
		t.Fatal(err)
	}
	if err := s.AssignToVault(ctx, vaults[0], b.ID, owner, envelope("b"), "first"); err != nil {
		t.Fatal(err)
	}
	if err := s.UpdateHint(ctx, vaults[1], b.ID, stranger, "stolen"); err == nil {
		t.Error("a stranger changed the hint")
	}
	if err := s.UpdateHint(ctx, vaults[1], b.ID, owner, "changed"); err != nil {
		t.Fatal(err)
	}

	for i, want := range []struct{ envelope, hint, tier string }{
		{envelope("b"), "first", "primary"},
		{envelope("a"), "changed", ""},
	} {
		got, err := repos.Beneficiaries.GetVaultAssignments(ctx, vaults[i])
		if err != nil || len(got) != 1 {
			t.Fatalf("vault %d: %d assignments, %v", i, len(got), err)
		}
		if got[0].BeneficiaryCEKEnvelope != want.envelope || got[0].Hint != want.hint || got[0].Tier.String != want.tier {
			t.Errorf("vault %d: got hint %q, tier %q", i, got[0].Hint, got[0].Tier.String)
		}
	}
}
