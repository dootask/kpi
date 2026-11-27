package utils

import (
	"encoding/json"
	"errors"
	"fmt"

	dootask "github.com/dootask/tools/server/go"
)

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
