package httpapi

import (
	"encoding/json"
	"errors"
	"net/http"
	"strings"

	"github.com/dootask/pdf-tools/internal/auth"
	"github.com/dootask/pdf-tools/internal/repo"
)

func (s *Server) handleSignatures(w http.ResponseWriter, r *http.Request, user *auth.User) {
	switch r.Method {
	case http.MethodGet:
		items, err := s.store.ListSignatures(user.UserID)
		if err != nil {
			writeError(w, http.StatusInternalServerError, "db_error", "Failed to list signatures")
			return
		}
		writeJSON(w, http.StatusOK, map[string]any{"items": items})

	case http.MethodPost:
		r.Body = http.MaxBytesReader(w, r.Body, repo.MaxSignatureImageDataURLBytes+64*1024)
		var in repo.SignaturePresetInput
		if err := json.NewDecoder(r.Body).Decode(&in); err != nil {
			writeError(w, http.StatusBadRequest, "invalid_json", "Invalid request body")
			return
		}
		created, err := s.store.CreateSignature(user.UserID, in)
		if err != nil {
			if errors.Is(err, repo.ErrInvalid) {
				writeError(w, http.StatusBadRequest, "invalid_input", "Please check signature name or image size")
				return
			}
			writeError(w, http.StatusInternalServerError, "db_error", "Failed to save signature")
			return
		}
		writeJSON(w, http.StatusCreated, created)

	default:
		writeError(w, http.StatusMethodNotAllowed, "method_not_allowed", "Method not allowed")
	}
}

func (s *Server) handleSignatureByID(w http.ResponseWriter, r *http.Request, user *auth.User) {
	if r.Method != http.MethodDelete {
		writeError(w, http.StatusMethodNotAllowed, "method_not_allowed", "Method not allowed")
		return
	}
	id := strings.TrimPrefix(r.URL.Path, "/api/signatures/")
	id = strings.TrimSpace(strings.TrimSuffix(id, "/"))
	if id == "" || strings.Contains(id, "/") {
		writeError(w, http.StatusNotFound, "not_found", "Signature not found")
		return
	}
	if err := s.store.DeleteSignature(id, user.UserID); err != nil {
		if errors.Is(err, repo.ErrNotFound) {
			writeError(w, http.StatusNotFound, "not_found", "Signature not found")
			return
		}
		writeError(w, http.StatusInternalServerError, "db_error", "Failed to delete signature")
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"ok": true})
}
