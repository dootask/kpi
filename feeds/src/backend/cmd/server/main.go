package main

import (
	"context"
	"log"
	"net/http"
	"os"
	"os/signal"
	"syscall"
	"time"

	"github.com/dootask/feeds/internal/auth"
	"github.com/dootask/feeds/internal/config"
	"github.com/dootask/feeds/internal/db"
	"github.com/dootask/feeds/internal/httpapi"
	"github.com/dootask/feeds/internal/seed"
	"github.com/dootask/feeds/internal/service"
	"github.com/dootask/feeds/internal/ssrf"
)

func main() {
	cfg := config.Load()

	sqlDB, err := db.Open(cfg.DataDir)
	if err != nil {
		log.Fatalf("feeds: open db failed: %v", err)
	}
	defer sqlDB.Close()

	if err := seed.EnsureSeed(sqlDB, cfg.SkipSeed); err != nil {
		log.Printf("feeds: seed warning: %v", err)
	}

	fetcher := ssrf.NewSafeFetcher()
	svc := service.New(sqlDB, cfg, fetcher)

	pollerCtx, pollerCancel := context.WithCancel(context.Background())
	defer pollerCancel()
	go svc.StartPoller(pollerCtx)

	authenticator := auth.NewAuthenticator(cfg, nil)
	srv := httpapi.NewServer(cfg, authenticator, svc)

	httpServer := &http.Server{
		Addr:              ":" + cfg.Port,
		Handler:           srv.Handler(),
		ReadHeaderTimeout: 15 * time.Second,
		IdleTimeout:       120 * time.Second,
	}

	go func() {
		log.Printf("feeds server %s listening on :%s (data=%s, static=%s)", cfg.Version, cfg.Port, cfg.DataDir, cfg.StaticDir)
		if err := httpServer.ListenAndServe(); err != nil && err != http.ErrServerClosed {
			log.Fatalf("feeds: listen failed: %v", err)
		}
	}()

	sigCh := make(chan os.Signal, 1)
	signal.Notify(sigCh, syscall.SIGINT, syscall.SIGTERM)
	<-sigCh

	pollerCancel()
	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()
	if err := httpServer.Shutdown(ctx); err != nil {
		log.Printf("feeds: shutdown error: %v", err)
	}
}
