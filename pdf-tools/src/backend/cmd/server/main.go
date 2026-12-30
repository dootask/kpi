package main

import (
	"context"
	"errors"
	"log"
	"net/http"
	"os"
	"os/signal"
	"syscall"
	"time"

	"github.com/dootask/pdf-tools/internal/auth"
	"github.com/dootask/pdf-tools/internal/config"
	"github.com/dootask/pdf-tools/internal/db"
	"github.com/dootask/pdf-tools/internal/httpapi"
)

func main() {
	cfg := config.Load()

	database, err := db.Open(cfg.DBPath)
	if err != nil {
		log.Fatalf("[pdf-tools] init sqlite failed: %v", err)
	}
	defer database.Close()

	authenticator := auth.NewAuthenticator(cfg, nil)
	handler := httpapi.NewServer(cfg, database, authenticator)

	srv := &http.Server{
		Addr:              ":" + cfg.Port,
		Handler:           handler,
		ReadHeaderTimeout: 15 * time.Second,
		ReadTimeout:       5 * time.Minute,
		WriteTimeout:      5 * time.Minute,
		IdleTimeout:       2 * time.Minute,
	}

	go func() {
		log.Printf("[pdf-tools] listening on :%s (version=%s, sqlite=%s, maxUpload=%dMB, static=%s)",
			cfg.Port, cfg.Version, db.JournalMode(database), cfg.MaxUploadMB, cfg.StaticDir)
		if err := srv.ListenAndServe(); err != nil && !errors.Is(err, http.ErrServerClosed) {
			log.Fatalf("[pdf-tools] server failed: %v", err)
		}
	}()

	stop := make(chan os.Signal, 1)
	signal.Notify(stop, syscall.SIGINT, syscall.SIGTERM)
	<-stop

	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()
	_ = srv.Shutdown(ctx)
}
