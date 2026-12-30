package httpapi

import (
	"crypto/rand"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"mime"
	"net/http"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"time"

	"dootask-api-lab/internal/auth"
	"dootask-api-lab/internal/forwarder"
	"dootask-api-lab/internal/importer"
	"dootask-api-lab/internal/mockengine"
	"dootask-api-lab/internal/redact"
	"dootask-api-lab/internal/store"
)

type Server struct {
	store       *store.Store
	auth        *auth.Authenticator
	rateLimiter *mockengine.RateLimiter
	staticDir   string
	version     string
	mux         *http.ServeMux
}

func NewServer(st *store.Store, authenticator *auth.Authenticator, staticDir, version string) *Server {
	s := &Server{
		store:       st,
		auth:        authenticator,
		rateLimiter: mockengine.NewRateLimiter(),
		staticDir:   staticDir,
		version:     version,
		mux:         http.NewServeMux(),
	}
	s.registerRoutes()
	return s
}

func (s *Server) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	// Route /mock/{namespace}/... directly to the isolated static Mock engine for ALL HTTP methods.
	if strings.HasPrefix(r.URL.Path, "/mock/") {
		s.handleMockDispatch(w, r)
		return
	}
	s.mux.ServeHTTP(w, r)
}

func (s *Server) registerRoutes() {
	// Health
	s.mux.HandleFunc("GET /api/health", s.handleHealth)

	// Read-Only AI & Workbench Overview (declared in openapi.yaml)
	s.mux.HandleFunc("GET /api/me", s.requireUser(s.handleMe))
	s.mux.HandleFunc("GET /api/dashboard", s.requireUser(s.handleDashboard))
	s.mux.HandleFunc("GET /api/collections", s.requireUser(s.handleListCollections))
	s.mux.HandleFunc("GET /api/requests/{id}/schema", s.requireUser(s.handleGetRequestSchema))
	s.mux.HandleFunc("POST /api/spec/compare", s.requireUser(s.handleCompareSpec))
	s.mux.HandleFunc("GET /api/mocks/coverage", s.requireUser(s.handleMockCoverage))

	// Collections & Folders
	s.mux.HandleFunc("POST /api/collections", s.requireUser(s.handleCreateCollection))
	s.mux.HandleFunc("GET /api/collections/{id}", s.requireUser(s.handleGetCollectionTree))
	s.mux.HandleFunc("PUT /api/collections/{id}", s.requireUser(s.handleUpdateCollection))
	s.mux.HandleFunc("POST /api/collections/{id}/status", s.requireUser(s.handleCollectionStatus))
	s.mux.HandleFunc("DELETE /api/collections/{id}", s.requireUser(s.handleDeleteCollection))
	s.mux.HandleFunc("GET /api/collections/{id}/export", s.requireUser(s.handleExportCollection))
	s.mux.HandleFunc("POST /api/collections/{id}/batch-move", s.requireUser(s.handleBatchMove))
	s.mux.HandleFunc("POST /api/collections/{id}/batch-rename-var", s.requireUser(s.handleBatchRenameVar))

	s.mux.HandleFunc("POST /api/collections/{id}/folders", s.requireUser(s.handleCreateFolder))
	s.mux.HandleFunc("PUT /api/folders/{id}", s.requireUser(s.handleUpdateFolder))
	s.mux.HandleFunc("DELETE /api/folders/{id}", s.requireUser(s.handleDeleteFolder))

	// Requests, Revisions, Examples & Redaction Preview
	s.mux.HandleFunc("POST /api/requests", s.requireUser(s.handleCreateRequest))
	s.mux.HandleFunc("GET /api/requests/{id}", s.requireUser(s.handleGetRequest))
	s.mux.HandleFunc("PUT /api/requests/{id}", s.requireUser(s.handleUpdateRequest))
	s.mux.HandleFunc("DELETE /api/requests/{id}", s.requireUser(s.handleDeleteRequest))
	s.mux.HandleFunc("POST /api/requests/{id}/duplicate", s.requireUser(s.handleDuplicateRequest))
	s.mux.HandleFunc("POST /api/requests/{id}/favorite", s.requireUser(s.handleToggleFavorite))
	s.mux.HandleFunc("GET /api/requests/{id}/revisions", s.requireUser(s.handleListRevisions))
	s.mux.HandleFunc("POST /api/requests/{id}/revisions/{revId}/restore", s.requireUser(s.handleRestoreRevision))
	s.mux.HandleFunc("GET /api/requests/{id}/examples", s.requireUser(s.handleListExamples))
	s.mux.HandleFunc("POST /api/requests/{id}/examples", s.requireUser(s.handleCreateExample))
	s.mux.HandleFunc("DELETE /api/examples/{id}", s.requireUser(s.handleDeleteExample))
	s.mux.HandleFunc("POST /api/redact/preview", s.requireUser(s.handleRedactPreview))

	// OpenAPI & Postman Importer
	s.mux.HandleFunc("POST /api/import/preview", s.requireUser(s.handleImportPreview))
	s.mux.HandleFunc("POST /api/import/apply", s.requireUser(s.handleImportApply))
	s.mux.HandleFunc("GET /api/import/runs", s.requireUser(s.handleListImportRuns))

	// Environments & Admin-Whitelisted Controlled Forwarder
	s.mux.HandleFunc("GET /api/environments", s.requireUser(s.handleListEnvironments))
	s.mux.HandleFunc("POST /api/environments", s.requireUser(s.handleUpsertEnvironment))
	s.mux.HandleFunc("PUT /api/environments/{id}", s.requireUser(s.handleUpsertEnvironment))
	s.mux.HandleFunc("DELETE /api/environments/{id}", s.requireUser(s.handleDeleteEnvironment))
	s.mux.HandleFunc("POST /api/forward", s.requireUser(s.handleForward))

	// Static Mock Management
	s.mux.HandleFunc("GET /api/mocks", s.requireUser(s.handleListMocks))
	s.mux.HandleFunc("POST /api/mocks", s.requireUser(s.handleCreateMock))
	s.mux.HandleFunc("PUT /api/mocks/{id}", s.requireUser(s.handleUpdateMock))
	s.mux.HandleFunc("POST /api/mocks/{id}/status", s.requireUser(s.handleMockStatus))
	s.mux.HandleFunc("DELETE /api/mocks/{id}", s.requireUser(s.handleDeleteMock))
	s.mux.HandleFunc("POST /api/mocks/from-example", s.requireUser(s.handleCreateMockFromExample))
	s.mux.HandleFunc("POST /api/mocks/check-conflict", s.requireUser(s.handleCheckMockConflict))
	s.mux.HandleFunc("POST /api/mocks/{id}/scenarios", s.requireUser(s.handleUpsertScenario))
	s.mux.HandleFunc("PUT /api/mocks/{id}/scenarios/{sid}", s.requireUser(s.handleUpsertScenario))
	s.mux.HandleFunc("DELETE /api/mocks/scenarios/{sid}", s.requireUser(s.handleDeleteScenario))

	// Personal History & Audit
	s.mux.HandleFunc("GET /api/history", s.requireUser(s.handleListHistory))
	s.mux.HandleFunc("POST /api/history", s.requireUser(s.handleRecordHistory))
	s.mux.HandleFunc("DELETE /api/history", s.requireUser(s.handleClearHistory))
	s.mux.HandleFunc("GET /api/audit", s.requireUser(s.handleListAudit))

	// Federated Unified Search
	s.mux.HandleFunc("GET /api/unified-search", s.requireUser(s.handleUnifiedSearch))

	// Static SPA with .br / .gz precompression
	s.mux.HandleFunc("/", s.handleStaticSPA)
}

func (s *Server) requireUser(fn func(http.ResponseWriter, *http.Request, *auth.User)) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		user, ok := s.auth.Authenticate(r)
		if !ok || user == nil {
			writeError(w, http.StatusUnauthorized, "unauthorized", "Authentication required")
			return
		}
		fn(w, r, user)
	}
}

func writeJSON(w http.ResponseWriter, status int, payload any) {
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(payload)
}

func writeError(w http.ResponseWriter, status int, code, message string) {
	writeJSON(w, status, map[string]any{
		"error":   code,
		"message": message,
	})
}

func decodeJSON(r *http.Request, dst any) error {
	defer r.Body.Close()
	return json.NewDecoder(io.LimitReader(r.Body, 8<<20)).Decode(dst)
}

func mapStoreError(w http.ResponseWriter, err error) {
	switch {
	case errors.Is(err, store.ErrNotFound):
		writeError(w, http.StatusNotFound, "not_found", err.Error())
	case errors.Is(err, store.ErrAlreadyExists), errors.Is(err, store.ErrConflict):
		writeError(w, http.StatusConflict, "conflict", err.Error())
	case errors.Is(err, store.ErrInvalidState):
		writeError(w, http.StatusConflict, "invalid_state", err.Error())
	case errors.Is(err, store.ErrValidation):
		writeError(w, http.StatusUnprocessableEntity, "validation_error", err.Error())
	default:
		writeError(w, http.StatusInternalServerError, "internal_error", err.Error())
	}
}

// --- Core & AI Read-Only Handlers ---

func (s *Server) handleHealth(w http.ResponseWriter, _ *http.Request) {
	writeJSON(w, http.StatusOK, map[string]any{
		"status":  "ok",
		"service": "api-lab",
		"version": s.version,
		"time":    store.NowUTC(),
	})
}

func (s *Server) handleMe(w http.ResponseWriter, _ *http.Request, user *auth.User) {
	envs, _ := s.store.ListEnvironments()
	if envs == nil {
		envs = make([]store.EnvSchema, 0)
	}
	dash, _ := s.store.GetDashboard()
	writeJSON(w, http.StatusOK, map[string]any{
		"user":         user,
		"environments": envs,
		"dashboard":    dash,
		"version":      s.version,
		"security": map[string]any{
			"defaultExecutionMode": "browser_direct",
			"personalSecretsTable": false,
			"maxResponseBytes":     forwarder.MaxResponseBytes,
			"maxForwardTimeoutMs":  forwarder.MaxTimeoutMS,
			"historyRetentionDays": 7,
			"historyMaxItems":      200,
		},
	})
}

func (s *Server) handleDashboard(w http.ResponseWriter, _ *http.Request, _ *auth.User) {
	dash, err := s.store.GetDashboard()
	if err != nil {
		mapStoreError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, dash)
}

func (s *Server) handleListCollections(w http.ResponseWriter, r *http.Request, _ *auth.User) {
	status := r.URL.Query().Get("status")
	q := r.URL.Query().Get("q")
	cols, err := s.store.ListCollections(status, q)
	if err != nil {
		mapStoreError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"items": cols})
}

func (s *Server) handleGetRequestSchema(w http.ResponseWriter, r *http.Request, _ *auth.User) {
	id := r.PathValue("id")
	req, err := s.store.GetRequest(id)
	if err != nil {
		mapStoreError(w, err)
		return
	}
	examples, err := s.store.ListExamples(id)
	if err != nil {
		mapStoreError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"request":  req,
		"examples": examples,
		"redacted": true,
	})
}

func (s *Server) handleCompareSpec(w http.ResponseWriter, r *http.Request, _ *auth.User) {
	var body struct {
		CollectionID string `json:"collectionId"`
		Format       string `json:"format"`
		Content      string `json:"content"`
	}
	if err := decodeJSON(r, &body); err != nil {
		writeError(w, http.StatusUnprocessableEntity, "invalid_json", err.Error())
		return
	}
	existing := s.loadExistingSummaries(body.CollectionID)
	parsed, err := importer.Parse(body.Format, body.Content, existing)
	if err != nil {
		if errors.Is(err, importer.ErrRemoteRefForbidden) {
			writeError(w, http.StatusUnprocessableEntity, "remote_ref_forbidden", err.Error())
			return
		}
		writeError(w, http.StatusUnprocessableEntity, "spec_parse_error", err.Error())
		return
	}
	writeJSON(w, http.StatusOK, parsed)
}

func (s *Server) handleMockCoverage(w http.ResponseWriter, r *http.Request, _ *auth.User) {
	collectionID := r.URL.Query().Get("collectionId")
	report, err := s.store.GetMockCoverage(collectionID)
	if err != nil {
		mapStoreError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, report)
}

// --- Collections & Folders ---

func (s *Server) handleCreateCollection(w http.ResponseWriter, r *http.Request, user *auth.User) {
	var body struct {
		Name          string   `json:"name"`
		Description   string   `json:"description"`
		Status        string   `json:"status"`
		SharedUserIDs []int    `json:"sharedUserIds"`
		SharedDeptIDs []string `json:"sharedDeptIds"`
	}
	if err := decodeJSON(r, &body); err != nil {
		writeError(w, http.StatusUnprocessableEntity, "invalid_json", err.Error())
		return
	}
	created, err := s.store.CreateCollection(store.Collection{
		Name:          body.Name,
		Description:   body.Description,
		Status:        body.Status,
		OwnerID:       user.UserID,
		OwnerName:     user.Nickname,
		SharedUserIDs: body.SharedUserIDs,
		SharedDeptIDs: body.SharedDeptIDs,
	})
	if err != nil {
		mapStoreError(w, err)
		return
	}
	writeJSON(w, http.StatusCreated, created)
}

func (s *Server) handleGetCollectionTree(w http.ResponseWriter, r *http.Request, _ *auth.User) {
	tree, err := s.store.GetCollectionTree(r.PathValue("id"))
	if err != nil {
		mapStoreError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, tree)
}

func (s *Server) handleUpdateCollection(w http.ResponseWriter, r *http.Request, user *auth.User) {
	var body struct {
		Name          string   `json:"name"`
		Description   string   `json:"description"`
		SharedUserIDs []int    `json:"sharedUserIds"`
		SharedDeptIDs []string `json:"sharedDeptIds"`
	}
	if err := decodeJSON(r, &body); err != nil {
		writeError(w, http.StatusUnprocessableEntity, "invalid_json", err.Error())
		return
	}
	updated, err := s.store.UpdateCollection(r.PathValue("id"), body.Name, body.Description, body.SharedUserIDs, body.SharedDeptIDs, user.UserID, user.Nickname)
	if err != nil {
		mapStoreError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, updated)
}

func (s *Server) handleCollectionStatus(w http.ResponseWriter, r *http.Request, user *auth.User) {
	var body struct {
		Status string `json:"status"`
	}
	if err := decodeJSON(r, &body); err != nil {
		writeError(w, http.StatusUnprocessableEntity, "invalid_json", err.Error())
		return
	}
	updated, err := s.store.TransitionCollectionStatus(r.PathValue("id"), body.Status, user.UserID, user.Nickname)
	if err != nil {
		mapStoreError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, updated)
}

func (s *Server) handleDeleteCollection(w http.ResponseWriter, r *http.Request, user *auth.User) {
	if err := s.store.DeleteCollection(r.PathValue("id"), user.UserID, user.Nickname); err != nil {
		mapStoreError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"deleted": true})
}

func (s *Server) handleExportCollection(w http.ResponseWriter, r *http.Request, _ *auth.User) {
	bundle, err := s.store.ExportCollection(r.PathValue("id"))
	if err != nil {
		mapStoreError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, bundle)
}

func (s *Server) handleBatchMove(w http.ResponseWriter, r *http.Request, user *auth.User) {
	var body struct {
		RequestIDs     []string `json:"requestIds"`
		TargetFolderID string   `json:"targetFolderId"`
	}
	if err := decodeJSON(r, &body); err != nil {
		writeError(w, http.StatusUnprocessableEntity, "invalid_json", err.Error())
		return
	}
	moved, err := s.store.BatchMoveFolder(r.PathValue("id"), body.RequestIDs, body.TargetFolderID, user.UserID, user.Nickname)
	if err != nil {
		mapStoreError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"moved": moved})
}

func (s *Server) handleBatchRenameVar(w http.ResponseWriter, r *http.Request, user *auth.User) {
	var body struct {
		OldName string `json:"oldName"`
		NewName string `json:"newName"`
	}
	if err := decodeJSON(r, &body); err != nil {
		writeError(w, http.StatusUnprocessableEntity, "invalid_json", err.Error())
		return
	}
	updated, err := s.store.BatchRenameVariable(r.PathValue("id"), body.OldName, body.NewName, user.UserID, user.Nickname)
	if err != nil {
		mapStoreError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"updated": updated})
}

func (s *Server) handleCreateFolder(w http.ResponseWriter, r *http.Request, _ *auth.User) {
	var body struct {
		ParentID  string `json:"parentId"`
		Name      string `json:"name"`
		SortOrder int    `json:"sortOrder"`
	}
	if err := decodeJSON(r, &body); err != nil {
		writeError(w, http.StatusUnprocessableEntity, "invalid_json", err.Error())
		return
	}
	f, err := s.store.CreateFolder(r.PathValue("id"), body.ParentID, body.Name, body.SortOrder)
	if err != nil {
		mapStoreError(w, err)
		return
	}
	writeJSON(w, http.StatusCreated, f)
}

func (s *Server) handleUpdateFolder(w http.ResponseWriter, r *http.Request, _ *auth.User) {
	var body struct {
		Name      string `json:"name"`
		SortOrder int    `json:"sortOrder"`
	}
	if err := decodeJSON(r, &body); err != nil {
		writeError(w, http.StatusUnprocessableEntity, "invalid_json", err.Error())
		return
	}
	if err := s.store.UpdateFolder(r.PathValue("id"), body.Name, body.SortOrder); err != nil {
		mapStoreError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"updated": true})
}

func (s *Server) handleDeleteFolder(w http.ResponseWriter, r *http.Request, _ *auth.User) {
	if err := s.store.DeleteFolder(r.PathValue("id")); err != nil {
		mapStoreError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"deleted": true})
}

// --- Requests, Revisions & Examples ---

func (s *Server) handleCreateRequest(w http.ResponseWriter, r *http.Request, user *auth.User) {
	var body struct {
		store.APIRequest
		Summary string `json:"summary"`
	}
	if err := decodeJSON(r, &body); err != nil {
		writeError(w, http.StatusUnprocessableEntity, "invalid_json", err.Error())
		return
	}
	body.UpdatedBy = user.UserID
	body.UpdatedByName = user.Nickname
	created, redacted, err := s.store.CreateRequest(body.APIRequest, body.Summary)
	if err != nil {
		mapStoreError(w, err)
		return
	}
	if redacted == nil {
		redacted = make([]string, 0)
	}
	writeJSON(w, http.StatusCreated, map[string]any{
		"request":        created,
		"redactedFields": redacted,
	})
}

func (s *Server) handleGetRequest(w http.ResponseWriter, r *http.Request, _ *auth.User) {
	id := r.PathValue("id")
	req, err := s.store.GetRequest(id)
	if err != nil {
		mapStoreError(w, err)
		return
	}
	examples, _ := s.store.ListExamples(id)
	if examples == nil {
		examples = make([]store.ResponseExample, 0)
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"request":  req,
		"examples": examples,
	})
}

func (s *Server) handleUpdateRequest(w http.ResponseWriter, r *http.Request, user *auth.User) {
	var body struct {
		store.APIRequest
		Summary string `json:"summary"`
	}
	if err := decodeJSON(r, &body); err != nil {
		writeError(w, http.StatusUnprocessableEntity, "invalid_json", err.Error())
		return
	}
	body.UpdatedBy = user.UserID
	body.UpdatedByName = user.Nickname
	updated, redacted, err := s.store.UpdateRequest(r.PathValue("id"), body.APIRequest, body.Summary)
	if err != nil {
		mapStoreError(w, err)
		return
	}
	if redacted == nil {
		redacted = make([]string, 0)
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"request":        updated,
		"redactedFields": redacted,
	})
}

func (s *Server) handleDeleteRequest(w http.ResponseWriter, r *http.Request, user *auth.User) {
	if err := s.store.DeleteRequest(r.PathValue("id"), user.UserID, user.Nickname); err != nil {
		mapStoreError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"deleted": true})
}

func (s *Server) handleDuplicateRequest(w http.ResponseWriter, r *http.Request, user *auth.User) {
	dup, err := s.store.DuplicateRequest(r.PathValue("id"), user.UserID, user.Nickname)
	if err != nil {
		mapStoreError(w, err)
		return
	}
	writeJSON(w, http.StatusCreated, dup)
}

func (s *Server) handleToggleFavorite(w http.ResponseWriter, r *http.Request, _ *auth.User) {
	var body struct {
		IsFavorite bool `json:"isFavorite"`
	}
	if err := decodeJSON(r, &body); err != nil {
		writeError(w, http.StatusUnprocessableEntity, "invalid_json", err.Error())
		return
	}
	updated, err := s.store.ToggleFavorite(r.PathValue("id"), body.IsFavorite)
	if err != nil {
		mapStoreError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, updated)
}

func (s *Server) handleListRevisions(w http.ResponseWriter, r *http.Request, _ *auth.User) {
	revs, err := s.store.ListRevisions(r.PathValue("id"))
	if err != nil {
		mapStoreError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"items": revs})
}

func (s *Server) handleRestoreRevision(w http.ResponseWriter, r *http.Request, user *auth.User) {
	updated, err := s.store.RestoreRevision(r.PathValue("id"), r.PathValue("revId"), user.UserID, user.Nickname)
	if err != nil {
		mapStoreError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, updated)
}

func (s *Server) handleListExamples(w http.ResponseWriter, r *http.Request, _ *auth.User) {
	list, err := s.store.ListExamples(r.PathValue("id"))
	if err != nil {
		mapStoreError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"items": list})
}

func (s *Server) handleCreateExample(w http.ResponseWriter, r *http.Request, user *auth.User) {
	var ex store.ResponseExample
	if err := decodeJSON(r, &ex); err != nil {
		writeError(w, http.StatusUnprocessableEntity, "invalid_json", err.Error())
		return
	}
	ex.RequestID = r.PathValue("id")
	ex.CreatedBy = user.UserID
	ex.CreatedByName = user.Nickname
	created, err := s.store.CreateExample(ex)
	if err != nil {
		mapStoreError(w, err)
		return
	}
	writeJSON(w, http.StatusCreated, created)
}

func (s *Server) handleDeleteExample(w http.ResponseWriter, r *http.Request, user *auth.User) {
	if err := s.store.DeleteExample(r.PathValue("id"), user.UserID, user.Nickname); err != nil {
		mapStoreError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"deleted": true})
}

func (s *Server) handleRedactPreview(w http.ResponseWriter, r *http.Request, _ *auth.User) {
	var body struct {
		Headers []redact.KeyValue `json:"headers"`
		Body    string            `json:"body"`
	}
	if err := decodeJSON(r, &body); err != nil {
		writeError(w, http.StatusUnprocessableEntity, "invalid_json", err.Error())
		return
	}
	cleanHeaders, rh := redact.ScrubKeyValues(body.Headers, "header.")
	cleanBody, rb := redact.ScrubJSONOrText(body.Body)
	all := make([]string, 0, len(rh)+len(rb))
	all = append(all, rh...)
	all = append(all, rb...)
	writeJSON(w, http.StatusOK, map[string]any{
		"headers":        cleanHeaders,
		"body":           cleanBody,
		"redactedFields": all,
	})
}

// --- OpenAPI / Postman Importer ---

func (s *Server) loadExistingSummaries(collectionID string) []importer.ExistingSummary {
	if strings.TrimSpace(collectionID) == "" {
		return nil
	}
	reqs, err := s.store.ListRequests(collectionID, "", "")
	if err != nil {
		return nil
	}
	out := make([]importer.ExistingSummary, 0, len(reqs))
	for _, r := range reqs {
		out = append(out, importer.ExistingSummary{
			ID:          r.ID,
			Name:        r.Name,
			Method:      r.Method,
			Path:        r.Path,
			Description: r.Description,
			BodyContent: r.BodyContent,
			AuthType:    r.AuthType,
		})
	}
	return out
}

func (s *Server) handleImportPreview(w http.ResponseWriter, r *http.Request, _ *auth.User) {
	var body struct {
		CollectionID string `json:"collectionId"`
		Format       string `json:"format"`
		Content      string `json:"content"`
	}
	if err := decodeJSON(r, &body); err != nil {
		writeError(w, http.StatusUnprocessableEntity, "invalid_json", err.Error())
		return
	}
	parsed, err := importer.Parse(body.Format, body.Content, s.loadExistingSummaries(body.CollectionID))
	if err != nil {
		if errors.Is(err, importer.ErrRemoteRefForbidden) {
			writeError(w, http.StatusUnprocessableEntity, "remote_ref_forbidden", err.Error())
			return
		}
		writeError(w, http.StatusUnprocessableEntity, "spec_parse_error", err.Error())
		return
	}
	writeJSON(w, http.StatusOK, parsed)
}

func (s *Server) handleImportApply(w http.ResponseWriter, r *http.Request, user *auth.User) {
	var body struct {
		CollectionID      string `json:"collectionId"`
		NewCollectionName string `json:"newCollectionName"`
		Filename          string `json:"filename"`
		Format            string `json:"format"`
		Content           string `json:"content"`
	}
	if err := decodeJSON(r, &body); err != nil {
		writeError(w, http.StatusUnprocessableEntity, "invalid_json", err.Error())
		return
	}
	parsed, err := importer.Parse(body.Format, body.Content, s.loadExistingSummaries(body.CollectionID))
	if err != nil {
		if errors.Is(err, importer.ErrRemoteRefForbidden) {
			writeError(w, http.StatusUnprocessableEntity, "remote_ref_forbidden", err.Error())
			return
		}
		writeError(w, http.StatusUnprocessableEntity, "spec_parse_error", err.Error())
		return
	}
	col, run, err := s.store.ApplyImport(body.CollectionID, body.NewCollectionName, body.Filename, parsed, user.UserID, user.Nickname)
	if err != nil {
		mapStoreError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"collection": col,
		"importRun":  run,
		"preview":    parsed,
	})
}

func (s *Server) handleListImportRuns(w http.ResponseWriter, r *http.Request, _ *auth.User) {
	runs, err := s.store.ListImportRuns(r.URL.Query().Get("collectionId"))
	if err != nil {
		mapStoreError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"items": runs})
}

// --- Environments & Controlled Whitelist Server Forwarder ---

func (s *Server) handleListEnvironments(w http.ResponseWriter, _ *http.Request, _ *auth.User) {
	envs, err := s.store.ListEnvironments()
	if err != nil {
		mapStoreError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"items": envs})
}

func (s *Server) handleUpsertEnvironment(w http.ResponseWriter, r *http.Request, user *auth.User) {
	if !user.IsAdmin {
		writeError(w, http.StatusForbidden, "admin_required", "Only administrators can modify environments or server-side forward whitelists")
		return
	}
	var env store.EnvSchema
	if err := decodeJSON(r, &env); err != nil {
		writeError(w, http.StatusUnprocessableEntity, "invalid_json", err.Error())
		return
	}
	if id := r.PathValue("id"); id != "" {
		env.ID = id
	}
	// Validate baseUrl against scheme/userinfo/metadata SSRF rules
	if _, err := forwarder.ValidateRegisteredBaseURL(env.BaseURL); err != nil {
		writeError(w, http.StatusUnprocessableEntity, "invalid_base_url", err.Error())
		return
	}
	env.UpdatedBy = user.UserID
	env.UpdatedByName = user.Nickname
	saved, stripped, err := s.store.UpsertEnvironment(env)
	if err != nil {
		mapStoreError(w, err)
		return
	}
	if stripped == nil {
		stripped = make([]string, 0)
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"environment":    saved,
		"strippedFields": stripped,
	})
}

func (s *Server) handleDeleteEnvironment(w http.ResponseWriter, r *http.Request, user *auth.User) {
	if !user.IsAdmin {
		writeError(w, http.StatusForbidden, "admin_required", "Only administrators can delete environments")
		return
	}
	if err := s.store.DeleteEnvironment(r.PathValue("id"), user.UserID, user.Nickname); err != nil {
		mapStoreError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"deleted": true})
}

func (s *Server) handleForward(w http.ResponseWriter, r *http.Request, user *auth.User) {
	var body struct {
		forwarder.ForwardRequest
		RequestID    string `json:"requestId,omitempty"`
		PathTemplate string `json:"pathTemplate,omitempty"`
	}
	if err := decodeJSON(r, &body); err != nil {
		writeError(w, http.StatusUnprocessableEntity, "invalid_json", err.Error())
		return
	}
	if strings.TrimSpace(body.EnvID) == "" {
		writeError(w, http.StatusForbidden, "forward_not_whitelisted", "envId is required and must reference an admin-whitelisted environment")
		return
	}
	env, err := s.store.GetEnvironment(body.EnvID)
	if err != nil {
		writeError(w, http.StatusForbidden, "forward_not_whitelisted", "Environment not found in admin whitelist")
		return
	}
	if !env.ServerForwardEnabled {
		writeError(w, http.StatusForbidden, "forward_disabled", "Server-side forwarding is disabled for this environment. Enable CORS on the upstream service or ask an administrator to enable whitelist forwarding for this base URL.")
		return
	}

	target := forwarder.EnvTarget{
		ID:                   env.ID,
		Name:                 env.Name,
		BaseURL:              env.BaseURL,
		ServerForwardEnabled: env.ServerForwardEnabled,
		ForwardTimeoutMS:     env.ForwardTimeoutMS,
	}

	resp, err := forwarder.Execute(r.Context(), target, body.ForwardRequest)
	pathTpl := body.PathTemplate
	if pathTpl == "" {
		pathTpl = body.Path
	}

	if err != nil {
		switch {
		case errors.Is(err, forwarder.ErrForwardDisabled):
			writeError(w, http.StatusForbidden, "forward_disabled", err.Error())
		case errors.Is(err, forwarder.ErrBaseURLMismatch):
			writeError(w, http.StatusForbidden, "base_url_mismatch", err.Error())
		case errors.Is(err, forwarder.ErrForbiddenNetwork):
			writeError(w, http.StatusForbidden, "ssrf_blocked", err.Error())
		case errors.Is(err, forwarder.ErrRedirectBlocked):
			writeError(w, http.StatusForbidden, "redirect_forbidden", err.Error())
		case errors.Is(err, forwarder.ErrInvalidTargetURL), errors.Is(err, forwarder.ErrInvalidMethod):
			writeError(w, http.StatusUnprocessableEntity, "validation_error", err.Error())
		default:
			// Record failed execution metadata ONLY (zero auth headers or body!)
			_, _ = s.store.RecordHistory(store.HistoryEntry{
				UserID:          user.UserID,
				RequestID:       body.RequestID,
				EnvID:           env.ID,
				EnvName:         env.Name,
				Method:          body.Method,
				PathTemplate:    pathTpl,
				ExecutionMode:   "server_forward",
				StatusCode:      0,
				Outcome:         "failed",
				RedactedSummary: "Whitelist forward upstream error",
			})
			writeError(w, http.StatusBadGateway, "upstream_error", "Upstream request failed: "+err.Error())
		}
		return
	}

	// ZERO-PERSISTENCE REDLINE: Only store method, template path (no query), status code, duration, and size.
	// Authorization/Cookie/API-Key headers from the request are NEVER stored or logged.
	_, _ = s.store.RecordHistory(store.HistoryEntry{
		UserID:          user.UserID,
		RequestID:       body.RequestID,
		EnvID:           env.ID,
		EnvName:         env.Name,
		Method:          body.Method,
		PathTemplate:    pathTpl,
		ExecutionMode:   "server_forward",
		StatusCode:      resp.StatusCode,
		Outcome:         "success",
		DurationMS:      resp.DurationMS,
		ResponseSize:    resp.SizeBytes,
		RedactedSummary: fmt.Sprintf("HTTP %d (%d ms)", resp.StatusCode, resp.DurationMS),
	})

	writeJSON(w, http.StatusOK, resp)
}

// --- Static Mock Management & Runtime Engine ---

func (s *Server) handleListMocks(w http.ResponseWriter, r *http.Request, _ *auth.User) {
	list, err := s.store.ListMockRoutes(r.URL.Query().Get("namespace"), r.URL.Query().Get("status"))
	if err != nil {
		mapStoreError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"items": list})
}

func (s *Server) handleCheckMockConflict(w http.ResponseWriter, r *http.Request, _ *auth.User) {
	var body struct {
		ExcludeID    string `json:"excludeId"`
		Namespace    string `json:"namespace"`
		Method       string `json:"method"`
		PathTemplate string `json:"pathTemplate"`
	}
	if err := decodeJSON(r, &body); err != nil {
		writeError(w, http.StatusUnprocessableEntity, "invalid_json", err.Error())
		return
	}
	existing, _ := s.store.RouteCandidates(body.Namespace)
	info := mockengine.CheckConflict(existing, body.ExcludeID, body.Namespace, body.Method, body.PathTemplate)
	writeJSON(w, http.StatusOK, info)
}

func (s *Server) handleCreateMock(w http.ResponseWriter, r *http.Request, user *auth.User) {
	var body struct {
		store.MockRoute
		Scenario          *store.MockScenario `json:"scenario"`
		AccessKey         string              `json:"accessKey"`
		GenerateAccessKey bool                `json:"generateAccessKey"`
	}
	if err := decodeJSON(r, &body); err != nil {
		writeError(w, http.StatusUnprocessableEntity, "invalid_json", err.Error())
		return
	}
	if body.Status == "active" && !user.IsMockPublisher && !user.IsAdmin {
		writeError(w, http.StatusForbidden, "mock_publish_forbidden", "Mock publishing permission required to activate routes")
		return
	}
	rawKey := strings.TrimSpace(body.AccessKey)
	if body.GenerateAccessKey && rawKey == "" {
		rawKey = generateRandomKey("mk_")
	}
	body.OwnerID = user.UserID
	body.OwnerName = user.Nickname
	created, err := s.store.CreateMockRoute(body.MockRoute, body.Scenario, rawKey)
	if err != nil {
		mapStoreError(w, err)
		return
	}
	resp := map[string]any{"route": created}
	if rawKey != "" {
		resp["generatedAccessKey"] = rawKey // Shown once on creation; only SHA-256 hash is persisted!
	}
	writeJSON(w, http.StatusCreated, resp)
}

func (s *Server) handleCreateMockFromExample(w http.ResponseWriter, r *http.Request, user *auth.User) {
	var body struct {
		ExampleID       string `json:"exampleId"`
		Namespace       string `json:"namespace"`
		PathTemplate    string `json:"pathTemplate"`
		Activate        bool   `json:"activate"`
		DelayMS         int    `json:"delayMs"`
		ExpiresAt       string `json:"expiresAt"`
		RateLimitPerMin int    `json:"rateLimitPerMin"`
		QuotaDaily      int    `json:"quotaDaily"`
		GenerateKey     bool   `json:"generateKey"`
	}
	if err := decodeJSON(r, &body); err != nil {
		writeError(w, http.StatusUnprocessableEntity, "invalid_json", err.Error())
		return
	}
	if body.Activate && !user.IsMockPublisher && !user.IsAdmin {
		writeError(w, http.StatusForbidden, "mock_publish_forbidden", "Mock publishing permission required to activate routes")
		return
	}
	ex, err := s.store.GetExample(body.ExampleID)
	if err != nil {
		mapStoreError(w, err)
		return
	}
	req, err := s.store.GetRequest(ex.RequestID)
	if err != nil {
		mapStoreError(w, err)
		return
	}
	status := "draft"
	if body.Activate {
		status = "active"
	}
	pathTpl := body.PathTemplate
	if strings.TrimSpace(pathTpl) == "" {
		pathTpl = req.Path
	}
	ns := strings.TrimSpace(body.Namespace)
	if ns == "" {
		ns = "order-demo"
	}
	rawKey := ""
	if body.GenerateKey {
		rawKey = generateRandomKey("mk_")
	}
	created, err := s.store.CreateMockRoute(store.MockRoute{
		Namespace:       ns,
		RequestID:       req.ID,
		Name:            req.Name + " Mock",
		Method:          req.Method,
		PathTemplate:    pathTpl,
		Status:          status,
		RateLimitPerMin: body.RateLimitPerMin,
		QuotaDaily:      body.QuotaDaily,
		ExpiresAt:       body.ExpiresAt,
		OwnerID:         user.UserID,
		OwnerName:       user.Nickname,
	}, &store.MockScenario{
		Name:        ex.Name,
		ScenarioKey: "default",
		StatusCode:  ex.StatusCode,
		ContentType: ex.ContentType,
		Headers:     ex.Headers,
		Body:        ex.Body,
		DelayMS:     body.DelayMS,
		IsDefault:   true,
	}, rawKey)
	if err != nil {
		mapStoreError(w, err)
		return
	}
	resp := map[string]any{"route": created}
	if rawKey != "" {
		resp["generatedAccessKey"] = rawKey
	}
	writeJSON(w, http.StatusCreated, resp)
}

func (s *Server) handleUpdateMock(w http.ResponseWriter, r *http.Request, user *auth.User) {
	var body struct {
		store.MockRoute
		AccessKey         string `json:"accessKey"`
		ClearAccessKey    bool   `json:"clearAccessKey"`
		GenerateAccessKey bool   `json:"generateAccessKey"`
	}
	if err := decodeJSON(r, &body); err != nil {
		writeError(w, http.StatusUnprocessableEntity, "invalid_json", err.Error())
		return
	}
	rawKey := strings.TrimSpace(body.AccessKey)
	if body.GenerateAccessKey && rawKey == "" {
		rawKey = generateRandomKey("mk_")
	}
	updated, err := s.store.UpdateMockRoute(r.PathValue("id"), body.MockRoute, rawKey, body.ClearAccessKey, user.UserID, user.Nickname)
	if err != nil {
		mapStoreError(w, err)
		return
	}
	resp := map[string]any{"route": updated}
	if rawKey != "" {
		resp["generatedAccessKey"] = rawKey
	}
	writeJSON(w, http.StatusOK, resp)
}

func (s *Server) handleMockStatus(w http.ResponseWriter, r *http.Request, user *auth.User) {
	var body struct {
		Status string `json:"status"`
	}
	if err := decodeJSON(r, &body); err != nil {
		writeError(w, http.StatusUnprocessableEntity, "invalid_json", err.Error())
		return
	}
	if body.Status == "active" && !user.IsMockPublisher && !user.IsAdmin {
		writeError(w, http.StatusForbidden, "mock_publish_forbidden", "Mock publishing permission required to activate routes")
		return
	}
	updated, err := s.store.TransitionMockStatus(r.PathValue("id"), body.Status, user.UserID, user.Nickname)
	if err != nil {
		mapStoreError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, updated)
}

func (s *Server) handleDeleteMock(w http.ResponseWriter, r *http.Request, user *auth.User) {
	if err := s.store.DeleteMockRoute(r.PathValue("id"), user.UserID, user.Nickname); err != nil {
		mapStoreError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"deleted": true})
}

func (s *Server) handleUpsertScenario(w http.ResponseWriter, r *http.Request, _ *auth.User) {
	var sc store.MockScenario
	if err := decodeJSON(r, &sc); err != nil {
		writeError(w, http.StatusUnprocessableEntity, "invalid_json", err.Error())
		return
	}
	sc.RouteID = r.PathValue("id")
	if sid := r.PathValue("sid"); sid != "" {
		sc.ID = sid
	}
	saved, err := s.store.UpsertMockScenario(sc)
	if err != nil {
		mapStoreError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, saved)
}

func (s *Server) handleDeleteScenario(w http.ResponseWriter, r *http.Request, _ *auth.User) {
	if err := s.store.DeleteMockScenario(r.PathValue("sid")); err != nil {
		mapStoreError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"deleted": true})
}

// Isolated static Mock runtime: /mock/{namespace}/{path...}
// NEVER logs or stores request bodies or sensitive headers; NEVER forwards real traffic.
func (s *Server) handleMockDispatch(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Access-Control-Allow-Origin", "*")
	w.Header().Set("Access-Control-Allow-Methods", "GET, POST, PUT, PATCH, DELETE, HEAD, OPTIONS")
	w.Header().Set("Access-Control-Allow-Headers", "Content-Type, X-Mock-Key, X-Mock-Scenario, Authorization, X-API-Version")
	w.Header().Set("Access-Control-Expose-Headers", "X-Mock-Route-Id, X-Mock-Match-Type, X-Mock-Scenario, X-Mock-Quota-Alert")
	w.Header().Set("X-Content-Type-Options", "nosniff")
	w.Header().Set("Cache-Control", "no-store")

	if r.Method == http.MethodOptions {
		w.WriteHeader(http.StatusNoContent)
		return
	}

	trimmed := strings.TrimPrefix(r.URL.Path, "/mock/")
	ns, subPath, _ := strings.Cut(trimmed, "/")
	ns = strings.ToLower(strings.TrimSpace(ns))
	if ns == "" {
		writeError(w, http.StatusNotFound, "mock_not_found", "Mock namespace is required")
		return
	}
	reqPath := "/" + subPath

	candidates, err := s.store.RouteCandidates(ns)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "mock_error", "Failed to load mock routes")
		return
	}

	matched, ok := mockengine.MatchRoute(candidates, ns, r.Method, reqPath)
	if !ok {
		writeError(w, http.StatusNotFound, "mock_route_not_found", fmt.Sprintf("No static Mock route matched %s /mock/%s%s", r.Method, ns, reqPath))
		return
	}

	route, err := s.store.GetMockRoute(matched.Route.ID)
	if err != nil {
		writeError(w, http.StatusNotFound, "mock_route_not_found", "Mock route not found")
		return
	}

	// Enforce lifecycle state machine immediately!
	now := time.Now().UTC()
	if route.Status == "paused" {
		writeError(w, http.StatusGone, "mock_paused", "This static Mock route is currently paused and no longer serving examples")
		return
	}
	if mockengine.IsExpired(route.Status, route.ExpiresAt, now) {
		writeError(w, http.StatusGone, "mock_expired", "This static Mock route has expired and no longer serves examples")
		return
	}
	if route.Status != "active" {
		writeError(w, http.StatusNotFound, "mock_not_active", "This static Mock route is in draft status and not yet activated")
		return
	}

	// Independent Mock access key check (hashed in DB, raw key never persisted)
	if route.AccessKeyHash != "" {
		providedKey := strings.TrimSpace(r.Header.Get("X-Mock-Key"))
		if providedKey == "" {
			if authz := strings.TrimSpace(r.Header.Get("Authorization")); strings.HasPrefix(strings.ToLower(authz), "mockkey ") {
				providedKey = strings.TrimSpace(authz[8:])
			}
		}
		if !mockengine.VerifyAccessKey(route.AccessKeyHash, providedKey) {
			writeError(w, http.StatusUnauthorized, "mock_key_invalid", "Valid X-Mock-Key header is required for this Mock route")
			return
		}
	}

	// Rate limit check
	if !s.rateLimiter.Allow(route.ID, route.RateLimitPerMin, now) {
		writeError(w, http.StatusTooManyRequests, "mock_rate_limited", "Mock route rate limit exceeded")
		return
	}

	// Request body size limit check (drain & discard without logging or persisting!)
	maxBody := route.MaxBodyBytes
	if maxBody <= 0 {
		maxBody = mockengine.DefaultMaxBody
	}
	if r.ContentLength > int64(maxBody) {
		writeError(w, http.StatusRequestEntityTooLarge, "mock_body_too_large", "Request body exceeds Mock route size limit")
		return
	}
	if r.Body != nil {
		n, _ := io.Copy(io.Discard, io.LimitReader(r.Body, int64(maxBody)+1))
		_ = r.Body.Close()
		if n > int64(maxBody) {
			writeError(w, http.StatusRequestEntityTooLarge, "mock_body_too_large", "Request body exceeds Mock route size limit")
			return
		}
	}

	// Pick named scenario via X-Mock-Scenario header or default scenario
	wantedScenario := strings.TrimSpace(r.Header.Get("X-Mock-Scenario"))
	var chosen *store.MockScenario
	for i := range route.Scenarios {
		sc := &route.Scenarios[i]
		if wantedScenario != "" && strings.EqualFold(sc.ScenarioKey, wantedScenario) {
			chosen = sc
			break
		}
		if chosen == nil && (sc.IsDefault || sc.ID == route.DefaultScenarioID) {
			chosen = sc
		}
	}
	if chosen == nil && len(route.Scenarios) > 0 {
		chosen = &route.Scenarios[0]
	}
	if chosen == nil {
		writeError(w, http.StatusNotFound, "mock_no_scenario", "Mock route has no configured response scenario")
		return
	}

	// Controlled bounded delay (respects client cancellation)
	if chosen.DelayMS > 0 {
		delay := chosen.DelayMS
		if delay > mockengine.MaxDelayMS {
			delay = mockengine.MaxDelayMS
		}
		timer := time.NewTimer(time.Duration(delay) * time.Millisecond)
		select {
		case <-r.Context().Done():
			timer.Stop()
			return
		case <-timer.C:
		}
	}

	_, quotaAlert := s.store.IncrementMockUsage(route.ID, route.QuotaDaily)

	for _, h := range chosen.Headers {
		if !h.Enabled || strings.TrimSpace(h.Key) == "" {
			continue
		}
		if strings.EqualFold(h.Key, "Content-Type") || strings.EqualFold(h.Key, "Set-Cookie") {
			continue
		}
		w.Header().Set(h.Key, h.Value)
	}
	w.Header().Set("Content-Type", mockengine.SanitizeContentType(chosen.ContentType))
	w.Header().Set("X-Mock-Route-Id", route.ID)
	w.Header().Set("X-Mock-Match-Type", matched.MatchType)
	w.Header().Set("X-Mock-Scenario", chosen.ScenarioKey)
	if quotaAlert {
		w.Header().Set("X-Mock-Quota-Alert", "true")
	}
	w.WriteHeader(chosen.StatusCode)
	_, _ = w.Write([]byte(chosen.Body))
}

// --- Personal History & Audit ---

func (s *Server) handleListHistory(w http.ResponseWriter, _ *http.Request, user *auth.User) {
	items, err := s.store.ListHistory(user.UserID)
	if err != nil {
		mapStoreError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"items": items})
}

func (s *Server) handleRecordHistory(w http.ResponseWriter, r *http.Request, user *auth.User) {
	var entry store.HistoryEntry
	if err := decodeJSON(r, &entry); err != nil {
		writeError(w, http.StatusUnprocessableEntity, "invalid_json", err.Error())
		return
	}
	entry.UserID = user.UserID
	saved, err := s.store.RecordHistory(entry)
	if err != nil {
		mapStoreError(w, err)
		return
	}
	writeJSON(w, http.StatusCreated, saved)
}

func (s *Server) handleClearHistory(w http.ResponseWriter, _ *http.Request, user *auth.User) {
	deleted, err := s.store.ClearHistory(user.UserID, user.Nickname)
	if err != nil {
		mapStoreError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"deleted": deleted})
}

func (s *Server) handleListAudit(w http.ResponseWriter, r *http.Request, _ *auth.User) {
	limit, _ := strconv.Atoi(r.URL.Query().Get("limit"))
	items, err := s.store.ListAuditEvents(limit)
	if err != nil {
		mapStoreError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"items": items})
}

// --- Federated Unified Search ---

func (s *Server) handleUnifiedSearch(w http.ResponseWriter, r *http.Request, user *auth.User) {
	w.Header().Set("Cache-Control", "no-store")
	q := r.URL.Query()
	term := strings.TrimSpace(q.Get("term"))
	if term == "" {
		term = strings.TrimSpace(q.Get("q"))
	}

	limit := 10
	if raw := strings.TrimSpace(q.Get("limit")); raw != "" {
		if n, err := strconv.Atoi(raw); err == nil {
			limit = n
		}
	}
	if limit < 1 {
		limit = 1
	} else if limit > 50 {
		limit = 50
	}

	offset := 0
	if raw := strings.TrimSpace(q.Get("cursor")); raw != "" {
		if n, err := strconv.Atoi(raw); err == nil && n >= 0 {
			offset = n
		}
	}

	isEN := strings.HasPrefix(strings.ToLower(r.Header.Get("Accept-Language")), "en")

	resp := store.UnifiedSearchResponse{
		Entries:     make([]store.UnifiedSearchEntry, 0),
		IsPaginated: false,
		Cursor:      "",
	}
	if term == "" {
		writeJSON(w, http.StatusOK, resp)
		return
	}

	needle := strings.ToLower(term)

	cols, err := s.store.ListCollections("all", "")
	if err != nil {
		mapStoreError(w, err)
		return
	}
	visibleCols := make([]store.Collection, 0, len(cols))
	colMap := make(map[string]store.Collection, len(cols))
	for _, c := range cols {
		if canViewCollection(user, c) {
			visibleCols = append(visibleCols, c)
			colMap[c.ID] = c
		}
	}

	reqs, err := s.store.ListRequests("", "", "")
	if err != nil {
		mapStoreError(w, err)
		return
	}
	reqVisible := make(map[string]bool, len(reqs))
	matched := make([]store.UnifiedSearchEntry, 0)

	// 1. Match API Requests (endpoints)
	for _, req := range reqs {
		col, ok := colMap[req.CollectionID]
		reqVisible[req.ID] = ok
		if !ok {
			continue
		}
		if !matchesAny(needle, req.Name, req.Path, req.Method, req.Method+" "+req.Path, req.Description, col.Name) {
			continue
		}

		title := strings.TrimSpace(req.Name)
		if title == "" {
			title = req.Method + " " + req.Path
		}
		desc := req.Method + " " + req.Path
		if d := strings.TrimSpace(req.Description); d != "" {
			desc += " · " + truncateRunes(d, 80)
		} else if col.Name != "" {
			desc += " · " + col.Name
		}

		tags := make([]store.UnifiedSearchTag, 0, 3)
		tags = append(tags, store.UnifiedSearchTag{Name: req.Method, Tone: methodSearchTone(req.Method)})
		if col.Name != "" && len(tags) < 3 {
			tags = append(tags, store.UnifiedSearchTag{Name: truncateRunes(col.Name, 18), Tone: "muted"})
		}
		if len(tags) < 3 {
			switch {
			case req.IsFavorite:
				tags = append(tags, store.UnifiedSearchTag{Name: pickLang(isEN, "Favorite", "收藏"), Tone: "warning"})
			case req.MockCount > 0:
				tags = append(tags, store.UnifiedSearchTag{Name: "Mock", Tone: "info"})
			default:
				tags = append(tags, store.UnifiedSearchTag{Name: pickLang(isEN, "Endpoint", "接口"), Tone: "muted"})
			}
		}

		matched = append(matched, store.UnifiedSearchEntry{
			ID:       req.ID,
			Title:    title,
			Desc:     desc,
			Activity: req.UpdatedAt,
			Icon:     "",
			Tags:     tags,
			Open: &store.UnifiedSearchOpen{
				Key: "home",
				Query: map[string]any{
					"tab":           "collections",
					"collection_id": req.CollectionID,
					"request_id":    req.ID,
				},
			},
		})
	}

	// 2. Match Collections
	for _, col := range visibleCols {
		if !matchesAny(needle, col.Name, col.Description, col.Status) {
			continue
		}

		desc := strings.TrimSpace(col.Description)
		if desc == "" {
			if isEN {
				desc = fmt.Sprintf("%d endpoints", col.RequestCount)
			} else {
				desc = fmt.Sprintf("%d 个接口", col.RequestCount)
			}
		} else {
			desc = truncateRunes(desc, 100)
		}

		tags := make([]store.UnifiedSearchTag, 0, 3)
		tags = append(tags, store.UnifiedSearchTag{Name: pickLang(isEN, "Collection", "集合"), Tone: "info"})
		if col.Status == "shared" {
			tags = append(tags, store.UnifiedSearchTag{Name: pickLang(isEN, "Shared", "已共享"), Tone: "success"})
		} else {
			tags = append(tags, store.UnifiedSearchTag{Name: pickLang(isEN, "Draft", "草稿"), Tone: "muted"})
		}
		if col.RequestCount > 0 && len(tags) < 3 {
			tags = append(tags, store.UnifiedSearchTag{
				Name: fmt.Sprintf("%d %s", col.RequestCount, pickLang(isEN, "APIs", "接口")),
				Tone: "muted",
			})
		}

		matched = append(matched, store.UnifiedSearchEntry{
			ID:       col.ID,
			Title:    col.Name,
			Desc:     desc,
			Activity: col.UpdatedAt,
			Icon:     "",
			Tags:     tags,
			Open: &store.UnifiedSearchOpen{
				Key: "home",
				Query: map[string]any{
					"tab":           "collections",
					"collection_id": col.ID,
				},
			},
		})
	}

	// 3. Match Static Mock Routes
	mocks, err := s.store.ListMockRoutes("", "")
	if err != nil {
		mapStoreError(w, err)
		return
	}
	for _, m := range mocks {
		if !canViewMockRoute(user, m, reqVisible) {
			continue
		}
		fullMockPath := "/mock/" + m.Namespace + m.PathTemplate
		if !matchesAny(needle, m.Name, m.Namespace, m.PathTemplate, fullMockPath, m.Method, m.Method+" "+fullMockPath) {
			continue
		}

		title := strings.TrimSpace(m.Name)
		if title == "" {
			title = m.Method + " " + fullMockPath
		}
		desc := m.Method + " " + fullMockPath

		tags := make([]store.UnifiedSearchTag, 0, 3)
		tags = append(tags, store.UnifiedSearchTag{Name: "Mock", Tone: "info"})
		tags = append(tags, store.UnifiedSearchTag{Name: m.Method, Tone: methodSearchTone(m.Method)})
		statusName, statusTone := mockStatusTag(m.Status, isEN)
		tags = append(tags, store.UnifiedSearchTag{Name: statusName, Tone: statusTone})

		matched = append(matched, store.UnifiedSearchEntry{
			ID:       m.ID,
			Title:    title,
			Desc:     desc,
			Activity: m.UpdatedAt,
			Icon:     "",
			Tags:     tags,
			Open: &store.UnifiedSearchOpen{
				Key: "home",
				Query: map[string]any{
					"tab":     "mocks",
					"mock_id": m.ID,
				},
			},
		})
	}

	if offset >= len(matched) {
		writeJSON(w, http.StatusOK, resp)
		return
	}
	end := offset + limit
	if end < len(matched) {
		resp.IsPaginated = true
		resp.Cursor = strconv.Itoa(end)
	} else {
		end = len(matched)
	}
	resp.Entries = matched[offset:end]
	writeJSON(w, http.StatusOK, resp)
}

func canViewCollection(user *auth.User, c store.Collection) bool {
	if c.Status == "archived" {
		return false
	}
	if user.IsAdmin {
		return true
	}
	if c.OwnerID == 0 || c.OwnerID == user.UserID {
		return true
	}
	for _, uid := range c.SharedUserIDs {
		if uid == user.UserID {
			return true
		}
	}
	if c.Status == "shared" {
		if len(c.SharedUserIDs) == 0 || len(c.SharedDeptIDs) > 0 {
			return true
		}
		return false
	}
	return false
}

func canViewMockRoute(user *auth.User, m store.MockRoute, reqVisible map[string]bool) bool {
	if m.RequestID != "" {
		if vis, known := reqVisible[m.RequestID]; known && !vis {
			return false
		}
	}
	if user.IsAdmin {
		return true
	}
	if m.Status == "draft" && m.OwnerID > 0 && m.OwnerID != user.UserID {
		return false
	}
	return true
}

func matchesAny(needle string, fields ...string) bool {
	for _, f := range fields {
		if f != "" && strings.Contains(strings.ToLower(f), needle) {
			return true
		}
	}
	return false
}

func methodSearchTone(method string) string {
	switch strings.ToUpper(strings.TrimSpace(method)) {
	case "GET", "HEAD", "OPTIONS":
		return "success"
	case "POST":
		return "info"
	case "PUT", "PATCH":
		return "warning"
	case "DELETE":
		return "danger"
	default:
		return "muted"
	}
}

func mockStatusTag(status string, isEN bool) (string, string) {
	switch status {
	case "active":
		return pickLang(isEN, "Active", "运行中"), "success"
	case "paused":
		return pickLang(isEN, "Paused", "已暂停"), "warning"
	case "expired":
		return pickLang(isEN, "Expired", "已过期"), "danger"
	default:
		return pickLang(isEN, "Draft", "草稿"), "muted"
	}
}

func pickLang(isEN bool, en, zh string) string {
	if isEN {
		return en
	}
	return zh
}

func truncateRunes(s string, max int) string {
	r := []rune(strings.TrimSpace(s))
	if len(r) <= max {
		return string(r)
	}
	return string(r[:max]) + "…"
}

// --- Static SPA handler with .br / .gz precompression priority ---

func (s *Server) handleStaticSPA(w http.ResponseWriter, r *http.Request) {
	if strings.HasPrefix(r.URL.Path, "/api/") {
		writeError(w, http.StatusNotFound, "not_found", "API route not found")
		return
	}
	if s.staticDir == "" {
		http.NotFound(w, r)
		return
	}

	reqPath := filepath.Clean("/" + r.URL.Path)
	if reqPath == "/" {
		reqPath = "/index.html"
	}
	fullPath := filepath.Join(s.staticDir, reqPath)

	absDir, _ := filepath.Abs(s.staticDir)
	absFile, _ := filepath.Abs(fullPath)
	if !strings.HasPrefix(absFile, absDir) {
		http.NotFound(w, r)
		return
	}

	info, err := os.Stat(fullPath)
	if err != nil || info.IsDir() {
		if strings.Contains(filepath.Base(reqPath), ".") {
			http.NotFound(w, r)
			return
		}
		fullPath = filepath.Join(s.staticDir, "index.html")
		reqPath = "/index.html"
		if _, err := os.Stat(fullPath); err != nil {
			http.NotFound(w, r)
			return
		}
	}

	ext := strings.ToLower(filepath.Ext(fullPath))
	if ctype := mime.TypeByExtension(ext); ctype != "" {
		w.Header().Set("Content-Type", ctype)
	}
	if strings.HasPrefix(reqPath, "/assets/") {
		w.Header().Set("Cache-Control", "public, max-age=31536000, immutable")
	} else {
		w.Header().Set("Cache-Control", "no-cache")
	}
	w.Header().Add("Vary", "Accept-Encoding")

	ae := r.Header.Get("Accept-Encoding")
	if strings.Contains(ae, "br") {
		if _, err := os.Stat(fullPath + ".br"); err == nil {
			w.Header().Set("Content-Encoding", "br")
			http.ServeFile(w, r, fullPath+".br")
			return
		}
	}
	if strings.Contains(ae, "gzip") {
		if _, err := os.Stat(fullPath + ".gz"); err == nil {
			w.Header().Set("Content-Encoding", "gzip")
			http.ServeFile(w, r, fullPath+".gz")
			return
		}
	}
	http.ServeFile(w, r, fullPath)
}

func generateRandomKey(prefix string) string {
	b := make([]byte, 16)
	_, _ = rand.Read(b)
	return prefix + hex.EncodeToString(b)
}
