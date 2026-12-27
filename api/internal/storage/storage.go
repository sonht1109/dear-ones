package storage

import (
	"bytes"
	"context"
	"crypto/rand"
	"encoding/hex"
	"errors"
	"fmt"
)

// Backend stores small objects. The caller keeps each object in memory.
type Backend interface {
	Put(ctx context.Context, key string, data []byte) error
	Get(ctx context.Context, key string) ([]byte, error)
	// Delete returns no error if the object does not exist.
	Delete(ctx context.Context, key string) error
}

// Test writes, reads and deletes a small object. So it also finds a missing bucket and missing permissions.
func Test(ctx context.Context, b Backend) error {
	want := make([]byte, 16)
	if _, err := rand.Read(want); err != nil {
		return err
	}
	key := "connection-test/" + hex.EncodeToString(want)
	if err := b.Put(ctx, key, want); err != nil {
		return fmt.Errorf("cannot write: %w", err)
	}
	got, readErr := b.Get(ctx, key)
	if err := b.Delete(ctx, key); err != nil {
		return fmt.Errorf("cannot delete: %w", err)
	}
	if readErr != nil {
		return fmt.Errorf("cannot read: %w", readErr)
	}
	if !bytes.Equal(got, want) {
		return errors.New("the storage returned different data")
	}
	return nil
}
