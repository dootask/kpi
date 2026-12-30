package main

import (
	"context"
	"log"
	"net/http"
	"os"
	"os/signal"
	"syscall"
	"time"

	"github.com/dootask/planogram/internal/auth"
	"github.com/dootask/planogram/internal/config"
	"github.com/dootask/planogram/internal/db"
	"github.com/dootask/planogram/internal/httpapi"
	"github.com/dootask/planogram/internal/seed"
	"github.com/dootask/planogram/internal/service"
)

func main() {
	cfg := config.Load()

	sqlDB, err := db.Open(cfg.DataDir)
	if err != nil {
		log.Fatalf("planogram: open db failed: %v", err)
	}
	defer sqlDB.Close()

	if err := seed.EnsureSeed(sqlDB, cfg.DataDir, cfg.SkipSeed); err != nil {
		log.Printf("planogram: seed warning: %v", err)
	}

	svc := service.New(sqlDB, cfg)
	if resumed := svc.ResumePendingJobs(); resumed > 0 {
		log.Printf("planogram: marked %d interrupted job(s) retryable", resumed)
	}

	authenticator := auth.NewAuthenticator(cfg, sqlDB, nil)
	srv := httpapi.NewServer(cfg, authenticator, svc)

	httpServer := &http.Server{
		Addr:              ":" + cfg.Port,
		Handler:           srv.Handler(),
		ReadHeaderTimeout: 15 * time.Second,
		IdleTimeout:       120 * time.Second,
	}

	go func() {
		log.Printf("planogram server %s listening on :%s (data=%s, static=%s)", cfg.Version, cfg.Port, cfg.DataDir, cfg.StaticDir)
		if err := httpServer.ListenAndServe(); err != nil && err != http.ErrServerClosed {
			log.Fatalf("planogram: listen failed: %v", err)
		}
	}()

	sigCh := make(chan os.Signal, 1)
	signal.Notify(sigCh, syscall.SIGINT, syscall.SIGTERM)
	<-sigCh

	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()
	if err := httpServer.Shutdown(ctx); err != nil {
		log.Printf("planogram: shutdown error: %v", err)
	}
}
