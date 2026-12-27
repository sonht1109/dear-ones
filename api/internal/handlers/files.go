package handlers

import (
	"archive/zip"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"log"
	"net/http"
	"strconv"
	"strings"
	"time"

	"github.com/go-chi/chi/v5"
	"github.com/google/uuid"
	"github.com/ps-vault/ps-vault/internal/apierr"
	"github.com/ps-vault/ps-vault/internal/middleware"
	"github.com/ps-vault/ps-vault/internal/models"
	"github.com/ps-vault/ps-vault/internal/respond"
	"github.com/ps-vault/ps-vault/internal/services"
)

// The server has a short time limit for normal requests. A file part or a copy can take longer.
const (
	filePartTimeout = 2 * time.Minute
	fileCopyTimeout = 5 * time.Minute
)

// FilesHandler handles the encrypted files of the owner.
type FilesHandler struct {
	svc      *services.FileService
	vaultSvc *services.VaultService
}

func setTimeLimit(w http.ResponseWriter, d time.Duration) {
	rc := http.NewResponseController(w)
	rc.SetReadDeadline(time.Now().Add(d))  //nolint:errcheck
	rc.SetWriteDeadline(time.Now().Add(d)) //nolint:errcheck
}

func validIDs(ids []string) bool {
	for _, id := range ids {
		if uuid.Validate(id) != nil {
			return false
		}
	}
	return true
}

func (h *FilesHandler) Create(w http.ResponseWriter, r *http.Request) {
	var req struct {
		VaultID   string `json:"vault_id"`
		SizeBytes int64  `json:"size_bytes"`
	}
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil || !validIDs([]string{req.VaultID}) {
		respond.Error(w, apierr.ErrInvalidInput)
		return
	}
	userID := middleware.UserIDFromContext(r.Context())
	if _, err := h.vaultSvc.Get(r.Context(), req.VaultID, userID); err != nil {
		respond.Error(w, err)
		return
	}
	f, err := h.svc.Create(r.Context(), userID, req.VaultID, req.SizeBytes)
	if err != nil {
		respond.Error(w, err)
		return
	}
	respond.JSON(w, http.StatusCreated, f)
}

// ownFile loads the file from the URL. It writes the error response itself.
func (h *FilesHandler) ownFile(w http.ResponseWriter, r *http.Request) *models.VaultFile {
	id := chi.URLParam(r, "fileID")
	if !validIDs([]string{id}) {
		respond.Error(w, apierr.ErrNotFound)
		return nil
	}
	f, err := h.svc.Get(r.Context(), middleware.UserIDFromContext(r.Context()), id)
	if err != nil {
		respond.Error(w, err)
		return nil
	}
	return f
}

func partIndex(r *http.Request) int {
	i, err := strconv.Atoi(chi.URLParam(r, "part"))
	if err != nil {
		return -1
	}
	return i
}

func (h *FilesHandler) WritePart(w http.ResponseWriter, r *http.Request) {
	setTimeLimit(w, filePartTimeout)
	f := h.ownFile(w, r)
	if f == nil {
		return
	}
	data, err := io.ReadAll(http.MaxBytesReader(w, r.Body, services.MaxFilePartBytes))
	if err != nil {
		respond.Error(w, apierr.New(http.StatusBadRequest, "incomplete_part", "This part of the file did not arrive correctly"))
		return
	}
	if err := h.svc.WritePart(r.Context(), f, partIndex(r), data); err != nil {
		respond.Error(w, err)
		return
	}
	respond.NoContent(w)
}

func (h *FilesHandler) ReadPart(w http.ResponseWriter, r *http.Request) {
	setTimeLimit(w, filePartTimeout)
	if f := h.ownFile(w, r); f != nil {
		sendPart(w, r, h.svc, f)
	}
}

func sendPart(w http.ResponseWriter, r *http.Request, svc *services.FileService, f *models.VaultFile) {
	data, err := svc.ReadPart(r.Context(), f, partIndex(r))
	if err != nil {
		respond.Error(w, err)
		return
	}
	w.Header().Set("Content-Type", "application/octet-stream")
	w.Header().Set("Content-Length", strconv.Itoa(len(data)))
	w.Header().Set("Cache-Control", "no-store")
	w.Write(data) //nolint:errcheck
}

func (h *FilesHandler) Copy(w http.ResponseWriter, r *http.Request) {
	setTimeLimit(w, fileCopyTimeout)
	var req struct {
		VaultID string `json:"vault_id"`
	}
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil || !validIDs([]string{req.VaultID}) {
		respond.Error(w, apierr.ErrInvalidInput)
		return
	}
	f := h.ownFile(w, r)
	if f == nil {
		return
	}
	if _, err := h.vaultSvc.Get(r.Context(), req.VaultID, f.UserID); err != nil {
		respond.Error(w, err)
		return
	}
	copied, err := h.svc.Copy(r.Context(), f, req.VaultID)
	if err != nil {
		respond.Error(w, err)
		return
	}
	respond.JSON(w, http.StatusCreated, copied)
}

// ReadFilePart sends one part of an encrypted file to a recipient.
func (h *PortalHandler) ReadFilePart(w http.ResponseWriter, r *http.Request) {
	setTimeLimit(w, filePartTimeout)
	token, fileID := r.URL.Query().Get("token"), chi.URLParam(r, "fileID")
	if token == "" || !validIDs([]string{fileID}) {
		respond.Error(w, apierr.ErrUnauthorized)
		return
	}
	dt, err := h.svcs.Beneficiaries.GetDeliveryToken(r.Context(), sha256hex(token))
	if err != nil || dt == nil || !dt.IsVerified {
		respond.Error(w, apierr.ErrUnauthorized)
		return
	}
	vb, err := h.svcs.Beneficiaries.GetVaultBeneficiary(r.Context(), dt.VaultBeneficiaryID)
	if err != nil || vb == nil {
		respond.Error(w, apierr.ErrNotFound)
		return
	}
	if vb.Tier.Valid && !vb.TierUnlockedAt.Valid {
		respond.Error(w, apierr.New(http.StatusForbidden, "tier_not_unlocked",
			"Your vault access is not yet available"))
		return
	}
	f, err := h.svcs.Files.GetForRecipient(r.Context(), vb.VaultID, fileID)
	if err != nil {
		respond.Error(w, err)
		return
	}
	sendPart(w, r, h.svcs.Files, f)
}

// exportContext allows a long download. A write to a closed connection still stops the export.
func exportContext(w http.ResponseWriter, r *http.Request) context.Context {
	setTimeLimit(w, filePartTimeout)
	return context.WithoutCancel(r.Context())
}

// slowWriter gives each write a new time limit, so that a large export does not stop in the middle.
type slowWriter struct {
	http.ResponseWriter
	out io.Writer
}

func (s slowWriter) Write(p []byte) (int, error) {
	setTimeLimit(s.ResponseWriter, filePartTimeout)
	return s.out.Write(p)
}

// writeFilesToZip adds the encrypted files. If a file fails, the archive gets a list of the failed files.
func writeFilesToZip(ctx context.Context, w http.ResponseWriter, zw *zip.Writer, prefix string, svc *services.FileService, files []*models.VaultFile) {
	var failed []string
	for _, f := range files {
		out, err := zw.CreateHeader(&zip.FileHeader{Name: prefix + "files/" + f.ID, Method: zip.Store})
		if err != nil {
			return
		}
		if err := svc.WriteTo(ctx, slowWriter{w, out}, f); err != nil {
			log.Printf("export: file %s: %v", f.ID, err)
			failed = append(failed, f.ID)
		}
	}
	if len(failed) > 0 {
		if out, err := zw.Create(prefix + "MISSING_FILES.txt"); err == nil {
			fmt.Fprintf(out, "The export could not read these files:\n%s\n", strings.Join(failed, "\n"))
		}
	}
}
