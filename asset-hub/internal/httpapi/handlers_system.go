package httpapi

import (
	"errors"
	"fmt"
	"net/http"
	"os"
	"regexp"
	"strconv"
	"strings"

	"github.com/dootask/asset-hub/internal/model"
	"github.com/dootask/asset-hub/internal/repo"
	"github.com/dootask/asset-hub/internal/service"
)

func (s *Server) handleListActionConfigs(w http.ResponseWriter, _ *http.Request) {
	configs, err := s.store.ListActionConfigs()
	if err != nil {
		writeError(w, http.StatusInternalServerError, "SERVER_ERROR", err.Error())
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"data": configs})
}

func (s *Server) handleGetActionConfig(w http.ResponseWriter, r *http.Request) {
	if _, ok := s.requireAdmin(w, r, "只有系统管理员可以管理审批配置。"); !ok {
		return
	}
	id := r.PathValue("id")
	if !model.IsValidActionConfigID(id) {
		writeError(w, http.StatusNotFound, "INVALID_CONFIG", "审批配置不存在。")
		return
	}
	cfg := s.store.GetActionConfig(id)
	writeJSON(w, http.StatusOK, map[string]any{"data": cfg})
}

func (s *Server) handleUpdateActionConfig(w http.ResponseWriter, r *http.Request) {
	if _, ok := s.requireAdmin(w, r, "只有系统管理员可以管理审批配置。"); !ok {
		return
	}
	id := r.PathValue("id")
	if !model.IsValidActionConfigID(id) {
		writeError(w, http.StatusNotFound, "INVALID_CONFIG", "审批配置不存在。")
		return
	}
	body, err := decodeJSONMap(r)
	if err != nil {
		writeError(w, http.StatusBadRequest, "INVALID_CONFIG", err.Error())
		return
	}
	apvType, _ := body["defaultApproverType"].(string)
	if apvType != "none" && apvType != "user" && apvType != "role" {
		writeError(w, http.StatusBadRequest, "INVALID_CONFIG", "Invalid defaultApproverType")
		return
	}
	reqApp, _ := body["requiresApproval"].(bool)
	allowOv := true
	if v, ok := body["allowOverride"].(bool); ok {
		allowOv = v
	}
	var refs []string
	if rawRefs, ok := body["defaultApproverRefs"].([]any); ok {
		for _, item := range rawRefs {
			if str, ok := item.(string); ok && strings.TrimSpace(str) != "" {
				refs = append(refs, strings.TrimSpace(str))
			}
		}
	}
	if refs == nil {
		refs = []string{}
	}
	meta, _ := body["metadata"].(map[string]any)
	updated, err := s.store.UpsertActionConfig(id, repo.ActionConfigInput{
		RequiresApproval:    reqApp,
		DefaultApproverType: apvType,
		DefaultApproverRefs: refs,
		AllowOverride:       allowOv,
		Metadata:            meta,
	})
	if err != nil {
		writeError(w, http.StatusBadRequest, "INVALID_CONFIG", err.Error())
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"data": updated})
}

func (s *Server) handleListOperationTemplates(w http.ResponseWriter, r *http.Request) {
	templates, err := s.store.ListOperationTemplates()
	if err != nil {
		writeError(w, http.StatusInternalServerError, "SERVER_ERROR", err.Error())
		return
	}
	resp := map[string]any{"data": templates}
	if r.URL.Query().Get("includeStats") == "1" {
		if stats, err := s.store.GetOperationStats(); err == nil {
			resp["stats"] = stats
		}
	}
	writeJSON(w, http.StatusOK, resp)
}

func (s *Server) handleGetOperationTemplate(w http.ResponseWriter, r *http.Request) {
	opType := r.PathValue("type")
	if !model.IsValidOperationType(opType) {
		writeError(w, http.StatusBadRequest, "INVALID_TYPE", "不支持的操作类型。")
		return
	}
	tpl, err := s.store.GetOperationTemplateByType(opType)
	if err != nil || tpl == nil {
		writeError(w, http.StatusNotFound, "NOT_FOUND", "操作模板不存在。")
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"data": tpl})
}

func (s *Server) handleUpdateOperationTemplate(w http.ResponseWriter, r *http.Request) {
	if _, ok := s.requireAdmin(w, r, "只有系统管理员可以修改操作模板。"); !ok {
		return
	}
	opType := r.PathValue("type")
	if !model.IsValidOperationType(opType) {
		writeError(w, http.StatusBadRequest, "INVALID_TYPE", "不支持的操作类型。")
		return
	}
	body, err := decodeJSONMap(r)
	if err != nil {
		writeError(w, http.StatusBadRequest, "UPDATE_FAILED", err.Error())
		return
	}
	input := repo.OperationTemplateInput{}
	if raw, ok := body["descriptionZh"]; ok {
		input.HasDescriptionZh = true
		if sVal, ok := raw.(string); ok {
			input.DescriptionZh = &sVal
		}
	}
	if raw, ok := body["descriptionEn"]; ok {
		input.HasDescriptionEn = true
		if sVal, ok := raw.(string); ok {
			input.DescriptionEn = &sVal
		}
	}
	if raw, ok := body["requireAttachment"]; ok {
		input.HasRequireAttachment = true
		if b, ok := raw.(bool); ok {
			input.RequireAttachment = b
		}
	}
	if raw, ok := body["metadata"]; ok {
		input.HasMetadata = true
		if m, ok := raw.(map[string]any); ok {
			input.Metadata = m
		}
	}
	updated, err := s.store.UpdateOperationTemplate(opType, input)
	if err != nil {
		if errors.Is(err, repo.ErrTemplateNotFound) {
			writeError(w, http.StatusNotFound, "NOT_FOUND", "操作模板不存在。")
			return
		}
		writeError(w, http.StatusInternalServerError, "UPDATE_FAILED", "更新模板失败，请稍后重试。")
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"data": updated})
}

func (s *Server) handleReportsOverview(w http.ResponseWriter, r *http.Request) {
	days := parseIntParam(r.URL.Query().Get("days"), 14)
	if days != 7 && days != 14 && days != 30 {
		days = 14
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"data": s.store.GetDashboardOverview(days),
	})
}

func (s *Server) handleReportsSummary(w http.ResponseWriter, _ *http.Request) {
	writeJSON(w, http.StatusOK, map[string]any{
		"data": map[string]any{
			"assetsByStatus":             s.store.GetAssetStatusDistribution(),
			"assetsByCategory":           s.store.GetAssetCategoryDistribution(999),
			"approvalsByStatus":          s.store.GetApprovalStatusDistribution(),
			"approvalsByType":            s.store.GetApprovalTypeDistribution(),
			"approvalsRecent30d":         s.store.GetRecentApprovalOutcome(30),
			"operationsByType":           s.store.GetOperationSummary(30),
			"consumablesByStatus":        s.store.GetConsumableStatusDistribution(),
			"consumablesByCategory":      s.store.GetConsumableCategoryDistribution(999),
			"consumableOperationsByType": s.store.GetConsumableOperationSummary(30),
		},
	})
}

func (s *Server) handleSystemConfig(w http.ResponseWriter, r *http.Request) {
	if _, ok := s.requireAdmin(w, r, "只有系统管理员可以查看系统概览数据。"); !ok {
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"data": s.store.GetSystemOverviewCounts(),
	})
}

func (s *Server) handleSystemVersion(w http.ResponseWriter, _ *http.Request) {
	writeJSON(w, http.StatusOK, map[string]any{
		"data": s.store.GetSystemVersionInfo(),
	})
}

func (s *Server) handleGetAlertSettings(w http.ResponseWriter, r *http.Request) {
	if _, ok := s.requireAdmin(w, r, "只有系统管理员可以查看告警设置。"); !ok {
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"data": s.store.GetAlertSettings()})
}

func (s *Server) handleUpdateAlertSettings(w http.ResponseWriter, r *http.Request) {
	if _, ok := s.requireAdmin(w, r, "只有系统管理员可以修改告警设置。"); !ok {
		return
	}
	body, err := decodeJSONMap(r)
	if err != nil {
		writeError(w, http.StatusBadRequest, "INVALID_PAYLOAD", err.Error())
		return
	}
	alertsEnabled, ok1 := body["alertsEnabled"].(bool)
	pushEnabled, ok2 := body["pushEnabled"].(bool)
	if !ok1 || !ok2 {
		writeError(w, http.StatusBadRequest, "INVALID_PAYLOAD", "alertsEnabled / pushEnabled are required booleans.")
		return
	}
	settings := model.AlertSettings{
		AlertsEnabled: alertsEnabled,
		PushEnabled:   pushEnabled,
	}
	if err := s.store.UpdateAlertSettings(settings); err != nil {
		writeError(w, http.StatusInternalServerError, "INVALID_PAYLOAD", err.Error())
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"data": settings})
}

func sanitizeCompanyPayload(body map[string]any, checkMaxLen bool) (repo.CompanyPayload, error) {
	name, _ := body["name"].(string)
	if strings.TrimSpace(name) == "" {
		return repo.CompanyPayload{}, errors.New("公司名称不能为空")
	}
	code, _ := body["code"].(string)
	if strings.TrimSpace(code) == "" {
		return repo.CompanyPayload{}, errors.New("公司编码不能为空")
	}
	if checkMaxLen && len(code) > 32 {
		return repo.CompanyPayload{}, errors.New("公司编码长度不能超过 32 个字符")
	}
	var desc *string
	if v, ok := body["description"].(string); ok && strings.TrimSpace(v) != "" {
		d := strings.TrimSpace(v)
		desc = &d
	}
	return repo.CompanyPayload{
		Name:        strings.TrimSpace(name),
		Code:        strings.ToUpper(strings.TrimSpace(code)),
		Description: desc,
	}, nil
}

func (s *Server) handleListCompanies(w http.ResponseWriter, _ *http.Request) {
	companies, err := s.store.ListCompanies()
	if err != nil {
		writeError(w, http.StatusInternalServerError, "SERVER_ERROR", err.Error())
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"data": companies})
}

func (s *Server) handleCreateCompany(w http.ResponseWriter, r *http.Request) {
	if _, ok := s.requireAdmin(w, r, "只有系统管理员可以创建公司。"); !ok {
		return
	}
	body, err := decodeJSONMap(r)
	if err != nil {
		writeError(w, http.StatusBadRequest, "INVALID_COMPANY", err.Error())
		return
	}
	payload, err := sanitizeCompanyPayload(body, true)
	if err != nil {
		writeError(w, http.StatusBadRequest, "INVALID_COMPANY", err.Error())
		return
	}
	comp, err := s.store.CreateCompany(payload)
	if err != nil {
		if strings.Contains(err.Error(), "UNIQUE") {
			writeError(w, http.StatusConflict, "INVALID_COMPANY", "公司编码已存在，请使用其他编码。")
			return
		}
		writeError(w, http.StatusBadRequest, "INVALID_COMPANY", err.Error())
		return
	}
	writeJSON(w, http.StatusCreated, map[string]any{"data": comp})
}

func (s *Server) handleGetCompany(w http.ResponseWriter, r *http.Request) {
	if _, ok := s.requireAdmin(w, r, "只有系统管理员可以管理公司。"); !ok {
		return
	}
	id := r.PathValue("id")
	comp, err := s.store.GetCompanyByID(id)
	if err != nil || comp == nil {
		writeError(w, http.StatusNotFound, "NOT_FOUND", "公司不存在")
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"data": comp})
}

func (s *Server) handleUpdateCompany(w http.ResponseWriter, r *http.Request) {
	if _, ok := s.requireAdmin(w, r, "只有系统管理员可以管理公司。"); !ok {
		return
	}
	id := r.PathValue("id")
	body, err := decodeJSONMap(r)
	if err != nil {
		writeError(w, http.StatusBadRequest, "INVALID_COMPANY", err.Error())
		return
	}
	payload, err := sanitizeCompanyPayload(body, false)
	if err != nil {
		writeError(w, http.StatusBadRequest, "INVALID_COMPANY", err.Error())
		return
	}
	existing, err := s.store.GetCompanyByID(id)
	if err != nil || existing == nil {
		writeError(w, http.StatusNotFound, "NOT_FOUND", "公司不存在。")
		return
	}
	if payload.Code != existing.Code {
		ac, _ := s.store.CountAssetsForCompany(existing.Code)
		cc, _ := s.store.CountConsumablesForCompany(existing.Code)
		if ac > 0 || cc > 0 {
			writeError(w, http.StatusConflict, "COMPANY_CODE_IN_USE", "公司编码已被资产或耗材使用，无法修改。")
			return
		}
	}
	updated, err := s.store.UpdateCompany(id, payload)
	if err != nil {
		if strings.Contains(err.Error(), "UNIQUE") {
			writeError(w, http.StatusConflict, "INVALID_COMPANY", "公司编码已存在，请使用其他编码。")
			return
		}
		writeError(w, http.StatusBadRequest, "INVALID_COMPANY", err.Error())
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"data": updated})
}

func (s *Server) handleDeleteCompany(w http.ResponseWriter, r *http.Request) {
	if _, ok := s.requireAdmin(w, r, "只有系统管理员可以管理公司。"); !ok {
		return
	}
	id := r.PathValue("id")
	existing, err := s.store.GetCompanyByID(id)
	if err != nil || existing == nil {
		writeError(w, http.StatusNotFound, "NOT_FOUND", "公司不存在。")
		return
	}
	ac, _ := s.store.CountAssetsForCompany(existing.Code)
	cc, _ := s.store.CountConsumablesForCompany(existing.Code)
	if ac > 0 || cc > 0 {
		writeError(w, http.StatusConflict, "COMPANY_IN_USE", "该公司仍关联资产或耗材，无法删除。")
		return
	}
	removed, err := s.store.DeleteCompany(id)
	if err != nil || !removed {
		writeError(w, http.StatusBadRequest, "DELETE_FAILED", "删除公司失败。")
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"data": map[string]any{"success": true}})
}

func sanitizeRolePayload(body map[string]any) (repo.RolePayload, error) {
	name, _ := body["name"].(string)
	scope, _ := body["scope"].(string)
	if strings.TrimSpace(name) == "" || strings.TrimSpace(scope) == "" {
		return repo.RolePayload{}, errors.New("Role name and scope are required")
	}
	var desc *string
	if v, ok := body["description"].(string); ok && strings.TrimSpace(v) != "" {
		d := strings.TrimSpace(v)
		desc = &d
	}
	var members []string
	seen := map[string]bool{}
	if rawM, ok := body["members"].([]any); ok {
		for _, entry := range rawM {
			var s string
			switch v := entry.(type) {
			case string:
				s = strings.TrimSpace(v)
			case float64:
				s = strconv.FormatInt(int64(v), 10)
			}
			if s != "" && !seen[s] {
				seen[s] = true
				members = append(members, s)
			}
		}
	}
	return repo.RolePayload{
		Name:        strings.TrimSpace(name),
		Scope:       strings.TrimSpace(scope),
		Description: desc,
		Members:     members,
	}, nil
}

func (s *Server) handleListRoles(w http.ResponseWriter, _ *http.Request) {
	roles, err := s.store.ListRoles()
	if err != nil {
		writeError(w, http.StatusInternalServerError, "SERVER_ERROR", err.Error())
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"data": roles})
}

func (s *Server) handleCreateRole(w http.ResponseWriter, r *http.Request) {
	if _, ok := s.requireAdmin(w, r, "只有系统管理员可以管理角色。"); !ok {
		return
	}
	body, err := decodeJSONMap(r)
	if err != nil {
		writeError(w, http.StatusBadRequest, "INVALID_PAYLOAD", err.Error())
		return
	}
	payload, err := sanitizeRolePayload(body)
	if err != nil {
		writeError(w, http.StatusBadRequest, "INVALID_PAYLOAD", err.Error())
		return
	}
	role, err := s.store.CreateRole(payload)
	if err != nil {
		writeError(w, http.StatusBadRequest, "INVALID_PAYLOAD", err.Error())
		return
	}
	writeJSON(w, http.StatusCreated, map[string]any{"data": role})
}

func (s *Server) handleGetRole(w http.ResponseWriter, r *http.Request) {
	id := r.PathValue("id")
	role, err := s.store.GetRoleByID(id)
	if err != nil || role == nil {
		writeError(w, http.StatusNotFound, "NOT_FOUND", "角色不存在")
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"data": role})
}

func (s *Server) handleUpdateRole(w http.ResponseWriter, r *http.Request) {
	if _, ok := s.requireAdmin(w, r, "只有系统管理员可以管理角色。"); !ok {
		return
	}
	id := r.PathValue("id")
	body, err := decodeJSONMap(r)
	if err != nil {
		writeError(w, http.StatusBadRequest, "INVALID_PAYLOAD", err.Error())
		return
	}
	payload, err := sanitizeRolePayload(body)
	if err != nil {
		writeError(w, http.StatusBadRequest, "INVALID_PAYLOAD", err.Error())
		return
	}
	updated, err := s.store.UpdateRole(id, payload)
	if err != nil || updated == nil {
		writeError(w, http.StatusNotFound, "NOT_FOUND", "角色不存在")
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"data": updated})
}

func (s *Server) handleDeleteRole(w http.ResponseWriter, r *http.Request) {
	if _, ok := s.requireAdmin(w, r, "只有系统管理员可以管理角色。"); !ok {
		return
	}
	id := r.PathValue("id")
	removed, err := s.store.DeleteRole(id)
	if err != nil || !removed {
		writeError(w, http.StatusNotFound, "NOT_FOUND", "角色不存在")
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"success": true})
}

func (s *Server) handleListBackups(w http.ResponseWriter, r *http.Request) {
	if _, ok := s.requireAdmin(w, r, "只有系统管理员可以管理数据库备份。"); !ok {
		return
	}
	backups, err := s.store.ListBackups()
	if err != nil {
		writeError(w, http.StatusInternalServerError, "SERVER_ERROR", err.Error())
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"data":   backups,
		"dbPath": s.cfg.DBPath,
	})
}

func (s *Server) handleCreateBackup(w http.ResponseWriter, r *http.Request) {
	user, ok := s.requireAdmin(w, r, "只有系统管理员可以管理数据库备份。")
	if !ok {
		return
	}
	body, _ := decodeJSONMap(r)
	note, _ := body["note"].(string)
	note = strings.TrimSpace(note)
	if len([]rune(note)) > 200 {
		note = string([]rune(note)[:200])
	}
	backup, err := s.store.CreateBackup(note, user.ID)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "BACKUP_FAILED", err.Error())
		return
	}
	writeJSON(w, http.StatusCreated, map[string]any{"data": backup})
}

func (s *Server) handleDeleteBackup(w http.ResponseWriter, r *http.Request) {
	if _, ok := s.requireAdmin(w, r, "只有系统管理员可以管理数据库备份。"); !ok {
		return
	}
	id := r.PathValue("id")
	if id == "" {
		writeError(w, http.StatusBadRequest, "INVALID_ID", "缺少备份标识。")
		return
	}
	if err := s.store.DeleteBackup(id); err != nil {
		writeError(w, http.StatusInternalServerError, "DELETE_FAILED", err.Error())
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"data": true})
}

var safeFilenameRe = regexp.MustCompile(`[^\w.\-]`)

func (s *Server) handleDownloadBackup(w http.ResponseWriter, r *http.Request) {
	if _, ok := s.requireAdmin(w, r, "只有系统管理员可以下载备份。"); !ok {
		return
	}
	id := r.PathValue("id")
	filename, filePath, err := s.store.GetBackupFilePath(id)
	if err != nil {
		writeError(w, http.StatusNotFound, "DOWNLOAD_FAILED", err.Error())
		return
	}
	data, err := os.ReadFile(filePath)
	if err != nil {
		writeError(w, http.StatusNotFound, "DOWNLOAD_FAILED", "下载失败，请稍后重试。")
		return
	}
	safeName := safeFilenameRe.ReplaceAllString(filename, "_")
	w.Header().Set("Content-Type", "application/octet-stream")
	w.Header().Set("Content-Disposition", fmt.Sprintf(`attachment; filename="%s"`, safeName))
	w.Header().Set("Cache-Control", "no-store")
	w.WriteHeader(http.StatusOK)
	_, _ = w.Write(data)
}

func (s *Server) handleRestoreBackup(w http.ResponseWriter, r *http.Request) {
	user, ok := s.requireAdmin(w, r, "只有系统管理员可以还原数据库。")
	if !ok {
		return
	}
	id := r.PathValue("id")
	if err := s.store.RestoreBackup(id, user.ID); err != nil {
		writeError(w, http.StatusInternalServerError, "RESTORE_FAILED", err.Error())
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"data": true})
}

func sanitizeReportViewPayload(body map[string]any) (repo.ReportViewPayload, error) {
	name, _ := body["name"].(string)
	if strings.TrimSpace(name) == "" {
		return repo.ReportViewPayload{}, errors.New("报表名称不能为空")
	}
	ds, _ := body["dataSource"].(string)
	if ds != "assets" && ds != "approvals" {
		return repo.ReportViewPayload{}, errors.New("数据源不合法")
	}
	rawFields, ok := body["fields"].([]any)
	if !ok || len(rawFields) == 0 {
		return repo.ReportViewPayload{}, errors.New("至少选择一个字段")
	}
	var fields []string
	for _, f := range rawFields {
		if str, ok := f.(string); ok && strings.TrimSpace(str) != "" {
			fields = append(fields, strings.TrimSpace(str))
		}
	}
	if len(fields) == 0 {
		return repo.ReportViewPayload{}, errors.New("至少选择一个字段")
	}
	filters, _ := body["filters"].(map[string]any)
	return repo.ReportViewPayload{
		Name:       strings.TrimSpace(name),
		DataSource: ds,
		Fields:     fields,
		Filters:    filters,
	}, nil
}

func (s *Server) handleListReportViews(w http.ResponseWriter, r *http.Request) {
	if _, ok := s.requireAdmin(w, r, "只有系统管理员可以查看自定义报表。"); !ok {
		return
	}
	views, err := s.store.ListReportViews()
	if err != nil {
		writeError(w, http.StatusInternalServerError, "SERVER_ERROR", err.Error())
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"data": views})
}

func (s *Server) handleCreateReportView(w http.ResponseWriter, r *http.Request) {
	if _, ok := s.requireAdmin(w, r, "只有系统管理员可以创建或编辑自定义报表。"); !ok {
		return
	}
	body, err := decodeJSONMap(r)
	if err != nil {
		writeError(w, http.StatusBadRequest, "INVALID_REPORT_VIEW", err.Error())
		return
	}
	payload, err := sanitizeReportViewPayload(body)
	if err != nil {
		writeError(w, http.StatusBadRequest, "INVALID_REPORT_VIEW", err.Error())
		return
	}
	view, err := s.store.CreateReportView(payload)
	if err != nil {
		writeError(w, http.StatusBadRequest, "INVALID_REPORT_VIEW", err.Error())
		return
	}
	writeJSON(w, http.StatusCreated, map[string]any{"data": view})
}

func (s *Server) handleUpdateReportView(w http.ResponseWriter, r *http.Request) {
	if _, ok := s.requireAdmin(w, r, "只有系统管理员可以更新自定义报表。"); !ok {
		return
	}
	id := r.PathValue("id")
	body, err := decodeJSONMap(r)
	if err != nil {
		writeError(w, http.StatusBadRequest, "INVALID_REPORT_VIEW", err.Error())
		return
	}
	payload, err := sanitizeReportViewPayload(body)
	if err != nil {
		writeError(w, http.StatusBadRequest, "INVALID_REPORT_VIEW", err.Error())
		return
	}
	updated, err := s.store.UpdateReportView(id, payload)
	if err != nil || updated == nil {
		writeError(w, http.StatusNotFound, "NOT_FOUND", "报表视图不存在。")
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"data": updated})
}

func (s *Server) handleDeleteReportView(w http.ResponseWriter, r *http.Request) {
	if _, ok := s.requireAdmin(w, r, "只有系统管理员可以删除自定义报表。"); !ok {
		return
	}
	id := r.PathValue("id")
	existing, _ := s.store.GetReportViewByID(id)
	if existing == nil {
		writeError(w, http.StatusNotFound, "NOT_FOUND", "报表视图不存在。")
		return
	}
	removed, err := s.store.DeleteReportView(id)
	if err != nil || !removed {
		writeError(w, http.StatusBadRequest, "DELETE_FAILED", "删除失败，请稍后重试。")
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"data": map[string]any{"success": true}})
}

func (s *Server) handleRunReportView(w http.ResponseWriter, r *http.Request) {
	if _, ok := s.requireAdmin(w, r, "只有系统管理员可以运行自定义报表。"); !ok {
		return
	}
	id := r.PathValue("id")
	view, err := s.store.GetReportViewByID(id)
	if err != nil || view == nil {
		writeError(w, http.StatusNotFound, "NOT_FOUND", "报表视图不存在。")
		return
	}
	res, err := service.RunReportView(s.store, view)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "RUN_FAILED", err.Error())
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"data": res})
}
