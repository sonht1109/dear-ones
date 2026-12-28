package handlers

import (
	"encoding/json"
	"net/http"

	"github.com/sonht1109/dear-ones/api/internal/apierr"
	"github.com/sonht1109/dear-ones/api/internal/middleware"
	"github.com/sonht1109/dear-ones/api/internal/respond"
)

func (h *UsersHandler) Plan(w http.ResponseWriter, r *http.Request) {
	info, err := h.svcs.Plans.Get(r.Context(), middleware.UserIDFromContext(r.Context()))
	if err != nil {
		respond.Error(w, err)
		return
	}
	respond.JSON(w, http.StatusOK, info)
}

func (h *UsersHandler) RequestPlan(w http.ResponseWriter, r *http.Request) {
	var req struct {
		Note string `json:"note"`
	}
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		respond.Error(w, apierr.ErrInvalidInput)
		return
	}
	info, err := h.svcs.Plans.RequestUpgrade(r.Context(), middleware.UserIDFromContext(r.Context()), req.Note)
	if err != nil {
		respond.Error(w, err)
		return
	}
	respond.JSON(w, http.StatusOK, info)
}
