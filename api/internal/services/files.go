package services

import (
	"context"
	"errors"
	"fmt"
	"io"
	"log"
	"net/http"
	"strconv"
	"strings"
	"time"

	"github.com/google/uuid"
	"github.com/sonht1109/dear-ones/api/internal/apierr"
	"github.com/sonht1109/dear-ones/api/internal/config"
	"github.com/sonht1109/dear-ones/api/internal/models"
	"github.com/sonht1109/dear-ones/api/internal/repository"
	"github.com/sonht1109/dear-ones/api/internal/storage"
)

// The browser encrypts a file in parts of 4 MiB. Encryption adds 17 bytes to each part.
// These values are part of the file format, see web/src/lib/files.ts.
const (
	filePartOverhead = 17
	MaxFilePartBytes = 4<<20 + filePartOverhead
)

const (
	unusedFileAge     = 24 * time.Hour
	fileCleanInterval = 10 * time.Minute
)

type FileService struct {
	cfg   *config.Config
	repos *repository.Repos
}

func maxFileSizeMB(ctx context.Context, repos *repository.Repos, cfg *config.Config) int64 {
	if v, err := repos.SystemConfig.Get(ctx, "max_file_size_mb"); err == nil {
		if mb, err := strconv.ParseInt(v, 10, 64); err == nil && mb > 0 {
			return mb
		}
	}
	return cfg.MaxFileSizeMB
}

func storageBackendName(ctx context.Context, repos *repository.Repos, cfg *config.Config) string {
	if strings.EqualFold(getConfigVal(ctx, repos, "storage_backend", cfg.StorageBackend), "s3") {
		return "s3"
	}
	return "local"
}

func openStorage(ctx context.Context, repos *repository.Repos, cfg *config.Config, name string) (storage.Backend, error) {
	if name != "s3" {
		return storage.NewLocalBackend(cfg.StorageLocalPath), nil
	}
	return storage.NewS3Backend(storage.S3Config{
		Endpoint:  getConfigVal(ctx, repos, "s3_endpoint", cfg.S3Endpoint),
		Bucket:    getConfigVal(ctx, repos, "s3_bucket", cfg.S3Bucket),
		Region:    getConfigVal(ctx, repos, "s3_region", cfg.S3Region),
		AccessKey: getConfigVal(ctx, repos, "s3_access_key", cfg.S3AccessKey),
		SecretKey: getSecretConfig(ctx, repos, cfg, "s3_secret_key", cfg.S3SecretKey),
	})
}

// getConfigVal prefers the value from the admin panel.
func getConfigVal(ctx context.Context, repos *repository.Repos, key, fallback string) string {
	if v, err := repos.SystemConfig.Get(ctx, key); err == nil && v != "" {
		return v
	}
	return fallback
}

func partKey(storagePath string, index int) string {
	return storagePath + "/" + strconv.Itoa(index)
}

func partSize(f *models.VaultFile, index int) int64 {
	if index < f.ChunkCount-1 {
		return MaxFilePartBytes
	}
	return f.SizeBytes - int64(f.ChunkCount-1)*MaxFilePartBytes
}

// Create starts an upload. The caller must verify vault ownership before calling this.
func (s *FileService) Create(ctx context.Context, userID, vaultID string, sizeBytes int64) (*models.VaultFile, error) {
	if sizeBytes < filePartOverhead {
		return nil, apierr.ErrInvalidInput
	}
	parts := (sizeBytes + MaxFilePartBytes - 1) / MaxFilePartBytes
	if err := checkFileSize(sizeBytes, parts, maxFileSizeMB(ctx, s.repos, s.cfg)); err != nil {
		return nil, err
	}
	return s.create(ctx, userID, vaultID, sizeBytes, int(parts))
}

func checkFileSize(sizeBytes, parts, limitMB int64) error {
	if sizeBytes-parts*filePartOverhead > limitMB<<20 {
		return apierr.New(http.StatusRequestEntityTooLarge, "file_too_large",
			fmt.Sprintf("The file is larger than the limit of %d MB", limitMB))
	}
	return nil
}

// create checks the limits of the plan. Uploads and copies both use it.
func (s *FileService) create(ctx context.Context, userID, vaultID string, sizeBytes int64, parts int) (*models.VaultFile, error) {
	limits, err := limitsOf(ctx, s.repos, userID)
	if err != nil {
		return nil, err
	}
	if limits.MaxFileSizeMB == 0 {
		return nil, apierr.New(http.StatusForbidden, "plan_no_files", "Your plan does not include files")
	}
	if limits.MaxFileSizeMB > 0 {
		if err := checkFileSize(sizeBytes, int64(parts), limits.MaxFileSizeMB); err != nil {
			return nil, err
		}
	}
	maxStorage := int64(repository.Unlimited)
	if limits.MaxStorageMB >= 0 {
		maxStorage = limits.MaxStorageMB << 20
	}

	id := uuid.New().String()
	f := &models.VaultFile{
		ID:             id,
		UserID:         userID,
		VaultID:        vaultID,
		StoragePath:    userID + "/" + id,
		StorageBackend: storageBackendName(ctx, s.repos, s.cfg),
		SizeBytes:      sizeBytes,
		ChunkCount:     parts,
	}
	err = s.repos.Files.CreateWithinLimit(ctx, f, maxStorage)
	if errors.Is(err, repository.ErrLimitReached) {
		return nil, apierr.New(http.StatusForbidden, "plan_limit_storage", "This file does not fit in the storage of your plan")
	}
	if err != nil {
		return nil, apierr.ErrInternal
	}
	return f, nil
}

// Get returns a file of this user.
func (s *FileService) Get(ctx context.Context, userID, fileID string) (*models.VaultFile, error) {
	f, err := s.repos.Files.GetByID(ctx, fileID)
	if err != nil {
		return nil, apierr.ErrInternal
	}
	if f == nil || f.UserID != userID {
		return nil, apierr.ErrNotFound
	}
	return f, nil
}

// GetForRecipient returns a file that belongs to an entry of this vault.
func (s *FileService) GetForRecipient(ctx context.Context, vaultID, fileID string) (*models.VaultFile, error) {
	f, err := s.repos.Files.GetByID(ctx, fileID)
	if err != nil {
		return nil, apierr.ErrInternal
	}
	if f == nil || f.VaultID != vaultID || !f.EntryID.Valid {
		return nil, apierr.ErrNotFound
	}
	return f, nil
}

// WritePart saves one part. Parts must come in order, but a client can send the same part again.
func (s *FileService) WritePart(ctx context.Context, f *models.VaultFile, index int, data []byte) error {
	if f.EntryID.Valid || index < 0 || index >= f.ChunkCount || index > f.UploadedChunks {
		return apierr.New(http.StatusConflict, "unexpected_part", "The server did not expect this part of the file")
	}
	if int64(len(data)) != partSize(f, index) {
		return apierr.New(http.StatusBadRequest, "wrong_part_size", "This part of the file has the wrong size")
	}
	backend, err := openStorage(ctx, s.repos, s.cfg, f.StorageBackend)
	if err != nil {
		return storageError("open", err)
	}
	if err := backend.Put(ctx, partKey(f.StoragePath, index), data); err != nil {
		return storageError("write", err)
	}
	if err := s.repos.Files.SetUploadedChunks(ctx, f.ID, index+1); err != nil {
		return apierr.ErrInternal
	}
	return nil
}

func (s *FileService) ReadPart(ctx context.Context, f *models.VaultFile, index int) ([]byte, error) {
	if index < 0 || index >= f.ChunkCount {
		return nil, apierr.ErrNotFound
	}
	backend, err := openStorage(ctx, s.repos, s.cfg, f.StorageBackend)
	if err != nil {
		return nil, storageError("open", err)
	}
	data, err := backend.Get(ctx, partKey(f.StoragePath, index))
	if err != nil {
		return nil, storageError("read", err)
	}
	if int64(len(data)) != partSize(f, index) {
		return nil, storageError("read", errors.New("a part has the wrong size"))
	}
	return data, nil
}

func storageError(action string, err error) error {
	log.Printf("file storage: %s: %v", action, err)
	return apierr.New(http.StatusBadGateway, "storage_error", "The file storage does not work at the moment. Try again later.")
}

// WriteTo writes the complete encrypted file to w.
func (s *FileService) WriteTo(ctx context.Context, w io.Writer, f *models.VaultFile) error {
	for i := range f.ChunkCount {
		data, err := s.ReadPart(ctx, f, i)
		if err != nil {
			return err
		}
		if _, err := w.Write(data); err != nil {
			return err
		}
	}
	return nil
}

// Copy makes a second file for another vault. The caller must verify vault ownership before calling this.
func (s *FileService) Copy(ctx context.Context, f *models.VaultFile, vaultID string) (*models.VaultFile, error) {
	if f.UploadedChunks != f.ChunkCount {
		return nil, apierr.ErrNotFound
	}
	dst, err := s.create(ctx, f.UserID, vaultID, f.SizeBytes, f.ChunkCount)
	if err != nil {
		return nil, err
	}
	for i := range f.ChunkCount {
		data, err := s.ReadPart(ctx, f, i)
		if err == nil {
			err = s.WritePart(ctx, dst, i, data)
		}
		if err != nil {
			s.repos.Files.Delete(context.WithoutCancel(ctx), dst.ID) //nolint:errcheck
			return nil, err
		}
		dst.UploadedChunks = i + 1
	}
	return dst, nil
}

// RunCleaner removes deleted and unused files from the storage.
func (s *FileService) RunCleaner(ctx context.Context) {
	ticker := time.NewTicker(fileCleanInterval)
	defer ticker.Stop()
	for {
		s.clean(ctx, time.Now().Add(-unusedFileAge))
		select {
		case <-ctx.Done():
			return
		case <-ticker.C:
		}
	}
}

func (s *FileService) clean(ctx context.Context, unusedBefore time.Time) {
	if err := s.repos.Files.DeleteUnused(ctx, unusedBefore); err != nil {
		log.Printf("file cleaner: unused files: %v", err)
	}
	var lastID int64
	for {
		files, err := s.repos.Files.ListDeleted(ctx, lastID, 100)
		if err != nil {
			log.Printf("file cleaner: %v", err)
			return
		}
		if len(files) == 0 {
			return
		}
		for _, f := range files {
			lastID = f.ID
			// A file that fails stays in the list for the next run.
			if err := s.removeFromStorage(ctx, f); err != nil {
				log.Printf("file cleaner: file %d: %v", f.ID, err)
			}
		}
	}
}

func (s *FileService) removeFromStorage(ctx context.Context, f *models.DeletedFile) error {
	backend, err := openStorage(ctx, s.repos, s.cfg, f.StorageBackend)
	if err != nil {
		return err
	}
	for i := range f.ChunkCount {
		if err := backend.Delete(ctx, partKey(f.StoragePath, i)); err != nil {
			return err
		}
	}
	return s.repos.Files.ForgetDeleted(ctx, f.ID)
}
