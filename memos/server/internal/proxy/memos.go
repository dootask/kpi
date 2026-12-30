package proxy

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"log/slog"
	"net/http"
	"net/url"
	"regexp"
	"strings"
	"time"
)

var (
	refreshTokenRe = regexp.MustCompile(`memos_refresh=([^;]+)`)
	existMsgRe     = regexp.MustCompile(`(?i)exist`)
)

// MemosUser mirrors the Memos v0.2x REST API user resource.
type MemosUser struct {
	Name        string `json:"name"`
	Username    string `json:"username"`
	Role        string `json:"role"`
	Email       string `json:"email"`
	DisplayName string `json:"displayName"`
	AvatarURL   string `json:"avatarUrl"`
}

// SignInResult holds the tokens and user profile returned by Memos sign-in.
type SignInResult struct {
	User         MemosUser
	AccessToken  string
	ExpiresAt    string
	RefreshToken string
}

// InstanceProfile mirrors /api/v1/instance/profile.
type InstanceProfile struct {
	Version  string          `json:"version"`
	RawAdmin json.RawMessage `json:"admin"`
}

// HasAdmin reports whether the Memos instance already has an admin configured.
func (p *InstanceProfile) HasAdmin() bool {
	trimmed := strings.TrimSpace(string(p.RawAdmin))
	return trimmed != "" && trimmed != "null" && trimmed != `""`
}

// CreateUserInput holds fields for creating a Memos user.
type CreateUserInput struct {
	Username    string `json:"username"`
	Password    string `json:"password"`
	DisplayName string `json:"displayName"`
	Email       string `json:"email"`
}

// UpdateUserFields represents optional fields to patch on a Memos user.
type UpdateUserFields struct {
	Role        *string `json:"role,omitempty"`
	DisplayName *string `json:"displayName,omitempty"`
	Email       *string `json:"email,omitempty"`
	AvatarURL   *string `json:"avatarUrl,omitempty"`
	Password    *string `json:"password,omitempty"`
}

// GeneralSettingFields represents optional user general setting fields.
type GeneralSettingFields struct {
	Locale string `json:"locale,omitempty"`
	Theme  string `json:"theme,omitempty"`
}

// MemoProperty mirrors the Memos v0.2x memo property metadata.
type MemoProperty struct {
	HasLink            bool   `json:"hasLink"`
	HasTaskList        bool   `json:"hasTaskList"`
	HasCode            bool   `json:"hasCode"`
	HasIncompleteTasks bool   `json:"hasIncompleteTasks"`
	Title              string `json:"title"`
}

// Memo mirrors a Memos v0.2x memo resource from /api/v1/memos.
type Memo struct {
	Name        string       `json:"name"`
	State       string       `json:"state"`
	Creator     string       `json:"creator"`
	CreateTime  string       `json:"createTime"`
	UpdateTime  string       `json:"updateTime"`
	DisplayTime string       `json:"displayTime"`
	Content     string       `json:"content"`
	Visibility  string       `json:"visibility"`
	Tags        []string     `json:"tags"`
	Pinned      bool         `json:"pinned"`
	Property    MemoProperty `json:"property"`
	Snippet     string       `json:"snippet"`
}

// ListMemosResult holds a page of memos returned by GET /api/v1/memos.
type ListMemosResult struct {
	Memos         []Memo `json:"memos"`
	NextPageToken string `json:"nextPageToken"`
}

// MemosClient talks to the internal Memos REST API.
type MemosClient struct {
	upstream string
	http     *http.Client
	logger   *slog.Logger
}

// NewMemosClient creates a MemosClient for the given upstream URL and timeout (ms).
func NewMemosClient(upstream string, timeoutMs int, logger *slog.Logger) *MemosClient {
	if logger == nil {
		logger = slog.New(slog.NewJSONHandler(io.Discard, nil))
	}
	return &MemosClient{
		upstream: strings.TrimRight(upstream, "/"),
		http: &http.Client{
			Timeout: time.Duration(timeoutMs) * time.Millisecond,
		},
		logger: logger,
	}
}

func (c *MemosClient) doJSON(ctx context.Context, method, path string, body any, bearer string) (int, http.Header, []byte, error) {
	var reader io.Reader
	if body != nil {
		b, err := json.Marshal(body)
		if err != nil {
			return 0, nil, nil, err
		}
		reader = bytes.NewReader(b)
	}
	req, err := http.NewRequestWithContext(ctx, method, c.upstream+path, reader)
	if err != nil {
		return 0, nil, nil, err
	}
	if body != nil {
		req.Header.Set("Content-Type", "application/json")
	}
	if bearer != "" {
		req.Header.Set("Authorization", "Bearer "+bearer)
	}
	resp, err := c.http.Do(req)
	if err != nil {
		return 0, nil, nil, err
	}
	defer resp.Body.Close()
	data, err := io.ReadAll(resp.Body)
	if err != nil {
		return resp.StatusCode, resp.Header, nil, err
	}
	return resp.StatusCode, resp.Header, data, nil
}

// GetInstanceProfile queries GET /api/v1/instance/profile.
func (c *MemosClient) GetInstanceProfile(ctx context.Context) (*InstanceProfile, error) {
	status, _, data, err := c.doJSON(ctx, http.MethodGet, "/api/v1/instance/profile", nil, "")
	if err != nil {
		return nil, err
	}
	if status != http.StatusOK {
		return nil, fmt.Errorf("instance/profile failed: %d", status)
	}
	var profile InstanceProfile
	if err := json.Unmarshal(data, &profile); err != nil {
		return nil, err
	}
	return &profile, nil
}

// SignIn authenticates a user via POST /api/v1/auth/signin.
func (c *MemosClient) SignIn(ctx context.Context, username, password string) (*SignInResult, error) {
	payload := map[string]any{
		"passwordCredentials": map[string]string{
			"username": username,
			"password": password,
		},
	}
	status, headers, data, err := c.doJSON(ctx, http.MethodPost, "/api/v1/auth/signin", payload, "")
	if err != nil {
		return nil, err
	}
	var body struct {
		User                 MemosUser `json:"user"`
		AccessToken          string    `json:"accessToken"`
		AccessTokenExpiresAt string    `json:"accessTokenExpiresAt"`
	}
	_ = json.Unmarshal(data, &body)
	if status != http.StatusOK || body.AccessToken == "" {
		c.logger.Debug("signin rejected", "username", username, "status", status)
		return nil, nil
	}
	return &SignInResult{
		User:         body.User,
		AccessToken:  body.AccessToken,
		ExpiresAt:    body.AccessTokenExpiresAt,
		RefreshToken: extractRefreshToken(headers),
	}, nil
}

// extractRefreshToken pulls memos_refresh from Grpc-Metadata-Set-Cookie or Set-Cookie.
func extractRefreshToken(headers http.Header) string {
	for _, key := range []string{"Grpc-Metadata-Set-Cookie", "Set-Cookie"} {
		for _, v := range headers.Values(key) {
			if m := refreshTokenRe.FindStringSubmatch(v); len(m) > 1 {
				return m[1]
			}
		}
	}
	return ""
}

// CreateUser creates a Memos user via POST /api/v1/users.
// Returns (nil, nil) if the user already exists or creation fails with a non-network error.
func (c *MemosClient) CreateUser(ctx context.Context, input CreateUserInput) (*MemosUser, error) {
	status, _, data, err := c.doJSON(ctx, http.MethodPost, "/api/v1/users", input, "")
	if err != nil {
		return nil, err
	}
	if status == http.StatusOK {
		var u MemosUser
		if err := json.Unmarshal(data, &u); err == nil && u.Username != "" {
			return &u, nil
		}
	}
	var errBody struct {
		Message string `json:"message"`
	}
	_ = json.Unmarshal(data, &errBody)
	if status == http.StatusConflict || existMsgRe.MatchString(errBody.Message) {
		return nil, nil
	}
	c.logger.Warn("createUser failed", "status", status, "msg", errBody.Message, "username", input.Username)
	return nil, nil
}

// GetUser fetches a Memos user via GET /api/v1/users/{username}.
func (c *MemosClient) GetUser(ctx context.Context, username, adminToken string) (*MemosUser, error) {
	status, _, data, err := c.doJSON(ctx, http.MethodGet, "/api/v1/users/"+url.PathEscape(username), nil, adminToken)
	if err != nil {
		return nil, err
	}
	if status == http.StatusOK {
		var u MemosUser
		if err := json.Unmarshal(data, &u); err == nil && u.Username != "" {
			return &u, nil
		}
	}
	return nil, nil
}

// UpdateUser patches selected fields of a user using snake_case updateMask paths.
func (c *MemosClient) UpdateUser(ctx context.Context, username string, fields UpdateUserFields, adminToken string) (bool, error) {
	var mask []string
	if fields.Role != nil {
		mask = append(mask, "role")
	}
	if fields.DisplayName != nil {
		mask = append(mask, "display_name")
	}
	if fields.Email != nil {
		mask = append(mask, "email")
	}
	if fields.AvatarURL != nil {
		mask = append(mask, "avatar_url")
	}
	if fields.Password != nil {
		mask = append(mask, "password")
	}
	if len(mask) == 0 {
		return true, nil
	}
	maskParam := strings.Join(mask, ",")
	path := fmt.Sprintf("/api/v1/users/%s?updateMask=%s", url.PathEscape(username), url.QueryEscape(maskParam))
	status, _, data, err := c.doJSON(ctx, http.MethodPatch, path, fields, adminToken)
	if err != nil {
		return false, err
	}
	if status == http.StatusOK {
		return true, nil
	}
	var errBody struct {
		Message string `json:"message"`
	}
	_ = json.Unmarshal(data, &errBody)
	c.logger.Warn("updateUser failed", "status", status, "msg", errBody.Message, "username", username, "mask", maskParam)
	return false, nil
}

// UpdateGeneralSetting patches a user's GENERAL setting (locale / theme).
func (c *MemosClient) UpdateGeneralSetting(ctx context.Context, username string, fields GeneralSettingFields, token string) (bool, error) {
	var mask []string
	if fields.Locale != "" {
		mask = append(mask, "locale")
	}
	if fields.Theme != "" {
		mask = append(mask, "theme")
	}
	if len(mask) == 0 {
		return true, nil
	}
	maskParam := strings.Join(mask, ",")
	name := "users/" + username + "/settings/GENERAL"
	path := fmt.Sprintf("/api/v1/%s?updateMask=%s", name, url.QueryEscape(maskParam))
	payload := map[string]any{
		"name":           name,
		"generalSetting": fields,
	}
	status, _, data, err := c.doJSON(ctx, http.MethodPatch, path, payload, token)
	if err != nil {
		return false, err
	}
	if status == http.StatusOK {
		return true, nil
	}
	var errBody struct {
		Message string `json:"message"`
	}
	_ = json.Unmarshal(data, &errBody)
	c.logger.Warn("updateGeneralSetting failed", "status", status, "msg", errBody.Message, "username", username, "mask", maskParam)
	return false, nil
}

// FetchIndexHTML fetches the SPA index.html uncompressed so the proxy can inject bootstrap JS.
func (c *MemosClient) FetchIndexHTML(ctx context.Context) string {
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, c.upstream+"/", nil)
	if err != nil {
		c.logger.Warn("fetchIndexHtml failed", "err", err.Error())
		return ""
	}
	req.Header.Set("Accept", "text/html")
	req.Header.Set("Accept-Encoding", "identity")

	resp, err := c.http.Do(req)
	if err != nil {
		c.logger.Warn("fetchIndexHtml failed", "err", err.Error())
		return ""
	}
	defer resp.Body.Close()

	if resp.StatusCode != http.StatusOK {
		_, _ = io.Copy(io.Discard, resp.Body)
		return ""
	}
	data, err := io.ReadAll(resp.Body)
	if err != nil {
		c.logger.Warn("fetchIndexHtml failed", "err", err.Error())
		return ""
	}
	return string(data)
}

// ListMemos queries GET /api/v1/memos scoped to the authenticated user's access token.
func (c *MemosClient) ListMemos(ctx context.Context, accessToken, filter string, pageSize int, pageToken string) (*ListMemosResult, error) {
	q := url.Values{}
	q.Set("state", "NORMAL")
	if pageSize > 0 {
		q.Set("pageSize", fmt.Sprintf("%d", pageSize))
	}
	if filter != "" {
		q.Set("filter", filter)
	}
	if pageToken != "" {
		q.Set("pageToken", pageToken)
	}
	path := "/api/v1/memos?" + q.Encode()
	status, _, data, err := c.doJSON(ctx, http.MethodGet, path, nil, accessToken)
	if err != nil {
		return nil, err
	}
	if status != http.StatusOK {
		return nil, fmt.Errorf("listMemos failed: %d", status)
	}
	var out ListMemosResult
	if err := json.Unmarshal(data, &out); err != nil {
		return nil, err
	}
	return &out, nil
}
