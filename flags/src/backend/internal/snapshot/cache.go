package snapshot

import (
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"sync"
	"sync/atomic"

	"dootask-flags/internal/eval"
	"dootask-flags/internal/store"
)

// Entry holds an immutable serialized snapshot and its deterministic ETag.
type Entry struct {
	Snapshot *eval.EnvironmentSnapshot
	JSON     []byte
	ETag     string
}

// Cache maintains lock-free atomic.Pointer snapshots per environment.
type Cache struct {
	store *store.Store
	mu    sync.RWMutex
	envs  map[string]*atomic.Pointer[Entry]
}

func NewCache(st *store.Store) *Cache {
	c := &Cache{
		store: st,
		envs:  make(map[string]*atomic.Pointer[Entry]),
	}
	for _, k := range []string{"dev", "staging", "prod"} {
		c.envs[k] = &atomic.Pointer[Entry]{}
	}
	return c
}

func (c *Cache) ptr(envKey string) *atomic.Pointer[Entry] {
	c.mu.RLock()
	p, ok := c.envs[envKey]
	c.mu.RUnlock()
	if ok {
		return p
	}
	c.mu.Lock()
	defer c.mu.Unlock()
	if p, ok = c.envs[envKey]; ok {
		return p
	}
	p = &atomic.Pointer[Entry]{}
	c.envs[envKey] = p
	return p
}

// Refresh rebuilds the immutable snapshot for envKey and swaps it atomically.
func (c *Cache) Refresh(envKey string) (*Entry, error) {
	snap, err := c.store.BuildEnvironmentSnapshot(envKey)
	if err != nil {
		return nil, err
	}
	// Compute deterministic ETag ignoring GeneratedAt so identical configs produce identical ETag
	hashPayload := struct {
		EnvKey   string                     `json:"envKey"`
		Version  int64                      `json:"version"`
		Flags    map[string]eval.FlagConfig `json:"flags"`
		Segments map[string]eval.Segment    `json:"segments"`
	}{
		EnvKey:   snap.EnvKey,
		Version:  snap.Version,
		Flags:    snap.Flags,
		Segments: snap.Segments,
	}
	canonicalBytes, err := json.Marshal(hashPayload)
	if err != nil {
		return nil, err
	}
	sum := sha256.Sum256(canonicalBytes)
	etag := fmt.Sprintf(`"v%d-%s"`, snap.Version, hex.EncodeToString(sum[:8]))

	fullJSON, err := json.Marshal(snap)
	if err != nil {
		return nil, err
	}
	entry := &Entry{
		Snapshot: snap,
		JSON:     fullJSON,
		ETag:     etag,
	}
	c.ptr(envKey).Store(entry)
	return entry, nil
}

// RefreshAll warms all known environments on startup.
func (c *Cache) RefreshAll() error {
	for _, k := range []string{"dev", "staging", "prod"} {
		if _, err := c.Refresh(k); err != nil {
			return err
		}
	}
	return nil
}

// Get returns the current immutable snapshot entry lock-free via atomic.Pointer.
func (c *Cache) Get(envKey string) (*Entry, error) {
	if entry := c.ptr(envKey).Load(); entry != nil {
		return entry, nil
	}
	return c.Refresh(envKey)
}
