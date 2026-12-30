package main

import (
	"context"
	"log"
	"net/http"
	"os"
	"os/signal"
	"syscall"
	"time"

	"github.com/dootask/paperless/internal/auth"
	"github.com/dootask/paperless/internal/config"
	"github.com/dootask/paperless/internal/db"
	"github.com/dootask/paperless/internal/httpapi"
	"github.com/dootask/paperless/internal/seed"
	"github.com/dootask/paperless/internal/service"
)

func main() {
	cfg := config.Load()
	if err := os.MkdirAll(cfg.FilesDir, 0o755); err != nil {
		log.Fatalf("create files dir: %v", err)
	}
	if err := os.MkdirAll(cfg.TempDir, 0o755); err != nil {
		log.Fatalf("create temp dir: %v", err)
	}

	store, err := db.Open(cfg.DBPath)
	if err != nil {
		log.Fatalf("open database: %v", err)
	}
	defer store.Close()

	if !cfg.SkipSeed {
		if err := seed.SeedIfEmpty(store.DB, cfg.FilesDir); err != nil {
			log.Printf("seed warning: %v", err)
		}
	}

	svc := service.New(store, cfg)
	svc.RunPeriodicMaintenance()

	authenticator := auth.NewAuthenticator(cfg, nil)
	apiServer := httpapi.NewServer(svc, authenticator, cfg)

	ctx, stop := signal.NotifyContext(context.Background(), syscall.SIGINT, syscall.SIGTERM)
	defer stop()

	// Background maintenance loop (overdue loans, expired status, daily cleanup)
	go func() {
		ticker := time.NewTicker(15 * time.Minute)
		defer ticker.Stop()
		for {
			select {
			case <-ctx.Done():
				return
			case <-ticker.C:
				svc.RunPeriodicMaintenance()
			}
		}
	}()

	srv := &http.Server{
		Addr:              ":" + cfg.Port,
		Handler:           apiServer.Handler(),
		ReadHeaderTimeout: 10 * time.Second,
	}

	go func() {
		log.Printf("Document Vault (paperless %s) listening on :%s (fts5=%v)", cfg.Version, cfg.Port, store.HasFTS5)
		if err := srv.ListenAndServe(); err != nil && err != http.ErrServerClosed {
			log.Fatalf("listen error: %v", err)
		}
	}()

	<-ctx.Done()
	shutdownCtx, cancel := context.WithTimeout(context.Background(), 8*time.Second)
	defer cancel()
	_ = srv.Shutdown(shutdownCtx)
}
