package main

import (
	"context"
	"errors"
	"fmt"
	"net/http"
	"os"
	"os/signal"
	"syscall"
	"time"

	"dootask-memos-proxy/internal/proxy"
)

func main() {
	cfg := proxy.LoadConfig()
	logger := proxy.NewLogger(os.Getenv("LOG_LEVEL"), os.Stdout)

	handler, err := proxy.NewServer(cfg, logger)
	if err != nil {
		logger.Error("failed to initialize server", "err", err.Error())
		os.Exit(1)
	}

	httpServer := &http.Server{
		Addr:              fmt.Sprintf(":%d", cfg.Port),
		Handler:           handler,
		ReadHeaderTimeout: 30 * time.Second,
		IdleTimeout:       120 * time.Second,
	}

	ctx, stop := signal.NotifyContext(context.Background(), syscall.SIGTERM, syscall.SIGINT)
	defer stop()

	// Seed admins in the background; retry a few times while Memos finishes booting.
	go func() {
		for attempt := 1; attempt <= 10; attempt++ {
			if err := handler.Users().SeedAdmins(ctx); err == nil {
				return
			} else {
				logger.Warn("admin seeding attempt failed", "attempt", attempt, "err", err.Error())
			}
			select {
			case <-ctx.Done():
				return
			case <-time.After(3 * time.Second):
			}
		}
		logger.Error("admin seeding gave up after retries")
	}()

	errCh := make(chan error, 1)
	go func() {
		logger.Info("memos auth proxy listening",
			"port", cfg.Port,
			"memos", cfg.MemosUpstream,
			"dootask", cfg.DooTaskURL,
			"admins", cfg.AdminUserIDs,
		)
		if err := httpServer.ListenAndServe(); err != nil && !errors.Is(err, http.ErrServerClosed) {
			errCh <- err
		}
		close(errCh)
	}()

	select {
	case err := <-errCh:
		if err != nil {
			logger.Error("server listen failed", "err", err.Error())
			os.Exit(1)
		}
	case <-ctx.Done():
		logger.Info("shutting down")
		shutdownCtx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
		defer cancel()
		if err := httpServer.Shutdown(shutdownCtx); err != nil {
			logger.Warn("graceful shutdown error", "err", err.Error())
		}
	}
}
