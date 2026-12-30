package main

import (
	"context"
	"log"
	"net/http"
	"os"
	"os/signal"
	"syscall"
	"time"

	"github.com/dootask/analytics/internal/auth"
	"github.com/dootask/analytics/internal/config"
	"github.com/dootask/analytics/internal/db"
	"github.com/dootask/analytics/internal/httpapi"
	"github.com/dootask/analytics/internal/repo"
)

func main() {
	cfg := config.Load()

	conn, err := db.Open(cfg.DBPath)
	if err != nil {
		log.Fatalf("[analytics] open db failed: %v", err)
	}
	defer conn.Close()

	store := repo.New(conn)
	if !cfg.SkipSeed {
		if err := store.SeedIfEmpty(); err != nil {
			log.Printf("[analytics] seed warning: %v", err)
		}
	}

	authenticator := auth.NewAuthenticator(cfg, nil)
	handler := httpapi.NewServer(cfg, store, authenticator)

	srv := &http.Server{
		Addr:              ":" + cfg.Port,
		Handler:           handler,
		ReadHeaderTimeout: 15 * time.Second,
		ReadTimeout:       60 * time.Second,
		WriteTimeout:      120 * time.Second,
		IdleTimeout:       60 * time.Second,
	}

	go func() {
		log.Printf("[analytics] listening on :%s (db=%s, static=%s, skipSeed=%v)", cfg.Port, cfg.DBPath, cfg.StaticDir, cfg.SkipSeed)
		if err := srv.ListenAndServe(); err != nil && err != http.ErrServerClosed {
			log.Fatalf("[analytics] listen failed: %v", err)
		}
	}()

	stop := make(chan os.Signal, 1)
	signal.Notify(stop, syscall.SIGINT, syscall.SIGTERM)
	<-stop

	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()
	_ = srv.Shutdown(ctx)
}
