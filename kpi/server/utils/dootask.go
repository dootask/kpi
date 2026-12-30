package utils

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"os"
	"strings"
	"time"

	dootask "github.com/dootask/tools/server/go"
)

var badgeHTTPClient = &http.Client{Timeout: 5 * time.Second}

func kpiBadgeConfig() (server, appID, secret string) {
	server = strings.TrimRight(strings.TrimSpace(os.Getenv("DOOTASK_SERVER")), "/")
	if server == "" {
		server = "http://nginx"
	}
	appID = strings.TrimSpace(os.Getenv("DOOTASK_APP_ID"))
	if appID == "" {
		appID = strings.TrimSpace(os.Getenv("APP_ID"))
	}
	secret = strings.TrimSpace(os.Getenv("APP_SECRET"))
	return
}

// CanSyncAppBadge 返回当前容器是否具备向宿主推送应用角标所需的凭证。
func CanSyncAppBadge() bool {
	_, appID, secret := kpiBadgeConfig()
	return appID != "" && secret != ""
}

// SetAppBadge 调用宿主 POST /api/apps/badge/set 为单个用户绝对设置菜单角标数字。
func SetAppBadge(ctx context.Context, userID uint, count int, menuKey string) error {
	server, appID, secret := kpiBadgeConfig()
	if appID == "" || secret == "" || userID == 0 {
		return nil
	}
	if count < 0 {
		count = 0
	}
	body, err := json.Marshal(map[string]any{
		"appid":    appID,
		"secret":   secret,
		"userid":   userID,
		"menu_key": menuKey,
		"count":    count,
		"dot":      false,
	})
	if err != nil {
		return err
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, server+"/api/apps/badge/set", bytes.NewReader(body))
	if err != nil {
		return err
	}
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("User-Agent", "DooTask-KPI-Server/1.0")
	resp, err := badgeHTTPClient.Do(req)
	if err != nil {
		return err
	}
	defer resp.Body.Close()
	raw, _ := io.ReadAll(io.LimitReader(resp.Body, 1<<20))
	if resp.StatusCode < 200 || resp.StatusCode >= 300 {
		return fmt.Errorf("HTTP %d", resp.StatusCode)
	}
	var env struct {
		Ret *int   `json:"ret"`
		Msg string `json:"msg"`
	}
	if err := json.Unmarshal(raw, &env); err != nil {
		return err
	}
	if env.Ret == nil || *env.Ret != 1 {
		if env.Msg != "" {
			return errors.New(env.Msg)
		}
		return errors.New("badge api error")
	}
	return nil
}

type DooTaskClient struct {
	Client *dootask.Client
}

// NewDooTaskClient 创建 DooTask 客户端
func NewDooTaskClient(token string) DooTaskClient {
	if token == "" {
		return DooTaskClient{Client: nil}
	}

	return DooTaskClient{
		Client: dootask.NewClient(token),
	}
}

// SendBotMessage 发送 DooTask 机器人通知（userID 是 DooTask 用户 ID，为 0 时不发）
func (d *DooTaskClient) SendBotMessage(userID uint, message string) error {
	if userID == 0 {
		return errors.New("userID is required")
	}

	if d.Client == nil {
		return errors.New("DooTask client is not initialized")
	}

	req := dootask.SendBotMessageRequest{
		UserID:  int(userID),
		Text:    message,
		BotType: "system-msg",
	}

	return d.Client.SendBotMessage(req)
}

// BuildKPICard 返回消息里的「查看详情」卡片，点击后在 DooTask 中打开考核详情窗口（菜单 key: details）
func BuildKPICard(evaluationID uint) string {
	query := map[string]uint{}
	if evaluationID > 0 {
		query["evaluation_id"] = evaluationID
	}
	return buildKPICard("details", query)
}

// BuildKPIInvitationCard 返回邀请评分消息里的「查看详情」卡片（菜单 key: invitations）
func BuildKPIInvitationCard(invitationID uint, evaluationID uint) string {
	query := map[string]uint{}
	if invitationID > 0 {
		query["invitation_id"] = invitationID
	}
	if evaluationID > 0 {
		query["evaluation_id"] = evaluationID
	}
	return buildKPICard("invitations", query)
}

// buildKPICard 构造 DooTask 消息中的应用卡片：data-app-key 对应 config.yml 的菜单 key，
// data-app-query 里的参数会拼到该菜单地址的 query 上
func buildKPICard(key string, query map[string]uint) string {
	b, err := json.Marshal(query)
	if err != nil {
		b = []byte("{}")
	}
	return fmt.Sprintf(`<div class="open-micro-app" data-app-id="kpi" data-app-key="%s" data-app-query='%s'>查看详情：点击查看详情</div>`, key, b)
}
