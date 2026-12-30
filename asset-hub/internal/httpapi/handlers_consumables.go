package httpapi

import (
	"errors"
	"fmt"
	"math"
	"net/http"
	"strings"
	"time"

	"github.com/dootask/asset-hub/internal/auth"
	"github.com/dootask/asset-hub/internal/model"
	"github.com/dootask/asset-hub/internal/repo"
	"github.com/dootask/asset-hub/internal/xlsx"
)

func deriveConsumableStatus(statusInput, currentStatus string, qty, reserved, safety int) string {
	if statusInput == "archived" || currentStatus == "archived" {
		return "archived"
	}
	if qty <= 0 {
		return "out-of-stock"
	}
	if reserved >= qty {
		return "reserved"
	}
	if safety > 0 && qty <= safety {
		return "low-stock"
	}
	return "in-stock"
}

func parseJSONNumber(v any) (float64, bool) {
	switch n := v.(type) {
	case float64:
		if math.IsNaN(n) || math.IsInf(n, 0) {
			return 0, false
		}
		return n, true
	case string:
		var f float64
		if _, err := fmt.Sscanf(strings.TrimSpace(n), "%f", &f); err == nil && !math.IsNaN(f) && !math.IsInf(f, 0) {
			return f, true
		}
	}
	return 0, false
}

func (s *Server) sanitizeConsumablePayload(body map[string]any, excludeID, currentStatus string, currentReserved int) (repo.ConsumablePayload, error) {
	reqFields := []string{"name", "category", "unit", "keeper", "location", "companyCode"}
	for _, f := range reqFields {
		v, ok := body[f].(string)
		if !ok || strings.TrimSpace(v) == "" {
			return repo.ConsumablePayload{}, fmt.Errorf("%s 为必填字段", f)
		}
	}

	rawNo, hasNo := body["consumableNo"]
	consNo := ""
	if v, ok := rawNo.(string); ok {
		consNo = strings.TrimSpace(v)
	}
	if consNo != "" {
		if len(consNo) > 64 {
			return repo.ConsumablePayload{}, errors.New("耗材编号过长")
		}
		if inUse, _ := s.store.IsConsumableNoInUse(consNo, excludeID); inUse {
			return repo.ConsumablePayload{}, errors.New("耗材编号已存在")
		}
	}

	rawSpec, hasSpec := body["specModel"]
	spec := ""
	if v, ok := rawSpec.(string); ok {
		spec = strings.TrimSpace(v)
	}
	if len([]rune(spec)) > 255 {
		return repo.ConsumablePayload{}, errors.New("规格型号过长")
	}

	rawCur, hasCur := body["purchaseCurrency"]
	currency := "CNY"
	if v, ok := rawCur.(string); ok && strings.TrimSpace(v) != "" {
		currency = strings.TrimSpace(v)
	}
	if len(currency) > 10 {
		return repo.ConsumablePayload{}, errors.New("采购币种不合法")
	}

	statusInput := ""
	if v, ok := body["status"].(string); ok && strings.TrimSpace(v) != "" {
		statusInput = strings.TrimSpace(v)
		if statusInput != "archived" {
			return repo.ConsumablePayload{}, errors.New("状态值不合法，仅允许 archived 或自动计算")
		}
	}

	qtyF, ok := parseJSONNumber(body["quantity"])
	if !ok || qtyF < 0 {
		return repo.ConsumablePayload{}, errors.New("quantity 必须为大于等于 0 的数字")
	}
	qty := int(qtyF)

	safetyRaw := body["safetyStock"]
	if safetyRaw == nil {
		safetyRaw = body["safety_stock"]
	}
	safety := 0
	if safetyRaw != nil {
		sf, ok := parseJSONNumber(safetyRaw)
		if !ok || sf < 0 {
			return repo.ConsumablePayload{}, errors.New("safetyStock 必须为大于等于 0 的数字")
		}
		safety = int(sf)
	}

	resRaw := body["reservedQuantity"]
	if resRaw == nil {
		resRaw = body["reserved_quantity"]
	}
	reserved := currentReserved
	var resPtr *int
	if resRaw != nil {
		rf, ok := parseJSONNumber(resRaw)
		if !ok || rf < 0 {
			return repo.ConsumablePayload{}, errors.New("reservedQuantity 必须为大于等于 0 的数字")
		}
		reserved = int(rf)
		resPtr = &reserved
	} else if excludeID == "" {
		zero := 0
		reserved = 0
		resPtr = &zero
	}
	if reserved > qty {
		return repo.ConsumablePayload{}, errors.New("reservedQuantity 不能大于 quantity")
	}

	priceCents, hasPrice, err := parsePriceCents(body)
	if err != nil {
		return repo.ConsumablePayload{}, err
	}

	status := deriveConsumableStatus(statusInput, currentStatus, qty, reserved, safety)

	var descPtr *string
	if v, ok := body["description"].(string); ok && strings.TrimSpace(v) != "" {
		d := strings.TrimSpace(v)
		descPtr = &d
	}
	meta, _ := body["metadata"].(map[string]any)

	out := repo.ConsumablePayload{
		HasConsumableNo:       hasNo || excludeID != "",
		Name:                  strings.TrimSpace(body["name"].(string)),
		HasSpecModel:          hasSpec || excludeID != "",
		Category:              strings.TrimSpace(body["category"].(string)),
		Status:                status,
		CompanyCode:           strings.ToUpper(strings.TrimSpace(body["companyCode"].(string))),
		Quantity:              qty,
		ReservedQuantity:      resPtr,
		Unit:                  strings.TrimSpace(body["unit"].(string)),
		Keeper:                strings.TrimSpace(body["keeper"].(string)),
		Location:              strings.TrimSpace(body["location"].(string)),
		SafetyStock:           safety,
		PurchasePriceCents:    priceCents,
		HasPurchasePriceCents: hasPrice,
		PurchaseCurrency:      &currency,
		HasPurchaseCurrency:   hasCur || excludeID != "",
		Description:           descPtr,
		Metadata:              meta,
	}
	if consNo != "" {
		out.ConsumableNo = &consNo
	}
	if spec != "" {
		out.SpecModel = &spec
	}
	return out, nil
}

func (s *Server) handleListConsumables(w http.ResponseWriter, r *http.Request) {
	q := r.URL.Query()
	res, err := s.store.ListConsumables(repo.ConsumableQuery{
		Search:      strings.TrimSpace(q.Get("search")),
		Category:    strings.TrimSpace(q.Get("category")),
		CompanyCode: strings.ToUpper(strings.TrimSpace(q.Get("company"))),
		Status:      parseCSVQueryParams(r, "status", model.IsValidConsumableStatus),
		Page:        parseIntParam(q.Get("page"), 1),
		PageSize:    parseIntParam(q.Get("pageSize"), 10),
	})
	if err != nil {
		writeError(w, http.StatusInternalServerError, "LIST_FAILED", err.Error())
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"data":  res,
		"stats": s.store.GetConsumableStockStats(),
	})
}

func (s *Server) handleListDeletedConsumables(w http.ResponseWriter, r *http.Request) {
	if _, ok := s.requireAdmin(w, r, "只有系统管理员可以查看已删除耗材。"); !ok {
		return
	}
	q := r.URL.Query()
	res, err := s.store.ListDeletedConsumables(repo.ConsumableQuery{
		Search:      strings.TrimSpace(q.Get("search")),
		Category:    strings.TrimSpace(q.Get("category")),
		CompanyCode: strings.ToUpper(strings.TrimSpace(q.Get("company"))),
		Status:      parseCSVQueryParams(r, "status", model.IsValidConsumableStatus),
		Page:        parseIntParam(q.Get("page"), 1),
		PageSize:    parseIntParam(q.Get("pageSize"), 10),
	})
	if err != nil {
		writeError(w, http.StatusInternalServerError, "LIST_FAILED", err.Error())
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"data": res.Items,
		"meta": map[string]any{
			"total":    res.Total,
			"page":     res.Page,
			"pageSize": res.PageSize,
		},
	})
}

func (s *Server) handleCreateConsumable(w http.ResponseWriter, r *http.Request) {
	if _, ok := s.requireAdmin(w, r, "只有系统管理员可以创建耗材。"); !ok {
		return
	}
	body, err := decodeJSONMap(r)
	if err != nil {
		writeError(w, http.StatusBadRequest, "INVALID_CONSUMABLE", err.Error())
		return
	}
	payload, err := s.sanitizeConsumablePayload(body, "", "", 0)
	if err != nil {
		writeError(w, http.StatusBadRequest, "INVALID_CONSUMABLE", err.Error())
		return
	}
	if cat, _ := s.store.GetConsumableCategoryByCode(payload.Category); cat == nil {
		writeError(w, http.StatusBadRequest, "INVALID_CONSUMABLE", "耗材类别不存在: "+payload.Category)
		return
	}
	if comp, _ := s.store.GetCompanyByCode(payload.CompanyCode); comp == nil {
		writeError(w, http.StatusBadRequest, "INVALID_CONSUMABLE", "公司不存在")
		return
	}
	created, err := s.store.CreateConsumable(payload)
	if err != nil {
		writeError(w, http.StatusBadRequest, "INVALID_CONSUMABLE", err.Error())
		return
	}
	writeJSON(w, http.StatusCreated, map[string]any{"data": created})
}

func (s *Server) handleGetConsumable(w http.ResponseWriter, r *http.Request) {
	id := r.PathValue("id")
	includeDeleted := r.URL.Query().Get("includeDeleted") == "1" && s.auth.IsAdmin(auth.UserFromContext(r.Context()))
	c, err := s.store.GetConsumableByID(id, includeDeleted)
	if err != nil || c == nil {
		writeError(w, http.StatusNotFound, "NOT_FOUND", "耗材不存在。")
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"data": c})
}

func (s *Server) handleUpdateConsumable(w http.ResponseWriter, r *http.Request) {
	if _, ok := s.requireAdmin(w, r, "只有系统管理员可以更新耗材。"); !ok {
		return
	}
	id := r.PathValue("id")
	existing, err := s.store.GetConsumableByID(id, false)
	if err != nil || existing == nil {
		writeError(w, http.StatusNotFound, "NOT_FOUND", "耗材不存在。")
		return
	}
	body, err := decodeJSONMap(r)
	if err != nil {
		writeError(w, http.StatusBadRequest, "INVALID_CONSUMABLE", err.Error())
		return
	}
	payload, err := s.sanitizeConsumablePayload(body, id, existing.Status, existing.ReservedQuantity)
	if err != nil {
		writeError(w, http.StatusBadRequest, "INVALID_CONSUMABLE", err.Error())
		return
	}
	if cat, _ := s.store.GetConsumableCategoryByCode(payload.Category); cat == nil {
		writeError(w, http.StatusBadRequest, "INVALID_CONSUMABLE", "耗材类别不存在: "+payload.Category)
		return
	}
	if comp, _ := s.store.GetCompanyByCode(payload.CompanyCode); comp == nil {
		writeError(w, http.StatusBadRequest, "INVALID_CONSUMABLE", "公司不存在")
		return
	}
	updated, err := s.store.UpdateConsumable(id, payload)
	if err != nil {
		writeError(w, http.StatusBadRequest, "INVALID_CONSUMABLE", err.Error())
		return
	}
	if updated == nil {
		writeError(w, http.StatusNotFound, "NOT_FOUND", "耗材不存在。")
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"data": updated})
}

func (s *Server) handleDeleteConsumable(w http.ResponseWriter, r *http.Request) {
	user, ok := s.requireAdmin(w, r, "只有系统管理员可以删除耗材。")
	if !ok {
		return
	}
	id := r.PathValue("id")
	body, err := decodeJSONMap(r)
	if err != nil {
		writeError(w, http.StatusBadRequest, "INVALID_PAYLOAD", "请填写删除原因")
		return
	}
	reason, err := parseDeleteReason(body)
	if err != nil {
		writeError(w, http.StatusBadRequest, "INVALID_PAYLOAD", err.Error())
		return
	}
	removed, err := s.store.SoftDeleteConsumable(id, user.ID, reason)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "DELETE_FAILED", err.Error())
		return
	}
	if !removed {
		writeError(w, http.StatusNotFound, "NOT_FOUND", "耗材不存在或已被删除。")
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"data": map[string]any{"success": true}})
}

func (s *Server) handleRestoreConsumable(w http.ResponseWriter, r *http.Request) {
	user, ok := s.requireAdmin(w, r, "只有系统管理员可以恢复耗材。")
	if !ok {
		return
	}
	id := r.PathValue("id")
	restored, err := s.store.RestoreConsumable(id, user.ID)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "RESTORE_FAILED", err.Error())
		return
	}
	if restored == nil {
		writeError(w, http.StatusNotFound, "NOT_FOUND", "耗材不存在或未被删除。")
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"data": restored})
}

func (s *Server) handlePermanentDeleteConsumable(w http.ResponseWriter, r *http.Request) {
	if _, ok := s.requireAdmin(w, r, "只有系统管理员可以永久删除耗材。"); !ok {
		return
	}
	id := r.PathValue("id")
	removed, err := s.store.PermanentlyDeleteConsumable(id)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "DELETE_FAILED", err.Error())
		return
	}
	if !removed {
		writeError(w, http.StatusNotFound, "NOT_FOUND", "耗材不存在或未被删除。")
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"data": map[string]any{"success": true}})
}

func (s *Server) handleListOperationsForConsumable(w http.ResponseWriter, r *http.Request) {
	id := r.PathValue("id")
	if c, _ := s.store.GetConsumableByID(id, false); c == nil {
		writeError(w, http.StatusNotFound, "NOT_FOUND", "耗材不存在")
		return
	}
	ops, err := s.store.ListOperationsForConsumable(id)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "SERVER_ERROR", err.Error())
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"data": ops})
}

func (s *Server) handleCreateOperationForConsumable(w http.ResponseWriter, r *http.Request) {
	user := auth.UserFromContext(r.Context())
	isAdmin := s.auth.IsAdmin(user)
	id := r.PathValue("id")
	if c, _ := s.store.GetConsumableByID(id, false); c == nil {
		writeError(w, http.StatusNotFound, "NOT_FOUND", "耗材不存在")
		return
	}
	body, err := decodeJSONMap(r)
	if err != nil {
		writeError(w, http.StatusBadRequest, "INVALID_PAYLOAD", err.Error())
		return
	}
	opType, _ := body["type"].(string)
	if !model.IsValidConsumableOperationType(opType) {
		writeError(w, http.StatusBadRequest, "INVALID_PAYLOAD", "操作类型不合法")
		return
	}
	actor, _ := body["actor"].(string)
	if strings.TrimSpace(actor) == "" {
		writeError(w, http.StatusBadRequest, "INVALID_PAYLOAD", "缺少操作者信息")
		return
	}
	qtyDeltaF, _ := parseJSONNumber(body["quantityDelta"])
	resDeltaF, _ := parseJSONNumber(body["reservedDelta"])
	qtyDelta := int(qtyDeltaF)
	resDelta := int(resDeltaF)

	switch opType {
	case "purchase", "inbound":
		if qtyDelta <= 0 {
			writeError(w, http.StatusBadRequest, "INVALID_PAYLOAD", "入库/采购操作的 quantityDelta 必须为正数")
			return
		}
	case "outbound", "dispose":
		if qtyDelta >= 0 {
			writeError(w, http.StatusBadRequest, "INVALID_PAYLOAD", "出库/处理操作的 quantityDelta 必须为负数")
			return
		}
	case "reserve":
		if resDelta <= 0 {
			writeError(w, http.StatusBadRequest, "INVALID_PAYLOAD", "预留操作的 reservedDelta 必须为正数")
			return
		}
	case "release":
		if resDelta >= 0 {
			writeError(w, http.StatusBadRequest, "INVALID_PAYLOAD", "释放预留操作的 reservedDelta 必须为负数")
			return
		}
	case "adjust":
		if qtyDelta == 0 && resDelta == 0 {
			writeError(w, http.StatusBadRequest, "INVALID_PAYLOAD", "库存调整至少需要提供一个非零的 delta")
			return
		}
	}

	actionCfg := s.store.GetActionConfig(model.OperationTypeToActionConfigID(opType))
	reqApproval := actionCfg.RequiresApproval
	if !isAdmin && !reqApproval {
		writeError(w, http.StatusForbidden, "FORBIDDEN", "该操作类型无需审批，只有管理员可以直接记账。")
		return
	}

	reqStatus, _ := body["status"].(string)
	if reqStatus != "pending" && reqStatus != "done" {
		reqStatus = ""
	}
	nextStatus := "pending"
	if !reqApproval && isAdmin {
		if reqStatus != "" {
			nextStatus = reqStatus
		} else {
			nextStatus = "done"
		}
	}
	desc, _ := body["description"].(string)
	meta, _ := body["metadata"].(map[string]any)

	op, err := s.store.CreateConsumableOperation(id, repo.CreateConsumableOperationPayload{
		Type:          opType,
		Actor:         strings.TrimSpace(actor),
		Description:   strings.TrimSpace(desc),
		Status:        nextStatus,
		QuantityDelta: qtyDelta,
		ReservedDelta: resDelta,
		Metadata:      meta,
	})
	if err != nil {
		writeError(w, http.StatusBadRequest, "INVALID_PAYLOAD", err.Error())
		return
	}
	writeJSON(w, http.StatusCreated, map[string]any{
		"data": op,
		"meta": map[string]any{"requiresApproval": reqApproval},
	})
}

func buildConsumableOpAuditQuery(r *http.Request, all bool) repo.ConsumableOperationAuditQuery {
	q := r.URL.Query()
	return repo.ConsumableOperationAuditQuery{
		Types:        parseCSVQueryParams(r, "type", model.IsValidConsumableOperationType),
		Statuses:     parseCSVQueryParams(r, "status", func(s string) bool { return s == "pending" || s == "done" || s == "cancelled" }),
		ConsumableID: strings.TrimSpace(q.Get("consumableId")),
		Keeper:       strings.TrimSpace(q.Get("keeper")),
		Actor:        strings.TrimSpace(q.Get("actor")),
		Keyword:      strings.TrimSpace(q.Get("keyword")),
		DateFrom:     strings.TrimSpace(q.Get("dateFrom")),
		DateTo:       strings.TrimSpace(q.Get("dateTo")),
		Page:         parseIntParam(q.Get("page"), 1),
		PageSize:     parseIntParam(q.Get("pageSize"), 20),
		All:          all,
	}
}

func (s *Server) handleListConsumableOperations(w http.ResponseWriter, r *http.Request) {
	res, err := s.store.QueryConsumableOperations(buildConsumableOpAuditQuery(r, false))
	if err != nil {
		writeError(w, http.StatusInternalServerError, "SERVER_ERROR", err.Error())
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"data": res.Items,
		"meta": map[string]any{
			"total":    res.Total,
			"page":     res.Page,
			"pageSize": res.PageSize,
		},
		"summary": res.Summary,
	})
}

func (s *Server) handleExportConsumableOperations(w http.ResponseWriter, r *http.Request) {
	lang := strings.ToLower(r.URL.Query().Get("lang"))
	if lang == "" {
		lang = "en"
	}
	res, err := s.store.QueryConsumableOperations(buildConsumableOpAuditQuery(r, true))
	if err != nil {
		writeError(w, http.StatusInternalServerError, "EXPORT_FAILED", err.Error())
		return
	}
	buf, err := xlsx.BuildConsumableOperationsExportXlsx(res, lang)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "EXPORT_FAILED", err.Error())
		return
	}
	filename := fmt.Sprintf("consumable-operations-%s.xlsx", time.Now().UTC().Format("2006-01-02"))
	writeXlsx(w, filename, buf)
}

func (s *Server) handleExportConsumables(w http.ResponseWriter, r *http.Request) {
	q := r.URL.Query()
	lang := strings.ToLower(q.Get("lang"))
	if lang == "" {
		lang = "en"
	}
	res, err := s.store.ListConsumables(repo.ConsumableQuery{
		Search:      strings.TrimSpace(q.Get("search")),
		Category:    strings.TrimSpace(q.Get("category")),
		CompanyCode: strings.ToUpper(strings.TrimSpace(q.Get("company"))),
		Status:      parseCSVQueryParams(r, "status", model.IsValidConsumableStatus),
		Page:        1,
		PageSize:    1000,
		MaxPageSize: 1000,
	})
	if err != nil {
		writeError(w, http.StatusInternalServerError, "EXPORT_FAILED", err.Error())
		return
	}
	if len(res.Items) == 0 {
		writeError(w, http.StatusNotFound, "NO_DATA", "没有可导出的耗材数据。")
		return
	}
	buf, err := xlsx.BuildConsumablesExportXlsx(res.Items, lang)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "EXPORT_FAILED", err.Error())
		return
	}
	writeXlsx(w, "consumables-export.xlsx", buf)
}

func (s *Server) handleExportConsumableTemplate(w http.ResponseWriter, r *http.Request) {
	lang := strings.ToLower(r.URL.Query().Get("lang"))
	if lang == "" {
		lang = "en"
	}
	buf, err := xlsx.BuildConsumableTemplateXlsx(lang)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "EXPORT_FAILED", err.Error())
		return
	}
	writeXlsx(w, "consumables-import-template.xlsx", buf)
}

func (s *Server) handleImportConsumables(w http.ResponseWriter, r *http.Request) {
	if _, ok := s.requireAdmin(w, r, "只有系统管理员可以导入耗材。"); !ok {
		return
	}
	if err := r.ParseMultipartForm(32 << 20); err != nil {
		writeError(w, http.StatusBadRequest, "FILE_REQUIRED", "请上传 XLSX 文件。")
		return
	}
	file, _, err := r.FormFile("file")
	if err != nil {
		writeError(w, http.StatusBadRequest, "FILE_REQUIRED", "请上传 XLSX 文件。")
		return
	}
	defer file.Close()

	allOrNothing := strings.TrimSpace(r.FormValue("allOrNothing")) != "0"
	rows, err := xlsx.ReadFirstSheetRows(file)
	if err != nil {
		writeError(w, http.StatusBadRequest, "FILE_REQUIRED", "请上传 XLSX 文件。")
		return
	}
	parsedRows, totalDataRows, parseErrs := xlsx.ParseConsumableImportRows(rows)
	if totalDataRows == 0 && len(parseErrs) > 0 {
		writeError(w, http.StatusBadRequest, "INVALID_FILE", strings.Join(parseErrs, "\n"))
		return
	}

	cats, _ := s.store.ListConsumableCategories()
	catIdx := map[string]string{}
	for _, c := range cats {
		catIdx[strings.ToLower(c.Code)] = c.Code
		catIdx[strings.ToLower(strings.TrimSpace(c.LabelEn))] = c.Code
		catIdx[strings.ToLower(strings.TrimSpace(c.LabelZh))] = c.Code
	}

	aggErrs := append([]string{}, parseErrs...)
	seenNos := map[string]bool{}
	type validConsumableRow struct {
		rowNum  int
		payload repo.ConsumablePayload
	}
	validRows := make([]validConsumableRow, 0, len(parsedRows))
	for _, row := range parsedRows {
		no := strings.TrimSpace(row.ConsumableNo)
		if no != "" {
			key := strings.ToLower(no)
			inUse, _ := s.store.IsConsumableNoInUse(no, "")
			if seenNos[key] || inUse {
				aggErrs = append(aggErrs, fmt.Sprintf("第 %d 行：耗材编号已存在: %s", row.RowNum, no))
				continue
			}
			seenNos[key] = true
		}
		normCat, ok := catIdx[strings.ToLower(strings.TrimSpace(row.Category))]
		if !ok {
			aggErrs = append(aggErrs, fmt.Sprintf("第 %d 行：耗材类别不存在: %s", row.RowNum, row.Category))
			continue
		}
		if comp, _ := s.store.GetCompanyByCode(row.CompanyCode); comp == nil {
			aggErrs = append(aggErrs, fmt.Sprintf("第 %d 行：公司编码不存在: %s", row.RowNum, row.CompanyCode))
			continue
		}
		st := deriveConsumableStatus(row.Status, "", row.Quantity, 0, row.SafetyStock)
		cur := row.PurchaseCurrency
		if cur == "" {
			cur = "CNY"
		}
		zero := 0
		p := repo.ConsumablePayload{
			Name:               row.Name,
			Category:           normCat,
			Status:             st,
			CompanyCode:        row.CompanyCode,
			Quantity:           row.Quantity,
			ReservedQuantity:   &zero,
			Unit:               row.Unit,
			Keeper:             row.Keeper,
			Location:           row.Location,
			SafetyStock:        row.SafetyStock,
			PurchasePriceCents: row.PurchasePriceCents,
			PurchaseCurrency:   &cur,
		}
		if no != "" {
			p.ConsumableNo = &no
		}
		if row.SpecModel != "" {
			sm := row.SpecModel
			p.SpecModel = &sm
		}
		if row.Description != "" {
			d := row.Description
			p.Description = &d
		}
		validRows = append(validRows, validConsumableRow{rowNum: row.RowNum, payload: p})
	}

	if allOrNothing && len(aggErrs) > 0 {
		writeJSON(w, http.StatusBadRequest, map[string]any{
			"error":   "IMPORT_ABORTED",
			"message": strings.Join(aggErrs, "\n"),
			"data": map[string]any{
				"imported": 0,
				"skipped":  totalDataRows,
				"errors":   aggErrs,
			},
		})
		return
	}

	imported := 0
	for _, row := range validRows {
		if _, err := s.store.CreateConsumable(row.payload); err != nil {
			aggErrs = append(aggErrs, fmt.Sprintf("第 %d 行：%s", row.rowNum, err.Error()))
			continue
		}
		imported++
	}
	if aggErrs == nil {
		aggErrs = []string{}
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"data": map[string]any{
			"imported": imported,
			"skipped":  totalDataRows - imported,
			"errors":   aggErrs,
		},
	})
}

func (s *Server) handleListConsumableCategories(w http.ResponseWriter, _ *http.Request) {
	cats, err := s.store.ListConsumableCategories()
	if err != nil {
		writeError(w, http.StatusInternalServerError, "SERVER_ERROR", err.Error())
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"data": cats})
}

func (s *Server) handleCreateConsumableCategory(w http.ResponseWriter, r *http.Request) {
	if _, ok := s.requireAdmin(w, r, "只有系统管理员可以管理耗材分类。"); !ok {
		return
	}
	body, err := decodeJSONMap(r)
	if err != nil {
		writeError(w, http.StatusBadRequest, "INVALID_CATEGORY", err.Error())
		return
	}
	for _, f := range []string{"code", "labelZh", "labelEn"} {
		v, ok := body[f].(string)
		if !ok || strings.TrimSpace(v) == "" {
			writeError(w, http.StatusBadRequest, "INVALID_CATEGORY", f+" 为必填字段")
			return
		}
	}
	payload := repo.ConsumableCategoryPayload{
		Code:    strings.TrimSpace(body["code"].(string)),
		LabelZh: strings.TrimSpace(body["labelZh"].(string)),
		LabelEn: strings.TrimSpace(body["labelEn"].(string)),
	}
	if v, ok := body["consumableNoPrefix"].(string); ok {
		payload.ConsumableNoPrefix = &v
		payload.HasConsumableNoPrefix = true
	}
	if v, ok := body["description"].(string); ok && strings.TrimSpace(v) != "" {
		d := strings.TrimSpace(v)
		payload.Description = &d
	}
	if v, ok := body["unit"].(string); ok && strings.TrimSpace(v) != "" {
		u := strings.TrimSpace(v)
		payload.Unit = &u
	}
	cat, err := s.store.CreateConsumableCategory(payload)
	if err != nil {
		msg := err.Error()
		if errors.Is(err, repo.ErrConsumablePrefixInvalid) {
			msg = "默认编号前缀不合法（仅支持 1-10 位大写字母/数字）。"
		}
		writeError(w, http.StatusBadRequest, "INVALID_CATEGORY", msg)
		return
	}
	writeJSON(w, http.StatusCreated, map[string]any{"data": cat})
}

func (s *Server) handleUpdateConsumableCategory(w http.ResponseWriter, r *http.Request) {
	if _, ok := s.requireAdmin(w, r, "只有系统管理员可以管理耗材分类。"); !ok {
		return
	}
	id := r.PathValue("id")
	body, err := decodeJSONMap(r)
	if err != nil {
		writeError(w, http.StatusBadRequest, "INVALID_CATEGORY", err.Error())
		return
	}
	for _, f := range []string{"labelZh", "labelEn"} {
		v, ok := body[f].(string)
		if !ok || strings.TrimSpace(v) == "" {
			writeError(w, http.StatusBadRequest, "INVALID_CATEGORY", f+" 为必填字段")
			return
		}
	}
	payload := repo.ConsumableCategoryPayload{
		LabelZh: strings.TrimSpace(body["labelZh"].(string)),
		LabelEn: strings.TrimSpace(body["labelEn"].(string)),
	}
	if raw, exists := body["consumableNoPrefix"]; exists {
		payload.HasConsumableNoPrefix = true
		if v, ok := raw.(string); ok {
			payload.ConsumableNoPrefix = &v
		}
	}
	if v, ok := body["description"].(string); ok && strings.TrimSpace(v) != "" {
		d := strings.TrimSpace(v)
		payload.Description = &d
	}
	if v, ok := body["unit"].(string); ok && strings.TrimSpace(v) != "" {
		u := strings.TrimSpace(v)
		payload.Unit = &u
	}
	updated, err := s.store.UpdateConsumableCategory(id, payload)
	if err != nil {
		msg := err.Error()
		if errors.Is(err, repo.ErrConsumablePrefixInvalid) {
			msg = "默认编号前缀不合法（仅支持 1-10 位大写字母/数字）。"
		}
		writeError(w, http.StatusBadRequest, "INVALID_CATEGORY", msg)
		return
	}
	if updated == nil {
		writeError(w, http.StatusNotFound, "NOT_FOUND", "耗材分类不存在。")
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"data": updated})
}

func (s *Server) handleDeleteConsumableCategory(w http.ResponseWriter, r *http.Request) {
	if _, ok := s.requireAdmin(w, r, "只有系统管理员可以管理耗材分类。"); !ok {
		return
	}
	id := r.PathValue("id")
	removed, err := s.store.DeleteConsumableCategory(id)
	if err != nil || !removed {
		writeError(w, http.StatusNotFound, "NOT_FOUND", "耗材分类不存在或已被使用。")
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"data": map[string]any{"success": true}})
}

func (s *Server) handleListConsumableAlerts(w http.ResponseWriter, r *http.Request) {
	statuses := parseCSVQueryParams(r, "status", func(s string) bool { return s == "open" || s == "resolved" })
	if len(statuses) == 0 {
		statuses = []string{"open"}
	}
	alerts, err := s.store.ListConsumableAlerts(statuses)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "SERVER_ERROR", err.Error())
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"data": alerts})
}

func (s *Server) handleResolveConsumableAlerts(w http.ResponseWriter, r *http.Request) {
	if _, ok := s.requireAdmin(w, r, "只有系统管理员可以处理耗材告警。"); !ok {
		return
	}
	consID := strings.TrimSpace(r.URL.Query().Get("consumableId"))
	if consID == "" {
		writeError(w, http.StatusBadRequest, "INVALID_REQUEST", "缺少 consumableId 参数。")
		return
	}
	resolved := s.store.ResolveAlertsForConsumable(consID)
	if resolved == nil {
		resolved = []model.ConsumableAlert{}
	}
	go s.store.PropagateConsumableAlertResult(&repo.ConsumableAlertSyncResult{Resolved: resolved})
	writeJSON(w, http.StatusOK, map[string]any{"data": resolved})
}

func (s *Server) handleResolveConsumableAlertByID(w http.ResponseWriter, r *http.Request) {
	if _, ok := s.requireAdmin(w, r, "只有系统管理员可以处理耗材告警。"); !ok {
		return
	}
	id := r.PathValue("id")
	body, _ := decodeJSONMap(r)
	if st, _ := body["status"].(string); st != "resolved" {
		writeError(w, http.StatusBadRequest, "INVALID_PAYLOAD", "仅支持将状态更新为 resolved。")
		return
	}
	alert, err := s.store.ResolveConsumableAlertByID(id)
	if err != nil || alert == nil {
		writeError(w, http.StatusNotFound, "NOT_FOUND", "告警不存在或已处理。")
		return
	}
	go s.store.PropagateAlertResolution(alert)
	writeJSON(w, http.StatusOK, map[string]any{"data": alert})
}

func (s *Server) handleListConsumableInventory(w http.ResponseWriter, r *http.Request) {
	if _, ok := s.requireAdmin(w, r, "只有系统管理员可以查看盘点任务。"); !ok {
		return
	}
	tasks, err := s.store.ListConsumableInventoryTasks()
	if err != nil {
		writeError(w, http.StatusInternalServerError, "SERVER_ERROR", err.Error())
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"data": tasks})
}

func (s *Server) handleCreateConsumableInventory(w http.ResponseWriter, r *http.Request) {
	if _, ok := s.requireAdmin(w, r, "只有系统管理员可以创建盘点任务。"); !ok {
		return
	}
	body, err := decodeJSONMap(r)
	if err != nil {
		writeError(w, http.StatusBadRequest, "INVALID_PAYLOAD", err.Error())
		return
	}
	name, _ := body["name"].(string)
	if strings.TrimSpace(name) == "" {
		writeError(w, http.StatusBadRequest, "INVALID_PAYLOAD", "请填写盘点任务名称")
		return
	}
	payload := repo.CreateConsumableInventoryTaskPayload{
		Name: strings.TrimSpace(name),
	}
	if v, ok := body["description"].(string); ok {
		payload.Description = strings.TrimSpace(v)
	}
	if v, ok := body["owner"].(string); ok {
		payload.Owner = strings.TrimSpace(v)
	}
	if v, ok := body["scope"].(string); ok {
		payload.Scope = strings.TrimSpace(v)
	}
	if st, ok := body["status"].(string); ok && isValidInventoryStatus(st) {
		payload.Status = st
	}
	if rawF, ok := body["filters"].(map[string]any); ok {
		cleanF := map[string]any{}
		if rawCats, ok := rawF["categories"].([]any); ok {
			var cats []string
			for _, rc := range rawCats {
				if str, ok := rc.(string); ok && strings.TrimSpace(str) != "" {
					cats = append(cats, strings.TrimSpace(str))
				}
			}
			if len(cats) > 0 {
				cleanF["categories"] = cats
			}
		}
		if k, ok := rawF["keeper"].(string); ok && strings.TrimSpace(k) != "" {
			cleanF["keeper"] = strings.TrimSpace(k)
		}
		if len(cleanF) > 0 {
			payload.Filters = cleanF
		}
	}
	task, err := s.store.CreateConsumableInventoryTask(payload)
	if err != nil {
		writeError(w, http.StatusBadRequest, "INVALID_PAYLOAD", err.Error())
		return
	}
	writeJSON(w, http.StatusCreated, map[string]any{"data": task})
}

func (s *Server) handleGetConsumableInventory(w http.ResponseWriter, r *http.Request) {
	if _, ok := s.requireAdmin(w, r, "只有系统管理员可以查看盘点任务详情。"); !ok {
		return
	}
	id := r.PathValue("id")
	task, err := s.store.GetConsumableInventoryTask(id)
	if err != nil || task == nil {
		writeError(w, http.StatusNotFound, "NOT_FOUND", "盘点任务不存在")
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"data": task})
}

func (s *Server) handleUpdateConsumableInventory(w http.ResponseWriter, r *http.Request) {
	user, ok := s.requireAdmin(w, r, "只有系统管理员可以更新盘点任务。")
	if !ok {
		return
	}
	id := r.PathValue("id")
	body, err := decodeJSONMap(r)
	if err != nil {
		writeError(w, http.StatusBadRequest, "INVALID_PAYLOAD", err.Error())
		return
	}
	actor := strings.TrimSpace(user.Nickname)
	if actor == "" {
		actor = user.ID
	}
	payload := repo.UpdateConsumableInventoryTaskPayload{
		Actor: actor,
	}
	if st, ok := body["status"].(string); ok && isValidInventoryStatus(st) {
		payload.Status = st
	}
	if rawEntries, ok := body["entries"].([]any); ok {
		for _, re := range rawEntries {
			em, ok := re.(map[string]any)
			if !ok {
				continue
			}
			eid, _ := em["id"].(string)
			if eid == "" {
				continue
			}
			item := repo.UpdateConsumableInventoryEntryInput{ID: eid}
			if rawQ, exists := em["actualQuantity"]; exists {
				item.HasActualQuantity = true
				if rawQ != nil && rawQ != "" {
					f, ok := parseJSONNumber(rawQ)
					if !ok {
						writeError(w, http.StatusBadRequest, "INVALID_PAYLOAD", "实盘数量必须是数字")
						return
					}
					v := int(math.Round(f))
					item.ActualQuantity = &v
				}
			}
			if rawR, exists := em["actualReserved"]; exists {
				item.HasActualReserved = true
				if rawR != nil && rawR != "" {
					f, ok := parseJSONNumber(rawR)
					if !ok {
						writeError(w, http.StatusBadRequest, "INVALID_PAYLOAD", "实盘预留数量必须是数字")
						return
					}
					v := int(math.Round(f))
					item.ActualReserved = &v
				}
			}
			if rawN, exists := em["note"]; exists {
				item.HasNote = true
				if str, ok := rawN.(string); ok {
					trimmed := strings.TrimSpace(str)
					item.Note = &trimmed
				}
			}
			payload.Entries = append(payload.Entries, item)
		}
	}
	if payload.Status == "" && len(payload.Entries) == 0 {
		writeError(w, http.StatusBadRequest, "INVALID_PAYLOAD", "没有可更新的字段")
		return
	}
	updated, err := s.store.UpdateConsumableInventoryTask(id, payload)
	if err != nil {
		writeError(w, http.StatusBadRequest, "INVALID_PAYLOAD", err.Error())
		return
	}
	if updated == nil {
		writeError(w, http.StatusNotFound, "NOT_FOUND", "盘点任务不存在")
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"data": updated})
}
