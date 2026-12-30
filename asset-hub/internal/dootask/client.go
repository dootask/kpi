package dootask

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"strconv"
	"strings"
	"time"
)

type Client struct {
	Token      string
	Server     string
	HTTPClient *http.Client
}

func NewClient(token, server string) *Client {
	t := strings.TrimSpace(token)
	if t == "" {
		return nil
	}
	s := strings.TrimRight(strings.TrimSpace(server), "/")
	if s == "" {
		s = "http://nginx"
	}
	return &Client{
		Token:  t,
		Server: s,
		HTTPClient: &http.Client{
			Timeout: 10 * time.Second,
		},
	}
}

func ResolveServerFromRequest(r *http.Request, env, override string) string {
	if strings.TrimSpace(override) != "" {
		return strings.TrimRight(strings.TrimSpace(override), "/")
	}
	if env == "production" {
		return "http://nginx"
	}
	if r == nil {
		return "http://nginx"
	}
	if origin := strings.TrimSpace(r.Header.Get("Origin")); origin != "" {
		return strings.TrimRight(origin, "/")
	}
	host := strings.TrimSpace(r.Header.Get("X-Forwarded-Host"))
	if host == "" {
		host = strings.TrimSpace(r.Host)
	}
	if host == "" {
		return "http://nginx"
	}
	proto := strings.TrimSpace(r.Header.Get("X-Forwarded-Proto"))
	if proto == "" {
		proto = "http"
	}
	return fmt.Sprintf("%s://%s", proto, host)
}

type apiEnvelope struct {
	Ret  int             `json:"ret"`
	Msg  string          `json:"msg"`
	Data json.RawMessage `json:"data"`
}

func (c *Client) do(ctx context.Context, method, path string, query url.Values, body any, out any) error {
	fullURL := c.Server + path
	if len(query) > 0 {
		sep := "?"
		if strings.Contains(fullURL, "?") {
			sep = "&"
		}
		fullURL = fullURL + sep + query.Encode()
	}

	var reader io.Reader
	if body != nil {
		buf, err := json.Marshal(body)
		if err != nil {
			return err
		}
		reader = bytes.NewReader(buf)
	}

	req, err := http.NewRequestWithContext(ctx, method, fullURL, reader)
	if err != nil {
		return err
	}
	req.Header.Set("User-Agent", "DooTask-Go-Client/1.0")
	if strings.HasPrefix(c.Token, "dta_") || strings.HasPrefix(c.Token, "dtp_") {
		req.Header.Set("Authorization", "Bearer "+c.Token)
	} else {
		req.Header.Set("Token", c.Token)
	}
	if body != nil {
		req.Header.Set("Content-Type", "application/json")
	}

	resp, err := c.HTTPClient.Do(req)
	if err != nil {
		return err
	}
	defer resp.Body.Close()

	raw, err := io.ReadAll(resp.Body)
	if err != nil {
		return err
	}
	if resp.StatusCode < 200 || resp.StatusCode >= 300 {
		return fmt.Errorf("dootask HTTP %d: %s", resp.StatusCode, string(raw))
	}

	var env apiEnvelope
	if err := json.Unmarshal(raw, &env); err != nil {
		return fmt.Errorf("invalid dootask response: %w", err)
	}
	if env.Ret != 1 {
		msg := env.Msg
		if msg == "" {
			msg = "API error"
		}
		return fmt.Errorf("dootask ret=%d: %s", env.Ret, msg)
	}
	if out != nil && len(env.Data) > 0 {
		if err := json.Unmarshal(env.Data, out); err != nil {
			return fmt.Errorf("decode dootask data: %w", err)
		}
	}
	return nil
}

type UserInfo struct {
	UserID   int64    `json:"userid"`
	Nickname string   `json:"nickname"`
	Email    string   `json:"email"`
	Identity []string `json:"identity"`
}

func (c *Client) GetUserInfo(ctx context.Context) (*UserInfo, error) {
	var info UserInfo
	if err := c.do(ctx, http.MethodGet, "/api/users/info", nil, nil, &info); err != nil {
		return nil, err
	}
	if info.UserID == 0 {
		return nil, fmt.Errorf("missing userid in response")
	}
	return &info, nil
}

func (c *Client) SendBotMessage(ctx context.Context, userID int64, text, botType string) error {
	if botType == "" {
		botType = "system-msg"
	}
	return c.do(ctx, http.MethodPost, "/api/dialog/msg/sendbot", nil, map[string]any{
		"userid":   userID,
		"text":     text,
		"bot_type": botType,
	}, nil)
}

type BotItem struct {
	ID   int64  `json:"id"`
	Name string `json:"name"`
}

func (c *Client) GetBotList(ctx context.Context) ([]BotItem, error) {
	var resp struct {
		List []BotItem `json:"list"`
	}
	if err := c.do(ctx, http.MethodGet, "/api/users/bot/list", nil, nil, &resp); err != nil {
		return nil, err
	}
	return resp.List, nil
}

func (c *Client) CreateBot(ctx context.Context, name string) (int64, error) {
	var resp struct {
		ID int64 `json:"id"`
	}
	if err := c.do(ctx, http.MethodPost, "/api/users/bot/edit", nil, map[string]any{
		"name": name,
	}, &resp); err != nil {
		return 0, err
	}
	return resp.ID, nil
}

func (c *Client) SendMessageToUser(ctx context.Context, userID int64, text string) (int64, error) {
	var dlg struct {
		DialogUser struct {
			DialogID int64 `json:"dialog_id"`
		} `json:"dialog_user"`
	}
	q := url.Values{}
	q.Set("userid", strconv.FormatInt(userID, 10))
	if err := c.do(ctx, http.MethodGet, "/api/dialog/open/user", q, nil, &dlg); err != nil {
		return 0, err
	}
	var sent struct {
		DialogID int64 `json:"dialog_id"`
	}
	if err := c.do(ctx, http.MethodPost, "/api/dialog/msg/sendtext", nil, map[string]any{
		"dialog_id": dlg.DialogUser.DialogID,
		"text":      text,
		"text_type": "md",
	}, &sent); err != nil {
		return 0, err
	}
	if sent.DialogID != 0 {
		return sent.DialogID, nil
	}
	return dlg.DialogUser.DialogID, nil
}

type DialogMessage struct {
	Type string `json:"type"`
	Msg  struct {
		Type string `json:"type"`
		Data struct {
			Token string `json:"token"`
		} `json:"data"`
	} `json:"msg"`
}

func (c *Client) GetMessageList(ctx context.Context, dialogID int64, take int) ([]DialogMessage, error) {
	q := url.Values{}
	q.Set("dialog_id", strconv.FormatInt(dialogID, 10))
	q.Set("take", strconv.Itoa(take))
	var resp struct {
		List []DialogMessage `json:"list"`
	}
	if err := c.do(ctx, http.MethodGet, "/api/dialog/msg/list", q, nil, &resp); err != nil {
		return nil, err
	}
	return resp.List, nil
}

func BuildCard(query map[string]string, label string) string {
	b, _ := json.Marshal(query)
	escaped := strings.ReplaceAll(string(b), "&", "&amp;")
	escaped = strings.ReplaceAll(escaped, "'", "&#39;")
	return fmt.Sprintf(`> <div class="open-micro-app" data-app-id="asset-hub" data-app-key="home" data-app-query='%s'>%s</div>`, escaped, label)
}

func BuildAssetCard(assetID, label string) string {
	return BuildCard(map[string]string{"asset": assetID}, label)
}

func BuildApprovalCard(approvalID, label string) string {
	return BuildCard(map[string]string{"approval": approvalID}, label)
}
