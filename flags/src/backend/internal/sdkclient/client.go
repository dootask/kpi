package sdkclient

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"sync/atomic"
	"time"

	"dootask-flags/internal/eval"
)

const (
	DefaultPollInterval = 30 * time.Second
	DefaultHardExpiry   = 5 * time.Minute
)

type cachedState struct {
	snapshot       *eval.EnvironmentSnapshot
	etag           string
	lastVerifiedAt time.Time
}

// Client is the reference Go SDK consumer supporting ETag/304 polling,
// atomic lock-free reads, and offline 5-minute hard-expiry fallback to defaults.
type Client struct {
	endpoint     string
	token        string
	httpClient   *http.Client
	pollInterval time.Duration
	hardExpiry   time.Duration
	nowFn        func() time.Time
	state        atomic.Pointer[cachedState]
}

// Config configures the reference Go SDK client.
type Config struct {
	Endpoint     string
	Token        string
	HTTPClient   *http.Client
	PollInterval time.Duration
	HardExpiry   time.Duration
	NowFn        func() time.Time
}

// New creates a new reference SDK client.
func New(cfg Config) *Client {
	poll := cfg.PollInterval
	if poll <= 0 {
		poll = DefaultPollInterval
	}
	expiry := cfg.HardExpiry
	if expiry <= 0 {
		expiry = DefaultHardExpiry
	}
	hc := cfg.HTTPClient
	if hc == nil {
		hc = &http.Client{Timeout: 5 * time.Second}
	}
	nowFn := cfg.NowFn
	if nowFn == nil {
		nowFn = func() time.Time { return time.Now().UTC() }
	}
	return &Client{
		endpoint:     cfg.Endpoint,
		token:        cfg.Token,
		httpClient:   hc,
		pollInterval: poll,
		hardExpiry:   expiry,
		nowFn:        nowFn,
	}
}

// Refresh fetches the latest snapshot using ETag / If-None-Match (304 Not Modified).
func (c *Client) Refresh(ctx context.Context) (notModified bool, err error) {
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, c.endpoint, nil)
	if err != nil {
		return false, err
	}
	if c.token != "" {
		req.Header.Set("Authorization", "Bearer "+c.token)
	}
	prev := c.state.Load()
	if prev != nil && prev.etag != "" {
		req.Header.Set("If-None-Match", prev.etag)
	}

	resp, err := c.httpClient.Do(req)
	if err != nil {
		return false, err
	}
	defer resp.Body.Close()

	if resp.StatusCode == http.StatusNotModified {
		if prev == nil {
			return true, errors.New("received 304 without cached snapshot")
		}
		c.state.Store(&cachedState{
			snapshot:       prev.snapshot,
			etag:           prev.etag,
			lastVerifiedAt: c.nowFn(),
		})
		return true, nil
	}

	if resp.StatusCode != http.StatusOK {
		return false, fmt.Errorf("snapshot fetch failed: HTTP %d", resp.StatusCode)
	}

	var snap eval.EnvironmentSnapshot
	if err := json.NewDecoder(resp.Body).Decode(&snap); err != nil {
		return false, err
	}
	etag := resp.Header.Get("ETag")
	c.state.Store(&cachedState{
		snapshot:       &snap,
		etag:           etag,
		lastVerifiedAt: c.nowFn(),
	})
	return false, nil
}

// EvaluateBool evaluates a boolean flag, returning defaultValue if offline past hard expiry.
func (c *Client) EvaluateBool(flagKey string, subject eval.SubjectContext, defaultValue bool) (bool, string) {
	res := c.Evaluate(flagKey, subject, defaultValue)
	if b, ok := res.Value.(bool); ok {
		return b, res.Reason
	}
	return defaultValue, res.Reason
}

// Evaluate evaluates any flag against the cached snapshot, enforcing the hard-expiry fallback.
func (c *Client) Evaluate(flagKey string, subject eval.SubjectContext, fallbackValue any) eval.EvaluationResult {
	st := c.state.Load()
	now := c.nowFn()
	if st == nil || st.snapshot == nil {
		return eval.EvaluationResult{
			FlagKey: flagKey,
			Value:   fallbackValue,
			Reason:  "offline_no_snapshot",
		}
	}
	if now.Sub(st.lastVerifiedAt) > c.hardExpiry {
		// Hard expiry exceeded: safely return the flag's configured default variant or caller fallback
		if flag, ok := st.snapshot.Flags[flagKey]; ok {
			defKey := flag.DefaultVariant
			if defKey == "" && flag.Type == "boolean" {
				defKey = "false"
			}
			var val any = fallbackValue
			for _, v := range flag.Variants {
				if v.Key == defKey {
					val = v.Value
					break
				}
			}
			return eval.EvaluationResult{
				FlagKey:    flagKey,
				EnvKey:     st.snapshot.EnvKey,
				VariantKey: defKey,
				Value:      val,
				Reason:     "offline_hard_expired",
				Revision:   flag.Revision,
			}
		}
		return eval.EvaluationResult{
			FlagKey: flagKey,
			EnvKey:  st.snapshot.EnvKey,
			Value:   fallbackValue,
			Reason:  "offline_hard_expired",
		}
	}

	res := eval.Evaluate(st.snapshot, flagKey, subject, eval.EvalOptions{Now: now})
	if res.Reason == "flag_not_found" {
		res.Value = fallbackValue
	}
	return res
}
