package main

import (
	"context"
	"log"
	"net/http"
	"os"
	"os/signal"
	"syscall"
	"time"

	"github.com/dootask/whiteboard/internal/auth"
	"github.com/dootask/whiteboard/internal/config"
	"github.com/dootask/whiteboard/internal/db"
	"github.com/dootask/whiteboard/internal/handler"
	"github.com/dootask/whiteboard/internal/hub"
	"github.com/dootask/whiteboard/internal/static"
)

func main() {
	cfg := config.Load()

	store, err := db.Open(db.OpenOptions{
		Path:         cfg.DBPath,
		SkipSeed:     cfg.SkipSeed,
		TicketSecret: cfg.AppSecret,
	})
	if err != nil {
		log.Fatalf("[whiteboard] failed to open database: %v", err)
	}
	defer func() { _ = store.Close() }()

	authenticator := auth.NewAuthenticator(cfg, nil)
	collabHub := hub.New(authenticator)
	staticHandler := static.NewHandler(cfg.StaticDir)
	srvHandler := handler.NewServer(cfg, store, authenticator, collabHub, staticHandler)

	httpServer := &http.Server{
		Addr:              ":" + cfg.Port,
		Handler:           srvHandler,
		ReadHeaderTimeout: 15 * time.Second,
	}

	go func() {
		log.Printf("[whiteboard] listening on :%s (db=%s, journal=%s, static=%s, version=%s)",
			cfg.Port, cfg.DBPath, store.JournalMode(), cfg.StaticDir, cfg.Version)
		if err := httpServer.ListenAndServe(); err != nil && err != http.ErrServerClosed {
			log.Fatalf("[whiteboard] server error: %v", err)
		}
	}()

	stop := make(chan os.Signal, 1)
	signal.Notify(stop, syscall.SIGINT, syscall.SIGTERM)
	<-stop

	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()
	_ = httpServer.Shutdown(ctx)
	log.Printf("[whiteboard] shutdown complete")
}
