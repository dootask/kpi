package httpapi

import (
	"encoding/json"
	"errors"
	"net/http"
	"strconv"
	"strings"

	"github.com/dootask/pdf-tools/internal/auth"
	"github.com/dootask/pdf-tools/internal/repo"
)

func (s *Server) handleHistory(w http.ResponseWriter, r *http.Request, user *auth.User) {
	switch r.Method {
	case http.MethodGet:
		limit := 50
		if raw := strings.TrimSpace(r.URL.Query().Get("limit")); raw != "" {
			if n, err := strconv.Atoi(raw); err == nil && n > 0 {
				limit = n
			}
		}
		items, err := s.store.ListHistory(user.UserID, limit)
		if err != nil {
			writeError(w, http.StatusInternalServerError, "db_error", "Failed to list history")
			return
		}
		writeJSON(w, http.StatusOK, map[string]any{"items": items})

	case http.MethodPost:
		r.Body = http.MaxBytesReader(w, r.Body, 16*1024)
		var rec repo.OperationRecord
		if err := json.NewDecoder(r.Body).Decode(&rec); err != nil {
			writeError(w, http.StatusBadRequest, "invalid_json", "Invalid request body")
			return
		}
		rec.UserID = user.UserID
		created, err := s.store.AddHistory(rec)
		if err != nil {
			if errors.Is(err, repo.ErrInvalid) {
				writeError(w, http.StatusBadRequest, "invalid_input", "Invalid operation metadata")
				return
			}
			writeError(w, http.StatusInternalServerError, "db_error", "Failed to record history")
			return
		}
		writeJSON(w, http.StatusCreated, created)

	case http.MethodDelete:
		deleted, err := s.store.ClearHistory(user.UserID)
		if err != nil {
			writeError(w, http.StatusInternalServerError, "db_error", "Failed to clear history")
			return
		}
		writeJSON(w, http.StatusOK, map[string]any{"ok": true, "deleted": deleted})

	default:
		writeError(w, http.StatusMethodNotAllowed, "method_not_allowed", "Method not allowed")
	}
}

func (s *Server) handleHistoryByID(w http.ResponseWriter, r *http.Request, user *auth.User) {
	if r.Method != http.MethodDelete {
		writeError(w, http.StatusMethodNotAllowed, "method_not_allowed", "Method not allowed")
		return
	}
	id := strings.TrimPrefix(r.URL.Path, "/api/history/")
	id = strings.TrimSpace(strings.TrimSuffix(id, "/"))
	if id == "" || strings.Contains(id, "/") {
		writeError(w, http.StatusNotFound, "not_found", "Record not found")
		return
	}
	if err := s.store.DeleteHistoryItem(id, user.UserID); err != nil {
		if errors.Is(err, repo.ErrNotFound) {
			writeError(w, http.StatusNotFound, "not_found", "Record not found")
			return
		}
		writeError(w, http.StatusInternalServerError, "db_error", "Failed to delete record")
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"ok": true})
}
