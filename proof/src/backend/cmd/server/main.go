package main

import (
	"context"
	"log"
	"net/http"
	"os/signal"
	"syscall"
	"time"

	"github.com/dootask/proof/internal/auth"
	"github.com/dootask/proof/internal/config"
	"github.com/dootask/proof/internal/db"
	"github.com/dootask/proof/internal/httpapi"
	"github.com/dootask/proof/internal/repo"
	"github.com/dootask/proof/internal/seed"
	"github.com/dootask/proof/internal/static"
)

func main() {
	cfg := config.Load()

	sqlDB, err := db.Open(cfg.DataDir)
	if err != nil {
		log.Fatalf("database open failed: %v", err)
	}
	defer sqlDB.Close()

	if !cfg.SkipSeed {
		if err := seed.SeedIfEmpty(sqlDB, cfg.DataDir); err != nil {
			log.Printf("seed warning: %v", err)
		}
	}

	r := repo.New(sqlDB, cfg)
	authenticator := auth.NewAuthenticator(cfg, nil)
	staticHandler := static.NewHandler(cfg.StaticDir)
	srv := httpapi.NewServer(cfg, authenticator, r, staticHandler)

	// Periodic cleanup of expired upload sessions and orphan blobs
	ctx, stop := signal.NotifyContext(context.Background(), syscall.SIGINT, syscall.SIGTERM)
	defer stop()

	go func() {
		ticker := time.NewTicker(6 * time.Hour)
		defer ticker.Stop()
		for {
			select {
			case <-ctx.Done():
				return
			case <-ticker.C:
				r.CleanupExpiredUploadsAndOrphans()
			}
		}
	}()

	httpServer := &http.Server{
		Addr:              ":" + cfg.Port,
		Handler:           srv,
		ReadHeaderTimeout: 15 * time.Second,
	}

	go func() {
		log.Printf("proof server listening on :%s (data=%s static=%s)", cfg.Port, cfg.DataDir, cfg.StaticDir)
		if err := httpServer.ListenAndServe(); err != nil && err != http.ErrServerClosed {
			log.Fatalf("http listen failed: %v", err)
		}
	}()

	<-ctx.Done()
	shutdownCtx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()
	_ = httpServer.Shutdown(shutdownCtx)
}
