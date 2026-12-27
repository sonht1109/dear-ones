package storage

import (
	"context"
	"errors"
	"io/fs"
	"os"
	"path/filepath"
)

// LocalBackend stores objects as files below BaseDir.
type LocalBackend struct {
	BaseDir string
}

func NewLocalBackend(baseDir string) *LocalBackend {
	return &LocalBackend{BaseDir: baseDir}
}

func (b *LocalBackend) Put(ctx context.Context, key string, data []byte) error {
	path := b.path(key)
	if err := os.MkdirAll(filepath.Dir(path), 0750); err != nil {
		return err
	}
	tmp, err := os.CreateTemp(filepath.Dir(path), ".upload-*")
	if err != nil {
		return err
	}
	defer os.Remove(tmp.Name())
	_, err = tmp.Write(data)
	if err == nil {
		err = tmp.Sync()
	}
	if closeErr := tmp.Close(); err == nil {
		err = closeErr
	}
	if err != nil {
		return err
	}
	return os.Rename(tmp.Name(), path)
}

func (b *LocalBackend) Get(ctx context.Context, key string) ([]byte, error) {
	return os.ReadFile(b.path(key))
}

func (b *LocalBackend) Delete(ctx context.Context, key string) error {
	path := b.path(key)
	if err := os.Remove(path); err != nil && !errors.Is(err, fs.ErrNotExist) {
		return err
	}
	// This removes the folder only if it is empty.
	os.Remove(filepath.Dir(path)) //nolint:errcheck
	return nil
}

func (b *LocalBackend) path(key string) string {
	return filepath.Join(b.BaseDir, filepath.FromSlash(key))
}
