package services

import (
	"context"
	"maps"
	"regexp"
	"slices"
	"strings"
	"testing"
	"time"

	"github.com/sonht1109/dear-ones/api/internal/config"
	mail "github.com/wneessen/go-mail"
)

// templateValues returns the names of the values that each template uses.
func templateValues(source string) map[string][]string {
	defines := regexp.MustCompile(`(?s)\{\{define "(\w+)"\}\}(.*?)(?:\n\{\{end\}\}\n|\{\{end\}\}\n)`)
	value := regexp.MustCompile(`index \. "(\w+)"`)
	result := map[string][]string{}
	for _, d := range defines.FindAllStringSubmatch(source, -1) {
		names := map[string]bool{}
		for _, v := range value.FindAllStringSubmatch(d[2], -1) {
			names[v[1]] = true
		}
		result[d[1]] = slices.Sorted(maps.Keys(names))
	}
	return result
}

func TestEmailTemplatesInAllLanguages(t *testing.T) {
	email := NewEmailService(&config.Config{}, nil)
	english := templateValues(emailTemplates)
	if len(english) != 56 {
		t.Fatalf("got %d templates, want 56: update this test if you add or remove an email", len(english))
	}
	vietnamese := templateValues(emailTemplatesVI)
	for name, want := range english {
		got, ok := vietnamese[name]
		if !ok || !slices.Equal(got, want) {
			t.Errorf("%s uses the values %v in Vietnamese and %v in English", name, got, want)
		}
	}
	for _, lang := range languages {
		if email.templates[lang] == nil {
			t.Fatalf("no templates for %s", lang)
		}
	}
	for name := range english {
		name, isSubject := strings.CutSuffix(name, "_subject")
		if !isSubject {
			continue
		}
		subjectEN, bodyEN, errEN := email.render("en", name, nil)
		subjectVI, bodyVI, errVI := email.render("vi", name, nil)
		if errEN != nil || errVI != nil {
			t.Fatalf("%s: %v, %v", name, errEN, errVI)
		}
		if subjectEN == subjectVI || bodyEN == bodyVI {
			t.Errorf("%s is not translated", name)
		}
	}
}

func TestSendUsesEnglishForUnknownLanguage(t *testing.T) {
	var subject string
	email := NewEmailService(&config.Config{SMTPFrom: "from@example.com"}, newTestRepos(t))
	email.transport = func(_ smtpSettings, msg *mail.Msg) error {
		subject = msg.GetGenHeader(mail.HeaderSubject)[0]
		return nil
	}
	for _, lang := range []string{"", "xx"} {
		if err := email.Send("to@example.com", lang, "beneficiary_delivery", map[string]string{"owner_name": "Bo"}); err != nil {
			t.Fatal(err)
		}
		if subject != "Bo has left something for you" {
			t.Fatalf("language %q: got %q", lang, subject)
		}
	}
}

func TestFormatsByLanguage(t *testing.T) {
	day := time.Date(2027, 3, 7, 15, 4, 0, 0, time.UTC) // a Sunday
	for _, tt := range []struct{ got, want string }{
		{formatDate("en", day), "March 7, 2027"},
		{formatDate("vi", day), "7 tháng 3, 2027"},
		{formatDeadline("en", day), "Sunday, March 7 at 3:04 PM UTC"},
		{formatDeadline("vi", day), "15:04 (UTC) Chủ nhật, 7 tháng 3"},
		{formatDays("en", 1), "1 day"},
		{formatHoursLeft("en", 48*time.Hour-time.Minute), "2 days"},
		{formatHoursLeft("en", 36*time.Hour), "36 hours"},
		{formatHoursLeft("en", 3*time.Hour-time.Minute), "3 hours"},
		{formatHoursLeft("en", time.Hour), "1 hour"},
		{formatHoursLeft("en", 10*time.Minute), "less than 1 hour"},
		{formatHoursLeft("vi", 72*time.Hour), "3 ngày"},
		{formatHoursLeft("vi", 3*time.Hour), "3 giờ"},
		{formatHoursLeft("vi", 10*time.Minute), "chưa đến 1 giờ"},
		{linkWithLanguage("https://example.com/dashboard?abort=true", "vi"), "https://example.com/dashboard?abort=true&lang=vi"},
		{linkWithLanguage("", "vi"), ""},
	} {
		if tt.got != tt.want {
			t.Errorf("got %q, want %q", tt.got, tt.want)
		}
	}
}

func TestLanguageOfRecipients(t *testing.T) {
	ctx := context.Background()
	repos := newTestRepos(t)
	cfg := &config.Config{SMTPFrom: "from@example.com"}
	email := NewEmailService(cfg, repos)
	email.transport = func(smtpSettings, *mail.Msg) error { return nil }
	s := &BeneficiaryService{cfg: cfg, repos: repos, email: email}
	owner := createTestUser(t, repos)
	auth := &AuthService{cfg: cfg, repos: repos}
	if _, err := auth.UpdateMe(ctx, owner, "", "vi"); err != nil {
		t.Fatal(err)
	}
	if _, err := auth.UpdateMe(ctx, owner, "", "xx"); err == nil {
		t.Fatal("want an error for a language that is not supported")
	}

	for _, tt := range []struct{ input, want string }{{"", "vi"}, {"en", "en"}, {"xx", "vi"}} {
		b, err := s.Create(ctx, owner, CreateBeneficiaryInput{Name: "Bo", Email: "bo" + tt.input + "@example.com", Language: tt.input})
		if err != nil {
			t.Fatal(err)
		}
		tc, err := s.CreateTrustedContact(ctx, owner, TrustedContactInput{Name: "An", Email: "an" + tt.input + "@example.com", Language: tt.input})
		if err != nil {
			t.Fatal(err)
		}
		if b.Language != tt.want || tc.Language != tt.want {
			t.Errorf("language %q: got %q and %q, want %q", tt.input, b.Language, tc.Language, tt.want)
		}
		// An update without a language must keep the old one.
		if b, err = s.Update(ctx, b.ID, owner, UpdateBeneficiaryInput{Name: "Bob"}); err != nil {
			t.Fatal(err)
		}
		if saved, err := repos.Beneficiaries.GetByID(ctx, b.ID); err != nil || saved.Language != tt.want {
			t.Errorf("after an update: got %q, want %q (%v)", saved.Language, tt.want, err)
		}
	}
}
