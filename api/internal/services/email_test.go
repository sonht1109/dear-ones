package services

import (
	"context"
	"errors"
	"os"
	"path/filepath"
	"regexp"
	"slices"
	"strings"
	"testing"

	"github.com/google/uuid"
	"github.com/sonht1109/dear-ones/api/internal/config"
	"github.com/sonht1109/dear-ones/api/internal/models"
	"github.com/sonht1109/dear-ones/api/internal/repository"
	"github.com/wneessen/go-mail"
)

// A missing template only shows in the log when the email is sent, so look for it here.
func TestEveryEmailHasATemplate(t *testing.T) {
	files, err := filepath.Glob("*.go")
	if err != nil {
		t.Fatal(err)
	}
	send := regexp.MustCompile(`\.Send(?:Async)?\([^"\n]*"([a-z0-9_]+)"`)
	s := NewEmailService(&config.Config{}, nil)
	found := 0
	for _, f := range files {
		src, err := os.ReadFile(f)
		if err != nil {
			t.Fatal(err)
		}
		for _, m := range send.FindAllStringSubmatch(string(src), -1) {
			found++
			if _, _, err := s.render("en", m[1], map[string]string{}); err != nil {
				t.Errorf("%s: %v", f, err)
			}
		}
	}
	if found == 0 {
		t.Fatal("no emails found in the source files")
	}
}

// The names come from users, so they must stay plain text.
func TestEmailWithSpecialCharactersInNames(t *testing.T) {
	s := NewEmailService(&config.Config{SMTPFrom: "from@example.com", SMTPFromName: "Dear Ones"}, newTestRepos(t))
	var got, body string
	s.transport = func(_ smtpSettings, msg *mail.Msg) error {
		var b strings.Builder
		_, err := msg.WriteTo(&b)
		got = b.String()
		if err != nil {
			return err
		}
		content, err := msg.GetParts()[0].GetContent()
		body = string(content)
		return err
	}
	err := s.Send("to@example.com", "en", "beneficiary_delivery", map[string]string{"owner_name": "{{.x}} <b>Bo</b>\r\nBcc: x@example.com"})
	if err != nil {
		t.Fatal(err)
	}
	if !strings.Contains(body, "{{.x}} &lt;b&gt;Bo") {
		t.Fatalf("the name is not plain text in the body:\n%s", body)
	}
	if headers, _, _ := strings.Cut(got, "\r\n\r\n"); strings.Contains(headers, "\nBcc:") {
		t.Fatalf("a name must not add a header:\n%s", got)
	}
}

func emailHistoryOf(t *testing.T, repos *repository.Repos, recipient string) []*models.EmailHistoryEntry {
	t.Helper()
	all, _, err := repos.EmailHistory.List(context.Background(), "", 1000, 0)
	if err != nil {
		t.Fatal(err)
	}
	return slices.DeleteFunc(all, func(e *models.EmailHistoryEntry) bool { return e.ToEmail != recipient })
}

func TestEmailHistory(t *testing.T) {
	ctx := context.Background()
	repos := newTestRepos(t)
	owner := createTestUser(t, repos)
	recipient := uuid.New().String() + "@example.com"
	if err := repos.Beneficiaries.Create(ctx, &models.Beneficiary{ID: uuid.New().String(), UserID: owner, Name: "Bo", Email: recipient, VerificationMethod: "both", Language: "en"}); err != nil {
		t.Fatal(err)
	}
	s := NewEmailService(&config.Config{SMTPFrom: "from@example.com"}, repos)
	for _, sendErr := range []error{nil, errors.New("mailbox full")} {
		s.transport = func(smtpSettings, *mail.Msg) error { return sendErr }
		if err := s.Send(recipient, defaultLanguage, "beneficiary_delivery", nil); !errors.Is(err, sendErr) {
			t.Fatalf("Send returned %v, want %v", err, sendErr)
		}
	}

	got := emailHistoryOf(t, repos, recipient)
	if len(got) != 2 || got[0].Status != "failed" || got[0].ErrorMessage != "mailbox full" || got[1].Status != "sent" || got[1].ErrorMessage != "" {
		t.Fatalf("history = %+v, want one failed and one sent email", got)
	}
	if failed, _, err := repos.EmailHistory.List(ctx, "failed", 1000, 0); err != nil || slices.ContainsFunc(failed, func(e *models.EmailHistoryEntry) bool { return e.Status != "failed" }) {
		t.Fatalf("the filter must return only failed emails (%v)", err)
	}

	// The addresses are personal data, so they must go away with the account.
	if err := repos.Users.Delete(ctx, owner); err != nil {
		t.Fatal(err)
	}
	if got := emailHistoryOf(t, repos, recipient); len(got) != 0 {
		t.Fatalf("%d entries stay after the owner is deleted", len(got))
	}
}

func TestSMTPSettings(t *testing.T) {
	ctx := context.Background()
	repos := newTestRepos(t)
	cfg := &config.Config{EncryptionPepper: "pepper", SMTPHost: "env", SMTPPort: 25, SMTPUser: "env", SMTPPass: "env", SMTPTLS: "none", SMTPFrom: "env@example.com"}
	admin := &AdminService{cfg: cfg, repos: repos}
	email := NewEmailService(cfg, repos)
	set := func(key, value string) {
		t.Helper()
		if err := admin.SetConfig(ctx, key, value); err != nil {
			t.Fatal(err)
		}
		t.Cleanup(func() { admin.SetConfig(ctx, key, "") })
	}

	set("smtp_pass_override", "panel secret")
	if got := email.smtpSettings(ctx); got.host != "env" || got.pass != "env" {
		t.Fatalf("without a host in the panel: got %s, want the environment", got.host)
	}
	if stored := getConfigVal(ctx, repos, "smtp_pass_override", ""); strings.Contains(stored, "secret") {
		t.Fatal("the password must be encrypted in the database")
	}
	values, err := admin.GetConfig(ctx)
	if err != nil {
		t.Fatal(err)
	}
	if _, shown := values["smtp_pass_override"]; shown || values["smtp_pass_override_saved"] != "true" {
		t.Fatal("the admin panel must only show that a password exists")
	}

	set("smtp_host_override", "panel")
	want := smtpSettings{host: "panel", port: 587, pass: "panel secret", tls: "starttls", from: "env@example.com"}
	if got := email.smtpSettings(ctx); got != want {
		t.Fatalf("with a host in the panel: the settings are wrong or mixed: host %q, port %d, user %q", got.host, got.port, got.user)
	}
}
