package proxy

import (
	"io"
	"log/slog"
	"os"
	"strings"
)

// NewLogger creates a JSON structured logger honoring LOG_LEVEL (pino-compatible names).
func NewLogger(levelRaw string, out io.Writer) *slog.Logger {
	if out == nil {
		out = os.Stdout
	}
	if strings.EqualFold(strings.TrimSpace(levelRaw), "silent") {
		return slog.New(slog.NewJSONHandler(io.Discard, nil))
	}
	var level slog.Level
	switch strings.ToLower(strings.TrimSpace(levelRaw)) {
	case "trace", "debug":
		level = slog.LevelDebug
	case "warn", "warning":
		level = slog.LevelWarn
	case "error", "fatal":
		level = slog.LevelError
	default:
		level = slog.LevelInfo
	}
	return slog.New(slog.NewJSONHandler(out, &slog.HandlerOptions{Level: level}))
}
