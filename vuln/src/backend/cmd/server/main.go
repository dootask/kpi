package main

import (
	"context"
	"log"
	"net/http"
	"os"
	"os/signal"
	"syscall"
	"time"

	"github.com/dootask/vuln/internal/auth"
	"github.com/dootask/vuln/internal/config"
	"github.com/dootask/vuln/internal/db"
	"github.com/dootask/vuln/internal/httpapi"
	"github.com/dootask/vuln/internal/seed"
	"github.com/dootask/vuln/internal/service"
)

func main() {
	cfg := config.Load()

	sqlDB, err := db.Open(cfg.DataDir)
	if err != nil {
		log.Fatalf("vuln: open db failed: %v", err)
	}
	defer sqlDB.Close()

	if err := seed.EnsureSeed(sqlDB, cfg.SkipSeed); err != nil {
		log.Printf("vuln: seed warning: %v", err)
	}

	svc := service.New(sqlDB, cfg)
	workerCtx, workerCancel := context.WithCancel(context.Background())
	defer workerCancel()
	svc.StartBackgroundWorker(workerCtx)

	authenticator := auth.NewAuthenticator(cfg, nil, svc.ResolveStaffRole)
	srv := httpapi.NewServer(cfg, authenticator, svc)

	httpServer := &http.Server{
		Addr:              ":" + cfg.Port,
		Handler:           srv.Handler(),
		ReadHeaderTimeout: 15 * time.Second,
		IdleTimeout:       120 * time.Second,
	}

	go func() {
		log.Printf("vuln server %s listening on :%s (data=%s, static=%s)", cfg.Version, cfg.Port, cfg.DataDir, cfg.StaticDir)
		if err := httpServer.ListenAndServe(); err != nil && err != http.ErrServerClosed {
			log.Fatalf("vuln: listen failed: %v", err)
		}
	}()

	sigCh := make(chan os.Signal, 1)
	signal.Notify(sigCh, syscall.SIGINT, syscall.SIGTERM)
	<-sigCh

	workerCancel()
	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()
	if err := httpServer.Shutdown(ctx); err != nil {
		log.Printf("vuln: shutdown error: %v", err)
	}
}
