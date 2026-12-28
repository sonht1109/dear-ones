package services

import (
	"context"
	"testing"
)

func TestPruneExpiredChallenges(t *testing.T) {
	ctx := context.Background()
	repos := newTestRepos(t)
	user := createTestUser(t, repos)
	newChallenge := func() string {
		t.Helper()
		id, err := repos.Passkeys.CreateChallenge(ctx, user, "{}", "authentication")
		if err != nil {
			t.Fatal(err)
		}
		return id
	}
	expired, valid := newChallenge(), newChallenge()
	execTestSQL(t, "UPDATE webauthn_challenges SET expires_at = NOW() - INTERVAL '1 minute' WHERE id = $1", expired)

	if err := repos.Passkeys.PruneExpiredChallenges(ctx); err != nil {
		t.Fatal(err)
	}
	// The server ignores expired rows, so make the row valid again to see if it still exists.
	execTestSQL(t, "UPDATE webauthn_challenges SET expires_at = NOW() + INTERVAL '1 minute' WHERE id = $1", expired)
	if _, err := repos.Passkeys.GetChallenge(ctx, expired, user, "authentication"); err == nil {
		t.Error("the expired challenge is still there")
	}
	if _, err := repos.Passkeys.GetChallenge(ctx, valid, user, "authentication"); err != nil {
		t.Errorf("the valid challenge is gone: %v", err)
	}
}
