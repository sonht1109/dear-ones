package services

import (
	"bytes"
	"context"
	"io/fs"
	"os"
	"path/filepath"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/sonht1109/dear-ones/api/internal/config"
	"github.com/sonht1109/dear-ones/api/internal/models"
)

func TestFilesOfEntries(t *testing.T) {
	repos := newTestRepos(t)
	dir := t.TempDir()
	s := &FileService{repos: repos, cfg: &config.Config{StorageLocalPath: dir, MaxFileSizeMB: 5}}
	entries := &EntryService{repos: repos}
	ctx := context.Background()
	owner := createTestUser(t, repos)

	newVault := func() string {
		v := &models.Vault{ID: uuid.New().String(), UserID: owner, Name: "Vault", Icon: "x", Color: "x", Status: "active",
			CEKEnvelope: "x", PostDeliveryRetention: "keep"}
		if err := repos.Vaults.Create(ctx, v); err != nil {
			t.Fatal(err)
		}
		return v.ID
	}
	vault, otherVault := newVault(), newVault()
	stored := func() (n int) {
		filepath.WalkDir(dir, func(_ string, d fs.DirEntry, _ error) error {
			if !d.IsDir() {
				n++
			}
			return nil
		})
		return n
	}
	wantStored := func(when string, want int) {
		t.Helper()
		s.clean(ctx, time.Now().Add(-time.Hour))
		if got := stored(); got != want {
			t.Errorf("%s: %d parts in the storage, want %d", when, got, want)
		}
	}
	must := func(err error) {
		t.Helper()
		if err != nil {
			t.Fatal(err)
		}
	}
	mustFail := func(what string, err error) {
		t.Helper()
		if err == nil {
			t.Errorf("%s: want an error", what)
		}
	}

	parts := [][]byte{bytes.Repeat([]byte{1}, MaxFilePartBytes), bytes.Repeat([]byte{2}, 20)}
	upload := func() *models.VaultFile {
		t.Helper()
		f, err := s.Create(ctx, owner, vault, MaxFilePartBytes+20)
		must(err)
		for i, p := range parts {
			f, err = s.Get(ctx, owner, f.ID)
			must(err)
			must(s.WritePart(ctx, f, i, p))
		}
		f, err = s.Get(ctx, owner, f.ID)
		must(err)
		return f
	}

	_, err := s.Create(ctx, owner, vault, 6<<20)
	mustFail("file above the limit", err)

	partial, err := s.Create(ctx, owner, vault, MaxFilePartBytes+20)
	must(err)
	mustFail("part 1 before part 0", s.WritePart(ctx, partial, 1, parts[1]))
	mustFail("part with a wrong size", s.WritePart(ctx, partial, 0, parts[1]))
	must(s.WritePart(ctx, partial, 0, parts[0]))
	must(s.WritePart(ctx, partial, 0, parts[0]))
	_, err = entries.Create(ctx, CreateEntryInput{VaultID: vault, EntryType: "note", Title: "x", EncryptedData: "x", FileIDs: []string{partial.ID}})
	mustFail("entry with an incomplete file", err)
	if list, _ := entries.List(ctx, vault); len(list) != 0 {
		t.Error("the entry was saved without its file")
	}

	a, b := upload(), upload()
	_, err = s.GetForRecipient(ctx, vault, a.ID)
	mustFail("recipient reads a file without an entry", err)
	entry, err := entries.Create(ctx, CreateEntryInput{VaultID: vault, EntryType: "note", Title: "x", EncryptedData: "v1", FileIDs: []string{a.ID, b.ID}})
	must(err)
	_, err = s.GetForRecipient(ctx, vault, a.ID)
	must(err)
	_, err = s.GetForRecipient(ctx, otherVault, a.ID)
	mustFail("recipient of another vault", err)
	_, err = s.Get(ctx, uuid.New().String(), a.ID)
	mustFail("another user", err)
	a, err = s.Get(ctx, owner, a.ID)
	must(err)
	mustFail("change of a saved file", s.WritePart(ctx, a, 0, parts[0]))

	copied, err := s.Copy(ctx, a, otherVault)
	must(err)
	_, err = entries.Create(ctx, CreateEntryInput{VaultID: otherVault, EntryType: "note", Title: "x", EncryptedData: "x", FileIDs: []string{copied.ID}})
	must(err)
	wantStored("before deletes", 7) // a, b and the copy have 2 parts, the incomplete file has 1

	favorite, data, keepA := true, "v2", []string{a.ID}
	_, err = entries.Update(ctx, entry.ID, vault, UpdateEntryInput{IsFavorite: &favorite})
	must(err)
	_, err = entries.Update(ctx, entry.ID, vault, UpdateEntryInput{EncryptedData: &data, FileIDs: &keepA})
	must(err)
	if v, _ := entries.History(ctx, entry.ID, vault); len(v) != 1 || v[0].EncryptedData != "v1" {
		t.Errorf("history has %d versions, want only v1", len(v))
	}
	wantStored("after one file is removed", 5)

	// A file that cannot be deleted must stay in the list for the next run.
	blocked := filepath.Join(dir, a.StoragePath, "1")
	must(os.Remove(blocked))
	must(os.MkdirAll(filepath.Join(blocked, "x"), 0750))
	must(entries.Delete(ctx, entry.ID, vault))
	s.clean(ctx, time.Now().Add(-time.Hour))
	if left, _ := repos.Files.ListDeleted(ctx, 0, 10); len(left) != 1 {
		t.Errorf("%d files in the delete list, want 1", len(left))
	}
	must(os.RemoveAll(blocked))
	wantStored("after the entry is deleted", 3)

	var out bytes.Buffer
	must(s.WriteTo(ctx, &out, copied))
	if !bytes.Equal(out.Bytes(), bytes.Join(parts, nil)) {
		t.Error("the copy is different")
	}

	s.clean(ctx, time.Now().Add(time.Hour))
	if got := stored(); got != 2 {
		t.Errorf("after unused files are removed: %d parts, want 2", got)
	}
	must(repos.Vaults.Delete(ctx, otherVault, owner))
	wantStored("after the vault is deleted", 0)
}
