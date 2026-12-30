package service

import (
	"context"
	"log"
	"strconv"
	"strings"
	"sync"
	"time"

	"github.com/dootask/asset-hub/internal/dootask"
	"github.com/dootask/asset-hub/internal/repo"
)

const (
	notifyBotName         = "资产管理"
	tokenPollTimes        = 6
	tokenPollIntervalWait = 1500 * time.Millisecond
)

type NotifyBotService struct {
	store *repo.Store
	mu    sync.Mutex
}

func NewNotifyBotService(store *repo.Store) *NotifyBotService {
	return &NotifyBotService{store: store}
}

func (n *NotifyBotService) GetClient(serverOrigin string) *dootask.Client {
	token := strings.TrimSpace(n.store.GetSystemSetting("notifyBotToken"))
	if token == "" {
		return nil
	}
	server := serverOrigin
	if n.store.Cfg.DooTaskServerURL != "" {
		server = n.store.Cfg.DooTaskServerURL
	} else if n.store.Cfg.Env == "production" {
		server = "http://nginx"
	}
	return dootask.NewClient(token, server)
}

func (n *NotifyBotService) Ensure(ctx context.Context, operator *dootask.Client) {
	if operator == nil || strings.TrimSpace(n.store.GetSystemSetting("notifyBotToken")) != "" {
		return
	}
	n.mu.Lock()
	defer n.mu.Unlock()
	if strings.TrimSpace(n.store.GetSystemSetting("notifyBotToken")) != "" {
		return
	}
	bots, err := operator.GetBotList(ctx)
	if err != nil {
		log.Printf("[asset-hub] notify bot: get bot list failed: %v", err)
		return
	}
	var botID int64
	for _, b := range bots {
		if b.Name == notifyBotName {
			botID = b.ID
			break
		}
	}
	if botID == 0 {
		id, err := operator.CreateBot(ctx, notifyBotName)
		if err != nil {
			log.Printf("[asset-hub] notify bot: create bot failed: %v", err)
			return
		}
		botID = id
	}
	dialogID, err := operator.SendMessageToUser(ctx, botID, "/token")
	if err != nil || dialogID == 0 {
		log.Printf("[asset-hub] notify bot: send /token failed: %v", err)
		return
	}
	var botToken string
	for i := 0; i < tokenPollTimes; i++ {
		select {
		case <-ctx.Done():
			return
		case <-time.After(tokenPollIntervalWait):
		}
		msgs, err := operator.GetMessageList(ctx, dialogID, 10)
		if err != nil {
			continue
		}
		for _, m := range msgs {
			if m.Type == "template" && m.Msg.Type == "/token" && m.Msg.Data.Token != "" {
				botToken = m.Msg.Data.Token
				break
			}
		}
		if botToken != "" {
			break
		}
	}
	if botToken == "" {
		log.Printf("[asset-hub] notify bot: failed to fetch bot token")
		return
	}
	_ = n.store.UpsertSystemSettings(map[string]string{
		"notifyBotUserId": strconv.FormatInt(botID, 10),
		"notifyBotToken":  botToken,
	})
}
