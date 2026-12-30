package main

import (
	"context"
	"log"
	"net/http"
	"os"
	"os/signal"
	"syscall"
	"time"

	"github.com/dootask/trace/internal/auth"
	"github.com/dootask/trace/internal/config"
	"github.com/dootask/trace/internal/db"
	"github.com/dootask/trace/internal/httpapi"
)

func main() {
	cfg := config.Load()

	if err := os.MkdirAll(cfg.AttachmentsDir, 0o755); err != nil {
		log.Fatalf("failed to create attachments dir %s: %v", cfg.AttachmentsDir, err)
	}

	database, err := db.Open(db.Options{
		Path:     cfg.DBPath,
		SkipSeed: cfg.SkipSeed,
	})
	if err != nil {
		log.Fatalf("failed to open sqlite db at %s: %v", cfg.DBPath, err)
	}
	defer database.Close()

	authenticator := auth.NewAuthenticator(cfg, database, nil)
	server := httpapi.NewServer(cfg, database, authenticator)

	httpSrv := &http.Server{
		Addr:              ":" + cfg.Port,
		Handler:           server,
		ReadHeaderTimeout: 15 * time.Second,
		ReadTimeout:       60 * time.Second,
		WriteTimeout:      120 * time.Second,
		IdleTimeout:       120 * time.Second,
	}

	go func() {
		log.Printf("trace server v%s listening on :%s (db=%s, wal=%v, skip_seed=%v)",
			cfg.Version, cfg.Port, cfg.DBPath, db.CheckWAL(database), cfg.SkipSeed)
		if err := httpSrv.ListenAndServe(); err != nil && err != http.ErrServerClosed {
			log.Fatalf("http server error: %v", err)
		}
	}()

	sigCh := make(chan os.Signal, 1)
	signal.Notify(sigCh, syscall.SIGINT, syscall.SIGTERM)
	<-sigCh

	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()
	_ = httpSrv.Shutdown(ctx)
}
