package services

import (
	"context"
	"errors"
	"mime"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/sonht1109/dear-ones/api/internal/apierr"
	"github.com/sonht1109/dear-ones/api/internal/config"
	"github.com/sonht1109/dear-ones/api/internal/models"
	"github.com/sonht1109/dear-ones/api/internal/repository"
	mail "github.com/wneessen/go-mail"
)

func setPlansEnabled(t *testing.T, repos *repository.Repos, value string) {
	t.Helper()
	if err := repos.SystemConfig.Set(context.Background(), "plans_enabled", value); err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { repos.SystemConfig.Set(context.Background(), "plans_enabled", "false") })
}

func errorCode(err error) string {
	var apiErr *apierr.APIError
	if errors.As(err, &apiErr) {
		return apiErr.Code
	}
	if err != nil {
		return err.Error()
	}
	return ""
}

func TestPlanLimits(t *testing.T) {
	ctx := context.Background()
	repos := newTestRepos(t)
	cfg := &config.Config{StorageLocalPath: t.TempDir(), MaxFileSizeMB: 200}
	email := NewEmailService(cfg, repos)
	email.transport = func(smtpSettings, *mail.Msg) error { return nil }
	vaults := &VaultService{repos: repos}
	beneficiaries := &BeneficiaryService{cfg: cfg, repos: repos, email: email}
	files := &FileService{cfg: cfg, repos: repos}

	for _, tt := range []struct {
		name, enabled, role, plan string
		// The error of the second item, and of the files
		vault, beneficiary, smallFile, largeFile, fullStorage string
	}{
		{name: "limits off", enabled: "false", role: "user", plan: planFree},
		{name: "admin", enabled: "true", role: "admin", plan: planFree},
		{name: "plus", enabled: "true", role: "user", plan: planPlus,
			largeFile: "file_too_large", fullStorage: "plan_limit_storage"},
		{name: "free", enabled: "true", role: "user", plan: planFree,
			vault: "plan_limit_vaults", beneficiary: "plan_limit_beneficiaries",
			smallFile: "plan_no_files", largeFile: "plan_no_files", fullStorage: "plan_no_files"},
	} {
		t.Run(tt.name, func(t *testing.T) {
			setPlansEnabled(t, repos, tt.enabled)
			owner := createTestUser(t, repos)
			execTestSQL(t, "UPDATE users SET role = $2, plan = $3 WHERE id = $1", owner, tt.role, tt.plan)
			check := func(what string, err error, want string) {
				t.Helper()
				if got := errorCode(err); got != want {
					t.Errorf("%s: got %q, want %q", what, got, want)
				}
			}

			vault, err := vaults.Create(ctx, CreateVaultInput{UserID: owner, Name: "A", CEKEnvelope: "x"})
			check("first vault", err, "")
			_, err = vaults.Create(ctx, CreateVaultInput{UserID: owner, Name: "B", CEKEnvelope: "x"})
			check("second vault", err, tt.vault)
			_, err = beneficiaries.Create(ctx, owner, CreateBeneficiaryInput{Name: "A", Email: "a@example.com"})
			check("first beneficiary", err, "")
			_, err = beneficiaries.Create(ctx, owner, CreateBeneficiaryInput{Name: "B", Email: "b@example.com"})
			check("second beneficiary", err, tt.beneficiary)

			_, err = files.Create(ctx, owner, vault.ID, 1<<20)
			check("small file", err, tt.smallFile)
			_, err = files.Create(ctx, owner, vault.ID, 150<<20)
			check("large file", err, tt.largeFile)

			old := &models.VaultFile{ID: uuid.New().String(), UserID: owner, VaultID: vault.ID, StoragePath: "x",
				StorageBackend: "local", SizeBytes: 5 << 30, ChunkCount: 1}
			if err := repos.Files.CreateWithinLimit(ctx, old, repository.Unlimited); err != nil {
				t.Fatal(err)
			}
			_, err = files.Create(ctx, owner, vault.ID, 1<<20)
			check("full storage", err, tt.fullStorage)

			name := "New name"
			_, err = vaults.Update(ctx, vault.ID, owner, UpdateVaultInput{Name: &name})
			check("change of a vault at the limit", err, "")
		})
	}
}

func TestPlanLimitWithParallelRequests(t *testing.T) {
	repos := newTestRepos(t)
	setPlansEnabled(t, repos, "true")
	owner := createTestUser(t, repos)
	s := &VaultService{repos: repos}
	var wg sync.WaitGroup
	for range 8 {
		wg.Add(1)
		go func() {
			defer wg.Done()
			s.Create(context.Background(), CreateVaultInput{UserID: owner, Name: "A", CEKEnvelope: "x"})
		}()
	}
	wg.Wait()
	if n, err := repos.Vaults.CountByUser(context.Background(), owner); err != nil || n != 1 {
		t.Fatalf("got %d vaults, want 1 (%v)", n, err)
	}
}

func TestPlanRequest(t *testing.T) {
	ctx := context.Background()
	repos := newTestRepos(t)
	cfg := &config.Config{AppName: "App", SMTPFrom: "from@example.com"}
	email := NewEmailService(cfg, repos)
	sent := make(chan string, 10)
	email.transport = func(_ smtpSettings, msg *mail.Msg) error {
		subject, err := new(mime.WordDecoder).DecodeHeader(msg.GetGenHeader(mail.HeaderSubject)[0])
		sent <- strings.Trim(msg.GetToString()[0], "<>") + ": " + subject
		return err
	}
	wantEmail := func(want string) {
		t.Helper()
		select {
		case got := <-sent:
			if !strings.HasPrefix(got, want) {
				t.Errorf("got the email %q, want %q", got, want)
			}
		case <-time.After(5 * time.Second):
			t.Errorf("no email, want %q", want)
		}
	}
	s := &PlanService{cfg: cfg, repos: repos, email: email}
	admin, user := createTestUser(t, repos), createTestUser(t, repos)
	createTestUser(t, repos) // newer than the user with the request
	if err := repos.Users.SetRole(ctx, admin, "admin"); err != nil {
		t.Fatal(err)
	}

	if _, err := s.RequestUpgrade(ctx, user, ""); errorCode(err) != "no_upgrade" {
		t.Errorf("request while the limits are off: got %v", err)
	}
	setPlansEnabled(t, repos, "true")
	if _, err := s.RequestUpgrade(ctx, admin, ""); errorCode(err) != "no_upgrade" {
		t.Errorf("request of an admin: got %v", err)
	}
	if _, err := s.RequestUpgrade(ctx, user, strings.Repeat("ế", maxPlanNoteLength+1)); errorCode(err) != "note_too_long" {
		t.Errorf("long note: got %v", err)
	}

	request := func(note string) {
		t.Helper()
		if info, err := s.RequestUpgrade(ctx, user, note); err != nil || !info.RequestedAt.Valid {
			t.Fatalf("got %+v, %v", info, err)
		}
	}
	request(" For my family ")
	wantEmail(admin + "@example.com: New upgrade request")
	request("again") // No second email: the next email below is the answer.
	users, _, err := (&AdminService{repos: repos}).ListUsers(ctx, 1, 0)
	if err != nil || len(users) != 1 || users[0].ID != user || users[0].PlanRequestNote != "For my family" {
		t.Fatalf("the first user in the list must be the one with the request: %+v, %v", users, err)
	}

	for _, tt := range []struct{ plan, email string }{
		{planFree, ": Your upgrade request"},
		{planPlus, ": You now have the Plus plan"},
	} {
		if tt.plan == planPlus {
			request("")
			wantEmail(admin + "@example.com: New upgrade request")
		}
		if err := s.SetPlan(ctx, user, tt.plan); err != nil {
			t.Fatal(err)
		}
		wantEmail(user + "@example.com" + tt.email)
		if info, err := s.Get(ctx, user); err != nil || info.Plan != tt.plan || info.RequestedAt.Valid {
			t.Fatalf("after the answer: %+v, %v", info, err)
		}
	}

	if err := s.SetPlan(ctx, user, "gold"); errorCode(err) != "invalid_plan" {
		t.Errorf("unknown plan: got %v", err)
	}
	if err := s.SetPlan(ctx, user, planFree); err != nil {
		t.Fatal(err)
	}
	if len(sent) != 0 {
		t.Error("a change without a request must not send an email")
	}
}

func TestPlanOfNewAccount(t *testing.T) {
	ctx := context.Background()
	repos := newTestRepos(t)
	cfg := &config.Config{SMTPFrom: "from@example.com", JWTSecret: "secret", EncryptionPepper: "pepper"}
	email := NewEmailService(cfg, repos)
	email.transport = func(smtpSettings, *mail.Msg) error { return nil }
	auth := &AuthService{cfg: cfg, repos: repos, email: email}
	admins := &AdminService{cfg: cfg, repos: repos, email: email}
	admin := createTestUser(t, repos)
	if err := repos.SystemConfig.Set(ctx, "registration_mode", "open"); err != nil {
		t.Fatal(err)
	}

	for _, tt := range []struct {
		enabled string
		invite  bool
		plan    string
		want    string
	}{
		{"false", false, "", planPlus},
		{"false", true, "", planPlus},
		{"true", false, "", planFree},
		{"true", true, "", planFree},
		{"true", true, planPlus, planPlus},
	} {
		setPlansEnabled(t, repos, tt.enabled)
		input := RegisterInput{Email: uuid.New().String() + "@example.com", DisplayName: "A", AuthKey: testAuthKey, MEKSalt: "x", MEKEnvelope: "x"}
		if tt.invite {
			invite, err := admins.CreateInvite(ctx, admin, tt.plan)
			if err != nil {
				t.Fatal(err)
			}
			input.InviteCode = invite.Code
		}
		pair, err := auth.Register(ctx, input)
		if err != nil {
			t.Fatal(err)
		}
		t.Cleanup(func() { repos.Users.Delete(ctx, pair.User.ID) })
		saved, err := repos.Users.GetByID(ctx, pair.User.ID)
		if err != nil || saved.Plan != tt.want {
			t.Errorf("%+v: got the plan %q (%v)", tt, saved.Plan, err)
		}
	}
	if _, err := admins.CreateInvite(ctx, admin, "gold"); errorCode(err) != "invalid_plan" {
		t.Errorf("invite with an unknown plan: got %v", err)
	}
}
