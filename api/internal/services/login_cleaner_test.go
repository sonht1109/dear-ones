package services

import (
	"context"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/sonht1109/dear-ones/api/internal/models"
)

func TestLoginCleanerRemovesOnlyExpiredRows(t *testing.T) {
	ctx := context.Background()
	repos := newTestRepos(t)
	s := &AuthService{repos: repos}
	user := createTestUser(t, repos)
	must := func(err error) {
		t.Helper()
		if err != nil {
			t.Fatal(err)
		}
	}
	newChallenge := func() string {
		id, err := repos.Passkeys.CreateChallenge(ctx, user, "{}", "authentication")
		must(err)
		return id
	}
	newSession := func(expires time.Duration) string {
		id := uuid.New().String()
		must(repos.Sessions.Create(ctx, &models.Session{ID: id, UserID: user, RefreshTokenHash: id, ExpiresAt: time.Now().Add(expires)}))
		return id
	}
	oldChallenge, challenge := newChallenge(), newChallenge()
	execTestSQL(t, "UPDATE webauthn_challenges SET expires_at = NOW() - INTERVAL '1 minute' WHERE id = $1", oldChallenge)
	oldSession, session := newSession(-time.Minute), newSession(time.Hour)

	s.clean(ctx)

	// The server ignores expired rows, so make them valid again to see if they still exist.
	execTestSQL(t, "UPDATE webauthn_challenges SET expires_at = NOW() + INTERVAL '1 hour' WHERE user_id = $1", user)
	execTestSQL(t, "UPDATE sessions SET expires_at = NOW() + INTERVAL '1 hour' WHERE user_id = $1", user)
	for id, want := range map[string]bool{oldChallenge: false, challenge: true} {
		if _, err := repos.Passkeys.GetChallenge(ctx, id, user, "authentication"); (err == nil) != want {
			t.Errorf("challenge exists = %v, want %v", err == nil, want)
		}
	}
	for id, want := range map[string]bool{oldSession: false, session: true} {
		if saved, err := repos.Sessions.GetByTokenHash(ctx, id); err != nil || (saved != nil) != want {
			t.Errorf("session exists = %v, want %v (%v)", saved != nil, want, err)
		}
	}
}
