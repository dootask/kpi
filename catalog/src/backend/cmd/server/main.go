package main

import (
	"context"
	"log"
	"net/http"
	"os"
	"os/signal"
	"syscall"
	"time"

	"github.com/dootask/catalog/internal/auth"
	"github.com/dootask/catalog/internal/config"
	"github.com/dootask/catalog/internal/db"
	"github.com/dootask/catalog/internal/httpapi"
	"github.com/dootask/catalog/internal/seed"
	"github.com/dootask/catalog/internal/service"
)

func main() {
	cfg := config.Load()

	sqlDB, err := db.Open(cfg.DataDir)
	if err != nil {
		log.Fatalf("catalog: open db failed: %v", err)
	}
	defer sqlDB.Close()

	if err := seed.EnsureSeed(sqlDB, cfg.DataDir, cfg.SkipSeed); err != nil {
		log.Printf("catalog: seed warning: %v", err)
	}

	svc := service.New(sqlDB, cfg)
	if resumed := svc.ResumePendingJobs(); resumed > 0 {
		log.Printf("catalog: resumed %d pending export job(s)", resumed)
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
		log.Printf("catalog server %s listening on :%s (data=%s, static=%s)", cfg.Version, cfg.Port, cfg.DataDir, cfg.StaticDir)
		if err := httpServer.ListenAndServe(); err != nil && err != http.ErrServerClosed {
			log.Fatalf("catalog: listen failed: %v", err)
		}
	}()

	sigCh := make(chan os.Signal, 1)
	signal.Notify(sigCh, syscall.SIGINT, syscall.SIGTERM)
	<-sigCh

	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()
	if err := httpServer.Shutdown(ctx); err != nil {
		log.Printf("catalog: shutdown error: %v", err)
	}
}
