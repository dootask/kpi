package httpapi

import (
	"encoding/json"
	"errors"
	"net/http"
	"strings"

	"github.com/dootask/pdf-tools/internal/auth"
	"github.com/dootask/pdf-tools/internal/repo"
)

func (s *Server) handlePresets(w http.ResponseWriter, r *http.Request, user *auth.User) {
	switch r.Method {
	case http.MethodGet:
		scope := strings.TrimSpace(strings.ToLower(r.URL.Query().Get("scope")))
		list, err := s.store.ListPresets(user.UserID, scope)
		if err != nil {
			writeError(w, http.StatusInternalServerError, "db_error", "Failed to list presets")
			return
		}
		writeJSON(w, http.StatusOK, map[string]any{"items": list})

	case http.MethodPost:
		r.Body = http.MaxBytesReader(w, r.Body, repo.MaxPresetImageDataURLBytes+64*1024)
		var in repo.PresetInput
		if err := json.NewDecoder(r.Body).Decode(&in); err != nil {
			writeError(w, http.StatusBadRequest, "invalid_json", "Invalid request body")
			return
		}
		preset, err := s.store.CreatePreset(user.UserID, user.Nickname, user.IsAdmin, in)
		if err != nil {
			switch {
			case errors.Is(err, repo.ErrForbidden):
				writeError(w, http.StatusForbidden, "forbidden", "Admin permission required for shared team presets")
			case errors.Is(err, repo.ErrInvalid):
				writeError(w, http.StatusBadRequest, "invalid_input", "Please check preset name, content, or image size")
			default:
				writeError(w, http.StatusInternalServerError, "db_error", "Failed to create preset")
			}
			return
		}
		writeJSON(w, http.StatusCreated, preset)

	default:
		writeError(w, http.StatusMethodNotAllowed, "method_not_allowed", "Method not allowed")
	}
}

func (s *Server) handlePresetByID(w http.ResponseWriter, r *http.Request, user *auth.User) {
	id := strings.TrimPrefix(r.URL.Path, "/api/presets/")
	id = strings.TrimSpace(strings.TrimSuffix(id, "/"))
	if id == "" || strings.Contains(id, "/") {
		writeError(w, http.StatusNotFound, "not_found", "Preset not found")
		return
	}

	switch r.Method {
	case http.MethodPut:
		r.Body = http.MaxBytesReader(w, r.Body, repo.MaxPresetImageDataURLBytes+64*1024)
		var in repo.PresetInput
		if err := json.NewDecoder(r.Body).Decode(&in); err != nil {
			writeError(w, http.StatusBadRequest, "invalid_json", "Invalid request body")
			return
		}
		preset, err := s.store.UpdatePreset(id, user.UserID, user.IsAdmin, in)
		if err != nil {
			switch {
			case errors.Is(err, repo.ErrNotFound):
				writeError(w, http.StatusNotFound, "not_found", "Preset not found")
			case errors.Is(err, repo.ErrForbidden):
				writeError(w, http.StatusForbidden, "forbidden", "No permission to update this preset")
			case errors.Is(err, repo.ErrInvalid):
				writeError(w, http.StatusBadRequest, "invalid_input", "Invalid preset parameters")
			default:
				writeError(w, http.StatusInternalServerError, "db_error", "Failed to update preset")
			}
			return
		}
		writeJSON(w, http.StatusOK, preset)

	case http.MethodDelete:
		err := s.store.DeletePreset(id, user.UserID, user.IsAdmin)
		if err != nil {
			switch {
			case errors.Is(err, repo.ErrNotFound):
				writeError(w, http.StatusNotFound, "not_found", "Preset not found")
			case errors.Is(err, repo.ErrForbidden):
				writeError(w, http.StatusForbidden, "forbidden", "No permission to delete this preset")
			default:
				writeError(w, http.StatusInternalServerError, "db_error", "Failed to delete preset")
			}
			return
		}
		writeJSON(w, http.StatusOK, map[string]any{"ok": true})

	default:
		writeError(w, http.StatusMethodNotAllowed, "method_not_allowed", "Method not allowed")
	}
}
