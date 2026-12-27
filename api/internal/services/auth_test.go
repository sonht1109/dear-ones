package services

import (
	"context"
	"errors"
	"strings"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/pquerna/otp/totp"
	"github.com/ps-vault/ps-vault/internal/apierr"
	"github.com/ps-vault/ps-vault/internal/config"
	"github.com/ps-vault/ps-vault/internal/models"
)

func TestCheckSignUp(t *testing.T) {
	repos := newTestRepos(t)
	ctx := context.Background()
	s := &AuthService{cfg: &config.Config{RegistrationMode: "open", AdminEmail: "admin@example.com"}, repos: repos}

	if _, _, err := s.checkSignUp(ctx, "other@example.com", ""); err == nil {
		t.Fatal("first account with a different email than AdminEmail: want an error")
	}
	if first, _, err := s.checkSignUp(ctx, "Admin@example.com", ""); err != nil || !first {
		t.Fatalf("first account: first = %v, err = %v", first, err)
	}

	userID := createTestUser(t, repos)
	invite := &models.InviteCode{ID: uuid.New().String(), Code: uuid.New().String(), CreatedBy: userID, ExpiresAt: time.Now().Add(time.Hour)}
	if err := repos.InviteCodes.Create(ctx, invite); err != nil {
		t.Fatal(err)
	}

	// The mode from the admin panel must win over the environment, which is "open" here.
	tests := []struct {
		mode, code string
		want       error
	}{
		{"open", "", nil},
		{"invite", "", apierr.ErrInvalidInvite},
		{"invite", "wrong", apierr.ErrInvalidInvite},
		{"invite", invite.Code, nil},
		{"closed", invite.Code, apierr.ErrRegistrationClosed},
	}
	for _, tt := range tests {
		t.Run(tt.mode+"/"+tt.code, func(t *testing.T) {
			if err := repos.SystemConfig.Set(ctx, "registration_mode", tt.mode); err != nil {
				t.Fatal(err)
			}
			// The admin email must not give admin rights to a later account.
			first, _, err := s.checkSignUp(ctx, "admin@example.com", tt.code)
			if !errors.Is(err, tt.want) || first {
				t.Fatalf("first = %v, err = %v, want err %v", first, err, tt.want)
			}
		})
	}
}

const (
	testAuthKey  = "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"
	otherAuthKey = "bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb"
)

func newTestAccount(t *testing.T) (*AuthService, *models.User) {
	t.Helper()
	repos := newTestRepos(t)
	cfg := &config.Config{EncryptionPepper: "pepper", JWTSecret: "secret"}
	s := &AuthService{cfg: cfg, repos: repos, email: NewEmailService(cfg)}
	id := createTestUser(t, repos)
	ctx := context.Background()
	hash, err := s.hashAuthKey(testAuthKey)
	if err != nil {
		t.Fatal(err)
	}
	if err := repos.Users.UpdatePassword(ctx, id, hash, "envelope"); err != nil {
		t.Fatal(err)
	}
	if err := repos.Users.MarkEmailVerified(ctx, id); err != nil {
		t.Fatal(err)
	}
	user, err := repos.Users.GetByID(ctx, id)
	if err != nil {
		t.Fatal(err)
	}
	return s, user
}

func TestLoginParamsHideUnknownAccounts(t *testing.T) {
	s, user := newTestAccount(t)
	ctx := context.Background()

	if salt, _, err := s.LoginParams(ctx, " "+strings.ToUpper(user.Email)); err != nil || salt != user.MEKSalt {
		t.Fatalf("known account: salt = %q, err = %v", salt, err)
	}
	first, params, err := s.LoginParams(ctx, "nobody@example.com")
	if err != nil || len(first) != 32 || params != defaultArgon2ParamsJSON() {
		t.Fatalf("unknown account: salt = %q, params = %q, err = %v", first, params, err)
	}
	if again, _, _ := s.LoginParams(ctx, "nobody@example.com"); again != first {
		t.Fatal("unknown account: the salt must not change between requests")
	}
	if other, _, _ := s.LoginParams(ctx, "nobody2@example.com"); other == first {
		t.Fatal("two unknown accounts must not have the same salt")
	}
}

func TestLoginLocksAfterFailures(t *testing.T) {
	secret, err := totp.Generate(totp.GenerateOpts{Issuer: "t", AccountName: "t"})
	if err != nil {
		t.Fatal(err)
	}
	tests := []struct {
		name    string
		mfa     bool
		input   LoginInput
		wantErr error
	}{
		{"wrong password", false, LoginInput{AuthKey: otherAuthKey}, apierr.ErrInvalidCredentials},
		{"wrong MFA code", true, LoginInput{AuthKey: testAuthKey, MFACode: "wrong"}, apierr.ErrInvalidMFA},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			s, user := newTestAccount(t)
			ctx := context.Background()
			if tt.mfa {
				if err := s.repos.Users.UpdateMFA(ctx, user.ID, true, secret.Secret(), ""); err != nil {
					t.Fatal(err)
				}
			} else if _, err := s.Login(ctx, LoginInput{Email: user.Email, AuthKey: testAuthKey}); err != nil {
				t.Fatalf("correct login: %v", err)
			}
			tt.input.Email = user.Email
			for i := 0; i < 10; i++ {
				if _, err := s.Login(ctx, tt.input); !errors.Is(err, tt.wantErr) {
					t.Fatalf("attempt %d: err = %v, want %v", i+1, err, tt.wantErr)
				}
			}
			var apiErr *apierr.APIError
			if _, err := s.Login(ctx, tt.input); !errors.As(err, &apiErr) || apiErr.Code != "account_locked" {
				t.Fatalf("after 10 failures: err = %v, want account_locked", err)
			}
		})
	}
}

func TestChangePassword(t *testing.T) {
	s, user := newTestAccount(t)
	ctx := context.Background()
	login := func(key string) (*TokenPair, error) {
		return s.Login(ctx, LoginInput{Email: user.Email, AuthKey: key})
	}
	current, err := login(testAuthKey)
	if err != nil {
		t.Fatal(err)
	}
	other, err := login(testAuthKey)
	if err != nil {
		t.Fatal(err)
	}

	if err := s.ChangePassword(ctx, user.ID, otherAuthKey, otherAuthKey, "new", current.RefreshToken); err == nil {
		t.Fatal("wrong current password: want an error")
	}
	if err := s.ChangePassword(ctx, user.ID, testAuthKey, otherAuthKey, "new", current.RefreshToken); err != nil {
		t.Fatal(err)
	}
	if _, err := s.Refresh(ctx, other.RefreshToken, "", ""); err == nil {
		t.Fatal("the other device must be logged out")
	}
	if _, err := s.Refresh(ctx, current.RefreshToken, "", ""); err != nil {
		t.Fatalf("the current device must stay logged in: %v", err)
	}
	if _, err := login(testAuthKey); err == nil {
		t.Fatal("the old password must not work")
	}
	if pair, err := login(otherAuthKey); err != nil || pair.MEKEnvelope != "new" {
		t.Fatalf("new password: err = %v", err)
	}
}
