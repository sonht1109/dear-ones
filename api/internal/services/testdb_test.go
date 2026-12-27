package services

import (
	"context"
	"os"
	"testing"

	"github.com/google/uuid"
	"github.com/ps-vault/ps-vault/internal/config"
	"github.com/ps-vault/ps-vault/internal/database"
	"github.com/ps-vault/ps-vault/internal/models"
	"github.com/ps-vault/ps-vault/internal/repository"
)

// newTestRepos needs an empty PostgreSQL database in PSVAULT_TEST_DB_URL.
func newTestRepos(t *testing.T) *repository.Repos {
	t.Helper()
	url := os.Getenv("PSVAULT_TEST_DB_URL")
	if url == "" {
		t.Skip("PSVAULT_TEST_DB_URL is not set")
	}
	db, err := database.Connect(&config.Config{DBType: "postgres", DBURL: url})
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { db.Close() })
	if err := database.Migrate(db, "postgres"); err != nil {
		t.Fatal(err)
	}
	return repository.New(db)
}

func createTestUser(t *testing.T, repos *repository.Repos) string {
	t.Helper()
	ctx := context.Background()
	id := uuid.New().String()
	user := &models.User{ID: id, Email: id + "@example.com", DisplayName: "Test", PasswordHash: "x",
		Argon2Params: "{}", MEKSalt: "x", MEKEnvelope: "x", Role: "user", Timezone: "UTC"}
	if err := repos.Users.Create(ctx, user); err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { repos.Users.Delete(context.Background(), id) })
	return id
}
