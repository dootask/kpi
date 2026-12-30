package healthcheck

import (
	"context"
	"fmt"
	"io"
	"log"
	"net/http"
	"strings"
	"sync"
	"sync/atomic"
	"time"

	"github.com/dootask/bookmarks/internal/model"
	"github.com/dootask/bookmarks/internal/netguard"
	"github.com/dootask/bookmarks/internal/repo"
	"github.com/google/uuid"
)

const (
	defaultWorkers     = 8
	checkTimeout       = 10 * time.Second
	fallbackMaxRead    = 16 * 1024
	checkerUserAgent   = "Mozilla/5.0 (compatible; TeamBookmarksHealthCheck/1.0)"
)

type ProbeResult struct {
	HealthStatus string
	HTTPStatus   int
	ErrorMessage string
}

type Checker struct {
	repo            *repo.Repository
	client          *http.Client
	resolver        netguard.IPResolver
	intervalMinutes int
	workers         int
	running         atomic.Bool
	skipValidate    bool
}

func NewChecker(repository *repo.Repository, intervalMinutes int, resolver netguard.IPResolver) *Checker {
	return &Checker{
		repo: repository,
		client: netguard.NewSafeHTTPClient(netguard.ClientOptions{
			Timeout:            checkTimeout,
			MaxRedirects:       netguard.DefaultMaxRedirects,
			DisableCompression: false,
			Resolver:           resolver,
		}),
		resolver:        resolver,
		intervalMinutes: intervalMinutes,
		workers:         defaultWorkers,
	}
}

// NewCheckerWithClient allows unit tests to probe local test servers.
func NewCheckerWithClient(repository *repo.Repository, client *http.Client) *Checker {
	return &Checker{
		repo:            repository,
		client:          client,
		intervalMinutes: 0,
		workers:         4,
		skipValidate:    true,
	}
}

func (c *Checker) IsRunning() bool {
	return c.running.Load()
}

func (c *Checker) IntervalMinutes() int {
	return c.intervalMinutes
}

// StartScheduler runs periodic dead-link scans until ctx is cancelled.
func (c *Checker) StartScheduler(ctx context.Context) {
	if c.intervalMinutes <= 0 {
		return
	}
	interval := time.Duration(c.intervalMinutes) * time.Minute
	ticker := time.NewTicker(interval)
	go func() {
		defer ticker.Stop()
		for {
			select {
			case <-ctx.Done():
				return
			case <-ticker.C:
				_, started := c.RunAsync(ctx, "scheduled")
				if started {
					log.Printf("[bookmarks] scheduled dead-link health check started")
				}
			}
		}
	}()
}

// RunAsync triggers a concurrent health check scan in the background.
// Returns (runID, started). If a scan is already running, returns ("", false).
func (c *Checker) RunAsync(ctx context.Context, trigger string) (string, bool) {
	if !c.running.CompareAndSwap(false, true) {
		return "", false
	}
	runID := "run-" + uuid.NewString()[:8]
	go func() {
		defer c.running.Store(false)
		c.executeScan(ctx, runID, trigger)
	}()
	return runID, true
}

// RunSync runs a full concurrent scan synchronously (useful in tests).
func (c *Checker) RunSync(ctx context.Context, trigger string) *model.HealthCheckRun {
	if !c.running.CompareAndSwap(false, true) {
		return nil
	}
	defer c.running.Store(false)
	runID := "run-" + uuid.NewString()[:8]
	return c.executeScan(ctx, runID, trigger)
}

func (c *Checker) executeScan(ctx context.Context, runID, trigger string) *model.HealthCheckRun {
	startedAt := time.Now().UTC().Format(time.RFC3339)
	run := model.HealthCheckRun{
		ID:        runID,
		Trigger:   trigger,
		StartedAt: startedAt,
		Status:    "running",
	}
	_ = c.repo.InsertHealthRun(run)

	targets, err := c.repo.ListActiveHealthTargets()
	if err != nil {
		run.FinishedAt = time.Now().UTC().Format(time.RFC3339)
		run.Status = "completed"
		_ = c.repo.FinishHealthRun(run)
		return &run
	}

	workerCount := c.workers
	if workerCount <= 0 {
		workerCount = defaultWorkers
	}
	if len(targets) < workerCount {
		workerCount = len(targets)
	}
	if workerCount == 0 {
		run.FinishedAt = time.Now().UTC().Format(time.RFC3339)
		run.Status = "completed"
		_ = c.repo.FinishHealthRun(run)
		return &run
	}

	jobs := make(chan repo.HealthCheckTarget, len(targets))
	for _, t := range targets {
		jobs <- t
	}
	close(jobs)

	var (
		mu      sync.Mutex
		healthy int
		warning int
		broken  int
		wg      sync.WaitGroup
	)

	for i := 0; i < workerCount; i++ {
		wg.Add(1)
		go func() {
			defer wg.Done()
			for t := range jobs {
				if ctx.Err() != nil {
					return
				}
				res := c.ProbeURL(ctx, t.URL)
				checkedAt := time.Now().UTC().Format(time.RFC3339)
				failures := 0
				if res.HealthStatus == model.HealthBroken {
					failures = t.ConsecutiveFailures + 1
				}
				_ = c.repo.UpdateBookmarkHealth(t.ID, res.HealthStatus, res.HTTPStatus, res.ErrorMessage, failures, checkedAt)

				mu.Lock()
				switch res.HealthStatus {
				case model.HealthHealthy:
					healthy++
				case model.HealthWarning:
					warning++
				case model.HealthBroken:
					broken++
				}
				mu.Unlock()
			}
		}()
	}
	wg.Wait()

	run.TotalChecked = healthy + warning + broken
	run.HealthyCount = healthy
	run.WarningCount = warning
	run.BrokenCount = broken
	run.FinishedAt = time.Now().UTC().Format(time.RFC3339)
	run.Status = "completed"
	_ = c.repo.FinishHealthRun(run)
	return &run
}

// CheckSingle probes one bookmark and updates its database record immediately.
func (c *Checker) CheckSingle(ctx context.Context, user *model.User, bookmarkID string) (*model.Bookmark, error) {
	b, err := c.repo.GetBookmark(user, bookmarkID)
	if err != nil {
		return nil, err
	}
	res := c.ProbeURL(ctx, b.URL)
	checkedAt := time.Now().UTC().Format(time.RFC3339)
	failures := 0
	if res.HealthStatus == model.HealthBroken {
		failures = b.ConsecutiveFailures + 1
	}
	if err := c.repo.UpdateBookmarkHealth(b.ID, res.HealthStatus, res.HTTPStatus, res.ErrorMessage, failures, checkedAt); err != nil {
		return nil, err
	}
	return c.repo.GetBookmark(user, bookmarkID)
}

// ProbeURL performs HEAD first, falling back to a capped GET when HEAD is rejected or errors.
func (c *Checker) ProbeURL(ctx context.Context, rawURL string) ProbeResult {
	if !c.skipValidate {
		u, err := netguard.ValidateURL(rawURL)
		if err != nil {
			return ProbeResult{
				HealthStatus: model.HealthBroken,
				HTTPStatus:   0,
				ErrorMessage: err.Error(),
			}
		}
		if _, err := netguard.ResolveAndValidate(ctx, c.resolver, u.Hostname()); err != nil {
			return ProbeResult{
				HealthStatus: model.HealthBroken,
				HTTPStatus:   0,
				ErrorMessage: err.Error(),
			}
		}
	}

	probeCtx, cancel := context.WithTimeout(ctx, checkTimeout)
	defer cancel()

	status, err := c.doProbe(probeCtx, http.MethodHead, rawURL)
	needGetFallback := err != nil || status == http.StatusMethodNotAllowed || status == http.StatusBadRequest || status == http.StatusForbidden || status == http.StatusNotImplemented
	if needGetFallback {
		getStatus, getErr := c.doProbe(probeCtx, http.MethodGet, rawURL)
		if getErr == nil {
			status = getStatus
			err = nil
		} else if err == nil {
			// Keep original HEAD status if GET failed while HEAD succeeded
		} else {
			err = getErr
		}
	}

	if err != nil {
		return ProbeResult{
			HealthStatus: model.HealthBroken,
			HTTPStatus:   0,
			ErrorMessage: compactErr(err),
		}
	}

	return classifyHTTPStatus(status)
}

func (c *Checker) doProbe(ctx context.Context, method, rawURL string) (int, error) {
	req, err := http.NewRequestWithContext(ctx, method, rawURL, nil)
	if err != nil {
		return 0, err
	}
	req.Header.Set("User-Agent", checkerUserAgent)
	req.Header.Set("Accept", "text/html,application/xhtml+xml,*/*;q=0.8")
	resp, err := c.client.Do(req)
	if err != nil {
		return 0, err
	}
	defer resp.Body.Close()
	if method == http.MethodGet {
		_, _ = io.Copy(io.Discard, io.LimitReader(resp.Body, fallbackMaxRead))
	}
	return resp.StatusCode, nil
}

func classifyHTTPStatus(code int) ProbeResult {
	switch {
	case code >= 200 && code < 400:
		return ProbeResult{HealthStatus: model.HealthHealthy, HTTPStatus: code}
	case code == http.StatusUnauthorized || code == http.StatusForbidden || code == http.StatusTooManyRequests:
		return ProbeResult{
			HealthStatus: model.HealthWarning,
			HTTPStatus:   code,
			ErrorMessage: fmt.Sprintf("HTTP %d (%s)", code, http.StatusText(code)),
		}
	default:
		return ProbeResult{
			HealthStatus: model.HealthBroken,
			HTTPStatus:   code,
			ErrorMessage: fmt.Sprintf("HTTP %d (%s)", code, http.StatusText(code)),
		}
	}
}

func compactErr(err error) string {
	s := strings.TrimSpace(err.Error())
	if len(s) > 220 {
		return s[:220]
	}
	return s
}
