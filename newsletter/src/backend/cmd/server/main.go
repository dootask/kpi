package main

import (
	"context"
	"log"
	"net/http"
	"os"
	"os/signal"
	"syscall"
	"time"

	"github.com/dootask/newsletter/internal/auth"
	"github.com/dootask/newsletter/internal/config"
	"github.com/dootask/newsletter/internal/db"
	"github.com/dootask/newsletter/internal/httpapi"
	"github.com/dootask/newsletter/internal/seed"
	"github.com/dootask/newsletter/internal/service"
)

func main() {
	cfg := config.Load()

	sqlDB, err := db.Open(cfg.DataDir)
	if err != nil {
		log.Fatalf("newsletter: open db failed: %v", err)
	}
	defer sqlDB.Close()

	if err := seed.EnsureSeed(sqlDB, cfg.SkipSeed); err != nil {
		log.Printf("newsletter: seed warning: %v", err)
	}

	svc := service.New(sqlDB, cfg)
	recovered, uncertain := svc.ResumePendingJobs()
	if recovered > 0 || uncertain > 0 {
		log.Printf("newsletter: startup recovery: recovered %d leased delivery(ies), preserved %d uncertain delivery(ies) without auto-resend", recovered, uncertain)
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
		log.Printf("newsletter server %s listening on :%s (data=%s, static=%s)", cfg.Version, cfg.Port, cfg.DataDir, cfg.StaticDir)
		if err := httpServer.ListenAndServe(); err != nil && err != http.ErrServerClosed {
			log.Fatalf("newsletter: listen failed: %v", err)
		}
	}()

	sigCh := make(chan os.Signal, 1)
	signal.Notify(sigCh, syscall.SIGINT, syscall.SIGTERM)
	<-sigCh

	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()
	if err := httpServer.Shutdown(ctx); err != nil {
		log.Printf("newsletter: shutdown error: %v", err)
	}
}
