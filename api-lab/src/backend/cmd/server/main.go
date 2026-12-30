package main

import (
	"context"
	"log"
	"net/http"
	"os"
	"os/signal"
	"strings"
	"syscall"
	"time"

	"dootask-api-lab/internal/auth"
	"dootask-api-lab/internal/httpapi"
	"dootask-api-lab/internal/store"
)

func main() {
	port := envOr("PORT", "3000")
	dataDir := envOr("DATA_DIR", "./data")
	staticDir := envOr("STATIC_DIR", "./public")
	version := envOr("API_LAB_VERSION", "0.1.0")
	skipSeed := strings.EqualFold(os.Getenv("API_LAB_SKIP_SEED"), "true")

	st, err := store.Open(dataDir)
	if err != nil {
		log.Fatalf("[api-lab] open store failed: %v", err)
	}
	defer st.Close()

	if err := st.SeedIfEmpty(skipSeed); err != nil {
		log.Fatalf("[api-lab] seed failed: %v", err)
	}

	authenticator := auth.NewAuthenticator(
		os.Getenv("DOOTASK_SERVER"),
		os.Getenv("API_LAB_ADMIN_USER_IDS"),
		os.Getenv("API_LAB_MOCK_PUBLISHERS"),
		auth.DevModeEnabled(),
	)

	srv := httpapi.NewServer(st, authenticator, staticDir, version)
	httpSrv := &http.Server{
		Addr:              ":" + port,
		Handler:           srv,
		ReadHeaderTimeout: 10 * time.Second,
	}

	go func() {
		log.Printf("[api-lab] v%s listening on :%s (data=%s static=%s skipSeed=%v)", version, port, dataDir, staticDir, skipSeed)
		if err := httpSrv.ListenAndServe(); err != nil && err != http.ErrServerClosed {
			log.Fatalf("[api-lab] listen error: %v", err)
		}
	}()

	sigCh := make(chan os.Signal, 1)
	signal.Notify(sigCh, syscall.SIGINT, syscall.SIGTERM)
	<-sigCh
	log.Println("[api-lab] shutting down...")

	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	_ = httpSrv.Shutdown(ctx)
}

func envOr(key, fallback string) string {
	if v := strings.TrimSpace(os.Getenv(key)); v != "" {
		return v
	}
	return fallback
}
