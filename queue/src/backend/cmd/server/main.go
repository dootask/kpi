package main

import (
	"context"
	"log"
	"net/http"
	"os"
	"os/signal"
	"syscall"
	"time"

	"github.com/dootask/queue/internal/auth"
	"github.com/dootask/queue/internal/config"
	"github.com/dootask/queue/internal/db"
	"github.com/dootask/queue/internal/httpapi"
	"github.com/dootask/queue/internal/seed"
	"github.com/dootask/queue/internal/service"
	"github.com/dootask/queue/internal/sse"
)

func main() {
	cfg := config.Load()

	sqlDB, err := db.Open(cfg.DataDir)
	if err != nil {
		log.Fatalf("queue: open db failed: %v", err)
	}
	defer sqlDB.Close()

	hub := sse.NewHub()
	svc := service.New(sqlDB, cfg, hub)

	if err := seed.EnsureSeed(sqlDB, svc, cfg.SkipSeed); err != nil {
		log.Printf("queue: seed warning: %v", err)
	}

	authenticator := auth.NewAuthenticator(cfg, nil)
	srv := httpapi.NewServer(cfg, authenticator, svc)

	httpServer := &http.Server{
		Addr:              ":" + cfg.Port,
		Handler:           srv.Handler(),
		ReadHeaderTimeout: 15 * time.Second,
		IdleTimeout:       120 * time.Second,
	}

	go func() {
		log.Printf("queue server %s listening on :%s (data=%s, static=%s)", cfg.Version, cfg.Port, cfg.DataDir, cfg.StaticDir)
		if err := httpServer.ListenAndServe(); err != nil && err != http.ErrServerClosed {
			log.Fatalf("queue: listen failed: %v", err)
		}
	}()

	sigCh := make(chan os.Signal, 1)
	signal.Notify(sigCh, syscall.SIGINT, syscall.SIGTERM)
	<-sigCh

	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()
	if err := httpServer.Shutdown(ctx); err != nil {
		log.Printf("queue: shutdown error: %v", err)
	}
}
