package httpapi

import (
	"context"
	"errors"
	"net/http"
	"strings"

	"github.com/dootask/asset-hub/internal/auth"
	"github.com/dootask/asset-hub/internal/model"
	"github.com/dootask/asset-hub/internal/repo"
	"github.com/dootask/asset-hub/internal/service"
	"github.com/dootask/asset-hub/internal/xlsx"
)

func (s *Server) handleListApprovals(w http.ResponseWriter, r *http.Request) {
	user := auth.UserFromContext(r.Context())
	isAdmin := s.auth.IsAdmin(user)
	q := r.URL.Query()

	role := q.Get("role")
	userID := q.Get("userId")
	if !isAdmin {
		userID = user.ID
		if role != "my-requests" && role != "my-tasks" && role != "all" {
			role = "all"
		}
	}
	if role != "all" && role != "my-requests" && role != "my-tasks" {
		role = ""
	}

	res, err := s.store.ListApprovalRequests(repo.ApprovalListFilters{
		Status:                parseCSVQueryParams(r, "status", model.IsValidApprovalStatus),
		Type:                  parseCSVQueryParams(r, "type", model.IsValidApprovalType),
		ApplicantID:           q.Get("applicantId"),
		ApproverID:            q.Get("approverId"),
		AssetID:               q.Get("assetId"),
		ConsumableID:          q.Get("consumableId"),
		OperationID:           q.Get("operationId"),
		ConsumableOperationID: q.Get("consumableOperationId"),
		UserID:                userID,
		Role:                  role,
		Page:                  parseIntParam(q.Get("page"), 1),
		PageSize:              parseIntParam(q.Get("pageSize"), 10),
	})
	if err != nil {
		writeError(w, http.StatusInternalServerError, "SERVER_ERROR", err.Error())
		return
	}
	writeJSON(w, http.StatusOK, res)
}

func (s *Server) handleCreateApproval(w http.ResponseWriter, r *http.Request) {
	user := auth.UserFromContext(r.Context())
	body, err := decodeJSONMap(r)
	if err != nil {
		writeError(w, http.StatusBadRequest, "INVALID_PAYLOAD", err.Error())
		return
	}

	appType, _ := body["type"].(string)
	if !model.IsValidApprovalType(appType) {
		writeError(w, http.StatusBadRequest, "INVALID_PAYLOAD", "审批类型不合法")
		return
	}
	title, _ := body["title"].(string)
	title = strings.TrimSpace(title)
	if title == "" {
		writeError(w, http.StatusBadRequest, "INVALID_PAYLOAD", "缺少审批标题")
		return
	}
	applicantMap, ok := body["applicant"].(map[string]any)
	if !ok {
		writeError(w, http.StatusBadRequest, "INVALID_PAYLOAD", "缺少申请人信息")
		return
	}
	if _, ok := applicantMap["id"].(string); !ok {
		writeError(w, http.StatusBadRequest, "INVALID_PAYLOAD", "缺少申请人信息")
		return
	}
	applicantName, _ := applicantMap["name"].(string)

	payload := repo.CreateApprovalPayload{
		Type:  appType,
		Title: title,
		Applicant: repo.ApprovalActor{
			ID:   user.ID,
			Name: user.Nickname,
		},
	}
	if payload.Applicant.Name == "" {
		payload.Applicant.Name = applicantName
	}
	if v, ok := body["reason"].(string); ok {
		payload.Reason = v
	}
	if v, ok := body["assetId"].(string); ok {
		payload.AssetID = v
	}
	if v, ok := body["operationId"].(string); ok {
		payload.OperationID = v
	}
	if v, ok := body["consumableId"].(string); ok {
		payload.ConsumableID = v
	}
	if v, ok := body["consumableOperationId"].(string); ok {
		payload.ConsumableOperationID = v
	}
	if m, ok := body["metadata"].(map[string]any); ok {
		payload.Metadata = m
	}
	if rawCC, ok := body["cc"].([]any); ok {
		for _, item := range rawCC {
			if len(payload.CC) >= 20 {
				break
			}
			cm, ok := item.(map[string]any)
			if !ok {
				continue
			}
			cid, _ := cm["id"].(string)
			cid = strings.TrimSpace(cid)
			if cid == "" {
				continue
			}
			cname, _ := cm["name"].(string)
			payload.CC = append(payload.CC, repo.ApprovalActor{ID: cid, Name: strings.TrimSpace(cname)})
		}
	}

	if payload.AssetID != "" && payload.ConsumableID != "" {
		writeError(w, http.StatusBadRequest, "INVALID_PAYLOAD", "审批请求不能同时关联资产与耗材")
		return
	}
	if payload.AssetID != "" && model.IsConsumableOnlyApprovalType(payload.Type) {
		writeError(w, http.StatusBadRequest, "INVALID_PAYLOAD", "资产审批不支持该类型")
		return
	}
	if payload.ConsumableID != "" && payload.Type != "generic" && !model.IsConsumableApprovalType(payload.Type) {
		writeError(w, http.StatusBadRequest, "INVALID_PAYLOAD", "耗材审批不支持该类型")
		return
	}
	if payload.OperationID != "" && payload.AssetID == "" {
		writeError(w, http.StatusBadRequest, "INVALID_PAYLOAD", "资产操作审批必须提供资产 ID")
		return
	}
	if payload.AssetID != "" {
		if a, _ := s.store.GetAssetByID(payload.AssetID, false); a == nil {
			writeError(w, http.StatusBadRequest, "INVALID_PAYLOAD", "关联的资产不存在")
			return
		}
	}
	if payload.Type == "purchase" && payload.AssetID == "" && payload.ConsumableID == "" {
		newAsset, _ := payload.Metadata["newAsset"].(map[string]any)
		nName, _ := newAsset["name"].(string)
		nCat, _ := newAsset["category"].(string)
		if strings.TrimSpace(nName) == "" || strings.TrimSpace(nCat) == "" {
			writeError(w, http.StatusBadRequest, "INVALID_PAYLOAD", "新资产采购必须提供资产名称和类别")
			return
		}
	}
	if payload.Type == "purchase" && payload.ConsumableID == "" {
		if pa, ok := payload.Metadata["purchaseAsset"].(map[string]any); ok {
			if mode, _ := pa["mode"].(string); mode == "existing" && payload.AssetID == "" {
				writeError(w, http.StatusBadRequest, "INVALID_PAYLOAD", "关联已有资产时必须提供资产 ID")
				return
			}
		}
	}
	if payload.ConsumableOperationID != "" && payload.ConsumableID == "" {
		writeError(w, http.StatusBadRequest, "INVALID_PAYLOAD", "耗材操作审批必须提供耗材 ID")
		return
	}

	var reqApprover *repo.ApprovalActor
	if apvMap, ok := body["approver"].(map[string]any); ok {
		aid, _ := apvMap["id"].(string)
		aname, _ := apvMap["name"].(string)
		reqApprover = &repo.ApprovalActor{ID: aid, Name: aname}
	}

	actionCfg := s.store.GetActionConfig(model.ApprovalTypeToActionConfigID(payload.Type))
	if !actionCfg.RequiresApproval {
		writeError(w, http.StatusBadRequest, "APPROVAL_DISABLED", "该类型当前无需审批，如需启用请联系管理员调整配置。")
		return
	}

	resolvedApprover, err := service.ResolveApproverFromConfig(s.store, actionCfg, reqApprover)
	if err != nil {
		writeError(w, http.StatusBadRequest, "CONFIG_ERROR", err.Error())
		return
	}
	if resolvedApprover == nil || resolvedApprover.ID == "" {
		writeError(w, http.StatusBadRequest, "APPROVER_REQUIRED", "请先选择审批人再提交请求。")
		return
	}

	if !s.auth.IsAdmin(user) {
		approverID := strings.TrimSpace(resolvedApprover.ID)
		if approverID == strings.TrimSpace(user.ID) {
			writeError(w, http.StatusForbidden, "SELF_APPROVAL_FORBIDDEN", "普通成员不能将自己指定为审批人。")
			return
		}
		if !s.isEligibleApprover(approverID, actionCfg) {
			writeError(w, http.StatusForbidden, "APPROVER_NOT_ELIGIBLE", "指定的审批人不具备审批资格，请选择管理员或具备审批角色的用户。")
			return
		}
	}

	metaWithCfg := map[string]any{}
	for k, v := range payload.Metadata {
		metaWithCfg[k] = v
	}
	metaWithCfg["configSnapshot"] = map[string]any{
		"id":                  actionCfg.ID,
		"requiresApproval":    actionCfg.RequiresApproval,
		"defaultApproverType": actionCfg.DefaultApproverType,
		"allowOverride":       actionCfg.AllowOverride,
	}
	if _, hasScope := metaWithCfg["scope"]; !hasScope {
		if payload.ConsumableID != "" {
			metaWithCfg["scope"] = "consumable"
		} else {
			metaWithCfg["scope"] = "asset"
		}
	}
	payload.Approver = resolvedApprover
	payload.Metadata = metaWithCfg

	approval, err := s.store.CreateApprovalRequest(payload)
	if err != nil {
		writeError(w, http.StatusBadRequest, "INVALID_PAYLOAD", err.Error())
		return
	}

	dtClient := s.dooTaskClientFromRequest(r)
	locale := user.Locale
	go func() {
		ctx := context.Background()
		if s.store.Todos != nil {
			if extID := s.store.Todos.CreateApprovalTodo(ctx, approval); extID != "" {
				_ = s.store.SetApprovalExternalTodo(approval.ID, extID)
			}
		}
		service.NotifyApprovalCreated(ctx, s.store, dtClient, approval, locale)
	}()

	writeJSON(w, http.StatusCreated, map[string]any{"data": approval})
}

func (s *Server) isEligibleApprover(approverID string, cfg model.ActionConfig) bool {
	if cfg.DefaultApproverType == "user" || cfg.DefaultApproverType == "role" {
		return true
	}
	if s.auth.IsAdminID(approverID) || s.auth.IsApproverID(approverID) {
		return true
	}
	inRole, err := s.store.IsUserInAnyRole(approverID)
	return err == nil && inRole
}

func (s *Server) canReadApproval(user *auth.RequestUser, approval *model.ApprovalRequest) bool {
	if s.auth.IsAdmin(user) {
		return true
	}
	if approval.ApplicantID == user.ID {
		return true
	}
	if approval.ApproverID != nil && *approval.ApproverID == user.ID {
		return true
	}
	isCC, _ := s.store.IsApprovalCcRecipient(approval.ID, user.ID)
	return isCC
}

func (s *Server) handleGetApproval(w http.ResponseWriter, r *http.Request) {
	user := auth.UserFromContext(r.Context())
	id := r.PathValue("id")
	approval, err := s.store.GetApprovalRequestByID(id)
	if err != nil || approval == nil {
		writeError(w, http.StatusNotFound, "NOT_FOUND", "审批请求不存在")
		return
	}
	if !s.canReadApproval(user, approval) {
		writeError(w, http.StatusForbidden, "FORBIDDEN", "当前用户无权查看该审批。")
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"data": approval})
}

func (s *Server) handleGetApprovalDetail(w http.ResponseWriter, r *http.Request) {
	user := auth.UserFromContext(r.Context())
	id := r.PathValue("id")
	approval, err := s.store.GetApprovalRequestByID(id)
	if err != nil || approval == nil {
		writeError(w, http.StatusNotFound, "NOT_FOUND", "审批请求不存在")
		return
	}
	if !s.canReadApproval(user, approval) {
		writeError(w, http.StatusForbidden, "FORBIDDEN", "当前用户无权查看该审批。")
		return
	}
	ccRecipients, _ := s.store.ListApprovalCcRecipients(approval.ID)
	var asset *model.Asset
	if approval.AssetID != nil {
		asset, _ = s.store.GetAssetByID(*approval.AssetID, false)
	}
	var consumable *model.Consumable
	if approval.ConsumableID != nil {
		consumable, _ = s.store.GetConsumableByID(*approval.ConsumableID, false)
	}
	var operation *model.AssetOperation
	if approval.OperationID != nil {
		operation, _ = s.store.GetAssetOperationByID(*approval.OperationID)
	}
	var linkBase any
	if s.cfg.DooTaskTodoLinkBase != "" {
		linkBase = s.cfg.DooTaskTodoLinkBase
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"data": map[string]any{
			"approval":            approval,
			"ccRecipients":        ccRecipients,
			"asset":               asset,
			"consumable":          consumable,
			"operation":           operation,
			"dootaskTodoLinkBase": linkBase,
		},
	})
}

func (s *Server) handleApprovalAction(w http.ResponseWriter, r *http.Request) {
	user := auth.UserFromContext(r.Context())
	id := r.PathValue("id")
	body, err := decodeJSONMap(r)
	if err != nil {
		writeError(w, http.StatusBadRequest, "APPROVAL_ACTION_FAILED", err.Error())
		return
	}
	action, _ := body["action"].(string)
	if action != "approve" && action != "reject" && action != "cancel" {
		writeError(w, http.StatusBadRequest, "APPROVAL_ACTION_FAILED", "不支持的审批操作")
		return
	}

	existing, err := s.store.GetApprovalRequestByID(id)
	if err != nil || existing == nil {
		writeError(w, http.StatusNotFound, "NOT_FOUND", "审批请求不存在")
		return
	}

	if action == "approve" || action == "reject" {
		if !s.auth.IsAdmin(user) && strings.TrimSpace(existing.ApplicantID) == strings.TrimSpace(user.ID) {
			writeError(w, http.StatusForbidden, "SELF_APPROVAL_FORBIDDEN", "非管理员不能审批自己提交的申请。")
			return
		}
		canApprove := s.auth.IsAdmin(user) || (existing.ApproverID != nil && *existing.ApproverID == user.ID)
		if !canApprove {
			writeError(w, http.StatusForbidden, "FORBIDDEN", "当前用户没有审批该请求的权限。")
			return
		}
	}
	if action == "cancel" {
		if existing.ApplicantID != user.ID && !s.auth.IsAdmin(user) {
			writeError(w, http.StatusForbidden, "FORBIDDEN", "只有申请人或管理员可以撤销该审批。")
			return
		}
	}

	actPayload := repo.ApprovalActionPayload{
		Action: action,
		Actor:  repo.ApprovalActor{ID: user.ID, Name: user.Nickname},
	}
	if c, ok := body["comment"].(string); ok {
		trimmed := strings.TrimSpace(c)
		actPayload.Comment = &trimmed
	}
	if action == "approve" {
		if sp, ok := body["syncPurchasePrice"].(bool); ok {
			actPayload.HasSyncPurchasePrice = true
			actPayload.SyncPurchasePrice = sp
		}
	}

	approval, err := s.store.ApplyApprovalAction(id, actPayload)
	if err != nil {
		st := http.StatusBadRequest
		if strings.Contains(err.Error(), "不存在") {
			st = http.StatusNotFound
		} else if strings.Contains(err.Error(), "无法再次操作") {
			st = http.StatusConflict
		}
		writeError(w, st, "APPROVAL_ACTION_FAILED", err.Error())
		return
	}

	dtClient := s.dooTaskClientFromRequest(r)
	actorName := user.Nickname
	if actorName == "" {
		actorName = user.ID
	}
	locale := user.Locale
	go service.NotifyApprovalUpdated(context.Background(), s.store, dtClient, approval, actorName, locale)

	writeJSON(w, http.StatusOK, map[string]any{"data": approval})
}

func (s *Server) handleReassignApprover(w http.ResponseWriter, r *http.Request) {
	user := auth.UserFromContext(r.Context())
	id := r.PathValue("id")
	body, err := decodeJSONMap(r)
	if err != nil {
		writeError(w, http.StatusBadRequest, "APPROVER_REASSIGN_FAILED", err.Error())
		return
	}
	apvMap, ok := body["approver"].(map[string]any)
	if !ok {
		writeError(w, http.StatusBadRequest, "APPROVER_REASSIGN_FAILED", "缺少审批人信息")
		return
	}
	apvID, _ := apvMap["id"].(string)
	apvID = strings.TrimSpace(apvID)
	if apvID == "" {
		writeError(w, http.StatusBadRequest, "APPROVER_REASSIGN_FAILED", "缺少审批人信息")
		return
	}
	apvName, _ := apvMap["name"].(string)
	comment, _ := body["comment"].(string)
	comment = strings.TrimSpace(comment)

	existing, err := s.store.GetApprovalRequestByID(id)
	if err != nil || existing == nil {
		writeError(w, http.StatusNotFound, "NOT_FOUND", "审批请求不存在")
		return
	}
	if existing.Status != "pending" {
		writeError(w, http.StatusConflict, "CONFLICT", "该审批已处理，无法更换审批人")
		return
	}

	isAssigned := existing.ApproverID != nil && *existing.ApproverID == user.ID
	if !s.auth.IsAdmin(user) && !isAssigned && !s.auth.CanApprove(user) {
		writeError(w, http.StatusForbidden, "FORBIDDEN", "只有管理员、当前审批人或具备审批权限的用户可以更换审批人。")
		return
	}
	if !s.auth.IsAdmin(user) && apvID == strings.TrimSpace(existing.ApplicantID) {
		writeError(w, http.StatusForbidden, "SELF_APPROVAL_FORBIDDEN", "不能将审批人更换为申请人本人。")
		return
	}

	cfg := s.store.GetActionConfig(model.ApprovalTypeToActionConfigID(existing.Type))
	if !cfg.AllowOverride {
		writeError(w, http.StatusForbidden, "FORBIDDEN", "当前审批配置不允许更换审批人。")
		return
	}
	resolved, err := service.ResolveApproverFromConfig(s.store, cfg, &repo.ApprovalActor{ID: apvID, Name: strings.TrimSpace(apvName)})
	if err != nil {
		writeError(w, http.StatusBadRequest, "APPROVER_REASSIGN_FAILED", err.Error())
		return
	}
	if resolved == nil || resolved.ID == "" {
		writeError(w, http.StatusBadRequest, "APPROVER_REQUIRED", "请先选择审批人再提交。")
		return
	}
	if (existing.ApproverID == nil || *existing.ApproverID != resolved.ID) && comment == "" {
		writeError(w, http.StatusBadRequest, "COMMENT_REQUIRED", "更换审批人需要填写备注。")
		return
	}

	updated, err := s.store.ReassignApprovalApprover(id, *resolved, repo.ApprovalActor{ID: user.ID, Name: user.Nickname}, comment)
	if err != nil {
		st := http.StatusBadRequest
		if errors.Is(err, errors.New("审批请求不存在")) || strings.Contains(err.Error(), "不存在") {
			st = http.StatusNotFound
		} else if strings.Contains(err.Error(), "无法更换") {
			st = http.StatusConflict
		}
		writeError(w, st, "APPROVER_REASSIGN_FAILED", err.Error())
		return
	}

	changed := existing.ApproverID == nil || updated.ApproverID == nil || *existing.ApproverID != *updated.ApproverID
	if changed {
		prevLabel := ""
		if existing.ApproverName != nil && *existing.ApproverName != "" {
			prevLabel = *existing.ApproverName
		} else if existing.ApproverID != nil {
			prevLabel = *existing.ApproverID
		}
		actorName := user.Nickname
		if actorName == "" {
			actorName = user.ID
		}
		dtClient := s.dooTaskClientFromRequest(r)
		locale := user.Locale
		go func() {
			ctx := context.Background()
			if s.store.Todos != nil {
				s.store.Todos.ReassignApprovalTodo(ctx, updated)
			}
			service.NotifyApprovalReassigned(ctx, dtClient, updated, locale, actorName, prevLabel, comment)
		}()
	}
	writeJSON(w, http.StatusOK, map[string]any{"data": updated})
}

func (s *Server) handleExportApprovals(w http.ResponseWriter, r *http.Request) {
	user := auth.UserFromContext(r.Context())
	isAdmin := s.auth.IsAdmin(user)
	q := r.URL.Query()
	lang := strings.ToLower(q.Get("lang"))
	if lang == "" {
		lang = "en"
	}

	role := q.Get("role")
	userID := q.Get("userId")
	if !isAdmin {
		userID = user.ID
		if role != "my-requests" && role != "my-tasks" && role != "all" {
			role = "all"
		}
	}
	if role != "all" && role != "my-requests" && role != "my-tasks" {
		role = ""
	}

	res, err := s.store.ListApprovalRequests(repo.ApprovalListFilters{
		Status:      parseCSVQueryParams(r, "status", model.IsValidApprovalStatus),
		Type:        parseCSVQueryParams(r, "type", model.IsValidApprovalType),
		ApplicantID: q.Get("applicantId"),
		ApproverID:  q.Get("approverId"),
		AssetID:     q.Get("assetId"),
		OperationID: q.Get("operationId"),
		UserID:      userID,
		Role:        role,
		Page:        1,
		PageSize:    1000,
	})
	if err != nil {
		writeError(w, http.StatusInternalServerError, "EXPORT_FAILED", err.Error())
		return
	}
	if len(res.Data) == 0 {
		writeError(w, http.StatusNotFound, "NO_DATA", "没有可导出的审批记录。")
		return
	}
	buf, err := xlsx.BuildApprovalsExportXlsx(res.Data, lang)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "EXPORT_FAILED", err.Error())
		return
	}
	writeXlsx(w, "approvals-export.xlsx", buf)
}
