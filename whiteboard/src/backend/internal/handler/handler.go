package handler

import (
	"database/sql"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"strings"

	"github.com/dootask/whiteboard/internal/auth"
	"github.com/dootask/whiteboard/internal/config"
	"github.com/dootask/whiteboard/internal/db"
	"github.com/dootask/whiteboard/internal/hub"
	"github.com/dootask/whiteboard/internal/model"
	"github.com/dootask/whiteboard/internal/static"
)

const maxJSONBodyBytes = 20 << 20 // 20 MB for rich scenes with embedded files

type Server struct {
	cfg    *config.Config
	store  *db.Store
	auth   *auth.Authenticator
	hub    *hub.Hub
	static *static.Handler
	mux    *http.ServeMux
}

func NewServer(cfg *config.Config, store *db.Store, authenticator *auth.Authenticator, h *hub.Hub, staticHandler *static.Handler) *Server {
	s := &Server{
		cfg:    cfg,
		store:  store,
		auth:   authenticator,
		hub:    h,
		static: staticHandler,
		mux:    http.NewServeMux(),
	}
	s.registerRoutes()
	return s
}

func (s *Server) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	s.mux.ServeHTTP(w, r)
}

func (s *Server) registerRoutes() {
	// Public / unauthenticated endpoints
	s.mux.HandleFunc("GET /api/health", s.handleHealth)
	s.mux.HandleFunc("GET /api/public/boards/{token}", s.handleGetPublicBoard)
	s.mux.HandleFunc("POST /api/public/boards/{token}/verify", s.handleVerifyPublicPasscode)
	s.mux.HandleFunc("GET /api/public/boards/{token}/comments", s.handleListPublicComments)
	s.mux.HandleFunc("POST /api/public/boards/{token}/comments", s.handleCreatePublicComment)
	s.mux.HandleFunc("PUT /api/public/boards/{token}/scene", s.handleSavePublicScene)

	// WebSocket rooms (authenticated internal & external guest)
	s.mux.HandleFunc("GET /ws/boards/{id}", s.handleBoardWS)
	s.mux.HandleFunc("GET /ws/public/boards/{token}", s.handlePublicBoardWS)

	// Authenticated REST endpoints
	s.mux.HandleFunc("GET /api/me", s.requireAuth(s.handleMe))

	s.mux.HandleFunc("GET /api/spaces", s.requireAuth(s.handleListSpaces))
	s.mux.HandleFunc("POST /api/spaces", s.requireAuth(s.handleCreateSpace))
	s.mux.HandleFunc("PATCH /api/spaces/{id}", s.requireAuth(s.handleUpdateSpace))
	s.mux.HandleFunc("DELETE /api/spaces/{id}", s.requireAuth(s.handleDeleteSpace))

	s.mux.HandleFunc("GET /api/templates", s.requireAuth(s.handleListTemplates))
	s.mux.HandleFunc("POST /api/templates", s.requireAuth(s.handleCreateTemplate))
	s.mux.HandleFunc("DELETE /api/templates/{id}", s.requireAuth(s.handleDeleteTemplate))

	s.mux.HandleFunc("GET /api/boards", s.requireAuth(s.handleListBoards))
	s.mux.HandleFunc("POST /api/boards", s.requireAuth(s.handleCreateBoard))
	s.mux.HandleFunc("GET /api/boards/{id}", s.requireAuth(s.handleGetBoard))
	s.mux.HandleFunc("PATCH /api/boards/{id}", s.requireAuth(s.handleUpdateBoard))
	s.mux.HandleFunc("DELETE /api/boards/{id}", s.requireAuth(s.handleDeleteBoard))
	s.mux.HandleFunc("POST /api/boards/{id}/duplicate", s.requireAuth(s.handleDuplicateBoard))
	s.mux.HandleFunc("POST /api/boards/{id}/restore", s.requireAuth(s.handleRestoreBoard))
	s.mux.HandleFunc("DELETE /api/boards/{id}/permanent", s.requireAuth(s.handlePermanentDeleteBoard))
	s.mux.HandleFunc("PUT /api/boards/{id}/scene", s.requireAuth(s.handleSaveBoardScene))
	s.mux.HandleFunc("PATCH /api/boards/{id}/share", s.requireAuth(s.handleUpdateBoardShare))

	s.mux.HandleFunc("GET /api/boards/{id}/snapshots", s.requireAuth(s.handleListSnapshots))
	s.mux.HandleFunc("POST /api/boards/{id}/snapshots", s.requireAuth(s.handleCreateSnapshot))
	s.mux.HandleFunc("POST /api/boards/{id}/snapshots/{snapshotId}/restore", s.requireAuth(s.handleRestoreSnapshot))

	s.mux.HandleFunc("GET /api/boards/{id}/comments", s.requireAuth(s.handleListComments))
	s.mux.HandleFunc("POST /api/boards/{id}/comments", s.requireAuth(s.handleCreateComment))
	s.mux.HandleFunc("DELETE /api/boards/{id}/comments/{commentId}", s.requireAuth(s.handleDeleteComment))

	// Static SPA fallback
	s.mux.Handle("/", s.static)
}

func (s *Server) requireAuth(next http.HandlerFunc) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		user, err := s.auth.ResolveRequest(r)
		if err != nil || user == nil {
			writeError(w, http.StatusUnauthorized, "Authentication required")
			return
		}
		next(w, r.WithContext(auth.WithUser(r.Context(), user)))
	}
}

func writeJSON(w http.ResponseWriter, status int, payload any) {
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.Header().Set("Cache-Control", "no-store")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(payload)
}

func writeError(w http.ResponseWriter, status int, msg string) {
	writeJSON(w, status, map[string]any{
		"error": msg,
	})
}

func decodeJSON(w http.ResponseWriter, r *http.Request, dst any) error {
	r.Body = http.MaxBytesReader(w, r.Body, maxJSONBodyBytes)
	dec := json.NewDecoder(r.Body)
	if err := dec.Decode(dst); err != nil {
		if errors.Is(err, io.EOF) {
			return nil
		}
		return err
	}
	return nil
}

// ---- System ----

func (s *Server) handleHealth(w http.ResponseWriter, _ *http.Request) {
	writeJSON(w, http.StatusOK, map[string]any{
		"status":      "ok",
		"version":     s.cfg.Version,
		"journalMode": s.store.JournalMode(),
	})
}

func (s *Server) handleMe(w http.ResponseWriter, r *http.Request) {
	user := auth.UserFromContext(r.Context())
	writeJSON(w, http.StatusOK, map[string]any{
		"user": user,
	})
}

// ---- Spaces ----

func (s *Server) handleListSpaces(w http.ResponseWriter, _ *http.Request) {
	spaces, err := s.store.ListSpaces()
	if err != nil {
		writeError(w, http.StatusInternalServerError, "Failed to load spaces")
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"spaces":     spaces,
		"trashCount": s.store.CountTrash(),
	})
}

func (s *Server) handleCreateSpace(w http.ResponseWriter, r *http.Request) {
	var body struct {
		Name        string `json:"name"`
		Description string `json:"description"`
		Color       string `json:"color"`
	}
	if err := decodeJSON(w, r, &body); err != nil {
		writeError(w, http.StatusBadRequest, "Invalid request body")
		return
	}
	if strings.TrimSpace(body.Name) == "" {
		writeError(w, http.StatusBadRequest, "Space name is required")
		return
	}
	user := auth.UserFromContext(r.Context())
	sp, err := s.store.CreateSpace(body.Name, body.Description, body.Color, user)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "Failed to create space")
		return
	}
	writeJSON(w, http.StatusCreated, map[string]any{"space": sp})
}

func (s *Server) handleUpdateSpace(w http.ResponseWriter, r *http.Request) {
	id := r.PathValue("id")
	var body struct {
		Name        *string `json:"name"`
		Description *string `json:"description"`
		Color       *string `json:"color"`
	}
	if err := decodeJSON(w, r, &body); err != nil {
		writeError(w, http.StatusBadRequest, "Invalid request body")
		return
	}
	sp, err := s.store.UpdateSpace(id, body.Name, body.Description, body.Color)
	if errors.Is(err, sql.ErrNoRows) {
		writeError(w, http.StatusNotFound, "Space not found")
		return
	}
	if err != nil {
		writeError(w, http.StatusInternalServerError, "Failed to update space")
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"space": sp})
}

func (s *Server) handleDeleteSpace(w http.ResponseWriter, r *http.Request) {
	id := r.PathValue("id")
	err := s.store.DeleteSpace(id)
	if errors.Is(err, sql.ErrNoRows) {
		writeError(w, http.StatusNotFound, "Space not found")
		return
	}
	if err != nil {
		writeError(w, http.StatusInternalServerError, "Failed to delete space")
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"deleted": true})
}

// ---- Templates ----

func (s *Server) handleListTemplates(w http.ResponseWriter, r *http.Request) {
	user := auth.UserFromContext(r.Context())
	builtIn := db.BuiltInTemplates()
	custom, err := s.store.ListCustomTemplates(user)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "Failed to load templates")
		return
	}
	all := make([]model.TemplateItem, 0, len(builtIn)+len(custom))
	all = append(all, builtIn...)
	all = append(all, custom...)
	writeJSON(w, http.StatusOK, map[string]any{
		"templates": all,
		"builtIn":   builtIn,
		"custom":    custom,
	})
}

func (s *Server) handleCreateTemplate(w http.ResponseWriter, r *http.Request) {
	var body struct {
		Name          string          `json:"name"`
		Description   string          `json:"description"`
		Category      string          `json:"category"`
		Scope         string          `json:"scope"`
		SourceBoardID string          `json:"sourceBoardId"`
		Elements      json.RawMessage `json:"elements"`
	}
	if err := decodeJSON(w, r, &body); err != nil {
		writeError(w, http.StatusBadRequest, "Invalid request body")
		return
	}
	if strings.TrimSpace(body.Name) == "" {
		writeError(w, http.StatusBadRequest, "Template name is required")
		return
	}
	user := auth.UserFromContext(r.Context())
	item, err := s.store.CreateCustomTemplate(
		body.Name, body.Description, body.Category, body.Scope,
		body.SourceBoardID, body.Elements, user,
	)
	if errors.Is(err, sql.ErrNoRows) {
		writeError(w, http.StatusNotFound, "Source board not found")
		return
	}
	if err != nil {
		writeError(w, http.StatusInternalServerError, "Failed to save template")
		return
	}
	writeJSON(w, http.StatusCreated, map[string]any{"template": item})
}

func (s *Server) handleDeleteTemplate(w http.ResponseWriter, r *http.Request) {
	id := r.PathValue("id")
	user := auth.UserFromContext(r.Context())
	item, err := s.store.GetCustomTemplate(id)
	if errors.Is(err, sql.ErrNoRows) {
		writeError(w, http.StatusNotFound, "Template not found")
		return
	}
	if err != nil {
		writeError(w, http.StatusInternalServerError, "Failed to load template")
		return
	}
	if item.CreatedBy != user.ID && !user.IsAdmin {
		writeError(w, http.StatusForbidden, "Permission denied")
		return
	}
	if err := s.store.DeleteCustomTemplate(id); err != nil {
		writeError(w, http.StatusInternalServerError, "Failed to delete template")
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"deleted": true})
}

// ---- Boards ----

func (s *Server) handleListBoards(w http.ResponseWriter, r *http.Request) {
	q := r.URL.Query()
	spaceID := strings.TrimSpace(q.Get("spaceId"))
	search := strings.TrimSpace(q.Get("search"))
	starred := q.Get("starred") == "true" || q.Get("starred") == "1"
	trash := q.Get("trash") == "true" || q.Get("trash") == "1"
	user := auth.UserFromContext(r.Context())

	boards, err := s.store.ListBoards(spaceID, search, starred, trash, user)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "Failed to load boards")
		return
	}
	counts := s.hub.OnlineCounts()
	for i := range boards {
		boards[i].OnlineCount = counts[boards[i].ID]
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"boards":     boards,
		"trashCount": s.store.CountTrash(),
	})
}

func (s *Server) handleCreateBoard(w http.ResponseWriter, r *http.Request) {
	var body struct {
		Title            string  `json:"title"`
		Description      string  `json:"description"`
		SpaceID          string  `json:"spaceId"`
		Template         string  `json:"template"`
		CustomTemplateID string  `json:"customTemplateId"`
		AccessMode       string  `json:"accessMode"`
		EditorIDs        []int64 `json:"editorIds"`
	}
	if err := decodeJSON(w, r, &body); err != nil {
		writeError(w, http.StatusBadRequest, "Invalid request body")
		return
	}
	if strings.TrimSpace(body.Title) == "" {
		writeError(w, http.StatusBadRequest, "Board title is required")
		return
	}
	user := auth.UserFromContext(r.Context())
	board, err := s.store.CreateBoard(
		body.Title, body.Description, body.SpaceID, body.Template,
		body.CustomTemplateID, body.AccessMode, body.EditorIDs, user,
	)
	if errors.Is(err, sql.ErrNoRows) {
		writeError(w, http.StatusNotFound, "Custom template not found")
		return
	}
	if err != nil {
		writeError(w, http.StatusInternalServerError, "Failed to create board")
		return
	}
	board.OnlineCount = s.hub.OnlineCount(board.ID)
	writeJSON(w, http.StatusCreated, map[string]any{"board": board})
}

func (s *Server) handleGetBoard(w http.ResponseWriter, r *http.Request) {
	id := r.PathValue("id")
	user := auth.UserFromContext(r.Context())
	board, err := s.store.GetBoard(id, user)
	if errors.Is(err, sql.ErrNoRows) {
		writeError(w, http.StatusNotFound, "Board not found")
		return
	}
	if err != nil {
		writeError(w, http.StatusInternalServerError, "Failed to load board")
		return
	}
	board.OnlineCount = s.hub.OnlineCount(board.ID)
	writeJSON(w, http.StatusOK, map[string]any{"board": board})
}

func (s *Server) handleUpdateBoard(w http.ResponseWriter, r *http.Request) {
	id := r.PathValue("id")
	user := auth.UserFromContext(r.Context())
	existing, err := s.store.GetBoard(id, user)
	if errors.Is(err, sql.ErrNoRows) {
		writeError(w, http.StatusNotFound, "Board not found")
		return
	}
	if err != nil {
		writeError(w, http.StatusInternalServerError, "Failed to load board")
		return
	}

	var body struct {
		Title       *string  `json:"title"`
		Description *string  `json:"description"`
		SpaceID     *string  `json:"spaceId"`
		Starred     *bool    `json:"starred"`
		AccessMode  *string  `json:"accessMode"`
		EditorIDs   *[]int64 `json:"editorIds"`
	}
	if err := decodeJSON(w, r, &body); err != nil {
		writeError(w, http.StatusBadRequest, "Invalid request body")
		return
	}

	changingPerms := body.AccessMode != nil || body.EditorIDs != nil
	changingMeta := body.Title != nil || body.Description != nil || body.SpaceID != nil
	if changingPerms && !db.CanManageBoard(&existing.BoardSummary, user) {
		writeError(w, http.StatusForbidden, "Only board owner or administrator can change permissions")
		return
	}
	if changingMeta && !db.CanEditBoard(&existing.BoardSummary, user) {
		writeError(w, http.StatusForbidden, "Board is read-only for your account")
		return
	}

	board, err := s.store.UpdateBoardMeta(id, body.Title, body.Description, body.SpaceID, body.Starred, body.AccessMode, body.EditorIDs, user)
	if errors.Is(err, sql.ErrNoRows) {
		writeError(w, http.StatusNotFound, "Board not found")
		return
	}
	if err != nil {
		writeError(w, http.StatusInternalServerError, "Failed to update board")
		return
	}
	board.OnlineCount = s.hub.OnlineCount(board.ID)
	writeJSON(w, http.StatusOK, map[string]any{"board": board})
}

func (s *Server) handleDuplicateBoard(w http.ResponseWriter, r *http.Request) {
	id := r.PathValue("id")
	var body struct {
		Title string `json:"title"`
	}
	_ = decodeJSON(w, r, &body)
	user := auth.UserFromContext(r.Context())
	board, err := s.store.DuplicateBoard(id, body.Title, user)
	if errors.Is(err, sql.ErrNoRows) {
		writeError(w, http.StatusNotFound, "Board not found")
		return
	}
	if err != nil {
		writeError(w, http.StatusInternalServerError, "Failed to duplicate board")
		return
	}
	writeJSON(w, http.StatusCreated, map[string]any{"board": board})
}

func (s *Server) handleSaveBoardScene(w http.ResponseWriter, r *http.Request) {
	id := r.PathValue("id")
	user := auth.UserFromContext(r.Context())
	existing, err := s.store.GetBoard(id, user)
	if errors.Is(err, sql.ErrNoRows) {
		writeError(w, http.StatusNotFound, "Board not found")
		return
	}
	if err != nil {
		writeError(w, http.StatusInternalServerError, "Failed to load board")
		return
	}
	if !db.CanEditBoard(&existing.BoardSummary, user) {
		writeError(w, http.StatusForbidden, "Board is read-only for your account")
		return
	}

	var body struct {
		Elements json.RawMessage `json:"elements"`
		AppState json.RawMessage `json:"appState"`
		Files    json.RawMessage `json:"files"`
	}
	if err := decodeJSON(w, r, &body); err != nil {
		writeError(w, http.StatusBadRequest, "Invalid scene payload")
		return
	}
	if len(body.Elements) == 0 {
		writeError(w, http.StatusBadRequest, "Elements are required")
		return
	}
	board, err := s.store.SaveBoardScene(id, body.Elements, body.AppState, body.Files, user)
	if errors.Is(err, sql.ErrNoRows) {
		writeError(w, http.StatusNotFound, "Board not found")
		return
	}
	if err != nil {
		writeError(w, http.StatusInternalServerError, "Failed to save board scene")
		return
	}
	board.OnlineCount = s.hub.OnlineCount(board.ID)
	writeJSON(w, http.StatusOK, map[string]any{
		"board": map[string]any{
			"id":           board.ID,
			"version":      board.Version,
			"elementCount": board.ElementCount,
			"updatedAt":    board.UpdatedAt,
		},
	})
}

func (s *Server) handleUpdateBoardShare(w http.ResponseWriter, r *http.Request) {
	id := r.PathValue("id")
	user := auth.UserFromContext(r.Context())
	existing, err := s.store.GetBoard(id, user)
	if errors.Is(err, sql.ErrNoRows) {
		writeError(w, http.StatusNotFound, "Board not found")
		return
	}
	if err != nil {
		writeError(w, http.StatusInternalServerError, "Failed to load board")
		return
	}
	if !db.CanEditBoard(&existing.BoardSummary, user) {
		writeError(w, http.StatusForbidden, "Permission denied")
		return
	}

	var body struct {
		Enabled    *bool   `json:"enabled"`
		Mode       *string `json:"mode"`
		Password   *string `json:"password"`
		ResetToken bool    `json:"resetToken"`
	}
	if err := decodeJSON(w, r, &body); err != nil {
		writeError(w, http.StatusBadRequest, "Invalid request body")
		return
	}
	board, err := s.store.UpdateBoardShare(id, body.Enabled, body.Mode, body.Password, body.ResetToken, user)
	if errors.Is(err, sql.ErrNoRows) {
		writeError(w, http.StatusNotFound, "Board not found")
		return
	}
	if err != nil {
		writeError(w, http.StatusInternalServerError, "Failed to update share settings")
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"shareEnabled":     board.ShareEnabled,
		"shareToken":       board.ShareToken,
		"shareMode":        board.ShareMode,
		"shareHasPassword": board.ShareHasPassword,
		"updatedAt":        board.UpdatedAt,
	})
}

func (s *Server) handleDeleteBoard(w http.ResponseWriter, r *http.Request) {
	id := r.PathValue("id")
	user := auth.UserFromContext(r.Context())
	existing, err := s.store.GetBoard(id, user)
	if errors.Is(err, sql.ErrNoRows) {
		writeError(w, http.StatusNotFound, "Board not found")
		return
	}
	if err != nil {
		writeError(w, http.StatusInternalServerError, "Failed to load board")
		return
	}
	if !db.CanManageBoard(&existing.BoardSummary, user) && !db.CanEditBoard(&existing.BoardSummary, user) {
		writeError(w, http.StatusForbidden, "Permission denied")
		return
	}
	if err := s.store.SoftDeleteBoard(id, user); err != nil {
		writeError(w, http.StatusInternalServerError, "Failed to move board to recycle bin")
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"deleted": true, "softDeleted": true})
}

func (s *Server) handleRestoreBoard(w http.ResponseWriter, r *http.Request) {
	id := r.PathValue("id")
	user := auth.UserFromContext(r.Context())
	existing, err := s.store.GetBoardIncludingDeleted(id, user)
	if errors.Is(err, sql.ErrNoRows) {
		writeError(w, http.StatusNotFound, "Board not found")
		return
	}
	if err != nil {
		writeError(w, http.StatusInternalServerError, "Failed to load board")
		return
	}
	if !db.CanManageBoard(&existing.BoardSummary, user) && !db.CanEditBoard(&existing.BoardSummary, user) {
		writeError(w, http.StatusForbidden, "Permission denied")
		return
	}
	board, err := s.store.RestoreBoard(id, user)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "Failed to restore board")
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"board": board})
}

func (s *Server) handlePermanentDeleteBoard(w http.ResponseWriter, r *http.Request) {
	id := r.PathValue("id")
	user := auth.UserFromContext(r.Context())
	existing, err := s.store.GetBoardIncludingDeleted(id, user)
	if errors.Is(err, sql.ErrNoRows) {
		writeError(w, http.StatusNotFound, "Board not found")
		return
	}
	if err != nil {
		writeError(w, http.StatusInternalServerError, "Failed to load board")
		return
	}
	if !db.CanManageBoard(&existing.BoardSummary, user) && !db.CanEditBoard(&existing.BoardSummary, user) {
		writeError(w, http.StatusForbidden, "Permission denied")
		return
	}
	if err := s.store.PermanentDeleteBoard(id); err != nil {
		writeError(w, http.StatusInternalServerError, "Failed to permanently delete board")
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"deleted": true, "permanent": true})
}

// ---- Snapshots ----

func (s *Server) handleListSnapshots(w http.ResponseWriter, r *http.Request) {
	id := r.PathValue("id")
	user := auth.UserFromContext(r.Context())
	if _, err := s.store.GetBoard(id, user); errors.Is(err, sql.ErrNoRows) {
		writeError(w, http.StatusNotFound, "Board not found")
		return
	}
	list, err := s.store.ListSnapshots(id)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "Failed to load snapshots")
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"snapshots": list})
}

func (s *Server) handleCreateSnapshot(w http.ResponseWriter, r *http.Request) {
	id := r.PathValue("id")
	user := auth.UserFromContext(r.Context())
	existing, err := s.store.GetBoard(id, user)
	if errors.Is(err, sql.ErrNoRows) {
		writeError(w, http.StatusNotFound, "Board not found")
		return
	}
	if err != nil {
		writeError(w, http.StatusInternalServerError, "Failed to load board")
		return
	}
	if !db.CanEditBoard(&existing.BoardSummary, user) {
		writeError(w, http.StatusForbidden, "Board is read-only for your account")
		return
	}
	var body struct {
		Label string `json:"label"`
	}
	if err := decodeJSON(w, r, &body); err != nil {
		writeError(w, http.StatusBadRequest, "Invalid request body")
		return
	}
	snap, err := s.store.CreateManualSnapshot(id, body.Label, user)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "Failed to create snapshot")
		return
	}
	writeJSON(w, http.StatusCreated, map[string]any{"snapshot": snap})
}

func (s *Server) handleRestoreSnapshot(w http.ResponseWriter, r *http.Request) {
	id := r.PathValue("id")
	snapshotID := r.PathValue("snapshotId")
	user := auth.UserFromContext(r.Context())

	existing, err := s.store.GetBoard(id, user)
	if errors.Is(err, sql.ErrNoRows) {
		writeError(w, http.StatusNotFound, "Board not found")
		return
	}
	if err != nil {
		writeError(w, http.StatusInternalServerError, "Failed to load board")
		return
	}
	if !db.CanEditBoard(&existing.BoardSummary, user) {
		writeError(w, http.StatusForbidden, "Board is read-only for your account")
		return
	}

	board, err := s.store.RestoreSnapshot(id, snapshotID, user)
	if errors.Is(err, sql.ErrNoRows) {
		writeError(w, http.StatusNotFound, "Snapshot not found")
		return
	}
	if err != nil {
		writeError(w, http.StatusInternalServerError, "Failed to restore snapshot")
		return
	}

	s.hub.BroadcastRestore(board)
	board.OnlineCount = s.hub.OnlineCount(board.ID)
	writeJSON(w, http.StatusOK, map[string]any{"board": board})
}

// ---- Comments ----

func (s *Server) handleListComments(w http.ResponseWriter, r *http.Request) {
	id := r.PathValue("id")
	user := auth.UserFromContext(r.Context())
	if _, err := s.store.GetBoard(id, user); errors.Is(err, sql.ErrNoRows) {
		writeError(w, http.StatusNotFound, "Board not found")
		return
	}
	list, err := s.store.ListComments(id)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "Failed to load comments")
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"comments": list})
}

func (s *Server) handleCreateComment(w http.ResponseWriter, r *http.Request) {
	id := r.PathValue("id")
	var body struct {
		Content string `json:"content"`
	}
	if err := decodeJSON(w, r, &body); err != nil {
		writeError(w, http.StatusBadRequest, "Invalid request body")
		return
	}
	if strings.TrimSpace(body.Content) == "" {
		writeError(w, http.StatusBadRequest, "Comment content is required")
		return
	}
	user := auth.UserFromContext(r.Context())
	comment, err := s.store.CreateComment(id, body.Content, user)
	if errors.Is(err, sql.ErrNoRows) {
		writeError(w, http.StatusNotFound, "Board not found")
		return
	}
	if err != nil {
		writeError(w, http.StatusInternalServerError, "Failed to post comment")
		return
	}
	writeJSON(w, http.StatusCreated, map[string]any{"comment": comment})
}

func (s *Server) handleDeleteComment(w http.ResponseWriter, r *http.Request) {
	id := r.PathValue("id")
	commentID := r.PathValue("commentId")
	user := auth.UserFromContext(r.Context())

	comment, err := s.store.GetComment(id, commentID)
	if errors.Is(err, sql.ErrNoRows) {
		writeError(w, http.StatusNotFound, "Comment not found")
		return
	}
	if err != nil {
		writeError(w, http.StatusInternalServerError, "Failed to load comment")
		return
	}
	if comment.UserID != user.ID && !user.IsAdmin {
		writeError(w, http.StatusForbidden, "Permission denied")
		return
	}
	if err := s.store.DeleteComment(id, commentID); err != nil {
		writeError(w, http.StatusInternalServerError, "Failed to delete comment")
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"deleted": true})
}

// ---- Public Share & Guest Collaboration ----

func (s *Server) isGuestAuthorized(board *model.BoardDetail, r *http.Request) bool {
	if board.SharePasswordHash == "" {
		return true
	}
	ticket := strings.TrimSpace(r.Header.Get("X-Share-Ticket"))
	if ticket != "" && s.store.VerifyGuestTicket(board, ticket) {
		return true
	}
	pass := strings.TrimSpace(r.Header.Get("X-Share-Pass"))
	if pass != "" && db.VerifyPasscode(board.SharePasswordHash, pass) {
		return true
	}
	return false
}

func (s *Server) handleGetPublicBoard(w http.ResponseWriter, r *http.Request) {
	token := r.PathValue("token")
	board, err := s.store.GetPublicBoardRecordByToken(token)
	if errors.Is(err, sql.ErrNoRows) {
		writeError(w, http.StatusNotFound, "Shared whiteboard not found or sharing is disabled")
		return
	}
	if err != nil {
		writeError(w, http.StatusInternalServerError, "Failed to load shared whiteboard")
		return
	}

	if !s.isGuestAuthorized(board, r) {
		writeJSON(w, http.StatusOK, map[string]any{
			"board": model.PublicBoard{
				ID:               board.ID,
				Title:            board.Title,
				ShareMode:        board.ShareMode,
				RequiresPassword: true,
			},
		})
		return
	}

	writeJSON(w, http.StatusOK, map[string]any{
		"board": model.PublicBoard{
			ID:               board.ID,
			Title:            board.Title,
			Description:      board.Description,
			ShareMode:        board.ShareMode,
			RequiresPassword: false,
			Elements:         board.Elements,
			AppState:         board.AppState,
			Files:            board.Files,
			UpdatedAt:        board.UpdatedAt,
		},
	})
}

func (s *Server) handleVerifyPublicPasscode(w http.ResponseWriter, r *http.Request) {
	token := r.PathValue("token")
	board, err := s.store.GetPublicBoardRecordByToken(token)
	if errors.Is(err, sql.ErrNoRows) {
		writeError(w, http.StatusNotFound, "Shared whiteboard not found or sharing is disabled")
		return
	}
	if err != nil {
		writeError(w, http.StatusInternalServerError, "Failed to load shared whiteboard")
		return
	}

	var body struct {
		Password string `json:"password"`
	}
	if err := decodeJSON(w, r, &body); err != nil {
		writeError(w, http.StatusBadRequest, "Invalid request body")
		return
	}
	if !db.VerifyPasscode(board.SharePasswordHash, body.Password) {
		writeError(w, http.StatusForbidden, "Invalid passcode")
		return
	}
	ticket := s.store.SignGuestTicket(board)
	writeJSON(w, http.StatusOK, map[string]any{
		"verified": true,
		"ticket":   ticket,
	})
}

func (s *Server) handleListPublicComments(w http.ResponseWriter, r *http.Request) {
	token := r.PathValue("token")
	board, err := s.store.GetPublicBoardRecordByToken(token)
	if errors.Is(err, sql.ErrNoRows) {
		writeError(w, http.StatusNotFound, "Shared whiteboard not found")
		return
	}
	if err != nil {
		writeError(w, http.StatusInternalServerError, "Failed to load shared whiteboard")
		return
	}
	if !s.isGuestAuthorized(board, r) {
		writeError(w, http.StatusForbidden, "Passcode required")
		return
	}
	if board.ShareMode != "comment" && board.ShareMode != "edit" {
		writeError(w, http.StatusForbidden, "Comments are disabled for this share link")
		return
	}
	list, err := s.store.ListComments(board.ID)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "Failed to load comments")
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"comments": list})
}

func (s *Server) handleCreatePublicComment(w http.ResponseWriter, r *http.Request) {
	token := r.PathValue("token")
	board, err := s.store.GetPublicBoardRecordByToken(token)
	if errors.Is(err, sql.ErrNoRows) {
		writeError(w, http.StatusNotFound, "Shared whiteboard not found")
		return
	}
	if err != nil {
		writeError(w, http.StatusInternalServerError, "Failed to load shared whiteboard")
		return
	}
	if !s.isGuestAuthorized(board, r) {
		writeError(w, http.StatusForbidden, "Passcode required")
		return
	}
	if board.ShareMode != "comment" && board.ShareMode != "edit" {
		writeError(w, http.StatusForbidden, "Comments are disabled for this share link")
		return
	}

	var body struct {
		GuestName string `json:"guestName"`
		Content   string `json:"content"`
	}
	if err := decodeJSON(w, r, &body); err != nil {
		writeError(w, http.StatusBadRequest, "Invalid request body")
		return
	}
	if strings.TrimSpace(body.Content) == "" {
		writeError(w, http.StatusBadRequest, "Comment content is required")
		return
	}
	guestName := strings.TrimSpace(body.GuestName)
	if guestName == "" {
		guestName = "Guest"
	}
	guestUser := &model.User{ID: 0, Nickname: guestName}
	comment, err := s.store.CreateComment(board.ID, body.Content, guestUser)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "Failed to post comment")
		return
	}
	writeJSON(w, http.StatusCreated, map[string]any{"comment": comment})
}

func (s *Server) handleSavePublicScene(w http.ResponseWriter, r *http.Request) {
	token := r.PathValue("token")
	board, err := s.store.GetPublicBoardRecordByToken(token)
	if errors.Is(err, sql.ErrNoRows) {
		writeError(w, http.StatusNotFound, "Shared whiteboard not found")
		return
	}
	if err != nil {
		writeError(w, http.StatusInternalServerError, "Failed to load shared whiteboard")
		return
	}
	if !s.isGuestAuthorized(board, r) {
		writeError(w, http.StatusForbidden, "Passcode required")
		return
	}
	if board.ShareMode != "edit" {
		writeError(w, http.StatusForbidden, "Editing is disabled for this share link")
		return
	}

	var body struct {
		GuestName string          `json:"guestName"`
		Elements  json.RawMessage `json:"elements"`
		AppState  json.RawMessage `json:"appState"`
		Files     json.RawMessage `json:"files"`
	}
	if err := decodeJSON(w, r, &body); err != nil {
		writeError(w, http.StatusBadRequest, "Invalid scene payload")
		return
	}
	if len(body.Elements) == 0 {
		writeError(w, http.StatusBadRequest, "Elements are required")
		return
	}
	guestName := strings.TrimSpace(body.GuestName)
	if guestName == "" {
		guestName = "Guest"
	}
	guestUser := &model.User{ID: 0, Nickname: guestName}
	saved, err := s.store.SaveBoardScene(board.ID, body.Elements, body.AppState, body.Files, guestUser)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "Failed to save board scene")
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"board": map[string]any{
			"id":           saved.ID,
			"version":      saved.Version,
			"elementCount": saved.ElementCount,
			"updatedAt":    saved.UpdatedAt,
		},
	})
}

// ---- WebSocket ----

func (s *Server) handleBoardWS(w http.ResponseWriter, r *http.Request) {
	id := r.PathValue("id")
	board, err := s.store.GetBoard(id, &model.User{})
	if err != nil {
		http.Error(w, "Board not found", http.StatusNotFound)
		return
	}
	s.hub.ServeWS(w, r, id, func(u *model.User) bool {
		latest, err := s.store.GetBoard(id, u)
		if err != nil {
			return db.CanEditBoard(&board.BoardSummary, u)
		}
		return latest.CanEdit
	})
}

func (s *Server) handlePublicBoardWS(w http.ResponseWriter, r *http.Request) {
	token := r.PathValue("token")
	board, err := s.store.GetPublicBoardRecordByToken(token)
	if err != nil {
		http.Error(w, "Shared board not found", http.StatusNotFound)
		return
	}
	s.hub.ServeGuestWS(w, r, board, func(ticket, passcode string) bool {
		if board.SharePasswordHash == "" {
			return true
		}
		if ticket != "" && s.store.VerifyGuestTicket(board, ticket) {
			return true
		}
		if passcode != "" && db.VerifyPasscode(board.SharePasswordHash, passcode) {
			return true
		}
		return false
	})
}
