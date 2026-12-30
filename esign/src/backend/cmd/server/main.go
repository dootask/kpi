package main

import (
	"context"
	"log"
	"net/http"
	"os"
	"os/signal"
	"syscall"
	"time"

	"github.com/dootask/esign/internal/auth"
	"github.com/dootask/esign/internal/config"
	"github.com/dootask/esign/internal/db"
	"github.com/dootask/esign/internal/httpapi"
	"github.com/dootask/esign/internal/service"
)

func main() {
	cfg := config.Load()

	database, err := db.Open(cfg.DBPath)
	if err != nil {
		log.Fatalf("open database: %v", err)
	}
	defer database.Close()

	svc, err := service.New(database, cfg)
	if err != nil {
		log.Fatalf("init service: %v", err)
	}

	// Recover any envelopes interrupted mid-synthesis before restart
	if recovered := svc.RecoverStuckSynthesizing(context.Background()); recovered > 0 {
		log.Printf("esign: recovered %d synthesizing envelope(s)", recovered)
	}

	authenticator := auth.NewAuthenticator(cfg, nil)
	server := httpapi.NewServer(cfg, svc, authenticator)

	httpSrv := &http.Server{
		Addr:              ":" + cfg.Port,
		Handler:           server,
		ReadHeaderTimeout: 15 * time.Second,
		ReadTimeout:       120 * time.Second,
		WriteTimeout:      180 * time.Second,
		IdleTimeout:       90 * time.Second,
	}

	go func() {
		log.Printf("esign server v%s listening on :%s (static=%s, data=%s, wal=%s)",
			cfg.Version, cfg.Port, cfg.StaticDir, cfg.DataDir, db.JournalMode(database))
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
