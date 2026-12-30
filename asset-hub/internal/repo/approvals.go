package repo

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"strings"
	"time"

	"github.com/dootask/asset-hub/internal/model"
)

type ApprovalActor struct {
	ID   string
	Name string
}

type CreateApprovalPayload struct {
	AssetID               string
	ConsumableID          string
	OperationID           string
	ConsumableOperationID string
	Type                  string
	Title                 string
	Reason                string
	Applicant             ApprovalActor
	Approver              *ApprovalActor
	CC                    []ApprovalActor
	Metadata              map[string]any
}

type ApprovalListFilters struct {
	Status                []string
	Type                  []string
	ApplicantID           string
	ApproverID            string
	AssetID               string
	ConsumableID          string
	OperationID           string
	ConsumableOperationID string
	Role                  string
	UserID                string
	Page                  int
	PageSize              int
}

type ApprovalListResult struct {
	Data []model.ApprovalRequest `json:"data"`
	Meta struct {
		Total    int `json:"total"`
		Page     int `json:"page"`
		PageSize int `json:"pageSize"`
	} `json:"meta"`
}

const approvalCols = `id, asset_id, consumable_id, operation_id, consumable_operation_id, type, status, title, reason, applicant_id, applicant_name, approver_id, approver_name, result, external_todo_id, metadata, created_at, updated_at, completed_at`

func scanApproval(scanner interface{ Scan(dest ...any) error }) (*model.ApprovalRequest, error) {
	var a model.ApprovalRequest
	var assetID, consID, opID, consOpID, reason, appName, apvID, apvName, result, extTodo, meta, completedAt sql.NullString
	if err := scanner.Scan(
		&a.ID, &assetID, &consID, &opID, &consOpID, &a.Type, &a.Status, &a.Title, &reason,
		&a.ApplicantID, &appName, &apvID, &apvName, &result, &extTodo, &meta,
		&a.CreatedAt, &a.UpdatedAt, &completedAt,
	); err != nil {
		return nil, err
	}
	a.AssetID = nullStrPtr(assetID)
	a.ConsumableID = nullStrPtr(consID)
	a.OperationID = nullStrPtr(opID)
	a.ConsumableOperationID = nullStrPtr(consOpID)
	a.Reason = nullStrPtr(reason)
	a.ApplicantName = nullStrPtr(appName)
	a.ApproverID = nullStrPtr(apvID)
	a.ApproverName = nullStrPtr(apvName)
	a.Result = nullStrPtr(result)
	a.ExternalTodoID = nullStrPtr(extTodo)
	a.Metadata = parseJSONMap(meta)
	a.CompletedAt = nullStrPtr(completedAt)
	return &a, nil
}

func (s *Store) ListApprovalCcRecipients(approvalID string) ([]model.ApprovalCcRecipient, error) {
	rows, err := s.DB.Query(
		`SELECT user_id, user_name, created_at FROM asset_approval_cc_recipients WHERE approval_id = ? ORDER BY created_at ASC`,
		approvalID,
	)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	out := []model.ApprovalCcRecipient{}
	for rows.Next() {
		var r model.ApprovalCcRecipient
		var name sql.NullString
		if err := rows.Scan(&r.UserID, &name, &r.CreatedAt); err != nil {
			return nil, err
		}
		r.UserName = nullStrPtr(name)
		out = append(out, r)
	}
	return out, rows.Err()
}

func (s *Store) IsApprovalCcRecipient(approvalID, userID string) (bool, error) {
	var ok int
	err := s.DB.QueryRow(`SELECT 1 FROM asset_approval_cc_recipients WHERE approval_id = ? AND user_id = ? LIMIT 1`, approvalID, userID).Scan(&ok)
	if err == sql.ErrNoRows {
		return false, nil
	}
	if err != nil {
		return false, err
	}
	return ok == 1, nil
}

func (s *Store) SetApprovalExternalTodo(id, externalTodoID string) error {
	var val any
	if strings.TrimSpace(externalTodoID) != "" {
		val = strings.TrimSpace(externalTodoID)
	}
	_, err := s.DB.Exec(
		`UPDATE asset_approval_requests SET external_todo_id = ?, updated_at = datetime('now') WHERE id = ? AND deleted_at IS NULL`,
		val, id,
	)
	return err
}

func (s *Store) ListApprovalRequests(filters ApprovalListFilters) (*ApprovalListResult, error) {
	where := []string{"deleted_at IS NULL"}
	args := []any{}

	if len(filters.Status) > 0 {
		ph := make([]string, len(filters.Status))
		for i, st := range filters.Status {
			ph[i] = "?"
			args = append(args, st)
		}
		where = append(where, "status IN ("+strings.Join(ph, ", ")+")")
	}
	if len(filters.Type) > 0 {
		ph := make([]string, len(filters.Type))
		for i, t := range filters.Type {
			ph[i] = "?"
			args = append(args, t)
		}
		where = append(where, "type IN ("+strings.Join(ph, ", ")+")")
	}

	if filters.Role == "my-requests" && filters.UserID != "" {
		where = append(where, "applicant_id = ?")
		args = append(args, filters.UserID)
	} else if filters.Role == "my-tasks" && filters.UserID != "" {
		where = append(where, "approver_id = ?")
		args = append(args, filters.UserID)
	} else if filters.Role == "all" && filters.UserID != "" {
		where = append(where, "(applicant_id = ? OR approver_id = ? OR id IN (SELECT approval_id FROM asset_approval_cc_recipients WHERE user_id = ?))")
		args = append(args, filters.UserID, filters.UserID, filters.UserID)
	} else {
		if filters.ApplicantID != "" {
			where = append(where, "applicant_id = ?")
			args = append(args, filters.ApplicantID)
		}
		if filters.ApproverID != "" {
			where = append(where, "approver_id = ?")
			args = append(args, filters.ApproverID)
		}
	}

	if filters.AssetID != "" {
		where = append(where, "asset_id = ?")
		args = append(args, filters.AssetID)
	}
	if filters.ConsumableID != "" {
		where = append(where, "consumable_id = ?")
		args = append(args, filters.ConsumableID)
	}
	if filters.OperationID != "" {
		where = append(where, "operation_id = ?")
		args = append(args, filters.OperationID)
	}
	if filters.ConsumableOperationID != "" {
		where = append(where, "consumable_operation_id = ?")
		args = append(args, filters.ConsumableOperationID)
	}

	page := filters.Page
	if page <= 0 {
		page = 1
	}
	pageSize := filters.PageSize
	if pageSize <= 0 {
		pageSize = 10
	}

	whereClause := "WHERE " + strings.Join(where, " AND ")
	var total int
	if err := s.DB.QueryRow("SELECT COUNT(1) FROM asset_approval_requests "+whereClause, args...).Scan(&total); err != nil {
		return nil, err
	}

	qArgs := append(append([]any{}, args...), pageSize, (page-1)*pageSize)
	rows, err := s.DB.Query(
		"SELECT "+approvalCols+" FROM asset_approval_requests "+whereClause+" ORDER BY created_at DESC LIMIT ? OFFSET ?",
		qArgs...,
	)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	items := []model.ApprovalRequest{}
	for rows.Next() {
		a, err := scanApproval(rows)
		if err != nil {
			return nil, err
		}
		items = append(items, *a)
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}

	res := &ApprovalListResult{Data: items}
	res.Meta.Total = total
	res.Meta.Page = page
	res.Meta.PageSize = pageSize
	return res, nil
}

func (s *Store) GetApprovalRequestByID(id string) (*model.ApprovalRequest, error) {
	a, err := scanApproval(s.DB.QueryRow("SELECT "+approvalCols+" FROM asset_approval_requests WHERE id = ? AND deleted_at IS NULL", id))
	if err == sql.ErrNoRows {
		return nil, nil
	}
	return a, err
}

func mapApprovalTypeToOpType(t string) string {
	switch t {
	case "purchase", "inbound", "receive", "borrow", "return", "maintenance", "dispose":
		return t
	default:
		return ""
	}
}

func (s *Store) CreateApprovalRequest(payload CreateApprovalPayload) (*model.ApprovalRequest, error) {
	id := "APR-" + strings.ToUpper(shortUUID(8))

	resolvedOpID := payload.OperationID
	if resolvedOpID == "" && payload.AssetID != "" {
		if opType := mapApprovalTypeToOpType(payload.Type); opType != "" {
			actorLabel := strings.TrimSpace(payload.Applicant.Name)
			if actorLabel == "" {
				actorLabel = payload.Applicant.ID
			}
			meta := make(map[string]any)
			for k, v := range payload.Metadata {
				meta[k] = v
			}
			meta["autoGeneratedFromApprovalId"] = id
			meta["autoGeneratedFromApprovalType"] = payload.Type
			meta["sourceApprovalTitle"] = payload.Title
			var appName any
			if strings.TrimSpace(payload.Applicant.Name) != "" {
				appName = payload.Applicant.Name
			}
			meta["applicant"] = map[string]any{"id": payload.Applicant.ID, "name": appName}

			op, err := s.CreateAssetOperation(payload.AssetID, CreateAssetOperationPayload{
				Type:        opType,
				Actor:       actorLabel,
				Description: payload.Title,
				Status:      "pending",
				Metadata:    meta,
			})
			if err != nil {
				return nil, err
			}
			resolvedOpID = op.ID
		}
	}

	var assetIDVal, consIDVal, opIDVal, consOpIDVal, reasonVal, appNameVal, apvIDVal, apvNameVal any
	if payload.AssetID != "" {
		assetIDVal = payload.AssetID
	}
	if payload.ConsumableID != "" {
		consIDVal = payload.ConsumableID
	}
	if resolvedOpID != "" {
		opIDVal = resolvedOpID
	}
	if payload.ConsumableOperationID != "" {
		consOpIDVal = payload.ConsumableOperationID
	}
	if payload.Reason != "" {
		reasonVal = payload.Reason
	}
	if strings.TrimSpace(payload.Applicant.Name) != "" {
		appNameVal = payload.Applicant.Name
	}
	if payload.Approver != nil && strings.TrimSpace(payload.Approver.ID) != "" {
		apvIDVal = strings.TrimSpace(payload.Approver.ID)
		if strings.TrimSpace(payload.Approver.Name) != "" {
			apvNameVal = strings.TrimSpace(payload.Approver.Name)
		}
	}

	if _, err := s.DB.Exec(
		`INSERT INTO asset_approval_requests (
		   id, asset_id, consumable_id, operation_id, consumable_operation_id,
		   type, status, title, reason, applicant_id, applicant_name, approver_id, approver_name,
		   metadata, created_at, updated_at
		 ) VALUES (?, ?, ?, ?, ?, ?, 'pending', ?, ?, ?, ?, ?, ?, ?, datetime('now'), datetime('now'))`,
		id, assetIDVal, consIDVal, opIDVal, consOpIDVal,
		payload.Type, payload.Title, reasonVal, payload.Applicant.ID, appNameVal, apvIDVal, apvNameVal,
		marshalJSONNullable(payload.Metadata),
	); err != nil {
		return nil, err
	}

	seenCC := make(map[string]bool)
	for _, cc := range payload.CC {
		uid := strings.TrimSpace(cc.ID)
		if uid == "" || seenCC[uid] {
			continue
		}
		seenCC[uid] = true
		var uname any
		if strings.TrimSpace(cc.Name) != "" {
			uname = strings.TrimSpace(cc.Name)
		}
		_, _ = s.DB.Exec(
			`INSERT OR IGNORE INTO asset_approval_cc_recipients (approval_id, user_id, user_name, created_at)
			 VALUES (?, ?, ?, datetime('now'))`,
			id, uid, uname,
		)
	}

	if resolvedOpID != "" {
		_ = s.UpdateAssetOperationStatus(resolvedOpID, "pending")
	}
	if payload.ConsumableOperationID != "" {
		_, _ = s.UpdateConsumableOperationStatus(payload.ConsumableOperationID, "pending")
	}

	return s.GetApprovalRequestByID(id)
}

func resolvePurchaseAssetMode(meta map[string]any) string {
	if meta == nil {
		return ""
	}
	if pa, ok := meta["purchaseAsset"].(map[string]any); ok {
		if m, ok := pa["mode"].(string); ok && (m == "new" || m == "existing") {
			return m
		}
	}
	if lm, ok := meta["purchaseAssetMode"].(string); ok && (lm == "new" || lm == "existing") {
		return lm
	}
	return ""
}

func (s *Store) ensureAssetCreatedForPurchase(approval *model.ApprovalRequest) *model.ApprovalRequest {
	if approval.AssetID != nil || approval.Type != "purchase" {
		return approval
	}
	if resolvePurchaseAssetMode(approval.Metadata) == "existing" {
		return approval
	}
	if approval.Metadata == nil {
		return approval
	}
	newAsset, ok := approval.Metadata["newAsset"].(map[string]any)
	if !ok || len(newAsset) == 0 {
		return approval
	}
	name, _ := newAsset["name"].(string)
	if strings.TrimSpace(name) == "" {
		name = "New Asset - " + approval.Title
	}
	category, _ := newAsset["category"].(string)
	if strings.TrimSpace(category) == "" {
		category = "general"
	}
	companyCode, _ := newAsset["companyCode"].(string)
	if strings.TrimSpace(companyCode) == "" {
		companyCode = "DEFAULT"
	}
	owner, _ := newAsset["owner"].(string)
	if strings.TrimSpace(owner) == "" {
		if approval.ApplicantName != nil && strings.TrimSpace(*approval.ApplicantName) != "" {
			owner = strings.TrimSpace(*approval.ApplicantName)
		} else {
			owner = approval.ApplicantID
		}
	}
	location, _ := newAsset["location"].(string)
	if strings.TrimSpace(location) == "" {
		location = "To Be Assigned"
	}
	asset, err := s.CreateAsset(AssetPayload{
		Name:         name,
		Category:     category,
		Status:       "pending",
		CompanyCode:  companyCode,
		Owner:        owner,
		Location:     location,
		PurchaseDate: time.Now().UTC().Format("2006-01-02"),
	})
	if err != nil || asset == nil {
		return approval
	}
	_, _ = s.DB.Exec(`UPDATE asset_approval_requests SET asset_id = ?, updated_at = datetime('now') WHERE id = ? AND deleted_at IS NULL`, asset.ID, approval.ID)
	if refreshed, err := s.GetApprovalRequestByID(approval.ID); err == nil && refreshed != nil {
		return refreshed
	}
	return approval
}

func (s *Store) maybeSyncPurchasePriceFromApproval(approval *model.ApprovalRequest) {
	if approval.AssetID == nil && approval.ConsumableID == nil {
		return
	}
	if approval.Metadata == nil {
		return
	}
	syncReq, _ := approval.Metadata["syncPurchasePrice"].(bool)
	if !syncReq {
		return
	}
	tpl := model.ExtractOperationTemplateMetadata(approval.Metadata)
	if tpl == nil || tpl.Values == nil {
		return
	}
	cents := model.CoerceMoneyToCents(tpl.Values["cost"])
	if cents == nil {
		return
	}
	if approval.AssetID != nil {
		_, _ = s.UpdateAssetPurchasePrice(*approval.AssetID, *cents, "CNY")
	}
	if approval.ConsumableID != nil {
		_, _ = s.UpdateConsumablePurchasePrice(*approval.ConsumableID, *cents, "CNY")
	}
}

func (s *Store) ensurePendingInboundOperation(approval *model.ApprovalRequest, tpl *model.OperationTemplateMetadata, actor ApprovalActor) {
	if approval.AssetID == nil {
		return
	}
	ops, _ := s.ListOperationsForAsset(*approval.AssetID)
	for _, op := range ops {
		if op.Type != "inbound" || op.Metadata == nil {
			continue
		}
		if marker, ok := op.Metadata["autoGeneratedFromApprovalId"].(string); ok && marker == approval.ID {
			return
		}
	}

	var appName any
	if approval.ApplicantName != nil {
		appName = *approval.ApplicantName
	}
	meta := map[string]any{
		"autoGeneratedFromApprovalId":   approval.ID,
		"autoGeneratedFromApprovalType": approval.Type,
		"sourceApprovalTitle":           approval.Title,
		"applicant":                     map[string]any{"id": approval.ApplicantID, "name": appName},
		"ownerId":                       approval.ApplicantID,
		"ownerName":                     appName,
	}
	if tpl != nil {
		meta["operationTemplate"] = tpl
	}
	actorName := actor.Name
	if actorName == "" {
		actorName = actor.ID
	}
	if actorName == "" {
		actorName = "system"
	}
	op, err := s.CreateAssetOperation(*approval.AssetID, CreateAssetOperationPayload{
		Type:        "inbound",
		Actor:       actorName,
		Status:      "pending",
		Description: "待入库 · " + approval.Title,
		Metadata:    meta,
	})
	if err != nil || op == nil {
		return
	}

	inboundCfg := s.GetActionConfig("inbound")
	if inboundCfg.RequiresApproval {
		existing, _ := s.ListApprovalRequests(ApprovalListFilters{
			AssetID:     *approval.AssetID,
			OperationID: op.ID,
			Type:        []string{"inbound"},
		})
		if existing != nil && len(existing.Data) == 0 {
			approverID := ""
			if inboundCfg.DefaultApproverType == "user" && len(inboundCfg.DefaultApproverRefs) > 0 {
				approverID = inboundCfg.DefaultApproverRefs[0]
			} else if approval.ApproverID != nil && *approval.ApproverID != "" {
				approverID = *approval.ApproverID
			} else {
				approverID = actor.ID
			}
			var approver *ApprovalActor
			if approverID != "" {
				apvName := actor.Name
				if approval.ApproverName != nil && *approval.ApproverName != "" {
					apvName = *approval.ApproverName
				}
				approver = &ApprovalActor{ID: approverID, Name: apvName}
			}
			metaWithCfg := make(map[string]any)
			for k, v := range meta {
				metaWithCfg[k] = v
			}
			metaWithCfg["configSnapshot"] = map[string]any{
				"id":                  inboundCfg.ID,
				"requiresApproval":    inboundCfg.RequiresApproval,
				"defaultApproverType": inboundCfg.DefaultApproverType,
				"allowOverride":       inboundCfg.AllowOverride,
			}
			reason := ""
			if approval.Reason != nil {
				reason = *approval.Reason
			}
			applicantName := ""
			if approval.ApplicantName != nil {
				applicantName = *approval.ApplicantName
			}
			_, _ = s.CreateApprovalRequest(CreateApprovalPayload{
				Type:        "inbound",
				Title:       "入库确认 - " + approval.Title,
				Reason:      reason,
				AssetID:     *approval.AssetID,
				OperationID: op.ID,
				Applicant:   ApprovalActor{ID: approval.ApplicantID, Name: applicantName},
				Approver:    approver,
				Metadata:    metaWithCfg,
			})
		}
	}
}

func (s *Store) ensureOperationRecordForApproval(approval *model.ApprovalRequest, actor ApprovalActor) *model.ApprovalRequest {
	if approval.AssetID == nil || approval.OperationID != nil {
		return approval
	}
	opType := mapApprovalTypeToOpType(approval.Type)
	if opType == "" {
		return approval
	}
	tpl := model.ExtractOperationTemplateMetadata(approval.Metadata)
	var appName any
	if approval.ApplicantName != nil {
		appName = *approval.ApplicantName
	}
	meta := map[string]any{
		"autoGeneratedFromApprovalId":   approval.ID,
		"autoGeneratedFromApprovalType": approval.Type,
		"sourceApprovalTitle":           approval.Title,
		"applicant":                     map[string]any{"id": approval.ApplicantID, "name": appName},
	}
	if approval.Metadata != nil {
		if initFrom, ok := approval.Metadata["initiatedFrom"].(string); ok && initFrom != "" {
			meta["initiatedFrom"] = initFrom
		}
	}
	if approval.Reason != nil && *approval.Reason != "" {
		meta["reason"] = *approval.Reason
	}
	if tpl != nil {
		meta["operationTemplate"] = tpl
	}
	actorLabel := approval.ApplicantID
	if approval.ApplicantName != nil && *approval.ApplicantName != "" {
		actorLabel = *approval.ApplicantName
	} else if actorLabel == "" {
		if actor.Name != "" {
			actorLabel = actor.Name
		} else if actor.ID != "" {
			actorLabel = actor.ID
		} else {
			actorLabel = "system"
		}
	}
	op, err := s.CreateAssetOperation(*approval.AssetID, CreateAssetOperationPayload{
		Type:        opType,
		Actor:       actorLabel,
		Description: approval.Title,
		Status:      "done",
		Metadata:    meta,
	})
	if err != nil || op == nil {
		return approval
	}
	if op.Type == "borrow" {
		s.HandleBorrowOperationCreated(*approval.AssetID, op, approval.ApplicantID, "")
	} else if op.Type == "return" {
		s.HandleReturnOperationCreated(*approval.AssetID, op.ID)
	}
	_, _ = s.DB.Exec(`UPDATE asset_approval_requests SET operation_id = ?, updated_at = datetime('now') WHERE id = ? AND deleted_at IS NULL`, op.ID, approval.ID)
	if refreshed, err := s.GetApprovalRequestByID(approval.ID); err == nil && refreshed != nil {
		return refreshed
	}
	return approval
}

func (s *Store) applyApprovalSuccessEffects(approval *model.ApprovalRequest, actor ApprovalActor) {
	if approval.AssetID != nil {
		asset, err := s.GetAssetByID(*approval.AssetID, false)
		if err != nil || asset == nil {
			return
		}
		var op *model.AssetOperation
		if approval.OperationID != nil {
			op, _ = s.GetAssetOperationByID(*approval.OperationID)
		}
		var opMeta map[string]any
		if op != nil {
			opMeta = op.Metadata
		}
		tpl := model.ExtractOperationTemplateMetadata(opMeta)
		if tpl == nil {
			tpl = model.ExtractOperationTemplateMetadata(approval.Metadata)
		}
		actionType := approval.Type
		if op != nil && op.Type != "" {
			actionType = op.Type
		}
		targetStatus := model.InferAssetStatusFromAction(actionType)
		if targetStatus != "" {
			owner := model.ExtractOwnerFromOperationMetadata(opMeta)
			if owner == "" {
				owner = model.ExtractOwnerFromOperationMetadata(approval.Metadata)
			}
			if owner == "" {
				owner = asset.Owner
			}
			compCode := "DEFAULT"
			if asset.CompanyCode != nil && *asset.CompanyCode != "" {
				compCode = *asset.CompanyCode
			}
			_, _ = s.UpdateAsset(asset.ID, AssetPayload{
				Name:         asset.Name,
				Category:     asset.Category,
				Status:       targetStatus,
				CompanyCode:  compCode,
				Owner:        owner,
				Location:     asset.Location,
				PurchaseDate: asset.PurchaseDate,
			})
		}
		if approval.Type == "purchase" && resolvePurchaseAssetMode(approval.Metadata) != "existing" {
			s.ensurePendingInboundOperation(approval, tpl, actor)
		}
		return
	}

	if approval.ConsumableID != nil && approval.ConsumableOperationID != nil {
		op, _ := s.GetConsumableOperationByID(*approval.ConsumableOperationID)
		if op != nil && op.Status != "done" {
			_, _ = s.UpdateConsumableOperationStatus(op.ID, "done")
		}
	}
}

type ApprovalActionPayload struct {
	Action               string
	Comment              *string
	HasSyncPurchasePrice bool
	SyncPurchasePrice    bool
	Actor                ApprovalActor
}

func (s *Store) ApplyApprovalAction(id string, payload ApprovalActionPayload) (*model.ApprovalRequest, error) {
	existing, err := s.GetApprovalRequestByID(id)
	if err != nil {
		return nil, err
	}
	if existing == nil {
		return nil, errors.New("审批请求不存在")
	}
	if existing.Status != "pending" {
		return nil, errors.New("该审批已处理，无法再次操作")
	}

	var status string
	var defaultResult string
	switch payload.Action {
	case "approve":
		status = "approved"
		defaultResult = "审批通过"
	case "reject":
		status = "rejected"
		defaultResult = "审批驳回"
	case "cancel":
		status = "cancelled"
		defaultResult = "审批已撤销"
	default:
		return nil, errors.New("不支持的审批操作")
	}

	resultText := defaultResult
	if payload.Comment != nil {
		resultText = *payload.Comment
	}
	now := nowISO()
	var actorName any
	if strings.TrimSpace(payload.Actor.Name) != "" {
		actorName = payload.Actor.Name
	}

	var execErr error
	if payload.Action == "cancel" {
		_, execErr = s.DB.Exec(
			`UPDATE asset_approval_requests
			 SET status = ?, result = ?, updated_at = ?, completed_at = COALESCE(?, completed_at)
			 WHERE id = ? AND deleted_at IS NULL`,
			status, resultText, now, now, id,
		)
	} else {
		_, execErr = s.DB.Exec(
			`UPDATE asset_approval_requests
			 SET status = ?, result = ?, approver_id = COALESCE(?, approver_id), approver_name = COALESCE(?, approver_name),
			     updated_at = ?, completed_at = COALESCE(?, completed_at)
			 WHERE id = ? AND deleted_at IS NULL`,
			status, resultText, payload.Actor.ID, actorName, now, now, id,
		)
	}
	if execErr != nil {
		return nil, execErr
	}

	if payload.Action == "approve" && payload.HasSyncPurchasePrice {
		nextMeta := make(map[string]any)
		for k, v := range existing.Metadata {
			nextMeta[k] = v
		}
		nextMeta["syncPurchasePrice"] = payload.SyncPurchasePrice
		_, _ = s.DB.Exec(
			`UPDATE asset_approval_requests SET metadata = ?, updated_at = ? WHERE id = ? AND deleted_at IS NULL`,
			marshalJSONNullable(nextMeta), now, id,
		)
	}

	opNextStatus := "cancelled"
	if status == "approved" {
		opNextStatus = "done"
	}
	if existing.OperationID != nil {
		_ = s.UpdateAssetOperationStatus(*existing.OperationID, opNextStatus)
	}
	if existing.ConsumableOperationID != nil {
		if _, err := s.UpdateConsumableOperationStatus(*existing.ConsumableOperationID, opNextStatus); err != nil {
			return nil, err
		}
	}

	updated, err := s.GetApprovalRequestByID(id)
	if err != nil || updated == nil {
		return nil, fmt.Errorf("reload approval: %w", err)
	}
	if updated.Status == "approved" {
		updated = s.ensureAssetCreatedForPurchase(updated)
		s.maybeSyncPurchasePriceFromApproval(updated)
		updated = s.ensureOperationRecordForApproval(updated, payload.Actor)
		s.applyApprovalSuccessEffects(updated, payload.Actor)
		// If borrow op was already created (pending) before approval, record borrow tracking upon approval
		if updated.AssetID != nil && updated.OperationID != nil {
			if op, _ := s.GetAssetOperationByID(*updated.OperationID); op != nil {
				if op.Type == "borrow" {
					s.HandleBorrowOperationCreated(*updated.AssetID, op, updated.ApplicantID, "")
				} else if op.Type == "return" {
					s.HandleReturnOperationCreated(*updated.AssetID, op.ID)
				}
			}
		}
	}

	if s.Todos != nil {
		go s.Todos.UpdateApprovalTodo(context.Background(), updated)
	}

	return updated, nil
}

func (s *Store) ReassignApprovalApprover(id string, approver, actor ApprovalActor, comment string) (*model.ApprovalRequest, error) {
	existing, err := s.GetApprovalRequestByID(id)
	if err != nil {
		return nil, err
	}
	if existing == nil {
		return nil, errors.New("审批请求不存在")
	}
	if existing.Status != "pending" {
		return nil, errors.New("该审批已处理，无法更换审批人")
	}
	nextID := strings.TrimSpace(approver.ID)
	if nextID == "" {
		return nil, errors.New("缺少审批人信息")
	}
	changed := existing.ApproverID == nil || *existing.ApproverID != nextID
	trimmedComment := strings.TrimSpace(comment)
	if changed && trimmedComment == "" {
		return nil, errors.New("更换审批人需要填写备注")
	}
	if !changed {
		return existing, nil
	}

	now := nowISO()
	nextMeta := make(map[string]any)
	for k, v := range existing.Metadata {
		nextMeta[k] = v
	}
	var history []any
	if existingHist, ok := nextMeta["approverReassignments"].([]any); ok {
		history = existingHist
	}
	var fromID, fromName, toName, actorName any
	if existing.ApproverID != nil {
		fromID = *existing.ApproverID
	}
	if existing.ApproverName != nil {
		fromName = *existing.ApproverName
	}
	if strings.TrimSpace(approver.Name) != "" {
		toName = strings.TrimSpace(approver.Name)
	}
	if strings.TrimSpace(actor.Name) != "" {
		actorName = strings.TrimSpace(actor.Name)
	}
	history = append(history, map[string]any{
		"at":      now,
		"from":    map[string]any{"id": fromID, "name": fromName},
		"to":      map[string]any{"id": nextID, "name": toName},
		"actor":   map[string]any{"id": actor.ID, "name": actorName},
		"comment": trimmedComment,
	})
	nextMeta["approverReassignments"] = history

	metaJSON, _ := json.Marshal(nextMeta)
	if _, err := s.DB.Exec(
		`UPDATE asset_approval_requests
		 SET approver_id = ?, approver_name = ?, metadata = ?, updated_at = ?
		 WHERE id = ? AND deleted_at IS NULL`,
		nextID, toName, string(metaJSON), now, id,
	); err != nil {
		return nil, err
	}
	return s.GetApprovalRequestByID(id)
}
