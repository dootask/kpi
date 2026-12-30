package dootask

import (
	"bytes"
	"context"
	"encoding/json"
	"log"
	"net/http"
	"strings"
	"time"

	"github.com/dootask/asset-hub/internal/model"
)

type TodoClient struct {
	BaseURL  string
	Token    string
	LinkBase string
	HTTP     *http.Client
}

func NewTodoClient(baseURL, token, linkBase string) *TodoClient {
	return &TodoClient{
		BaseURL:  strings.TrimRight(strings.TrimSpace(baseURL), "/"),
		Token:    strings.TrimSpace(token),
		LinkBase: strings.TrimRight(strings.TrimSpace(linkBase), "/"),
		HTTP:     &http.Client{Timeout: 10 * time.Second},
	}
}

func (t *TodoClient) send(ctx context.Context, method, path string, body map[string]any) string {
	if t == nil || t.BaseURL == "" || t.Token == "" {
		return ""
	}
	raw, err := json.Marshal(body)
	if err != nil {
		return ""
	}
	req, err := http.NewRequestWithContext(ctx, method, t.BaseURL+path, bytes.NewReader(raw))
	if err != nil {
		return ""
	}
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("Authorization", "Bearer "+t.Token)
	resp, err := t.HTTP.Do(req)
	if err != nil {
		log.Printf("[asset-hub] dootask todo sync failed: %v", err)
		return ""
	}
	defer resp.Body.Close()
	if resp.StatusCode < 200 || resp.StatusCode >= 300 {
		log.Printf("[asset-hub] dootask todo sync HTTP %d", resp.StatusCode)
		return ""
	}
	var out struct {
		ID string `json:"id"`
	}
	if err := json.NewDecoder(resp.Body).Decode(&out); err != nil {
		return ""
	}
	return out.ID
}

func (t *TodoClient) CreateApprovalTodo(ctx context.Context, approval *model.ApprovalRequest) string {
	return t.send(ctx, http.MethodPost, "/todos", map[string]any{
		"title":      approval.Title,
		"type":       approval.Type,
		"approvalId": approval.ID,
		"approverId": approval.ApproverID,
		"status":     approval.Status,
	})
}

func (t *TodoClient) UpdateApprovalTodo(ctx context.Context, approval *model.ApprovalRequest) {
	if approval.ExternalTodoID == nil || *approval.ExternalTodoID == "" {
		return
	}
	t.send(ctx, http.MethodPatch, "/todos/"+*approval.ExternalTodoID, map[string]any{
		"status": approval.Status,
		"result": approval.Result,
	})
}

func (t *TodoClient) ReassignApprovalTodo(ctx context.Context, approval *model.ApprovalRequest) {
	if approval.ExternalTodoID == nil || *approval.ExternalTodoID == "" {
		return
	}
	t.send(ctx, http.MethodPatch, "/todos/"+*approval.ExternalTodoID, map[string]any{
		"approverId": approval.ApproverID,
	})
}

func (t *TodoClient) CreateConsumableAlertTodo(ctx context.Context, alert *model.ConsumableAlert) string {
	body := map[string]any{
		"type":         "consumable-alert",
		"alertId":      alert.ID,
		"consumableId": alert.ConsumableID,
		"level":        alert.Level,
		"title":        "[Consumable] " + alert.ConsumableName,
		"message":      alert.Message,
		"keeper":       alert.Keeper,
	}
	if t != nil && t.LinkBase != "" {
		body["link"] = t.LinkBase + "/consumables/" + alert.ConsumableID
	}
	return t.send(ctx, http.MethodPost, "/todos", body)
}

func (t *TodoClient) ResolveConsumableAlertTodo(ctx context.Context, alert *model.ConsumableAlert) {
	if alert.ExternalTodoID == nil || *alert.ExternalTodoID == "" {
		return
	}
	t.send(ctx, http.MethodPatch, "/todos/"+*alert.ExternalTodoID, map[string]any{
		"status": "resolved",
		"result": alert.Message,
	})
}
