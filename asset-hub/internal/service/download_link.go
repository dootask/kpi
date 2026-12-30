package service

import (
	"net/http"
	"net/http/httptest"
	"strings"
	"sync"
	"time"

	"github.com/google/uuid"
)

const (
	downloadLinkTTL = 60 * time.Second
	apiBasePrefix   = "/apps/asset-hub/api/"
	shortAPIPrefix  = "/api/"
	linkBasePrefix  = "/apps/asset-hub/api/downloads/"
)

type downloadLinkEntry struct {
	path          string
	authorization string
	locale        string
	expiresAt     time.Time
}

type DownloadLinkManager struct {
	mu    sync.Mutex
	links map[string]downloadLinkEntry
}

func NewDownloadLinkManager() *DownloadLinkManager {
	return &DownloadLinkManager{
		links: make(map[string]downloadLinkEntry),
	}
}

func IsDownloadablePath(p string) bool {
	if strings.Contains(p, "..") || strings.Contains(p, "//") {
		return false
	}
	if strings.HasPrefix(p, apiBasePrefix) && !strings.HasPrefix(p, linkBasePrefix) {
		return true
	}
	if strings.HasPrefix(p, shortAPIPrefix) && !strings.HasPrefix(p, "/api/downloads/") {
		return true
	}
	return false
}

func (m *DownloadLinkManager) Create(path string, r *http.Request) string {
	now := time.Now()
	id := uuid.NewString()
	m.mu.Lock()
	for k, v := range m.links {
		if !v.expiresAt.After(now) {
			delete(m.links, k)
		}
	}
	m.links[id] = downloadLinkEntry{
		path:          path,
		authorization: r.Header.Get("Authorization"),
		locale:        r.Header.Get("X-User-Locale"),
		expiresAt:     now.Add(downloadLinkTTL),
	}
	m.mu.Unlock()
	return linkBasePrefix + id
}

func (m *DownloadLinkManager) Serve(id string, handler http.Handler, w http.ResponseWriter, r *http.Request) bool {
	now := time.Now()
	m.mu.Lock()
	for k, v := range m.links {
		if !v.expiresAt.After(now) {
			delete(m.links, k)
		}
	}
	entry, ok := m.links[id]
	m.mu.Unlock()
	if !ok {
		return false
	}

	subReq := httptest.NewRequest(http.MethodGet, entry.path, nil).WithContext(r.Context())
	if entry.authorization != "" {
		subReq.Header.Set("Authorization", entry.authorization)
	}
	if entry.locale != "" {
		subReq.Header.Set("X-User-Locale", entry.locale)
	}
	subReq.Host = r.Host

	rec := httptest.NewRecorder()
	handler.ServeHTTP(rec, subReq)

	for _, hdr := range []string{"Content-Type", "Content-Disposition", "Content-Length", "Cache-Control"} {
		if v := rec.Header().Get(hdr); v != "" {
			w.Header().Set(hdr, v)
		}
	}
	w.WriteHeader(rec.Code)
	_, _ = w.Write(rec.Body.Bytes())
	return true
}
