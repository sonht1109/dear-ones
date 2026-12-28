package services

import (
	"context"
	"os"
	"testing"

	"github.com/google/uuid"
	"github.com/sonht1109/dear-ones/api/internal/config"
	"github.com/sonht1109/dear-ones/api/internal/database"
	"github.com/sonht1109/dear-ones/api/internal/models"
	"github.com/sonht1109/dear-ones/api/internal/repository"
)

// newTestRepos needs an empty PostgreSQL database in DO_TEST_DB_URL.
func newTestRepos(t *testing.T) *repository.Repos {
	t.Helper()
	url := os.Getenv("DO_TEST_DB_URL")
	if url == "" {
		t.Skip("DO_TEST_DB_URL is not set")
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

// execTestSQL changes data in a way that the server itself never does, for example to move a date.
func execTestSQL(t *testing.T, query string, args ...any) {
	t.Helper()
	db, err := database.Connect(&config.Config{DBType: "postgres", DBURL: os.Getenv("DO_TEST_DB_URL")})
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	if _, err := db.Exec(query, args...); err != nil {
		t.Fatal(err)
	}
}

func createTestUser(t *testing.T, repos *repository.Repos) string {
	t.Helper()
	ctx := context.Background()
	id := uuid.New().String()
	user := &models.User{ID: id, Email: id + "@example.com", DisplayName: "Test", PasswordHash: "x",
		Argon2Params: "{}", MEKSalt: "x", MEKEnvelope: "x", Role: "user", Timezone: "UTC", Language: "en", Plan: planFree}
	if err := repos.Users.Create(ctx, user); err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { repos.Users.Delete(context.Background(), id) })
	return id
}
