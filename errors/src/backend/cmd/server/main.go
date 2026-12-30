package main

import (
	"context"
	"log"
	"net/http"
	"os"
	"os/signal"
	"syscall"
	"time"

	"github.com/dootask/errors/internal/auth"
	"github.com/dootask/errors/internal/config"
	"github.com/dootask/errors/internal/db"
	"github.com/dootask/errors/internal/httpapi"
	"github.com/dootask/errors/internal/repo"
)

func main() {
	cfg := config.Load()

	conn, err := db.Open(cfg.DBPath)
	if err != nil {
		log.Fatalf("[errors] open db failed: %v", err)
	}
	defer conn.Close()

	store := repo.New(conn)
	if !cfg.SkipSeed {
		if err := store.SeedIfEmpty(); err != nil {
			log.Printf("[errors] seed warning: %v", err)
		}
	}

	// Background ticker to auto-unsnooze expired issues
	bgCtx, bgCancel := context.WithCancel(context.Background())
	defer bgCancel()
	go func() {
		ticker := time.NewTicker(1 * time.Minute)
		defer ticker.Stop()
		for {
			select {
			case <-bgCtx.Done():
				return
			case <-ticker.C:
				if restored, err := store.ExpireSnoozedIssues(); err == nil && restored > 0 {
					log.Printf("[errors] auto-unsnoozed %d expired issues", restored)
				}
			}
		}
	}()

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
		log.Printf("[errors] listening on :%s (db=%s, static=%s, skipSeed=%v)", cfg.Port, cfg.DBPath, cfg.StaticDir, cfg.SkipSeed)
		if err := srv.ListenAndServe(); err != nil && err != http.ErrServerClosed {
			log.Fatalf("[errors] listen failed: %v", err)
		}
	}()

	stop := make(chan os.Signal, 1)
	signal.Notify(stop, syscall.SIGINT, syscall.SIGTERM)
	<-stop

	bgCancel()
	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()
	_ = srv.Shutdown(ctx)
}
