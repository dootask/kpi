package main

import (
	"context"
	"log"
	"net/http"
	"os"
	"os/signal"
	"syscall"
	"time"

	"github.com/dootask/asset-hub/internal/auth"
	"github.com/dootask/asset-hub/internal/config"
	"github.com/dootask/asset-hub/internal/db"
	"github.com/dootask/asset-hub/internal/dootask"
	"github.com/dootask/asset-hub/internal/httpapi"
	"github.com/dootask/asset-hub/internal/repo"
	"github.com/dootask/asset-hub/internal/scheduler"
	"github.com/dootask/asset-hub/internal/service"
)

func main() {
	cfg := config.Load()

	database, err := db.Open(db.Options{
		Path:     cfg.DBPath,
		SkipSeed: cfg.SkipSeed,
	})
	if err != nil {
		log.Fatalf("[asset-hub] failed to initialize database: %v", err)
	}
	defer func() {
		_, _ = database.Exec("PRAGMA wal_checkpoint(TRUNCATE);")
		_ = database.Close()
	}()

	todos := dootask.NewTodoClient(cfg.DooTaskTodoBaseURL, cfg.DooTaskTodoToken, cfg.DooTaskTodoLinkBase)
	store := repo.NewStore(database, cfg, todos)
	authenticator := auth.NewAuthenticator(cfg, nil)
	botSvc := service.NewNotifyBotService(store)

	sched := scheduler.Start(cfg, store, botSvc)
	defer sched.Stop()

	apiServer := httpapi.NewServer(cfg, store, authenticator, botSvc)

	srv := &http.Server{
		Addr:              ":" + cfg.Port,
		Handler:           apiServer,
		ReadHeaderTimeout: 10 * time.Second,
		ReadTimeout:       60 * time.Second,
		WriteTimeout:      60 * time.Second,
		IdleTimeout:       120 * time.Second,
	}

	errCh := make(chan error, 1)
	go func() {
		log.Printf("[asset-hub] listening on :%s (db=%s, static=%s)", cfg.Port, cfg.DBPath, cfg.StaticDir)
		if err := srv.ListenAndServe(); err != nil && err != http.ErrServerClosed {
			errCh <- err
		}
	}()

	sigCh := make(chan os.Signal, 1)
	signal.Notify(sigCh, syscall.SIGINT, syscall.SIGTERM)

	select {
	case sig := <-sigCh:
		log.Printf("[asset-hub] received %s, shutting down...", sig)
	case err := <-errCh:
		log.Fatalf("[asset-hub] server error: %v", err)
	}

	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()
	if err := srv.Shutdown(ctx); err != nil {
		log.Printf("[asset-hub] shutdown error: %v", err)
	}
}
