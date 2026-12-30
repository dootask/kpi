package httpapi

import (
	"database/sql"
	"encoding/json"
	"net/http"
	"strings"

	"github.com/dootask/pdf-tools/internal/auth"
	"github.com/dootask/pdf-tools/internal/config"
	"github.com/dootask/pdf-tools/internal/db"
	"github.com/dootask/pdf-tools/internal/repo"
	"github.com/dootask/pdf-tools/internal/static"
)

type Server struct {
	cfg           *config.Config
	db            *sql.DB
	store         *repo.Store
	auth          *auth.Authenticator
	staticHandler *static.Handler
	mux           *http.ServeMux
}

func NewServer(cfg *config.Config, database *sql.DB, authenticator *auth.Authenticator) *Server {
	s := &Server{
		cfg:           cfg,
		db:            database,
		store:         repo.NewStore(database),
		auth:          authenticator,
		staticHandler: static.NewHandler(cfg.StaticDir),
		mux:           http.NewServeMux(),
	}
	s.registerRoutes()
	return s
}

func (s *Server) registerRoutes() {
	s.mux.HandleFunc("/api/health", s.handleHealth)
	s.mux.HandleFunc("/api/me", s.requireAuth(s.handleMe))

	s.mux.HandleFunc("/api/presets", s.requireAuth(s.handlePresets))
	s.mux.HandleFunc("/api/presets/", s.requireAuth(s.handlePresetByID))

	s.mux.HandleFunc("/api/signatures", s.requireAuth(s.handleSignatures))
	s.mux.HandleFunc("/api/signatures/", s.requireAuth(s.handleSignatureByID))

	s.mux.HandleFunc("/api/history", s.requireAuth(s.handleHistory))
	s.mux.HandleFunc("/api/history/", s.requireAuth(s.handleHistoryByID))

	s.mux.HandleFunc("/api/pdf/encrypt", s.requireAuth(s.handlePDFEncrypt))
	s.mux.HandleFunc("/api/pdf/decrypt", s.requireAuth(s.handlePDFDecrypt))
	s.mux.HandleFunc("/api/pdf/optimize", s.requireAuth(s.handlePDFOptimize))
	s.mux.HandleFunc("/api/pdf/inspect", s.requireAuth(s.handlePDFInspect))
	s.mux.HandleFunc("/api/pdf/merge", s.requireAuth(s.handlePDFMerge))
	s.mux.HandleFunc("/api/pdf/split", s.requireAuth(s.handlePDFSplit))

	s.mux.Handle("/", s.staticHandler)
}

func (s *Server) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	// Support requests arriving either stripped ("/api/...") or prefixed ("/apps/pdf-tools/api/...")
	if strings.HasPrefix(r.URL.Path, static.BasePath+"/api/") {
		r2 := r.Clone(r.Context())
		r2.URL.Path = strings.TrimPrefix(r.URL.Path, static.BasePath)
		s.mux.ServeHTTP(w, r2)
		return
	}
	s.mux.ServeHTTP(w, r)
}

type authedHandler func(w http.ResponseWriter, r *http.Request, user *auth.User)

func (s *Server) requireAuth(next authedHandler) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		user := s.auth.Resolve(r)
		if user == nil {
			writeError(w, http.StatusUnauthorized, "unauthorized", "Authentication required")
			return
		}
		next(w, r, user)
	}
}

func (s *Server) handleHealth(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodGet && r.Method != http.MethodHead {
		writeError(w, http.StatusMethodNotAllowed, "method_not_allowed", "Method not allowed")
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"ok":          true,
		"service":     "pdf-tools",
		"version":     s.cfg.Version,
		"sqliteMode":  db.JournalMode(s.db),
		"maxUploadMB": s.cfg.MaxUploadMB,
	})
}

func (s *Server) handleMe(w http.ResponseWriter, r *http.Request, user *auth.User) {
	if r.Method != http.MethodGet {
		writeError(w, http.StatusMethodNotAllowed, "method_not_allowed", "Method not allowed")
		return
	}
	presetCount, historyCount, sigCount := s.store.CountsForUser(user.UserID)
	writeJSON(w, http.StatusOK, map[string]any{
		"user":        user,
		"maxUploadMB": s.cfg.MaxUploadMB,
		"counts": map[string]int{
			"presets":    presetCount,
			"history":    historyCount,
			"signatures": sigCount,
		},
	})
}

func writeJSON(w http.ResponseWriter, status int, payload any) {
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.Header().Set("Cache-Control", "no-store")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(payload)
}

func writeError(w http.ResponseWriter, status int, code, message string) {
	writeJSON(w, status, map[string]any{
		"error":   code,
		"message": message,
	})
}
