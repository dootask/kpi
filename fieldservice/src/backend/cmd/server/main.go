package main

import (
	"context"
	"log"
	"net/http"
	"os"
	"os/signal"
	"syscall"
	"time"

	"github.com/dootask/fieldservice/internal/auth"
	"github.com/dootask/fieldservice/internal/config"
	"github.com/dootask/fieldservice/internal/db"
	"github.com/dootask/fieldservice/internal/httpapi"
	"github.com/dootask/fieldservice/internal/service"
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
		log.Printf("fieldservice server v%s listening on :%s (static=%s, data=%s, wal=%s)",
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
