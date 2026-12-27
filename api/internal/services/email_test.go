package services

import (
	"os"
	"path/filepath"
	"regexp"
	"testing"

	"github.com/ps-vault/ps-vault/internal/config"
)

// A missing template only shows in the log when the email is sent, so look for it here.
func TestEveryEmailHasATemplate(t *testing.T) {
	files, err := filepath.Glob("*.go")
	if err != nil {
		t.Fatal(err)
	}
	send := regexp.MustCompile(`\.Send(?:Async)?\([^"\n]*"([a-z0-9_]+)"`)
	s := NewEmailService(&config.Config{})
	found := 0
	for _, f := range files {
		src, err := os.ReadFile(f)
		if err != nil {
			t.Fatal(err)
		}
		for _, m := range send.FindAllStringSubmatch(string(src), -1) {
			found++
			if _, _, err := s.render(m[1], map[string]string{}); err != nil {
				t.Errorf("%s: %v", f, err)
			}
		}
	}
	if found == 0 {
		t.Fatal("no emails found in the source files")
	}
}
