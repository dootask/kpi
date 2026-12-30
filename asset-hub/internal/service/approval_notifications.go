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

func sendApprovalMsg(ctx context.Context, client *dootask.Client, userIDStr, text string) {
	if client == nil || strings.TrimSpace(userIDStr) == "" {
		return
	}
	uid, err := strconv.ParseInt(strings.TrimSpace(userIDStr), 10, 64)
	if err != nil || uid == 0 {
		return
	}
	_ = client.SendBotMessage(ctx, uid, text, "approval-alert")
}

func buildApprovalOpenLine(approval *model.ApprovalRequest, locale string) string {
	if model.NormalizeLocale(locale) == "zh" {
		return dootask.BuildApprovalCard(approval.ID, "查看详情：点击查看审批详情")
	}
	return dootask.BuildApprovalCard(approval.ID, "Details: Click to view approval")
}

func NotifyApprovalCreated(ctx context.Context, store *repo.Store, client *dootask.Client, approval *model.ApprovalRequest, locale string) {
	if client == nil || approval == nil {
		return
	}
	lang := model.NormalizeLocale(locale)
	applicant := approval.ApplicantID
	if approval.ApplicantName != nil && *approval.ApplicantName != "" {
		applicant = *approval.ApplicantName
	}
	if applicant == "" {
		applicant = "-"
	}

	var text string
	if lang == "zh" {
		text = strings.Join([]string{
			"**资产审批提醒**",
			fmt.Sprintf("- 类型：%s", approval.Type),
			fmt.Sprintf("- 标题：%s", approval.Title),
			fmt.Sprintf("- 申请人：%s", applicant),
			buildApprovalOpenLine(approval, locale),
		}, "\n")
	} else {
		text = strings.Join([]string{
			"**Asset Approval Reminder**",
			fmt.Sprintf("- Type：%s", approval.Type),
			fmt.Sprintf("- Title：%s", approval.Title),
			fmt.Sprintf("- Applicant：%s", applicant),
			buildApprovalOpenLine(approval, locale),
		}, "\n")
	}
	if approval.ApproverID != nil {
		sendApprovalMsg(ctx, client, *approval.ApproverID, text)
	}

	ccList, err := store.ListApprovalCcRecipients(approval.ID)
	if err != nil || len(ccList) == 0 {
		return
	}
	var ccText string
	if lang == "zh" {
		ccText = strings.Join([]string{
			"**资产审批抄送**",
			fmt.Sprintf("- 类型：%s", approval.Type),
			fmt.Sprintf("- 标题：%s", approval.Title),
			fmt.Sprintf("- 申请人：%s", applicant),
			buildApprovalOpenLine(approval, locale),
		}, "\n")
	} else {
		ccText = strings.Join([]string{
			"**Asset Approval CC**",
			fmt.Sprintf("- Type：%s", approval.Type),
			fmt.Sprintf("- Title：%s", approval.Title),
			fmt.Sprintf("- Applicant：%s", applicant),
			buildApprovalOpenLine(approval, locale),
		}, "\n")
	}
	for _, cc := range ccList {
		if cc.UserID == approval.ApplicantID {
			continue
		}
		if approval.ApproverID != nil && cc.UserID == *approval.ApproverID {
			continue
		}
		sendApprovalMsg(ctx, client, cc.UserID, ccText)
	}
}

func NotifyApprovalUpdated(ctx context.Context, store *repo.Store, client *dootask.Client, approval *model.ApprovalRequest, actorName, locale string) {
	if client == nil || approval == nil {
		return
	}
	lang := model.NormalizeLocale(locale)
	buildLines := func(titleZh, titleEn string) string {
		lines := []string{}
		if lang == "zh" {
			lines = append(lines, titleZh, fmt.Sprintf("- 标题：%s", approval.Title), fmt.Sprintf("- 状态：%s", approval.Status))
			if actorName != "" {
				lines = append(lines, fmt.Sprintf("- 处理人：%s", actorName))
			}
		} else {
			lines = append(lines, titleEn, fmt.Sprintf("- Title：%s", approval.Title), fmt.Sprintf("- Status：%s", approval.Status))
			if actorName != "" {
				lines = append(lines, fmt.Sprintf("- Actor：%s", actorName))
			}
		}
		lines = append(lines, buildApprovalOpenLine(approval, locale))
		return strings.Join(lines, "\n")
	}

	sendApprovalMsg(ctx, client, approval.ApplicantID, buildLines("**审批状态更新**", "**Approval Status Update**"))

	ccList, err := store.ListApprovalCcRecipients(approval.ID)
	if err != nil || len(ccList) == 0 {
		return
	}
	ccText := buildLines("**审批状态更新（抄送）**", "**Approval Update (CC)**")
	for _, cc := range ccList {
		if cc.UserID == approval.ApplicantID {
			continue
		}
		sendApprovalMsg(ctx, client, cc.UserID, ccText)
	}
}

func NotifyApprovalReassigned(ctx context.Context, client *dootask.Client, approval *model.ApprovalRequest, locale, actorName, prevApprover, comment string) {
	if client == nil || approval == nil || approval.ApproverID == nil {
		return
	}
	lang := model.NormalizeLocale(locale)
	lines := []string{}
	if lang == "zh" {
		lines = append(lines, "**审批转交提醒**", fmt.Sprintf("- 标题：%s", approval.Title))
		if prevApprover != "" {
			lines = append(lines, fmt.Sprintf("- 原审批人：%s", prevApprover))
		}
		if actorName != "" {
			lines = append(lines, fmt.Sprintf("- 操作人：%s", actorName))
		}
		if strings.TrimSpace(comment) != "" {
			lines = append(lines, fmt.Sprintf("- 备注：%s", strings.TrimSpace(comment)))
		}
	} else {
		lines = append(lines, "**Approval Reassigned**", fmt.Sprintf("- Title：%s", approval.Title))
		if prevApprover != "" {
			lines = append(lines, fmt.Sprintf("- Previous approver：%s", prevApprover))
		}
		if actorName != "" {
			lines = append(lines, fmt.Sprintf("- Actor：%s", actorName))
		}
		if strings.TrimSpace(comment) != "" {
			lines = append(lines, fmt.Sprintf("- Comment：%s", strings.TrimSpace(comment)))
		}
	}
	lines = append(lines, buildApprovalOpenLine(approval, locale))
	sendApprovalMsg(ctx, client, *approval.ApproverID, strings.Join(lines, "\n"))
}
