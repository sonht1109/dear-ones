package storage

import (
	"bytes"
	"context"
	"io"
	"strings"
	"sync"

	"github.com/minio/minio-go/v7"
	"github.com/minio/minio-go/v7/pkg/credentials"
)

// S3Config holds the settings of an S3-compatible storage.
type S3Config struct {
	Endpoint  string // for example "s3.amazonaws.com", or "http://minio:9000" without TLS
	Bucket    string
	Region    string
	AccessKey string
	SecretKey string
}

// S3Backend works with AWS S3, MinIO, Backblaze B2, Cloudflare R2 and others.
type S3Backend struct {
	client *minio.Client
	bucket string
}

var (
	s3Mu     sync.Mutex
	s3Config S3Config
	s3Shared *S3Backend
)

// NewS3Backend returns the same backend while the settings stay the same, to reuse connections.
func NewS3Backend(cfg S3Config) (*S3Backend, error) {
	s3Mu.Lock()
	defer s3Mu.Unlock()
	if s3Shared != nil && s3Config == cfg {
		return s3Shared, nil
	}

	host, plain := strings.CutPrefix(cfg.Endpoint, "http://")
	host = strings.TrimSuffix(strings.TrimPrefix(host, "https://"), "/")
	client, err := minio.New(host, &minio.Options{
		Creds:      credentials.NewStaticV4(cfg.AccessKey, cfg.SecretKey, ""),
		Secure:     !plain,
		Region:     cfg.Region,
		MaxRetries: 3,
	})
	if err != nil {
		return nil, err
	}
	s3Config, s3Shared = cfg, &S3Backend{client: client, bucket: cfg.Bucket}
	return s3Shared, nil
}

func (b *S3Backend) Put(ctx context.Context, key string, data []byte) error {
	_, err := b.client.PutObject(ctx, b.bucket, key, bytes.NewReader(data), int64(len(data)),
		minio.PutObjectOptions{ContentType: "application/octet-stream"})
	return err
}

func (b *S3Backend) Get(ctx context.Context, key string) ([]byte, error) {
	obj, err := b.client.GetObject(ctx, b.bucket, key, minio.GetObjectOptions{})
	if err != nil {
		return nil, err
	}
	defer obj.Close()
	return io.ReadAll(obj)
}

func (b *S3Backend) Delete(ctx context.Context, key string) error {
	return b.client.RemoveObject(ctx, b.bucket, key, minio.RemoveObjectOptions{})
}
