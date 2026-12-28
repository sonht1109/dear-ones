package services

import (
	"context"
	"errors"
	"strings"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/pquerna/otp/totp"
	"github.com/sonht1109/dear-ones/api/internal/apierr"
	"github.com/sonht1109/dear-ones/api/internal/config"
	"github.com/sonht1109/dear-ones/api/internal/models"
	"github.com/sonht1109/dear-ones/api/internal/secrets"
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
	invite := &models.InviteCode{ID: uuid.New().String(), Code: uuid.New().String(), CreatedBy: userID, Plan: planPlus, ExpiresAt: time.Now().Add(time.Hour)}
	if err := repos.InviteCodes.Create(ctx, invite); err != nil {
		t.Fatal(err)
	}

	// The mode from the admin panel must win over the environment, which is "open" here.
	tests := []struct {
		mode, code string
		want       error
	}{
		{"open", "", nil},
		{"open", "wrong", nil},
		{"open", invite.Code, nil},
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
			first, used, err := s.checkSignUp(ctx, "admin@example.com", tt.code)
			if !errors.Is(err, tt.want) || first {
				t.Fatalf("first = %v, err = %v, want err %v", first, err, tt.want)
			}
			if wantInvite := err == nil && tt.code == invite.Code; (used != nil) != wantInvite {
				t.Fatalf("invite used = %v, want %v", used != nil, wantInvite)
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
	s := &AuthService{cfg: cfg, repos: repos, email: NewEmailService(cfg, repos)}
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
	if err != nil || len(first) != 32 || params != sameFormat(defaultArgon2ParamsJSON()) {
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
			if !tt.mfa {
				// A stranger must not lock the owner out.
				owner := LoginInput{Email: user.Email, AuthKey: testAuthKey, IPAddress: "203.0.113.5"}
				if _, err := s.Login(ctx, owner); err != nil {
					t.Fatalf("correct login from a different address: %v", err)
				}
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

func TestTwoFactorCodes(t *testing.T) {
	s, user := newTestAccount(t)
	ctx := context.Background()
	key, err := totp.Generate(totp.GenerateOpts{Issuer: "t", AccountName: "t"})
	if err != nil {
		t.Fatal(err)
	}
	code, err := totp.GenerateCode(key.Secret(), time.Now())
	if err != nil {
		t.Fatal(err)
	}
	if err := s.EnableMFA(ctx, user.ID, key.Secret(), code, []string{"backup-1"}); err != nil {
		t.Fatal(err)
	}
	if err := s.EnableMFA(ctx, user.ID, key.Secret(), code, nil); err == nil {
		t.Fatal("a second setup must not replace the first one")
	}
	if user, err = s.GetMe(ctx, user.ID); err != nil || strings.Contains(user.MFASecret.String, key.Secret()) {
		t.Fatalf("the secret must be encrypted in the database, err = %v", err)
	}
	login := func(code string) error {
		_, err := s.Login(ctx, LoginInput{Email: user.Email, AuthKey: testAuthKey, MFACode: code})
		return err
	}
	for _, c := range []string{code, "backup-1"} {
		if err := login(c); err != nil {
			t.Fatalf("first use: %v", err)
		}
		if err := login(c); !errors.Is(err, apierr.ErrInvalidMFA) {
			t.Fatalf("second use: err = %v, want ErrInvalidMFA", err)
		}
	}

	// Values from an older version are plain text.
	execTestSQL(t, `UPDATE users SET mfa_secret = $2 WHERE id = $1`, user.ID, key.Secret())
	(&AdminService{cfg: s.cfg, repos: s.repos}).SealStoredSecrets(ctx)
	if user, err = s.GetMe(ctx, user.ID); err != nil || !secrets.IsSealed(user.MFASecret.String) {
		t.Fatalf("the old secret must be encrypted now, err = %v", err)
	}
	next, err := totp.GenerateCode(key.Secret(), time.Now().Add(30*time.Second))
	if err != nil {
		t.Fatal(err)
	}
	if err := login(next); err != nil {
		t.Fatalf("login after the encryption: %v", err)
	}
}

func TestDeleteAccount(t *testing.T) {
	s, user := newTestAccount(t)
	ctx := context.Background()
	other := createTestUser(t, s.repos)
	if _, err := s.Login(ctx, LoginInput{Email: user.Email, AuthKey: testAuthKey}); err != nil {
		t.Fatal(err)
	}

	if err := s.DeleteAccount(ctx, user.ID, otherAuthKey, ""); err == nil {
		t.Fatal("wrong password: want an error")
	}
	if err := s.repos.Users.SetRole(ctx, user.ID, "admin"); err != nil {
		t.Fatal(err)
	}
	if err := s.DeleteAccount(ctx, user.ID, testAuthKey, ""); err == nil {
		t.Fatal("the only admin must not leave the other users without an admin")
	}
	if err := s.repos.Users.SetRole(ctx, other, "admin"); err != nil {
		t.Fatal(err)
	}
	if err := s.DeleteAccount(ctx, user.ID, testAuthKey, ""); err != nil {
		t.Fatal(err)
	}
	if u, err := s.repos.Users.GetByID(ctx, user.ID); err != nil || u != nil {
		t.Fatalf("the user still exists, err = %v", err)
	}
	if _, total, err := s.repos.AuditLog.List(ctx, user.ID, 10, 0); err != nil || total != 0 {
		t.Fatalf("%d records of the user still exist, err = %v", total, err)
	}
	if entries, _, err := s.repos.AuditLog.ListFiltered(ctx, "", "user.deleted", 10, 0); err != nil || len(entries) == 0 || entries[0].UserID != "" {
		t.Fatalf("want a record without a user, err = %v", err)
	}
}

func TestRecoveryKeyIsProtected(t *testing.T) {
	s, user := newTestAccount(t)
	ctx := context.Background()
	token := func(purpose string) string {
		t.Helper()
		if err := s.repos.Users.SetVerifyToken(ctx, user.ID, hashToken(purpose+":token")); err != nil {
			t.Fatal(err)
		}
		return "token"
	}

	if err := s.RecoverComplete(ctx, token("recover"), otherAuthKey, "wrong"); err == nil {
		t.Fatal("recovery without a recovery key would destroy the vaults")
	}
	if err := s.SetRecoveryKey(ctx, user.ID, "first", ""); err != nil {
		t.Fatal(err)
	}
	if err := s.SetRecoveryKey(ctx, user.ID, "second", otherAuthKey); err == nil {
		t.Fatal("a change with a wrong password: want an error")
	}
	if err := s.SetRecoveryKey(ctx, user.ID, "second", testAuthKey); err != nil {
		t.Fatal(err)
	}
	if err := s.RecoverComplete(ctx, token("reset"), otherAuthKey, "wrong"); err == nil {
		t.Fatal("a password reset link must not work for the recovery")
	}
	if err := s.RecoverComplete(ctx, token("recover"), otherAuthKey, "new"); err != nil {
		t.Fatal(err)
	}
}
