package scheduler

import (
	"context"
	"log"
	"time"

	"dootask-flags/internal/snapshot"
	"dootask-flags/internal/store"
)

type Scheduler struct {
	store    *store.Store
	cache    *snapshot.Cache
	interval time.Duration
}

func New(st *store.Store, cache *snapshot.Cache, interval time.Duration) *Scheduler {
	if interval <= 0 {
		interval = 15 * time.Second
	}
	return &Scheduler{
		store:    st,
		cache:    cache,
		interval: interval,
	}
}

// Start runs the background progressive rollout scanner until ctx is cancelled.
func (s *Scheduler) Start(ctx context.Context) {
	ticker := time.NewTicker(s.interval)
	defer ticker.Stop()

	// Run one catch-up sweep immediately on boot
	s.Tick(time.Now().UTC())

	for {
		select {
		case <-ctx.Done():
			return
		case now := <-ticker.C:
			s.Tick(now.UTC())
		}
	}
}

// Tick scans all due rollout steps and executes them with revision + kill-switch verification.
func (s *Scheduler) Tick(now time.Time) int {
	ids, err := s.store.FindDueRolloutStepIDs(now)
	if err != nil {
		log.Printf("[scheduler] find due steps error: %v", err)
		return 0
	}
	executedCount := 0
	dirtyEnvs := make(map[string]bool)
	for _, id := range ids {
		ok, envKey, err := s.store.ExecuteRolloutStep(id, now)
		if err != nil {
			log.Printf("[scheduler] execute step %s error: %v", id, err)
			continue
		}
		if ok {
			executedCount++
			dirtyEnvs[envKey] = true
		}
	}
	for envKey := range dirtyEnvs {
		if _, err := s.cache.Refresh(envKey); err != nil {
			log.Printf("[scheduler] refresh snapshot %s error: %v", envKey, err)
		}
	}
	return executedCount
}
