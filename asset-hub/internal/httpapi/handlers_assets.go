package httpapi

import (
	"context"
	"errors"
	"fmt"
	"math"
	"net/http"
	"regexp"
	"strings"
	"time"

	"github.com/dootask/asset-hub/internal/auth"
	"github.com/dootask/asset-hub/internal/dootask"
	"github.com/dootask/asset-hub/internal/model"
	"github.com/dootask/asset-hub/internal/repo"
	"github.com/dootask/asset-hub/internal/service"
	"github.com/dootask/asset-hub/internal/xlsx"
)

var strictYMDRe = regexp.MustCompile(`^\d{4}-\d{2}-\d{2}$`)

func sanitizeOptionalDate(val any, exists bool, fieldLabel string) (*string, bool, error) {
	if !exists || val == nil {
		return nil, false, nil
	}
	str, ok := val.(string)
	if !ok {
		return nil, false, fmt.Errorf("%s格式不合法", fieldLabel)
	}
	norm := strings.TrimSpace(str)
	if norm == "" {
		empty := ""
		return &empty, true, nil
	}
	if !strictYMDRe.MatchString(norm) {
		return nil, false, fmt.Errorf("%s格式必须为 YYYY-MM-DD", fieldLabel)
	}
	if _, err := time.Parse("2006-01-02", norm); err != nil {
		return nil, false, fmt.Errorf("%s不是有效日期", fieldLabel)
	}
	return &norm, true, nil
}

func sanitizeOptionalText(val any, exists bool, fieldLabel string, maxLen int) (*string, bool, error) {
	if !exists || val == nil {
		return nil, false, nil
	}
	str, ok := val.(string)
	if !ok {
		return nil, false, fmt.Errorf("%s格式不合法", fieldLabel)
	}
	if strings.TrimSpace(str) == "" {
		empty := ""
		return &empty, true, nil
	}
	if len([]rune(str)) > maxLen {
		return nil, false, fmt.Errorf("%s过长", fieldLabel)
	}
	return &str, true, nil
}

func parsePriceCents(body map[string]any) (*int64, bool, error) {
	raw, exists := body["purchasePriceCents"]
	if !exists {
		return nil, false, nil
	}
	if raw == nil || raw == "" {
		return nil, true, nil
	}
	var num float64
	switch v := raw.(type) {
	case float64:
		num = v
	case string:
		var parsed float64
		if _, err := fmt.Sscanf(strings.TrimSpace(v), "%f", &parsed); err != nil {
			return nil, false, errors.New("采购价格必须为数字")
		}
		num = parsed
	default:
		return nil, false, errors.New("采购价格必须为数字")
	}
	if math.IsNaN(num) || math.IsInf(num, 0) {
		return nil, false, errors.New("采购价格必须为数字")
	}
	trunc := math.Trunc(num)
	if trunc != num {
		return nil, false, errors.New("采购价格精度不合法")
	}
	if trunc < 0 {
		return nil, false, errors.New("采购价格不能为负数")
	}
	c := int64(trunc)
	return &c, true, nil
}

func (s *Server) sanitizeAssetPayload(body map[string]any, excludeID string) (repo.AssetPayload, error) {
	required := []string{"name", "category", "status", "companyCode", "owner", "location"}
	for _, f := range required {
		v, ok := body[f].(string)
		if !ok || strings.TrimSpace(v) == "" {
			return repo.AssetPayload{}, fmt.Errorf("Missing field: %s", f)
		}
	}
	status := strings.TrimSpace(body["status"].(string))
	if !model.IsValidAssetStatus(status) {
		return repo.AssetPayload{}, errors.New("Invalid asset status")
	}
	catCode := strings.TrimSpace(body["category"].(string))
	if cat, err := s.store.GetAssetCategoryByCode(catCode); err != nil || cat == nil {
		return repo.AssetPayload{}, errors.New("Invalid asset category")
	}
	compCode := strings.ToUpper(strings.TrimSpace(body["companyCode"].(string)))
	comp, err := s.store.GetCompanyByCode(compCode)
	if err != nil || comp == nil {
		if excludeID != "" {
			return repo.AssetPayload{}, errors.New("Invalid company code")
		}
		return repo.AssetPayload{}, errors.New("公司不存在")
	}

	rawAssetNo, hasAssetNo := body["assetNo"]
	assetNo := ""
	if sVal, ok := rawAssetNo.(string); ok {
		assetNo = strings.TrimSpace(sVal)
	}
	if assetNo != "" {
		if len(assetNo) > 64 {
			return repo.AssetPayload{}, errors.New("资产编号过长")
		}
		if inUse, _ := s.store.IsAssetNoInUse(assetNo, excludeID); inUse {
			return repo.AssetPayload{}, errors.New("资产编号已存在")
		}
	}

	rawSpec, hasSpec := body["specModel"]
	specModel := ""
	if sVal, ok := rawSpec.(string); ok {
		specModel = strings.TrimSpace(sVal)
	}
	if len([]rune(specModel)) > 255 {
		return repo.AssetPayload{}, errors.New("规格型号过长")
	}

	rawCurrency, hasCurrency := body["purchaseCurrency"]
	currency := "CNY"
	if sVal, ok := rawCurrency.(string); ok && strings.TrimSpace(sVal) != "" {
		currency = strings.TrimSpace(sVal)
	}
	if len(currency) > 10 {
		return repo.AssetPayload{}, errors.New("采购币种不合法")
	}

	priceCents, hasPrice, err := parsePriceCents(body)
	if err != nil {
		return repo.AssetPayload{}, err
	}

	pDatePtr, _, err := sanitizeOptionalDate(body["purchaseDate"], body["purchaseDate"] != nil, "购入日期")
	if err != nil {
		return repo.AssetPayload{}, err
	}
	purchaseDate := ""
	if pDatePtr != nil {
		purchaseDate = *pDatePtr
	}

	expPtr, hasExp, err := sanitizeOptionalDate(body["expiresAt"], body["expiresAt"] != nil, "过期时间")
	if err != nil {
		return repo.AssetPayload{}, err
	}
	notePtr, hasNote, err := sanitizeOptionalText(body["note"], body["note"] != nil, "备注", 5000)
	if err != nil {
		return repo.AssetPayload{}, err
	}

	out := repo.AssetPayload{
		HasAssetNo:            hasAssetNo || excludeID != "",
		Name:                  strings.TrimSpace(body["name"].(string)),
		HasSpecModel:          hasSpec || excludeID != "",
		Category:              catCode,
		Status:                status,
		CompanyCode:           comp.Code,
		Owner:                 strings.TrimSpace(body["owner"].(string)),
		Location:              strings.TrimSpace(body["location"].(string)),
		PurchaseDate:          purchaseDate,
		ExpiresAt:             expPtr,
		HasExpiresAt:          hasExp,
		Note:                  notePtr,
		HasNote:               hasNote,
		PurchasePriceCents:    priceCents,
		HasPurchasePriceCents: hasPrice,
		PurchaseCurrency:      &currency,
		HasPurchaseCurrency:   hasCurrency || excludeID != "",
	}
	if assetNo != "" {
		out.AssetNo = &assetNo
	}
	if specModel != "" {
		out.SpecModel = &specModel
	}
	return out, nil
}

func (s *Server) handleListAssets(w http.ResponseWriter, r *http.Request) {
	q := r.URL.Query()
	res, err := s.store.ListAssets(repo.AssetQuery{
		Page:        parseIntParam(q.Get("page"), 1),
		PageSize:    parseIntParam(q.Get("pageSize"), 10),
		Search:      strings.TrimSpace(q.Get("search")),
		Category:    strings.TrimSpace(q.Get("category")),
		CompanyCode: strings.ToUpper(strings.TrimSpace(q.Get("company"))),
		Status:      parseCSVQueryParams(r, "status", model.IsValidAssetStatus),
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

func (s *Server) handleListDeletedAssets(w http.ResponseWriter, r *http.Request) {
	if _, ok := s.requireAdmin(w, r, "只有系统管理员可以查看已删除资产。"); !ok {
		return
	}
	q := r.URL.Query()
	res, err := s.store.ListDeletedAssets(repo.AssetQuery{
		Page:        parseIntParam(q.Get("page"), 1),
		PageSize:    parseIntParam(q.Get("pageSize"), 10),
		Search:      strings.TrimSpace(q.Get("search")),
		Category:    strings.TrimSpace(q.Get("category")),
		CompanyCode: strings.ToUpper(strings.TrimSpace(q.Get("company"))),
		Status:      parseCSVQueryParams(r, "status", model.IsValidAssetStatus),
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

func (s *Server) handleCreateAsset(w http.ResponseWriter, r *http.Request) {
	if _, ok := s.requireAdmin(w, r, "只有系统管理员可以创建资产。"); !ok {
		return
	}
	body, err := decodeJSONMap(r)
	if err != nil {
		writeError(w, http.StatusBadRequest, "INVALID_PAYLOAD", err.Error())
		return
	}
	payload, err := s.sanitizeAssetPayload(body, "")
	if err != nil {
		writeError(w, http.StatusBadRequest, "INVALID_PAYLOAD", err.Error())
		return
	}
	created, err := s.store.CreateAsset(payload)
	if err != nil {
		writeError(w, http.StatusBadRequest, "INVALID_PAYLOAD", err.Error())
		return
	}
	writeJSON(w, http.StatusCreated, map[string]any{"data": created})
}

func (s *Server) handleGetAsset(w http.ResponseWriter, r *http.Request) {
	id := r.PathValue("id")
	includeDeleted := r.URL.Query().Get("includeDeleted") == "1" && s.auth.IsAdmin(auth.UserFromContext(r.Context()))
	asset, err := s.store.GetAssetByID(id, includeDeleted)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "SERVER_ERROR", err.Error())
		return
	}
	if asset == nil {
		writeError(w, http.StatusNotFound, "NOT_FOUND", "资产不存在或已被删除。")
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"data": asset})
}

func (s *Server) handleUpdateAsset(w http.ResponseWriter, r *http.Request) {
	if _, ok := s.requireAdmin(w, r, "只有系统管理员可以更新资产。"); !ok {
		return
	}
	id := r.PathValue("id")
	body, err := decodeJSONMap(r)
	if err != nil {
		writeError(w, http.StatusBadRequest, "INVALID_PAYLOAD", err.Error())
		return
	}
	payload, err := s.sanitizeAssetPayload(body, id)
	if err != nil {
		writeError(w, http.StatusBadRequest, "INVALID_PAYLOAD", err.Error())
		return
	}
	updated, err := s.store.UpdateAsset(id, payload)
	if err != nil {
		writeError(w, http.StatusBadRequest, "INVALID_PAYLOAD", err.Error())
		return
	}
	if updated == nil {
		writeError(w, http.StatusNotFound, "NOT_FOUND", "资产不存在或已被删除。")
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"data": updated})
}

func parseDeleteReason(body map[string]any) (string, error) {
	raw, ok := body["reason"].(string)
	if !ok || strings.TrimSpace(raw) == "" {
		return "", errors.New("请填写删除原因")
	}
	trimmed := strings.TrimSpace(raw)
	if len([]rune(trimmed)) > 500 {
		return "", errors.New("删除原因过长")
	}
	return trimmed, nil
}

func (s *Server) handleDeleteAsset(w http.ResponseWriter, r *http.Request) {
	user, ok := s.requireAdmin(w, r, "只有系统管理员可以删除资产。")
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
	removed, err := s.store.SoftDeleteAsset(id, user.ID, reason)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "DELETE_FAILED", err.Error())
		return
	}
	if !removed {
		writeError(w, http.StatusNotFound, "NOT_FOUND", "资产不存在或已被删除。")
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"success": true})
}

func (s *Server) handleRestoreAsset(w http.ResponseWriter, r *http.Request) {
	user, ok := s.requireAdmin(w, r, "只有系统管理员可以恢复资产。")
	if !ok {
		return
	}
	id := r.PathValue("id")
	restored, err := s.store.RestoreAsset(id, user.ID)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "RESTORE_FAILED", err.Error())
		return
	}
	if restored == nil {
		writeError(w, http.StatusNotFound, "NOT_FOUND", "资产不存在或未被删除。")
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"data": restored})
}

func (s *Server) handlePermanentDeleteAsset(w http.ResponseWriter, r *http.Request) {
	if _, ok := s.requireAdmin(w, r, "只有系统管理员可以永久删除资产。"); !ok {
		return
	}
	id := r.PathValue("id")
	removed, err := s.store.PermanentlyDeleteAsset(id)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "DELETE_FAILED", err.Error())
		return
	}
	if !removed {
		writeError(w, http.StatusNotFound, "NOT_FOUND", "资产不存在或未被删除。")
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"data": map[string]any{"success": true}})
}

func (s *Server) handleDisposeAsset(w http.ResponseWriter, r *http.Request) {
	user, ok := s.requireAdmin(w, r, "只有系统管理员可以执行资产报废。")
	if !ok {
		return
	}
	id := r.PathValue("id")
	asset, err := s.store.GetAssetByID(id, false)
	if err != nil || asset == nil {
		writeError(w, http.StatusNotFound, "NOT_FOUND", "资产不存在")
		return
	}
	cfg := s.store.GetActionConfig("dispose")
	if cfg.RequiresApproval {
		writeError(w, http.StatusConflict, "APPROVAL_REQUIRED", "报废流程已配置为必须走审批，请在审批表单中提交请求。")
		return
	}
	body, _ := decodeJSONMap(r)
	reason, _ := body["reason"].(string)
	reason = strings.TrimSpace(reason)

	compCode := "DEFAULT"
	if asset.CompanyCode != nil && *asset.CompanyCode != "" {
		compCode = *asset.CompanyCode
	}
	updated, err := s.store.UpdateAsset(asset.ID, repo.AssetPayload{
		Name:         asset.Name,
		Category:     asset.Category,
		Status:       "retired",
		CompanyCode:  compCode,
		Owner:        asset.Owner,
		Location:     asset.Location,
		PurchaseDate: asset.PurchaseDate,
	})
	if err != nil {
		writeError(w, http.StatusInternalServerError, "DISPOSE_FAILED", err.Error())
		return
	}
	desc := "资产已报废"
	var meta map[string]any
	if reason != "" {
		desc = reason
		meta = map[string]any{"reason": reason}
	}
	actor := user.ID
	if user.Nickname != "" {
		actor = fmt.Sprintf("%s (%s)", user.Nickname, user.ID)
	}
	_, _ = s.store.CreateAssetOperation(asset.ID, repo.CreateAssetOperationPayload{
		Type:        "dispose",
		Description: desc,
		Actor:       actor,
		Metadata:    meta,
	})
	writeJSON(w, http.StatusOK, map[string]any{"data": updated})
}

func (s *Server) handleListAssetOperations(w http.ResponseWriter, r *http.Request) {
	id := r.PathValue("id")
	asset, err := s.store.GetAssetByID(id, false)
	if err != nil || asset == nil {
		writeError(w, http.StatusNotFound, "NOT_FOUND", "资产不存在")
		return
	}
	ops, err := s.store.ListOperationsForAsset(asset.ID)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "SERVER_ERROR", err.Error())
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"data": ops})
}

func (s *Server) handleCreateAssetOperation(w http.ResponseWriter, r *http.Request) {
	user, ok := s.requireAdmin(w, r, "只有系统管理员可以录入资产操作记录。")
	if !ok {
		return
	}
	id := r.PathValue("id")
	asset, err := s.store.GetAssetByID(id, false)
	if err != nil || asset == nil {
		writeError(w, http.StatusNotFound, "NOT_FOUND", "资产不存在")
		return
	}
	body, err := decodeJSONMap(r)
	if err != nil {
		writeError(w, http.StatusBadRequest, "INVALID_PAYLOAD", err.Error())
		return
	}
	opType, _ := body["type"].(string)
	if !model.IsValidOperationType(opType) {
		writeError(w, http.StatusBadRequest, "INVALID_PAYLOAD", "Invalid operation type")
		return
	}
	actor, _ := body["actor"].(string)
	if strings.TrimSpace(actor) == "" {
		writeError(w, http.StatusBadRequest, "INVALID_PAYLOAD", "Missing actor")
		return
	}
	desc, _ := body["description"].(string)
	status, _ := body["status"].(string)
	var meta map[string]any
	if rawMeta, ok := body["metadata"].(map[string]any); ok {
		meta = map[string]any{}
		for k, v := range rawMeta {
			if v == nil {
				continue
			}
			if str, ok := v.(string); ok && strings.TrimSpace(str) == "" {
				continue
			}
			meta[k] = v
		}
	}

	cfg := s.store.GetActionConfig(model.OperationTypeToActionConfigID(opType))
	if cfg.RequiresApproval {
		writeError(w, http.StatusConflict, "APPROVAL_REQUIRED", "该操作类型已配置为必须走审批，请在审批表单中提交请求。")
		return
	}

	op, err := s.store.CreateAssetOperation(id, repo.CreateAssetOperationPayload{
		Type:        opType,
		Actor:       strings.TrimSpace(actor),
		Description: strings.TrimSpace(desc),
		Status:      status,
		Metadata:    meta,
	})
	if err != nil {
		writeError(w, http.StatusBadRequest, "INVALID_PAYLOAD", err.Error())
		return
	}

	// Side effects on asset status/owner
	if targetStatus := model.InferAssetStatusFromAction(op.Type); targetStatus != "" {
		nextOwner := model.ExtractOwnerFromOperationMetadata(op.Metadata)
		if nextOwner == "" {
			nextOwner = asset.Owner
		}
		if targetStatus != asset.Status || nextOwner != asset.Owner {
			compCode := "DEFAULT"
			if asset.CompanyCode != nil && *asset.CompanyCode != "" {
				compCode = *asset.CompanyCode
			}
			_, _ = s.store.UpdateAsset(asset.ID, repo.AssetPayload{
				Name:         asset.Name,
				Category:     asset.Category,
				Status:       targetStatus,
				CompanyCode:  compCode,
				Owner:        nextOwner,
				Location:     asset.Location,
				PurchaseDate: asset.PurchaseDate,
			})
		}
	}

	if op.Type == "borrow" {
		s.store.HandleBorrowOperationCreated(asset.ID, op, user.ID, user.Locale)
		if client := s.dooTaskClientFromRequest(r); client != nil {
			go s.botSvc.Ensure(context.Background(), client)
		}
	} else if op.Type == "return" {
		s.store.HandleReturnOperationCreated(asset.ID, op.ID)
	}

	writeJSON(w, http.StatusCreated, map[string]any{"data": op})
}

func (s *Server) handleExportAssets(w http.ResponseWriter, r *http.Request) {
	q := r.URL.Query()
	lang := strings.ToLower(q.Get("lang"))
	if lang == "" {
		lang = "en"
	}
	res, err := s.store.ListAssets(repo.AssetQuery{
		Page:        1,
		PageSize:    1000,
		MaxPageSize: 1000,
		Search:      strings.TrimSpace(q.Get("search")),
		Category:    strings.TrimSpace(q.Get("category")),
		CompanyCode: strings.ToUpper(strings.TrimSpace(q.Get("company"))),
		Status:      parseCSVQueryParams(r, "status", model.IsValidAssetStatus),
	})
	if err != nil {
		writeError(w, http.StatusInternalServerError, "EXPORT_FAILED", err.Error())
		return
	}
	if len(res.Items) == 0 {
		writeError(w, http.StatusNotFound, "NO_DATA", "没有可导出的资产数据。")
		return
	}
	buf, err := xlsx.BuildAssetsExportXlsx(res.Items, lang)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "EXPORT_FAILED", err.Error())
		return
	}
	writeXlsx(w, "assets-export.xlsx", buf)
}

func (s *Server) handleExportAssetTemplate(w http.ResponseWriter, r *http.Request) {
	lang := strings.ToLower(r.URL.Query().Get("lang"))
	if lang == "" {
		lang = "en"
	}
	buf, err := xlsx.BuildAssetTemplateXlsx(lang)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "EXPORT_FAILED", err.Error())
		return
	}
	writeXlsx(w, "assets-import-template.xlsx", buf)
}

func (s *Server) handleImportAssets(w http.ResponseWriter, r *http.Request) {
	if _, ok := s.requireAdmin(w, r, "只有系统管理员可以导入资产。"); !ok {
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

	parsedRows, totalDataRows, parseErrs := xlsx.ParseAssetImportRows(rows)
	if totalDataRows == 0 && len(parseErrs) > 0 {
		writeError(w, http.StatusBadRequest, "INVALID_FILE", strings.Join(parseErrs, "\n"))
		return
	}

	cats, _ := s.store.ListAssetCategories()
	catIdx := map[string]string{}
	for _, c := range cats {
		catIdx[strings.ToLower(c.Code)] = c.Code
		catIdx[strings.ToLower(strings.TrimSpace(c.LabelEn))] = c.Code
		catIdx[strings.ToLower(strings.TrimSpace(c.LabelZh))] = c.Code
	}

	aggErrs := append([]string{}, parseErrs...)
	seenNos := map[string]bool{}
	validRows := make([]xlsx.ParsedAssetRow, 0, len(parsedRows))
	for _, row := range parsedRows {
		p := row.Payload
		if p.AssetNo != nil && strings.TrimSpace(*p.AssetNo) != "" {
			no := strings.TrimSpace(*p.AssetNo)
			key := strings.ToLower(no)
			inUse, _ := s.store.IsAssetNoInUse(no, "")
			if seenNos[key] || inUse {
				aggErrs = append(aggErrs, fmt.Sprintf("第 %d 行：资产编号已存在: %s", row.RowNum, no))
				continue
			}
			seenNos[key] = true
		}
		normCat, ok := catIdx[strings.ToLower(strings.TrimSpace(p.Category))]
		if !ok {
			aggErrs = append(aggErrs, fmt.Sprintf("第 %d 行：资产类别不存在: %s", row.RowNum, p.Category))
			continue
		}
		if comp, _ := s.store.GetCompanyByCode(p.CompanyCode); comp == nil {
			aggErrs = append(aggErrs, fmt.Sprintf("第 %d 行：公司编码不存在: %s", row.RowNum, p.CompanyCode))
			continue
		}
		p.Category = normCat
		validRows = append(validRows, xlsx.ParsedAssetRow{RowNum: row.RowNum, Payload: p})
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
		if _, err := s.store.CreateAsset(row.Payload); err != nil {
			aggErrs = append(aggErrs, fmt.Sprintf("第 %d 行：%s", row.RowNum, err.Error()))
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

func (s *Server) handleExportAssetOperations(w http.ResponseWriter, r *http.Request) {
	lang := strings.ToLower(r.URL.Query().Get("lang"))
	if lang == "" {
		lang = "en"
	}
	rows, err := s.store.ListAssetOperationsForExport()
	if err != nil {
		writeError(w, http.StatusInternalServerError, "EXPORT_FAILED", err.Error())
		return
	}
	if len(rows) == 0 {
		writeError(w, http.StatusNotFound, "NO_DATA", "没有可导出的资产操作记录。")
		return
	}
	buf, err := xlsx.BuildAssetOperationsExportXlsx(rows, lang)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "EXPORT_FAILED", err.Error())
		return
	}
	filename := fmt.Sprintf("asset-operations-%s.xlsx", time.Now().UTC().Format("2006-01-02"))
	writeXlsx(w, filename, buf)
}

func formatAssetCategoryErr(err error) (int, string) {
	switch {
	case errors.Is(err, repo.ErrCategoryCodeExists):
		return http.StatusBadRequest, "类别编码已存在，请更换后重试。"
	case errors.Is(err, repo.ErrCategoryLabelRequired):
		return http.StatusBadRequest, "名称（中/英文）为必填项。"
	case errors.Is(err, repo.ErrCategoryPrefixInvalid):
		return http.StatusBadRequest, "默认编号前缀不合法（仅支持 1-10 位大写字母/数字）。"
	case errors.Is(err, repo.ErrCategoryNotFound):
		return http.StatusNotFound, "资产类别不存在。"
	case errors.Is(err, repo.ErrCategoryInUse):
		return http.StatusBadRequest, "该类别正在被资产使用，无法删除。"
	default:
		return http.StatusBadRequest, err.Error()
	}
}

func (s *Server) handleListAssetCategories(w http.ResponseWriter, _ *http.Request) {
	cats, err := s.store.ListAssetCategories()
	if err != nil {
		writeError(w, http.StatusInternalServerError, "SERVER_ERROR", err.Error())
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"data": cats})
}

func (s *Server) handleCreateAssetCategory(w http.ResponseWriter, r *http.Request) {
	if _, ok := s.requireAdmin(w, r, "只有系统管理员可以管理资产类别。"); !ok {
		return
	}
	body, err := decodeJSONMap(r)
	if err != nil {
		writeError(w, http.StatusBadRequest, "CATEGORY_CREATE_FAILED", err.Error())
		return
	}
	input := repo.AssetCategoryInput{}
	if v, ok := body["code"].(string); ok {
		input.Code = v
	}
	if v, ok := body["labelZh"].(string); ok {
		input.LabelZh = v
	}
	if v, ok := body["labelEn"].(string); ok {
		input.LabelEn = v
	}
	if v, ok := body["assetNoPrefix"].(string); ok {
		input.AssetNoPrefix = &v
		input.HasAssetNoPrefix = true
	}
	if v, ok := body["description"].(string); ok {
		input.Description = &v
		input.HasDescription = true
	}
	if v, ok := body["color"].(string); ok {
		input.Color = &v
		input.HasColor = true
	}
	cat, err := s.store.CreateAssetCategory(input)
	if err != nil {
		st, msg := formatAssetCategoryErr(err)
		writeError(w, st, "CATEGORY_CREATE_FAILED", msg)
		return
	}
	writeJSON(w, http.StatusCreated, map[string]any{"data": cat})
}

func (s *Server) handleGetAssetCategory(w http.ResponseWriter, r *http.Request) {
	id := r.PathValue("id")
	cat, err := s.store.GetAssetCategoryByID(id)
	if err != nil || cat == nil {
		writeError(w, http.StatusNotFound, "CATEGORY_NOT_FOUND", "资产类别不存在。")
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"data": cat})
}

func (s *Server) handleUpdateAssetCategory(w http.ResponseWriter, r *http.Request) {
	if _, ok := s.requireAdmin(w, r, "只有系统管理员可以管理资产类别。"); !ok {
		return
	}
	id := r.PathValue("id")
	body, err := decodeJSONMap(r)
	if err != nil {
		writeError(w, http.StatusBadRequest, "CATEGORY_UPDATE_FAILED", err.Error())
		return
	}
	input := repo.AssetCategoryInput{}
	if v, ok := body["labelZh"].(string); ok {
		input.LabelZh = v
	}
	if v, ok := body["labelEn"].(string); ok {
		input.LabelEn = v
	}
	if raw, exists := body["assetNoPrefix"]; exists {
		input.HasAssetNoPrefix = true
		if v, ok := raw.(string); ok {
			input.AssetNoPrefix = &v
		}
	}
	if raw, exists := body["description"]; exists {
		input.HasDescription = true
		if v, ok := raw.(string); ok {
			input.Description = &v
		}
	}
	if raw, exists := body["color"]; exists {
		input.HasColor = true
		if v, ok := raw.(string); ok {
			input.Color = &v
		}
	}
	cat, err := s.store.UpdateAssetCategory(id, input)
	if err != nil {
		st, msg := formatAssetCategoryErr(err)
		writeError(w, st, "CATEGORY_UPDATE_FAILED", msg)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"data": cat})
}

func (s *Server) handleDeleteAssetCategory(w http.ResponseWriter, r *http.Request) {
	if _, ok := s.requireAdmin(w, r, "只有系统管理员可以管理资产类别。"); !ok {
		return
	}
	id := r.PathValue("id")
	if err := s.store.DeleteAssetCategory(id); err != nil {
		st, msg := formatAssetCategoryErr(err)
		writeError(w, st, "CATEGORY_DELETE_FAILED", msg)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"success": true})
}

func (s *Server) handleListOverdueBorrows(w http.ResponseWriter, r *http.Request) {
	if _, ok := s.requireAdmin(w, r, ""); !ok {
		return
	}
	recs, err := s.store.ListOverdueBorrowRecords("")
	if err != nil {
		writeError(w, http.StatusInternalServerError, "SERVER_ERROR", err.Error())
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"data": recs})
}

func (s *Server) handleNotifyOverdueBorrows(w http.ResponseWriter, r *http.Request) {
	if !s.isCronRequest(r) {
		user := s.auth.ResolveRequestUser(r)
		if user == nil {
			writeError(w, http.StatusUnauthorized, "UNAUTHORIZED", "缺少用户身份信息，请在工作台中打开资产管理。")
			return
		}
		if !s.auth.IsAdmin(user) {
			writeError(w, http.StatusForbidden, "FORBIDDEN", "只有管理员可以触发逾期借用提醒。")
			return
		}
		r = r.WithContext(auth.WithUser(r.Context(), user))
		if client := s.dooTaskClientFromRequest(r); client != nil {
			s.botSvc.Ensure(r.Context(), client)
		}
	}
	refDate := r.URL.Query().Get("referenceDate")
	serverOrigin := dootask.ResolveServerFromRequest(r, s.cfg.Env, s.cfg.DooTaskServerURL)
	res, err := service.SendBorrowOverdueNotifications(r.Context(), s.store, s.botSvc, refDate, serverOrigin)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "NOTIFY_FAILED", err.Error())
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"data": res})
}

func isValidInventoryStatus(st string) bool {
	return st == "draft" || st == "in-progress" || st == "completed"
}

func (s *Server) handleListInventoryTasks(w http.ResponseWriter, r *http.Request) {
	if _, ok := s.requireAdmin(w, r, "只有系统管理员可以查看盘点任务。"); !ok {
		return
	}
	tasks, err := s.store.ListInventoryTasks()
	if err != nil {
		writeError(w, http.StatusInternalServerError, "SERVER_ERROR", err.Error())
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"data": tasks})
}

func (s *Server) handleCreateInventoryTask(w http.ResponseWriter, r *http.Request) {
	if _, ok := s.requireAdmin(w, r, "只有系统管理员可以创建盘点任务。"); !ok {
		return
	}
	body, err := decodeJSONMap(r)
	if err != nil {
		writeError(w, http.StatusBadRequest, "INVALID_TASK", err.Error())
		return
	}
	name, _ := body["name"].(string)
	if strings.TrimSpace(name) == "" {
		writeError(w, http.StatusBadRequest, "INVALID_TASK", "任务名称不能为空")
		return
	}
	status, _ := body["status"].(string)
	if status != "" && !isValidInventoryStatus(status) {
		writeError(w, http.StatusBadRequest, "INVALID_TASK", "状态值不合法")
		return
	}
	scope, _ := body["scope"].(string)
	owner, _ := body["owner"].(string)
	desc, _ := body["description"].(string)
	filters, _ := body["filters"].(map[string]any)
	task, err := s.store.CreateInventoryTask(repo.CreateInventoryTaskPayload{
		Name:        strings.TrimSpace(name),
		Scope:       strings.TrimSpace(scope),
		Filters:     filters,
		Owner:       strings.TrimSpace(owner),
		Description: strings.TrimSpace(desc),
		Status:      status,
	})
	if err != nil {
		writeError(w, http.StatusBadRequest, "INVALID_TASK", err.Error())
		return
	}
	writeJSON(w, http.StatusCreated, map[string]any{"data": task})
}

func (s *Server) handleGetInventoryTask(w http.ResponseWriter, r *http.Request) {
	if _, ok := s.requireAdmin(w, r, "只有系统管理员可以查看盘点任务详情。"); !ok {
		return
	}
	id := r.PathValue("id")
	task, err := s.store.GetInventoryTaskByID(id)
	if err != nil || task == nil {
		writeError(w, http.StatusNotFound, "NOT_FOUND", "盘点任务不存在。")
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"data": task})
}

func (s *Server) handleUpdateInventoryTask(w http.ResponseWriter, r *http.Request) {
	if _, ok := s.requireAdmin(w, r, "只有系统管理员可以更新盘点任务。"); !ok {
		return
	}
	id := r.PathValue("id")
	body, err := decodeJSONMap(r)
	if err != nil {
		writeError(w, http.StatusBadRequest, "INVALID_PAYLOAD", "缺少状态字段。")
		return
	}
	status, ok := body["status"].(string)
	if !ok || status == "" {
		writeError(w, http.StatusBadRequest, "INVALID_PAYLOAD", "缺少状态字段。")
		return
	}
	if !isValidInventoryStatus(status) {
		writeError(w, http.StatusBadRequest, "INVALID_STATUS", "状态不合法。")
		return
	}
	updated, err := s.store.UpdateInventoryTaskStatus(id, status)
	if err != nil || updated == nil {
		writeError(w, http.StatusNotFound, "NOT_FOUND", "盘点任务不存在。")
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"data": updated})
}

func (s *Server) handleExportInventoryTask(w http.ResponseWriter, r *http.Request) {
	if _, ok := s.requireAdmin(w, r, "只有系统管理员可以导出盘点清单。"); !ok {
		return
	}
	id := r.PathValue("id")
	lang := strings.ToLower(r.URL.Query().Get("lang"))
	if lang == "" {
		lang = "en"
	}
	task, err := s.store.GetInventoryTaskByID(id)
	if err != nil || task == nil {
		writeError(w, http.StatusNotFound, "NOT_FOUND", "盘点任务不存在。")
		return
	}
	q := repo.AssetQuery{Page: 1, PageSize: 1000, MaxPageSize: 1000}
	if task.Filters != nil {
		if rawSt, ok := task.Filters["status"].([]any); ok {
			for _, v := range rawSt {
				if st, ok := v.(string); ok && model.IsValidAssetStatus(st) {
					q.Status = append(q.Status, st)
				}
			}
		}
		if cat, ok := task.Filters["category"].(string); ok {
			q.Category = strings.TrimSpace(cat)
		}
		if srch, ok := task.Filters["search"].(string); ok {
			q.Search = strings.TrimSpace(srch)
		}
	}
	res, err := s.store.ListAssets(q)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "EXPORT_FAILED", err.Error())
		return
	}
	if len(res.Items) == 0 {
		writeError(w, http.StatusNotFound, "NO_DATA", "没有符合条件的资产。")
		return
	}
	buf, err := xlsx.BuildInventoryExportXlsx(res.Items, lang)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "EXPORT_FAILED", err.Error())
		return
	}
	writeXlsx(w, fmt.Sprintf("inventory-%s.xlsx", task.ID), buf)
}
