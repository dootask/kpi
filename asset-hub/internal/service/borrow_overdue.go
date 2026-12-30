package service

import (
	"context"
	"fmt"
	"strconv"
	"strings"

	"github.com/dootask/asset-hub/internal/dootask"
	"github.com/dootask/asset-hub/internal/model"
	"github.com/dootask/asset-hub/internal/repo"
)

type OverdueNotifyError struct {
	ID      string `json:"id"`
	Message string `json:"message"`
}

type OverdueNotifyResult struct {
	Total   int                  `json:"total"`
	Sent    int                  `json:"sent"`
	Skipped []string             `json:"skipped"`
	Errors  []OverdueNotifyError `json:"errors"`
}

func SendBorrowOverdueNotifications(ctx context.Context, store *repo.Store, botSvc *NotifyBotService, referenceDate, serverOrigin string) (*OverdueNotifyResult, error) {
	overdue, err := store.ListOverdueBorrowRecords(referenceDate)
	if err != nil {
		return nil, err
	}
	client := botSvc.GetClient(serverOrigin)

	res := &OverdueNotifyResult{
		Total:   len(overdue),
		Skipped: []string{},
		Errors:  []OverdueNotifyError{},
	}

	for _, rec := range overdue {
		if rec.OverdueNotifiedAt != nil || rec.NotifyUserID == nil || strings.TrimSpace(*rec.NotifyUserID) == "" || client == nil {
			res.Skipped = append(res.Skipped, rec.ID)
			continue
		}
		uid, err := strconv.ParseInt(strings.TrimSpace(*rec.NotifyUserID), 10, 64)
		if err != nil || uid == 0 {
			res.Skipped = append(res.Skipped, rec.ID)
			continue
		}
		locale := ""
		if rec.NotifyLocale != nil {
			locale = *rec.NotifyLocale
		}
		lang := model.NormalizeLocale(locale)
		asset, _ := store.GetAssetByID(rec.AssetID, false)
		assetNo := rec.AssetID
		if asset != nil && asset.AssetNo != nil && *asset.AssetNo != "" {
			assetNo = *asset.AssetNo
		}
		borrower := *rec.NotifyUserID
		if rec.Borrower != nil && *rec.Borrower != "" {
			borrower = *rec.Borrower
		}
		lines := []string{}
		if lang == "zh" {
			lines = append(lines, "**借用逾期提醒**", fmt.Sprintf("- 资产：%s (#%s)", rec.AssetName, assetNo), fmt.Sprintf("- 借用人：%s", borrower))
			if rec.PlannedReturnDate != nil && *rec.PlannedReturnDate != "" {
				lines = append(lines, fmt.Sprintf("- 计划归还：%s", *rec.PlannedReturnDate))
			}
			lines = append(lines, "- 当前状态：未归还", dootask.BuildAssetCard(rec.AssetID, "查看详情：打开资产以归还或续借"))
		} else {
			lines = append(lines, "**Borrow Overdue Reminder**", fmt.Sprintf("- Asset: %s (#%s)", rec.AssetName, assetNo), fmt.Sprintf("- Borrower: %s", borrower))
			if rec.PlannedReturnDate != nil && *rec.PlannedReturnDate != "" {
				lines = append(lines, fmt.Sprintf("- Planned Return: %s", *rec.PlannedReturnDate))
			}
			lines = append(lines, "- Current Status: Not Returned", dootask.BuildAssetCard(rec.AssetID, "Details: Open asset to return or extend"))
		}

		if err := client.SendBotMessage(ctx, uid, strings.Join(lines, "\n"), "system-msg"); err != nil {
			res.Errors = append(res.Errors, OverdueNotifyError{ID: rec.ID, Message: err.Error()})
			continue
		}
		_ = store.MarkBorrowRecordOverdueNotified(rec.ID)
		res.Sent++
	}
	return res, nil
}
