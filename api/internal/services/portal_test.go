package services

import (
	"context"
	"regexp"
	"strings"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/sonht1109/dear-ones/api/internal/config"
	"github.com/sonht1109/dear-ones/api/internal/models"
	"github.com/wneessen/go-mail"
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

func TestConfirmRecipientEmail(t *testing.T) {
	ctx := context.Background()
	repos := newTestRepos(t)
	cfg := &config.Config{SMTPFrom: "from@example.com", BaseURL: "https://example.com"}
	bodies := make(chan string, 10)
	email := NewEmailService(cfg, repos)
	email.transport = func(_ smtpSettings, msg *mail.Msg) error {
		content, err := msg.GetParts()[0].GetContent()
		bodies <- string(content)
		return err
	}
	s := &BeneficiaryService{cfg: cfg, repos: repos, email: email}
	owner := createTestUser(t, repos)
	link := regexp.MustCompile(`/access/confirm\?(?:lang=en&amp;)?token=([0-9a-f]{64})`)
	// nextToken returns the token in the next email, or an empty string if that email has no link.
	nextToken := func() string {
		t.Helper()
		select {
		case body := <-bodies:
			if m := link.FindStringSubmatch(body); m != nil {
				return m[1]
			}
			return ""
		case <-time.After(5 * time.Second):
			t.Fatal("no email")
			return ""
		}
	}
	var id string
	check := func(step string, wantConfirmed bool) {
		t.Helper()
		b, err := repos.Beneficiaries.GetByID(ctx, id)
		if err != nil {
			t.Fatal(err)
		}
		if b.EmailConfirmed != wantConfirmed {
			t.Fatalf("%s: confirmed is %v, want %v", step, b.EmailConfirmed, wantConfirmed)
		}
	}
	update := func(input UpdateBeneficiaryInput) {
		t.Helper()
		if _, err := s.Update(ctx, id, owner, input); err != nil {
			t.Fatal(err)
		}
	}
	refused := func(step, token string) {
		t.Helper()
		if err := s.ConfirmEmail(ctx, token); err == nil {
			t.Fatalf("%s: the link must not work", step)
		}
	}
	on, off := true, false

	b, err := s.Create(ctx, owner, CreateBeneficiaryInput{Name: "Bo", Email: "bo@example.com"})
	if err != nil {
		t.Fatal(err)
	}
	id = b.ID
	if nextToken() != "" {
		t.Fatal("an email without confirmation must not have a link")
	}
	refused("empty token", "")

	update(UpdateBeneficiaryInput{NeedsConfirmation: &on})
	first := nextToken()
	saved, err := repos.Beneficiaries.GetByID(ctx, id)
	if err != nil || first == "" || saved.EmailConfirmToken.String != hashToken(first) {
		t.Fatalf("want a link in the email and only its hash in the database (%v)", err)
	}
	if left := time.Until(saved.EmailConfirmExpires.Time); left < 29*24*time.Hour || left > 30*24*time.Hour {
		t.Fatalf("the link is valid for %s, want 30 days", left)
	}

	if err := s.ResendConfirmation(ctx, id, owner); err != nil {
		t.Fatal(err)
	}
	second := nextToken()
	refused("replaced link", first)
	execTestSQL(t, "UPDATE beneficiaries SET email_confirm_expires = NOW() - INTERVAL '1 minute' WHERE id = $1", id)
	refused("expired link", second)
	check("before the confirmation", false)

	if err := s.ResendConfirmation(ctx, id, owner); err != nil {
		t.Fatal(err)
	}
	third := nextToken()
	if err := s.ConfirmEmail(ctx, third); err != nil {
		t.Fatal(err)
	}
	refused("used link", third)
	update(UpdateBeneficiaryInput{Name: "Bob", Email: "bo@example.com", NeedsConfirmation: &on})
	check("after a new name", true)

	update(UpdateBeneficiaryInput{Email: "bob@example.com"})
	fourth := nextToken()
	check("after a new address", false)
	update(UpdateBeneficiaryInput{NeedsConfirmation: &off})
	refused("confirmation turned off", fourth)
}
