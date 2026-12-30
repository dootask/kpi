package main

import (
	"context"
	"fmt"
	"log"
	"net/http"
	"os"
	"os/signal"
	"syscall"
	"time"

	"github.com/dootask/bookmarks/internal/auth"
	"github.com/dootask/bookmarks/internal/config"
	"github.com/dootask/bookmarks/internal/db"
	"github.com/dootask/bookmarks/internal/healthcheck"
	"github.com/dootask/bookmarks/internal/httpapi"
	"github.com/dootask/bookmarks/internal/meta"
	"github.com/dootask/bookmarks/internal/repo"
	"github.com/dootask/bookmarks/internal/static"
)

func main() {
	cfg := config.Load()

	database, err := db.Open(db.Options{
		Path:     cfg.DBPath,
		SkipSeed: cfg.SkipSeed,
	})
	if err != nil {
		log.Fatalf("[bookmarks] failed to open database: %v", err)
	}
	defer database.Close()

	appCtx, stopApp := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stopApp()

	authenticator := auth.NewAuthenticator(cfg, nil)
	repository := repo.New(database)
	metaFetcher := meta.NewFetcher(nil)
	checker := healthcheck.NewChecker(repository, cfg.HealthCheckIntervalMinutes, nil)
	checker.StartScheduler(appCtx)

	staticHandler := static.NewHandler(cfg.StaticDir)
	apiServer := httpapi.NewServer(appCtx, cfg, database, authenticator, repository, metaFetcher, checker, staticHandler)

	addr := fmt.Sprintf(":%d", cfg.Port)
	httpServer := &http.Server{
		Addr:              addr,
		Handler:           apiServer.Handler(),
		ReadHeaderTimeout: 10 * time.Second,
		ReadTimeout:       30 * time.Second,
		WriteTimeout:      60 * time.Second,
		IdleTimeout:       90 * time.Second,
	}

	go func() {
		log.Printf("[bookmarks] listening on %s (version=%s, wal=%v, interval=%dm)",
			addr, cfg.Version, db.CheckWAL(database), cfg.HealthCheckIntervalMinutes)
		if err := httpServer.ListenAndServe(); err != nil && err != http.ErrServerClosed {
			log.Fatalf("[bookmarks] server error: %v", err)
		}
	}()

	<-appCtx.Done()
	log.Printf("[bookmarks] shutting down...")
	shutdownCtx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()
	_ = httpServer.Shutdown(shutdownCtx)
}
