package handlers

import (
	"context"
	"log"
	"slices"
	"time"

	"dootask-kpi-server/models"
	"dootask-kpi-server/utils"
)

const kpiBadgeMenuKey = "home"

// computeUserBadgeCount 精确计算单个用户的待办角标总数（与侧栏 unreadEvaluations + unreadInvitations 口径一致）。
func computeUserBadgeCount(userID uint, isHR bool) (int, error) {
	if userID == 0 || models.DB == nil {
		return 0, nil
	}
	var evalCount int64
	if err := models.DB.Model(&models.KPIEvaluation{}).
		Where("employee_id = ? AND status IN ?", userID, []string{"pending", "pending_confirm"}).
		Count(&evalCount).Error; err != nil {
		return 0, err
	}

	var toEvaluateCount int64
	if err := models.DB.Model(&models.KPIEvaluation{}).
		Where("evaluator_id = ? AND status = ?", userID, "self_evaluated").
		Count(&toEvaluateCount).Error; err != nil {
		return 0, err
	}
	total := evalCount + toEvaluateCount

	if isHR {
		var hrPending int64
		if err := models.DB.Model(&models.KPIEvaluation{}).
			Where("status = ?", "manager_evaluated").
			Count(&hrPending).Error; err != nil {
			return 0, err
		}
		total += hrPending
	}

	var invCount int64
	if err := models.DB.Model(&models.EvaluationInvitation{}).
		Where("invitee_id = ? AND status = ?", userID, "pending").
		Count(&invCount).Error; err != nil {
		return 0, err
	}
	total += invCount

	return int(total), nil
}

// syncKPIBadgesAsync 异步为指定用户重算待办角标并推送给宿主。
func syncKPIBadgesAsync(token string, userIDs []uint, explicitHR map[uint]bool) {
	if !utils.CanSyncAppBadge() || len(userIDs) == 0 || models.DB == nil {
		return
	}
	ids := make([]uint, 0, len(userIDs))
	for _, uid := range userIDs {
		if uid > 0 {
			ids = append(ids, uid)
		}
	}
	if len(ids) == 0 {
		return
	}
	slices.Sort(ids)
	ids = slices.Compact(ids)

	hrSet := make(map[uint]bool, len(explicitHR)+len(hrUserIDs))
	for uid, v := range explicitHR {
		hrSet[uid] = v
	}
	for _, uid := range hrUserList(token) {
		if _, exists := hrSet[uid]; !exists {
			hrSet[uid] = true
		}
	}

	go func() {
		ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
		defer cancel()
		for _, uid := range ids {
			cnt, err := computeUserBadgeCount(uid, hrSet[uid])
			if err != nil {
				continue
			}
			if err := utils.SetAppBadge(ctx, uid, cnt, kpiBadgeMenuKey); err != nil {
				log.Printf("[kpi] sync badge userid=%d count=%d failed: %v", uid, cnt, err)
			}
		}
	}()
}

// collectActiveBadgeUserIDs 收集当前库中所有存在待处理考核或待处理邀请的用户 ID（含已配置的 HR 名单）。
func collectActiveBadgeUserIDs() []uint {
	if models.DB == nil {
		return nil
	}
	set := make(map[uint]struct{})
	for _, uid := range hrUserIDs {
		if uid > 0 {
			set[uid] = struct{}{}
		}
	}
	var empIDs []uint
	_ = models.DB.Model(&models.KPIEvaluation{}).
		Where("status IN ?", []string{"pending", "pending_confirm"}).
		Distinct("employee_id").Pluck("employee_id", &empIDs).Error
	for _, uid := range empIDs {
		if uid > 0 {
			set[uid] = struct{}{}
		}
	}
	var evalIDs []uint
	_ = models.DB.Model(&models.KPIEvaluation{}).
		Where("status = ? AND evaluator_id IS NOT NULL", "self_evaluated").
		Distinct("evaluator_id").Pluck("evaluator_id", &evalIDs).Error
	for _, uid := range evalIDs {
		if uid > 0 {
			set[uid] = struct{}{}
		}
	}
	var invIDs []uint
	_ = models.DB.Model(&models.EvaluationInvitation{}).
		Where("status = ?", "pending").
		Distinct("invitee_id").Pluck("invitee_id", &invIDs).Error
	for _, uid := range invIDs {
		if uid > 0 {
			set[uid] = struct{}{}
		}
	}
	out := make([]uint, 0, len(set))
	for uid := range set {
		out = append(out, uid)
	}
	return out
}

// SyncAllKPIBadgesAsync 服务启动或恢复备份后全量同步当前待办角标。
func SyncAllKPIBadgesAsync(token string, extraUserIDs ...uint) {
	if !utils.CanSyncAppBadge() || models.DB == nil {
		return
	}
	users := collectActiveBadgeUserIDs()
	users = append(users, extraUserIDs...)
	syncKPIBadgesAsync(token, users, nil)
}
