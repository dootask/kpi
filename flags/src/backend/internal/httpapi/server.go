package httpapi

import (
	"bytes"
	"encoding/csv"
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

	"dootask-flags/internal/auth"
	"dootask-flags/internal/eval"
	"dootask-flags/internal/snapshot"
	"dootask-flags/internal/store"
)

type Server struct {
	store     *store.Store
	cache     *snapshot.Cache
	auth      *auth.Authenticator
	staticDir string
	version   string
	mux       *http.ServeMux
}

func NewServer(st *store.Store, cache *snapshot.Cache, authenticator *auth.Authenticator, staticDir, version string) *Server {
	s := &Server{
		store:     st,
		cache:     cache,
		auth:      authenticator,
		staticDir: staticDir,
		version:   version,
		mux:       http.NewServeMux(),
	}
	s.registerRoutes()
	return s
}

func (s *Server) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	s.mux.ServeHTTP(w, r)
}

func (s *Server) registerRoutes() {
	// Health
	s.mux.HandleFunc("GET /api/health", s.handleHealth)

	// SDK Consumption Endpoints (authenticated via environment client token, NOT user token)
	s.mux.HandleFunc("GET /api/sdk/v1/snapshot", s.handleSDKSnapshot)
	s.mux.HandleFunc("POST /api/sdk/v1/eval", s.handleSDKEval)

	// Authenticated Workbench & Read-Only AI Endpoints
	s.mux.HandleFunc("GET /api/me", s.requireUser(s.handleMe))
	s.mux.HandleFunc("GET /api/dashboard", s.requireUser(s.handleDashboard))
	s.mux.HandleFunc("GET /api/environments", s.requireUser(s.handleListEnvironments))

	// Flags CRUD & Lifecycle
	s.mux.HandleFunc("GET /api/flags", s.requireUser(s.handleListFlags))
	s.mux.HandleFunc("POST /api/flags", s.requireUser(s.handleCreateFlag))
	s.mux.HandleFunc("GET /api/flags/{key}", s.requireUser(s.handleGetFlag))
	s.mux.HandleFunc("PUT /api/flags/{key}", s.requireUser(s.handleUpdateFlagMeta))
	s.mux.HandleFunc("POST /api/flags/{key}/draft", s.requireUser(s.handleSaveDraft))
	s.mux.HandleFunc("POST /api/flags/{key}/submit", s.requireUser(s.handleSubmitFlagChange))
	s.mux.HandleFunc("POST /api/flags/{key}/kill-switch", s.requireUser(s.handleKillSwitch))
	s.mux.HandleFunc("POST /api/flags/{key}/pause", s.requireUser(s.handlePauseFlag))
	s.mux.HandleFunc("POST /api/flags/{key}/rollback", s.requireUser(s.handleRollbackFlag))
	s.mux.HandleFunc("POST /api/flags/{key}/archive", s.requireUser(s.handleArchiveFlag))
	s.mux.HandleFunc("POST /api/flags/{key}/copy-env", s.requireUser(s.handleCopyEnv))
	s.mux.HandleFunc("GET /api/flags/{key}/rollouts", s.requireUser(s.handleListRollouts))
	s.mux.HandleFunc("POST /api/flags/{key}/rollouts", s.requireUser(s.handleScheduleRollouts))
	s.mux.HandleFunc("DELETE /api/rollouts/{id}", s.requireUser(s.handleCancelRollout))

	// Simulator & Revisions & Diff
	s.mux.HandleFunc("POST /api/evaluate/simulate", s.requireUser(s.handleSimulateEvaluation))
	s.mux.HandleFunc("GET /api/revisions", s.requireUser(s.handleListRevisions))
	s.mux.HandleFunc("GET /api/revisions/diff", s.requireUser(s.handleDiffRevisions))
	s.mux.HandleFunc("POST /api/revisions/{id}/approve", s.requireUser(s.handleApproveRevision))
	s.mux.HandleFunc("POST /api/revisions/{id}/reject", s.requireUser(s.handleRejectRevision))

	// Segments
	s.mux.HandleFunc("GET /api/segments", s.requireUser(s.handleListSegments))
	s.mux.HandleFunc("POST /api/segments", s.requireUser(s.handleUpsertSegment))
	s.mux.HandleFunc("PUT /api/segments/{key}", s.requireUser(s.handleUpsertSegment))
	s.mux.HandleFunc("DELETE /api/segments/{key}", s.requireUser(s.handleDeleteSegment))

	// Templates
	s.mux.HandleFunc("GET /api/templates", s.requireUser(s.handleListTemplates))
	s.mux.HandleFunc("POST /api/templates", s.requireUser(s.handleCreateTemplate))
	s.mux.HandleFunc("DELETE /api/templates/{id}", s.requireUser(s.handleDeleteTemplate))

	// SDK Tokens & Freshness Health
	s.mux.HandleFunc("GET /api/sdk/tokens", s.requireUser(s.handleListClientTokens))
	s.mux.HandleFunc("POST /api/sdk/tokens", s.requireUser(s.handleCreateClientToken))
	s.mux.HandleFunc("DELETE /api/sdk/tokens/{id}", s.requireUser(s.handleRevokeClientToken))
	s.mux.HandleFunc("GET /api/health/freshness", s.requireUser(s.handleClientFreshness))

	// Audit & Import/Export
	s.mux.HandleFunc("GET /api/audit", s.requireUser(s.handleListAudit))
	s.mux.HandleFunc("GET /api/export/csv", s.requireUser(s.handleExportCSV))
	s.mux.HandleFunc("GET /api/export/json", s.requireUser(s.handleExportJSON))
	s.mux.HandleFunc("POST /api/import/preview", s.requireUser(s.handleImportPreview))
	s.mux.HandleFunc("POST /api/import/apply", s.requireUser(s.handleImportApply))

	// Unified Federated Search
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

func envParam(r *http.Request) string {
	v := strings.TrimSpace(r.URL.Query().Get("env"))
	if v == "" {
		return "prod"
	}
	return v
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

func mapStoreError(w http.ResponseWriter, err error) {
	switch {
	case errors.Is(err, store.ErrNotFound):
		writeError(w, http.StatusNotFound, "not_found", err.Error())
	case errors.Is(err, store.ErrAlreadyExists):
		writeError(w, http.StatusConflict, "already_exists", err.Error())
	case errors.Is(err, store.ErrCycleDetected):
		writeError(w, http.StatusUnprocessableEntity, "cycle_detected", err.Error())
	case errors.Is(err, store.ErrOverlapSchedule):
		writeError(w, http.StatusUnprocessableEntity, "schedule_overlap", err.Error())
	case errors.Is(err, store.ErrSelfApproval):
		writeError(w, http.StatusForbidden, "self_approval_forbidden", "Production changes require second-person approval; authors cannot self-approve")
	case errors.Is(err, store.ErrInvalidState):
		writeError(w, http.StatusConflict, "invalid_state", err.Error())
	case errors.Is(err, store.ErrValidation):
		writeError(w, http.StatusUnprocessableEntity, "validation_error", err.Error())
	default:
		writeError(w, http.StatusInternalServerError, "internal_error", err.Error())
	}
}

func decodeJSON(r *http.Request, dst any) error {
	defer r.Body.Close()
	dec := json.NewDecoder(io.LimitReader(r.Body, 4<<20))
	return dec.Decode(dst)
}

// --- Handlers ---

func (s *Server) handleHealth(w http.ResponseWriter, _ *http.Request) {
	writeJSON(w, http.StatusOK, map[string]any{
		"status":  "ok",
		"service": "flags",
		"version": s.version,
		"time":    store.NowUTC(),
	})
}

func (s *Server) handleMe(w http.ResponseWriter, r *http.Request, user *auth.User) {
	envKey := envParam(r)
	envs, _ := s.store.ListEnvironments()
	dash, _ := s.store.GetDashboard(envKey)
	writeJSON(w, http.StatusOK, map[string]any{
		"user":         user,
		"environments": envs,
		"dashboard":    dash,
		"version":      s.version,
		"defaults": map[string]any{
			"pollIntervalSeconds": 30,
			"hardExpirySeconds":   300,
		},
	})
}

func (s *Server) handleDashboard(w http.ResponseWriter, r *http.Request, _ *auth.User) {
	dash, err := s.store.GetDashboard(envParam(r))
	if err != nil {
		mapStoreError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, dash)
}

func (s *Server) handleListEnvironments(w http.ResponseWriter, _ *http.Request, _ *auth.User) {
	envs, err := s.store.ListEnvironments()
	if err != nil {
		mapStoreError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"environments": envs})
}

func (s *Server) handleListFlags(w http.ResponseWriter, r *http.Request, _ *auth.User) {
	q := r.URL.Query()
	envKey := envParam(r)
	cleanupSoon := q.Get("cleanupSoon") == "true" || q.Get("cleanupSoon") == "1"
	includeArchived := q.Get("includeArchived") == "true" || q.Get("includeArchived") == "1"
	flags, err := s.store.ListFlags(envKey, q.Get("q"), q.Get("status"), q.Get("type"), cleanupSoon, includeArchived)
	if err != nil {
		mapStoreError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"envKey": envKey,
		"total":  len(flags),
		"flags":  flags,
	})
}

func (s *Server) handleGetFlag(w http.ResponseWriter, r *http.Request, _ *auth.User) {
	key := r.PathValue("key")
	envKey := envParam(r)
	flag, err := s.store.GetFlag(key, envKey)
	if err != nil {
		mapStoreError(w, err)
		return
	}
	revs, _ := s.store.ListRevisions(envKey, key, "all", 30)
	steps, _ := s.store.ListRolloutSteps(envKey, key)
	writeJSON(w, http.StatusOK, map[string]any{
		"flag":      flag,
		"revisions": revs,
		"rollouts":  steps,
	})
}

func (s *Server) handleCreateFlag(w http.ResponseWriter, r *http.Request, user *auth.User) {
	var body struct {
		Key            string              `json:"key"`
		Name           string              `json:"name"`
		Description    string              `json:"description"`
		Type           string              `json:"type"`
		Variants       []eval.Variant      `json:"variants"`
		DefaultVariant string              `json:"defaultVariant"`
		OffVariant     string              `json:"offVariant"`
		OwnerUserID    int                 `json:"ownerUserid"`
		OwnerName      string              `json:"ownerName"`
		Purpose        string              `json:"purpose"`
		CleanupDate    string              `json:"cleanupDate"`
		Tags           []string            `json:"tags"`
		Prerequisites  []eval.Prerequisite `json:"prerequisites"`
		Rules          []eval.Rule         `json:"rules"`
	}
	if err := decodeJSON(r, &body); err != nil {
		writeError(w, http.StatusBadRequest, "bad_json", "Invalid request body")
		return
	}
	if body.OwnerUserID == 0 {
		body.OwnerUserID = user.UserID
		body.OwnerName = user.Nickname
	}
	created, err := s.store.CreateFlag(store.CreateFlagInput{
		Key:            body.Key,
		Name:           body.Name,
		Description:    body.Description,
		Type:           body.Type,
		Variants:       body.Variants,
		DefaultVariant: body.DefaultVariant,
		OffVariant:     body.OffVariant,
		OwnerUserID:    body.OwnerUserID,
		OwnerName:      body.OwnerName,
		Purpose:        body.Purpose,
		CleanupDate:    body.CleanupDate,
		Tags:           body.Tags,
		Prerequisites:  body.Prerequisites,
		Rules:          body.Rules,
		CreatedBy:      user.UserID,
		CreatedByName:  user.Nickname,
	})
	if err != nil {
		mapStoreError(w, err)
		return
	}
	_ = s.cache.RefreshAll()
	writeJSON(w, http.StatusCreated, map[string]any{"flag": created})
}

func (s *Server) handleUpdateFlagMeta(w http.ResponseWriter, r *http.Request, user *auth.User) {
	key := r.PathValue("key")
	var body struct {
		Name        string         `json:"name"`
		Description string         `json:"description"`
		OwnerUserID int            `json:"ownerUserid"`
		OwnerName   string         `json:"ownerName"`
		Purpose     string         `json:"purpose"`
		CleanupDate string         `json:"cleanupDate"`
		Tags        []string       `json:"tags"`
		Variants    []eval.Variant `json:"variants"`
	}
	if err := decodeJSON(r, &body); err != nil {
		writeError(w, http.StatusBadRequest, "bad_json", "Invalid JSON")
		return
	}
	updated, err := s.store.UpdateFlagMeta(key, body.Name, body.Description, body.OwnerUserID, body.OwnerName, body.Purpose, body.CleanupDate, body.Tags, body.Variants, user.UserID, user.Nickname)
	if err != nil {
		mapStoreError(w, err)
		return
	}
	_ = s.cache.RefreshAll()
	writeJSON(w, http.StatusOK, map[string]any{"flag": updated})
}

func (s *Server) handleSaveDraft(w http.ResponseWriter, r *http.Request, user *auth.User) {
	s.handleFlagConfigChange(w, r, user, true)
}

func (s *Server) handleSubmitFlagChange(w http.ResponseWriter, r *http.Request, user *auth.User) {
	s.handleFlagConfigChange(w, r, user, false)
}

func (s *Server) handleFlagConfigChange(w http.ResponseWriter, r *http.Request, user *auth.User, forceDraft bool) {
	key := r.PathValue("key")
	var body struct {
		EnvKey           string              `json:"envKey"`
		Enabled          bool                `json:"enabled"`
		DefaultVariant   string              `json:"defaultVariant"`
		OffVariant       string              `json:"offVariant"`
		Prerequisites    []eval.Prerequisite `json:"prerequisites"`
		ExcludedSubjects []string            `json:"excludedSubjects"`
		Rules            []eval.Rule         `json:"rules"`
		Summary          string              `json:"summary"`
	}
	if err := decodeJSON(r, &body); err != nil {
		writeError(w, http.StatusBadRequest, "bad_json", "Invalid JSON")
		return
	}
	if body.EnvKey == "" {
		body.EnvKey = envParam(r)
	}
	rev, published, err := s.store.SubmitFlagChange(store.SubmitChangeInput{
		EnvKey:  body.EnvKey,
		FlagKey: key,
		Proposed: store.FlagEnvState{
			FlagKey:          key,
			EnvKey:           body.EnvKey,
			Enabled:          body.Enabled,
			DefaultVariant:   body.DefaultVariant,
			OffVariant:       body.OffVariant,
			Prerequisites:    body.Prerequisites,
			ExcludedSubjects: body.ExcludedSubjects,
			Rules:            body.Rules,
		},
		Summary:    body.Summary,
		ActorID:    user.UserID,
		ActorName:  user.Nickname,
		ForceDraft: forceDraft,
	})
	if err != nil {
		mapStoreError(w, err)
		return
	}
	if published {
		_, _ = s.cache.Refresh(body.EnvKey)
	}
	flag, _ := s.store.GetFlag(key, body.EnvKey)
	writeJSON(w, http.StatusOK, map[string]any{
		"published": published,
		"revision":  rev,
		"flag":      flag,
	})
}

func (s *Server) handleKillSwitch(w http.ResponseWriter, r *http.Request, user *auth.User) {
	key := r.PathValue("key")
	var body struct {
		EnvKey string `json:"envKey"`
		Reason string `json:"reason"`
	}
	_ = decodeJSON(r, &body)
	if body.EnvKey == "" {
		body.EnvKey = envParam(r)
	}
	if strings.TrimSpace(body.Reason) == "" {
		body.Reason = "Emergency kill switch triggered"
	}
	rev, cancelled, err := s.store.EmergencyKillSwitch(body.EnvKey, key, user.UserID, user.Nickname, body.Reason)
	if err != nil {
		mapStoreError(w, err)
		return
	}
	_, _ = s.cache.Refresh(body.EnvKey)
	flag, _ := s.store.GetFlag(key, body.EnvKey)
	writeJSON(w, http.StatusOK, map[string]any{
		"revision":       rev,
		"cancelledSteps": cancelled,
		"flag":           flag,
	})
}

func (s *Server) handlePauseFlag(w http.ResponseWriter, r *http.Request, user *auth.User) {
	key := r.PathValue("key")
	var body struct {
		EnvKey string `json:"envKey"`
		Reason string `json:"reason"`
	}
	_ = decodeJSON(r, &body)
	if body.EnvKey == "" {
		body.EnvKey = envParam(r)
	}
	if err := s.store.PauseFlag(body.EnvKey, key, user.UserID, user.Nickname, body.Reason); err != nil {
		mapStoreError(w, err)
		return
	}
	_, _ = s.cache.Refresh(body.EnvKey)
	flag, _ := s.store.GetFlag(key, body.EnvKey)
	writeJSON(w, http.StatusOK, map[string]any{"flag": flag})
}

func (s *Server) handleRollbackFlag(w http.ResponseWriter, r *http.Request, user *auth.User) {
	key := r.PathValue("key")
	var body struct {
		EnvKey         string `json:"envKey"`
		TargetRevision int    `json:"targetRevision"`
		Reason         string `json:"reason"`
	}
	if err := decodeJSON(r, &body); err != nil {
		writeError(w, http.StatusBadRequest, "bad_json", "Invalid JSON")
		return
	}
	if body.EnvKey == "" {
		body.EnvKey = envParam(r)
	}
	rev, err := s.store.RollbackToRevision(body.EnvKey, key, body.TargetRevision, user.UserID, user.Nickname, body.Reason)
	if err != nil {
		mapStoreError(w, err)
		return
	}
	_, _ = s.cache.Refresh(body.EnvKey)
	flag, _ := s.store.GetFlag(key, body.EnvKey)
	writeJSON(w, http.StatusOK, map[string]any{
		"revision": rev,
		"flag":     flag,
	})
}

func (s *Server) handleArchiveFlag(w http.ResponseWriter, r *http.Request, user *auth.User) {
	key := r.PathValue("key")
	if err := s.store.ArchiveFlag(key, user.UserID, user.Nickname); err != nil {
		mapStoreError(w, err)
		return
	}
	_ = s.cache.RefreshAll()
	writeJSON(w, http.StatusOK, map[string]any{"archived": true})
}

func (s *Server) handleCopyEnv(w http.ResponseWriter, r *http.Request, user *auth.User) {
	key := r.PathValue("key")
	var body struct {
		SourceEnv string `json:"sourceEnv"`
		TargetEnv string `json:"targetEnv"`
	}
	if err := decodeJSON(r, &body); err != nil {
		writeError(w, http.StatusBadRequest, "bad_json", "Invalid JSON")
		return
	}
	rev, published, err := s.store.CopyFlagRules(key, body.SourceEnv, body.TargetEnv, user.UserID, user.Nickname)
	if err != nil {
		mapStoreError(w, err)
		return
	}
	if published {
		_, _ = s.cache.Refresh(body.TargetEnv)
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"published": published,
		"revision":  rev,
	})
}

func (s *Server) handleListRollouts(w http.ResponseWriter, r *http.Request, _ *auth.User) {
	key := r.PathValue("key")
	steps, err := s.store.ListRolloutSteps(envParam(r), key)
	if err != nil {
		mapStoreError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"rollouts": steps})
}

func (s *Server) handleScheduleRollouts(w http.ResponseWriter, r *http.Request, user *auth.User) {
	key := r.PathValue("key")
	var body struct {
		EnvKey string                         `json:"envKey"`
		Steps  []store.CreateRolloutStepInput `json:"steps"`
	}
	if err := decodeJSON(r, &body); err != nil {
		writeError(w, http.StatusBadRequest, "bad_json", "Invalid JSON")
		return
	}
	if body.EnvKey == "" {
		body.EnvKey = envParam(r)
	}
	created, err := s.store.ScheduleRolloutSteps(body.EnvKey, key, body.Steps, user.UserID, user.Nickname)
	if err != nil {
		mapStoreError(w, err)
		return
	}
	writeJSON(w, http.StatusCreated, map[string]any{"rollouts": created})
}

func (s *Server) handleCancelRollout(w http.ResponseWriter, r *http.Request, user *auth.User) {
	id := r.PathValue("id")
	if err := s.store.CancelRolloutStep(id, user.UserID, user.Nickname); err != nil {
		mapStoreError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"cancelled": true})
}

// Simulator & Revisions
func (s *Server) handleSimulateEvaluation(w http.ResponseWriter, r *http.Request, _ *auth.User) {
	var body struct {
		EnvKey     string              `json:"envKey"`
		FlagKey    string              `json:"flagKey"`
		SubjectKey string              `json:"subjectKey"`
		Attributes map[string]any      `json:"attributes"`
		At         string              `json:"at"`
		Draft      *store.FlagEnvState `json:"draft,omitempty"`
	}
	if err := decodeJSON(r, &body); err != nil {
		writeError(w, http.StatusBadRequest, "bad_json", "Invalid JSON")
		return
	}
	if body.EnvKey == "" {
		body.EnvKey = "prod"
	}
	if strings.TrimSpace(body.FlagKey) == "" {
		writeError(w, http.StatusUnprocessableEntity, "validation_error", "flagKey is required")
		return
	}
	entry, err := s.cache.Get(body.EnvKey)
	if err != nil {
		mapStoreError(w, err)
		return
	}

	snap := entry.Snapshot
	if body.Draft != nil {
		// Clone shallow map to simulate unsaved draft without mutating atomic snapshot
		cloned := &eval.EnvironmentSnapshot{
			EnvKey:      snap.EnvKey,
			Version:     snap.Version,
			GeneratedAt: snap.GeneratedAt,
			Segments:    snap.Segments,
			Flags:       make(map[string]eval.FlagConfig, len(snap.Flags)),
		}
		for k, v := range snap.Flags {
			cloned.Flags[k] = v
		}
		if existing, ok := cloned.Flags[body.FlagKey]; ok {
			existing.Enabled = body.Draft.Enabled
			existing.KillSwitch = body.Draft.KillSwitch
			existing.DefaultVariant = body.Draft.DefaultVariant
			existing.OffVariant = body.Draft.OffVariant
			existing.Prerequisites = body.Draft.Prerequisites
			existing.ExcludedSubjects = body.Draft.ExcludedSubjects
			existing.Rules = body.Draft.Rules
			cloned.Flags[body.FlagKey] = existing
		}
		snap = cloned
	}

	now := time.Now().UTC()
	if strings.TrimSpace(body.At) != "" {
		if parsed, err := time.Parse(time.RFC3339, strings.TrimSpace(body.At)); err == nil {
			now = parsed.UTC()
		}
	}

	res := eval.Evaluate(snap, body.FlagKey, eval.SubjectContext{
		SubjectKey: body.SubjectKey,
		Attributes: body.Attributes,
	}, eval.EvalOptions{Now: now})

	writeJSON(w, http.StatusOK, map[string]any{
		"result":   res,
		"evalTime": now.Format(time.RFC3339),
	})
}

func (s *Server) handleListRevisions(w http.ResponseWriter, r *http.Request, _ *auth.User) {
	q := r.URL.Query()
	limit, _ := strconv.Atoi(q.Get("limit"))
	revs, err := s.store.ListRevisions(envParam(r), q.Get("flagKey"), q.Get("status"), limit)
	if err != nil {
		mapStoreError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"revisions": revs})
}

func (s *Server) handleDiffRevisions(w http.ResponseWriter, r *http.Request, _ *auth.User) {
	q := r.URL.Query()
	envKey := envParam(r)
	flagKey := strings.TrimSpace(q.Get("flagKey"))
	fromNum, err1 := strconv.Atoi(q.Get("fromRev"))
	toNum, err2 := strconv.Atoi(q.Get("toRev"))
	if flagKey == "" || err1 != nil || err2 != nil {
		writeError(w, http.StatusUnprocessableEntity, "validation_error", "flagKey, fromRev, and toRev are required")
		return
	}
	fromRev, err := s.store.GetRevisionByNumber(envKey, flagKey, fromNum)
	if err != nil {
		mapStoreError(w, err)
		return
	}
	toRev, err := s.store.GetRevisionByNumber(envKey, flagKey, toNum)
	if err != nil {
		mapStoreError(w, err)
		return
	}
	diff := store.ComputeDiff(fromRev.Snapshot, toRev.Snapshot)
	writeJSON(w, http.StatusOK, map[string]any{
		"envKey":  envKey,
		"flagKey": flagKey,
		"fromRev": fromRev,
		"toRev":   toRev,
		"diff":    diff,
	})
}

func (s *Server) handleApproveRevision(w http.ResponseWriter, r *http.Request, user *auth.User) {
	id := r.PathValue("id")
	var body struct {
		Comment string `json:"comment"`
	}
	_ = decodeJSON(r, &body)
	rev, err := s.store.ApproveRevision(id, user.UserID, user.Nickname, body.Comment)
	if err != nil {
		mapStoreError(w, err)
		return
	}
	_, _ = s.cache.Refresh(rev.EnvKey)
	writeJSON(w, http.StatusOK, map[string]any{"revision": rev})
}

func (s *Server) handleRejectRevision(w http.ResponseWriter, r *http.Request, user *auth.User) {
	id := r.PathValue("id")
	var body struct {
		Comment string `json:"comment"`
	}
	_ = decodeJSON(r, &body)
	rev, err := s.store.RejectRevision(id, user.UserID, user.Nickname, body.Comment)
	if err != nil {
		mapStoreError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"revision": rev})
}

// Segments
func (s *Server) handleListSegments(w http.ResponseWriter, r *http.Request, _ *auth.User) {
	segs, err := s.store.ListSegments(envParam(r))
	if err != nil {
		mapStoreError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"segments": segs})
}

func (s *Server) handleUpsertSegment(w http.ResponseWriter, r *http.Request, user *auth.User) {
	var seg store.SegmentRecord
	if err := decodeJSON(r, &seg); err != nil {
		writeError(w, http.StatusBadRequest, "bad_json", "Invalid JSON")
		return
	}
	if key := r.PathValue("key"); key != "" {
		seg.Key = key
	}
	if seg.EnvKey == "" {
		seg.EnvKey = envParam(r)
	}
	saved, err := s.store.UpsertSegment(seg, user.UserID, user.Nickname)
	if err != nil {
		mapStoreError(w, err)
		return
	}
	_, _ = s.cache.Refresh(saved.EnvKey)
	writeJSON(w, http.StatusOK, map[string]any{"segment": saved})
}

func (s *Server) handleDeleteSegment(w http.ResponseWriter, r *http.Request, user *auth.User) {
	key := r.PathValue("key")
	envKey := envParam(r)
	if err := s.store.DeleteSegment(envKey, key, user.UserID, user.Nickname); err != nil {
		mapStoreError(w, err)
		return
	}
	_, _ = s.cache.Refresh(envKey)
	writeJSON(w, http.StatusOK, map[string]any{"deleted": true})
}

// Templates
func (s *Server) handleListTemplates(w http.ResponseWriter, _ *http.Request, _ *auth.User) {
	tpls, err := s.store.ListTemplates()
	if err != nil {
		mapStoreError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"templates": tpls})
}

func (s *Server) handleCreateTemplate(w http.ResponseWriter, r *http.Request, user *auth.User) {
	var tpl store.FlagTemplate
	if err := decodeJSON(r, &tpl); err != nil {
		writeError(w, http.StatusBadRequest, "bad_json", "Invalid JSON")
		return
	}
	created, err := s.store.CreateTemplate(tpl, user.UserID)
	if err != nil {
		mapStoreError(w, err)
		return
	}
	writeJSON(w, http.StatusCreated, map[string]any{"template": created})
}

func (s *Server) handleDeleteTemplate(w http.ResponseWriter, r *http.Request, _ *auth.User) {
	if err := s.store.DeleteTemplate(r.PathValue("id")); err != nil {
		mapStoreError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"deleted": true})
}

// SDK Tokens & Consumption
func (s *Server) handleListClientTokens(w http.ResponseWriter, r *http.Request, _ *auth.User) {
	tokens, err := s.store.ListClientTokens(envParam(r))
	if err != nil {
		mapStoreError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"tokens": tokens})
}

func (s *Server) handleCreateClientToken(w http.ResponseWriter, r *http.Request, user *auth.User) {
	var body struct {
		EnvKey       string   `json:"envKey"`
		Name         string   `json:"name"`
		Scope        string   `json:"scope"`
		AllowedFlags []string `json:"allowedFlags"`
	}
	if err := decodeJSON(r, &body); err != nil {
		writeError(w, http.StatusBadRequest, "bad_json", "Invalid JSON")
		return
	}
	if body.EnvKey == "" {
		body.EnvKey = envParam(r)
	}
	tk, err := s.store.CreateClientToken(body.EnvKey, body.Name, body.Scope, body.AllowedFlags, user.UserID, user.Nickname)
	if err != nil {
		mapStoreError(w, err)
		return
	}
	writeJSON(w, http.StatusCreated, map[string]any{"token": tk})
}

func (s *Server) handleRevokeClientToken(w http.ResponseWriter, r *http.Request, user *auth.User) {
	if err := s.store.RevokeClientToken(r.PathValue("id"), user.UserID, user.Nickname); err != nil {
		mapStoreError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"revoked": true})
}

func (s *Server) handleClientFreshness(w http.ResponseWriter, r *http.Request, _ *auth.User) {
	envKey := envParam(r)
	clients, hits, err := s.store.GetClientFreshness(envKey)
	if err != nil {
		mapStoreError(w, err)
		return
	}
	cleanupFlags, _ := s.store.ListFlags(envKey, "", "all", "all", true, false)
	writeJSON(w, http.StatusOK, map[string]any{
		"envKey":       envKey,
		"clients":      clients,
		"hitStats":     hits,
		"cleanupFlags": cleanupFlags,
	})
}

func extractSDKToken(r *http.Request) string {
	if v := strings.TrimSpace(r.Header.Get("X-Flags-Token")); v != "" {
		return v
	}
	authz := strings.TrimSpace(r.Header.Get("Authorization"))
	if len(authz) > 7 && strings.EqualFold(authz[:7], "Bearer ") {
		return strings.TrimSpace(authz[7:])
	}
	return ""
}

// handleSDKSnapshot serves the atomic.Pointer immutable snapshot with ETag / 304 Not Modified.
func (s *Server) handleSDKSnapshot(w http.ResponseWriter, r *http.Request) {
	rawToken := extractSDKToken(r)
	if rawToken == "" {
		writeError(w, http.StatusUnauthorized, "missing_token", "SDK environment token required")
		return
	}
	tk, err := s.store.VerifyClientToken(rawToken)
	if err != nil {
		writeError(w, http.StatusUnauthorized, "invalid_token", "Invalid or revoked SDK token")
		return
	}
	if tk.Scope != "server_snapshot" {
		writeError(w, http.StatusForbidden, "scope_forbidden", "Token scope does not permit full snapshot pull")
		return
	}

	entry, err := s.cache.Get(tk.EnvKey)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "snapshot_error", "Failed to load snapshot")
		return
	}

	w.Header().Set("ETag", entry.ETag)
	w.Header().Set("Cache-Control", "no-cache")
	w.Header().Set("X-Flags-Env", tk.EnvKey)
	w.Header().Set("X-Flags-Poll-Interval", "30")
	w.Header().Set("X-Flags-Hard-Expiry", "300")

	if inm := strings.TrimSpace(r.Header.Get("If-None-Match")); inm != "" && inm == entry.ETag {
		s.store.RecordPullStat(tk.EnvKey, tk.ID, tk.Name, entry.ETag, true)
		w.WriteHeader(http.StatusNotModified)
		return
	}

	s.store.RecordPullStat(tk.EnvKey, tk.ID, tk.Name, entry.ETag, false)
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.WriteHeader(http.StatusOK)
	_, _ = w.Write(entry.JSON)
}

// handleSDKEval evaluates only permitted flags for frontend clients; NEVER logs raw subject attributes.
func (s *Server) handleSDKEval(w http.ResponseWriter, r *http.Request) {
	rawToken := extractSDKToken(r)
	if rawToken == "" {
		writeError(w, http.StatusUnauthorized, "missing_token", "SDK client token required")
		return
	}
	tk, err := s.store.VerifyClientToken(rawToken)
	if err != nil {
		writeError(w, http.StatusUnauthorized, "invalid_token", "Invalid or revoked SDK token")
		return
	}

	var body struct {
		SubjectKey string         `json:"subjectKey"`
		Attributes map[string]any `json:"attributes"`
		FlagKeys   []string       `json:"flagKeys"`
	}
	if err := decodeJSON(r, &body); err != nil {
		writeError(w, http.StatusBadRequest, "bad_json", "Invalid JSON")
		return
	}

	entry, err := s.cache.Get(tk.EnvKey)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "snapshot_error", "Failed to load snapshot")
		return
	}

	allowed := make(map[string]bool)
	if len(tk.AllowedFlags) > 0 {
		for _, fk := range tk.AllowedFlags {
			allowed[fk] = true
		}
	}

	targets := body.FlagKeys
	if len(targets) == 0 {
		if len(tk.AllowedFlags) > 0 {
			targets = tk.AllowedFlags
		} else {
			for fk := range entry.Snapshot.Flags {
				targets = append(targets, fk)
			}
		}
	}

	type lightResult struct {
		VariantKey string `json:"variantKey"`
		Value      any    `json:"value"`
		Reason     string `json:"reason"`
		Revision   int    `json:"revision"`
	}
	results := make(map[string]lightResult)
	for _, fk := range targets {
		if len(allowed) > 0 && !allowed[fk] {
			continue // Strictly restrict to permitted flags
		}
		if _, exists := entry.Snapshot.Flags[fk]; !exists {
			continue
		}
		res := eval.Evaluate(entry.Snapshot, fk, eval.SubjectContext{
			SubjectKey: body.SubjectKey,
			Attributes: body.Attributes,
		})
		results[fk] = lightResult{
			VariantKey: res.VariantKey,
			Value:      res.Value,
			Reason:     res.Reason,
			Revision:   res.Revision,
		}
		// Record ONLY anonymous aggregated counts — never raw attributes or subjectKey
		s.store.RecordAnonymousEvalHit(tk.EnvKey, fk, res.VariantKey)
	}
	s.store.RecordPullStat(tk.EnvKey, tk.ID, tk.Name, entry.ETag, false)

	writeJSON(w, http.StatusOK, map[string]any{
		"envKey":      tk.EnvKey,
		"version":     entry.Snapshot.Version,
		"pollSeconds": 30,
		"hardExpiry":  300,
		"flags":       results,
	})
}

// Audit & Import/Export
func (s *Server) handleListAudit(w http.ResponseWriter, r *http.Request, _ *auth.User) {
	limit, _ := strconv.Atoi(r.URL.Query().Get("limit"))
	events, err := s.store.ListAuditEvents(envParam(r), limit)
	if err != nil {
		mapStoreError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"events": events})
}

func csvSafe(s string) string {
	trimmed := strings.TrimLeft(s, " \t")
	if len(trimmed) > 0 && (trimmed[0] == '=' || trimmed[0] == '+' || trimmed[0] == '-' || trimmed[0] == '@') {
		return "'" + s
	}
	return s
}

func (s *Server) handleExportCSV(w http.ResponseWriter, r *http.Request, _ *auth.User) {
	envKey := envParam(r)
	flags, err := s.store.ListFlags(envKey, "", "all", "all", false, false)
	if err != nil {
		mapStoreError(w, err)
		return
	}
	var buf bytes.Buffer
	buf.Write([]byte{0xEF, 0xBB, 0xBF}) // UTF-8 BOM
	cw := csv.NewWriter(&buf)
	_ = cw.Write([]string{"key", "name", "type", "env", "status", "enabled", "kill_switch", "default_variant", "owner", "cleanup_date", "revision", "purpose", "tags"})
	for _, f := range flags {
		st := f.EnvState
		_ = cw.Write([]string{
			csvSafe(f.Key),
			csvSafe(f.Name),
			f.Type,
			envKey,
			st.Status,
			strconv.FormatBool(st.Enabled),
			strconv.FormatBool(st.KillSwitch),
			csvSafe(st.DefaultVariant),
			csvSafe(f.OwnerName),
			csvSafe(f.CleanupDate),
			strconv.Itoa(st.CurrentRevision),
			csvSafe(f.Purpose),
			csvSafe(strings.Join(f.Tags, "|")),
		})
	}
	cw.Flush()
	w.Header().Set("Content-Type", "text/csv; charset=utf-8")
	w.Header().Set("Content-Disposition", fmt.Sprintf(`attachment; filename="flags-%s.csv"`, envKey))
	w.WriteHeader(http.StatusOK)
	_, _ = w.Write(buf.Bytes())
}

// Sanitized JSON export: strictly excludes all SDK tokens, hashes, and credentials.
func (s *Server) handleExportJSON(w http.ResponseWriter, r *http.Request, _ *auth.User) {
	envKey := envParam(r)
	flags, err := s.store.ListFlags(envKey, "", "all", "all", false, false)
	if err != nil {
		mapStoreError(w, err)
		return
	}
	segments, _ := s.store.ListSegments(envKey)
	payload := map[string]any{
		"schema":      "flags.sanitized.v1",
		"exportedAt":  store.NowUTC(),
		"envKey":      envKey,
		"credentials": "excluded",
		"flags":       flags,
		"segments":    segments,
	}
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.Header().Set("Content-Disposition", fmt.Sprintf(`attachment; filename="flags-%s-sanitized.json"`, envKey))
	writeJSON(w, http.StatusOK, payload)
}

type importBundle struct {
	EnvKey   string                `json:"envKey"`
	Flags    []store.FlagRecord    `json:"flags"`
	Segments []store.SegmentRecord `json:"segments"`
}

func (s *Server) handleImportPreview(w http.ResponseWriter, r *http.Request, _ *auth.User) {
	var bundle importBundle
	if err := decodeJSON(r, &bundle); err != nil {
		writeError(w, http.StatusBadRequest, "bad_json", "Invalid JSON import payload")
		return
	}
	if bundle.EnvKey == "" {
		bundle.EnvKey = envParam(r)
	}
	existingFlags, _ := s.store.ListFlags(bundle.EnvKey, "", "all", "all", false, true)
	existingMap := make(map[string]bool, len(existingFlags))
	for _, f := range existingFlags {
		existingMap[f.Key] = true
	}

	var toCreate, toUpdate int
	var errs []string
	// Build combined prereq graph for cycle validation
	graph := make(map[string][]string)
	for _, f := range existingFlags {
		if f.EnvState != nil {
			for _, p := range f.EnvState.Prerequisites {
				graph[f.Key] = append(graph[f.Key], p.FlagKey)
			}
		}
	}
	for i, f := range bundle.Flags {
		if strings.TrimSpace(f.Key) == "" || strings.TrimSpace(f.Name) == "" {
			errs = append(errs, fmt.Sprintf("flag[%d]: missing key or name", i))
			continue
		}
		if existingMap[f.Key] {
			toUpdate++
		} else {
			toCreate++
		}
		if f.EnvState != nil {
			deps := make([]string, 0, len(f.EnvState.Prerequisites))
			for _, p := range f.EnvState.Prerequisites {
				deps = append(deps, p.FlagKey)
			}
			graph[f.Key] = deps
		}
	}
	if cycle := eval.DetectCycle(graph); cycle != nil {
		errs = append(errs, "prerequisite cycle detected: "+strings.Join(cycle, " -> "))
	}

	writeJSON(w, http.StatusOK, map[string]any{
		"envKey":        bundle.EnvKey,
		"createCount":   toCreate,
		"updateCount":   toUpdate,
		"segmentsCount": len(bundle.Segments),
		"errors":        errs,
		"valid":         len(errs) == 0,
	})
}

func (s *Server) handleImportApply(w http.ResponseWriter, r *http.Request, user *auth.User) {
	var bundle importBundle
	if err := decodeJSON(r, &bundle); err != nil {
		writeError(w, http.StatusBadRequest, "bad_json", "Invalid JSON import payload")
		return
	}
	if bundle.EnvKey == "" {
		bundle.EnvKey = envParam(r)
	}

	var created, updated int
	var failed []string
	for _, seg := range bundle.Segments {
		seg.EnvKey = bundle.EnvKey
		_, _ = s.store.UpsertSegment(seg, user.UserID, user.Nickname)
	}
	for _, f := range bundle.Flags {
		if strings.TrimSpace(f.Key) == "" || strings.TrimSpace(f.Name) == "" {
			failed = append(failed, f.Key+": missing key or name")
			continue
		}
		_, err := s.store.GetFlag(f.Key, bundle.EnvKey)
		if errors.Is(err, store.ErrNotFound) {
			var prereqs []eval.Prerequisite
			var rules []eval.Rule
			if f.EnvState != nil {
				prereqs = f.EnvState.Prerequisites
				rules = f.EnvState.Rules
			}
			_, err = s.store.CreateFlag(store.CreateFlagInput{
				Key: f.Key, Name: f.Name, Description: f.Description, Type: f.Type,
				Variants: f.Variants, DefaultVariant: f.DefaultVariant, OffVariant: f.OffVariant,
				OwnerUserID: user.UserID, OwnerName: user.Nickname, Purpose: f.Purpose,
				CleanupDate: f.CleanupDate, Tags: f.Tags, Prerequisites: prereqs, Rules: rules,
				CreatedBy: user.UserID, CreatedByName: user.Nickname,
			})
			if err != nil {
				failed = append(failed, f.Key+": "+err.Error())
				continue
			}
			created++
		} else {
			if f.EnvState != nil {
				_, _, err = s.store.SubmitFlagChange(store.SubmitChangeInput{
					EnvKey:     bundle.EnvKey,
					FlagKey:    f.Key,
					Proposed:   *f.EnvState,
					Summary:    "Imported configuration",
					ActorID:    user.UserID,
					ActorName:  user.Nickname,
					ForceDraft: bundle.EnvKey == "prod",
				})
				if err != nil {
					failed = append(failed, f.Key+": "+err.Error())
					continue
				}
			}
			updated++
		}
	}
	_, _ = s.cache.Refresh(bundle.EnvKey)
	writeJSON(w, http.StatusOK, map[string]any{
		"created": created,
		"updated": updated,
		"failed":  failed,
	})
}

// Unified Federated Search
func (s *Server) handleUnifiedSearch(w http.ResponseWriter, r *http.Request, _ *auth.User) {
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

	isEN := strings.HasPrefix(strings.ToLower(strings.TrimSpace(r.Header.Get("Accept-Language"))), "en")

	resp := store.UnifiedSearchResponse{
		Entries:     []store.UnifiedSearchEntry{},
		IsPaginated: false,
		Cursor:      "",
	}
	if term == "" {
		writeJSON(w, http.StatusOK, resp)
		return
	}

	lowerTerm := strings.ToLower(term)
	targetEnv, envMatched := detectSearchEnv(lowerTerm)

	flags, err := s.store.ListFlags(targetEnv, "", "all", "all", false, false)
	if err != nil {
		mapStoreError(w, err)
		return
	}

	allEntries := make([]store.UnifiedSearchEntry, 0, len(flags))
	for _, f := range flags {
		if !matchesFlagSearch(f, lowerTerm, envMatched) {
			continue
		}
		allEntries = append(allEntries, buildFlagSearchEntry(f, targetEnv, isEN))
	}

	segments, err := s.store.ListSegments(targetEnv)
	if err != nil {
		mapStoreError(w, err)
		return
	}
	for _, seg := range segments {
		if !matchesSegmentSearch(seg, lowerTerm) {
			continue
		}
		allEntries = append(allEntries, buildSegmentSearchEntry(seg, targetEnv, isEN))
	}

	if offset >= len(allEntries) {
		writeJSON(w, http.StatusOK, resp)
		return
	}
	end := offset + limit
	if end < len(allEntries) {
		resp.IsPaginated = true
		resp.Cursor = strconv.Itoa(end)
	} else {
		end = len(allEntries)
	}
	resp.Entries = allEntries[offset:end]
	writeJSON(w, http.StatusOK, resp)
}

func detectSearchEnv(lowerTerm string) (string, bool) {
	switch lowerTerm {
	case "dev", "development", "开发", "开发环境":
		return "dev", true
	case "staging", "stage", "预发", "预发环境":
		return "staging", true
	case "prod", "production", "生产", "生产环境":
		return "prod", true
	default:
		return "prod", false
	}
}

func matchesFlagSearch(f store.FlagRecord, lowerTerm string, envMatched bool) bool {
	if envMatched && f.EnvState != nil && (f.EnvState.Enabled || f.EnvState.KillSwitch || f.EnvState.Status != "draft") {
		return true
	}
	fields := []string{
		f.Key,
		f.Name,
		f.Description,
		f.Purpose,
		f.Type,
		f.OwnerName,
	}
	if f.EnvState != nil {
		fields = append(fields, f.EnvState.Status, f.EnvState.EnvKey)
		if f.EnvState.KillSwitch {
			fields = append(fields, "killed", "熔断")
		}
		if f.PendingRevID != "" {
			fields = append(fields, "pending_review", "待复核")
		}
	}
	if f.Type == "multivariate" {
		fields = append(fields, "多变体")
	} else {
		fields = append(fields, "布尔")
	}
	for _, field := range fields {
		if field != "" && strings.Contains(strings.ToLower(field), lowerTerm) {
			return true
		}
	}
	for _, tag := range f.Tags {
		if tag != "" && strings.Contains(strings.ToLower(tag), lowerTerm) {
			return true
		}
	}
	return false
}

func matchesSegmentSearch(seg store.SegmentRecord, lowerTerm string) bool {
	for _, field := range []string{seg.Key, seg.Name, seg.Description, "segment", "属性分群"} {
		if field != "" && strings.Contains(strings.ToLower(field), lowerTerm) {
			return true
		}
	}
	for _, cond := range seg.Conditions {
		if cond.Attribute != "" && strings.Contains(strings.ToLower(cond.Attribute), lowerTerm) {
			return true
		}
		for _, v := range cond.Values {
			if v != "" && strings.Contains(strings.ToLower(v), lowerTerm) {
				return true
			}
		}
	}
	return false
}

func buildFlagSearchEntry(f store.FlagRecord, envKey string, isEN bool) store.UnifiedSearchEntry {
	tags := make([]store.UnifiedSearchTag, 0, 3)

	// Tag 1: runtime status
	statusLabel, statusTone := flagSearchStatusTag(f, isEN)
	tags = append(tags, store.UnifiedSearchTag{Name: statusLabel, Tone: statusTone})

	// Tag 2: flag type
	if f.Type == "multivariate" {
		label := "多变体"
		if isEN {
			label = "Multivariate"
		}
		tags = append(tags, store.UnifiedSearchTag{Name: label, Tone: "info"})
	} else {
		label := "布尔开关"
		if isEN {
			label = "Boolean"
		}
		tags = append(tags, store.UnifiedSearchTag{Name: label, Tone: "muted"})
	}

	// Tag 3: first custom tag if present
	for _, t := range f.Tags {
		trimmed := strings.TrimSpace(t)
		if trimmed != "" && len(tags) < 3 {
			tags = append(tags, store.UnifiedSearchTag{Name: trimmed, Tone: "info"})
			break
		}
	}

	desc := strings.TrimSpace(f.Description)
	if desc == "" {
		desc = strings.TrimSpace(f.Purpose)
	}
	if desc != "" {
		desc = f.Key + " · " + desc
	} else {
		desc = f.Key
	}

	activity := f.UpdatedAt
	if f.EnvState != nil && f.EnvState.UpdatedAt > activity {
		activity = f.EnvState.UpdatedAt
	}

	id := f.ID
	if id == "" {
		id = f.Key
	}
	title := f.Name
	if title == "" {
		title = f.Key
	}

	return store.UnifiedSearchEntry{
		ID:       id,
		Title:    title,
		Desc:     desc,
		Activity: activity,
		Icon:     "",
		Tags:     tags,
		Open: &store.UnifiedSearchOpen{
			Key: "home",
			Query: map[string]any{
				"flag": f.Key,
				"env":  envKey,
			},
		},
	}
}

func flagSearchStatusTag(f store.FlagRecord, isEN bool) (string, string) {
	st := f.EnvState
	if st == nil {
		if isEN {
			return "Draft", "muted"
		}
		return "草稿", "muted"
	}
	if st.KillSwitch || st.Status == "killed" {
		if isEN {
			return "Killed", "danger"
		}
		return "已熔断", "danger"
	}
	if f.PendingRevID != "" || st.Status == "pending_review" {
		if isEN {
			return "Pending Review", "warning"
		}
		return "待复核", "warning"
	}
	if st.Status == "active" && st.Enabled {
		if isEN {
			return "Active", "success"
		}
		return "已启用", "success"
	}
	if st.Status == "paused" {
		if isEN {
			return "Paused", "warning"
		}
		return "已暂停", "warning"
	}
	if st.Status == "scheduled" {
		if isEN {
			return "Scheduled", "info"
		}
		return "计划扩量", "info"
	}
	if isEN {
		return "Draft", "muted"
	}
	return "草稿", "muted"
}

func buildSegmentSearchEntry(seg store.SegmentRecord, envKey string, isEN bool) store.UnifiedSearchEntry {
	tags := make([]store.UnifiedSearchTag, 0, 2)
	segLabel := "属性分群"
	if isEN {
		segLabel = "Segment"
	}
	tags = append(tags, store.UnifiedSearchTag{Name: segLabel, Tone: "info"})
	if len(seg.Conditions) > 0 {
		condLabel := fmt.Sprintf("%d 条条件", len(seg.Conditions))
		if isEN {
			condLabel = fmt.Sprintf("%d conditions", len(seg.Conditions))
		}
		tags = append(tags, store.UnifiedSearchTag{Name: condLabel, Tone: "muted"})
	}

	desc := strings.TrimSpace(seg.Description)
	if desc != "" {
		desc = seg.Key + " · " + desc
	} else {
		desc = seg.Key
	}

	title := seg.Name
	if title == "" {
		title = seg.Key
	}

	return store.UnifiedSearchEntry{
		ID:       "seg:" + seg.Key,
		Title:    title,
		Desc:     desc,
		Activity: seg.UpdatedAt,
		Icon:     "",
		Tags:     tags,
		Open: &store.UnifiedSearchOpen{
			Key: "home",
			Query: map[string]any{
				"tab":     "segments",
				"segment": seg.Key,
				"env":     envKey,
			},
		},
	}
}

// Static SPA handler with .br / .gz precompression priority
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

	// Security check: ensure resolved path stays inside staticDir
	absDir, _ := filepath.Abs(s.staticDir)
	absFile, _ := filepath.Abs(fullPath)
	if !strings.HasPrefix(absFile, absDir) {
		http.NotFound(w, r)
		return
	}

	info, err := os.Stat(fullPath)
	if err != nil || info.IsDir() {
		// SPA fallback to index.html for non-asset routes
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

	// Set Content-Type based on original file extension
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

	// Prefer precompressed .br, then .gz if client supports it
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
