package main

import (
	"context"
	"log"
	"net/http"
	"os"
	"os/signal"
	"strconv"
	"strings"
	"syscall"
	"time"

	"dootask-flags/internal/auth"
	"dootask-flags/internal/httpapi"
	"dootask-flags/internal/scheduler"
	"dootask-flags/internal/snapshot"
	"dootask-flags/internal/store"
)

func main() {
	port := envOr("PORT", "3000")
	dataDir := envOr("DATA_DIR", "./data")
	staticDir := envOr("STATIC_DIR", "./public")
	version := envOr("FLAGS_VERSION", "0.1.0")
	skipSeed := strings.EqualFold(os.Getenv("FLAGS_SKIP_SEED"), "true")
	tickSec, _ := strconv.Atoi(envOr("FLAGS_ROLLOUT_TICK_SEC", "15"))
	if tickSec <= 0 {
		tickSec = 15
	}

	st, err := store.Open(dataDir)
	if err != nil {
		log.Fatalf("[flags] open store failed: %v", err)
	}
	defer st.Close()

	if err := st.SeedIfEmpty(skipSeed); err != nil {
		log.Fatalf("[flags] seed failed: %v", err)
	}

	cache := snapshot.NewCache(st)
	if err := cache.RefreshAll(); err != nil {
		log.Fatalf("[flags] warm snapshot cache failed: %v", err)
	}

	authenticator := auth.NewAuthenticator(
		os.Getenv("DOOTASK_SERVER"),
		os.Getenv("FLAGS_ADMIN_USER_IDS"),
		os.Getenv("FLAGS_PROD_REVIEWERS"),
		auth.DevModeEnabled(),
	)

	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()

	sched := scheduler.New(st, cache, time.Duration(tickSec)*time.Second)
	go sched.Start(ctx)

	srv := httpapi.NewServer(st, cache, authenticator, staticDir, version)
	httpSrv := &http.Server{
		Addr:              ":" + port,
		Handler:           srv,
		ReadHeaderTimeout: 10 * time.Second,
	}

	go func() {
		log.Printf("[flags] v%s listening on :%s (data=%s static=%s skipSeed=%v)", version, port, dataDir, staticDir, skipSeed)
		if err := httpSrv.ListenAndServe(); err != nil && err != http.ErrServerClosed {
			log.Fatalf("[flags] listen error: %v", err)
		}
	}()

	sigCh := make(chan os.Signal, 1)
	signal.Notify(sigCh, syscall.SIGINT, syscall.SIGTERM)
	<-sigCh
	log.Println("[flags] shutting down...")
	cancel()

	shutCtx, shutCancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer shutCancel()
	_ = httpSrv.Shutdown(shutCtx)
}

func envOr(key, fallback string) string {
	if v := strings.TrimSpace(os.Getenv(key)); v != "" {
		return v
	}
	return fallback
}
