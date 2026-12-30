package model

import (
	"fmt"
	"math"
	"regexp"
	"strconv"
	"strings"
)

func NormalizeLocale(input string) string {
	lower := strings.ToLower(strings.TrimSpace(input))
	if strings.HasPrefix(lower, "zh") {
		return "zh"
	}
	return "en"
}

var moneyPattern = regexp.MustCompile(`^\d+(\.\d{1,2})?$`)

func CoerceMoneyToCents(val any) *int64 {
	if val == nil {
		return nil
	}
	switch v := val.(type) {
	case float64:
		if math.IsNaN(v) || math.IsInf(v, 0) {
			return nil
		}
		c := int64(math.Round(v * 100))
		return &c
	case int:
		c := int64(v) * 100
		return &c
	case int64:
		c := v * 100
		return &c
	case string:
		raw := strings.TrimSpace(v)
		if raw == "" || !moneyPattern.MatchString(raw) {
			return nil
		}
		parts := strings.SplitN(raw, ".", 2)
		intPart, err := strconv.ParseInt(parts[0], 10, 64)
		if err != nil {
			return nil
		}
		frac := "00"
		if len(parts) == 2 {
			frac = (parts[1] + "00")[:2]
		}
		fracPart, err := strconv.ParseInt(frac, 10, 64)
		if err != nil {
			return nil
		}
		c := intPart*100 + fracPart
		return &c
	default:
		return nil
	}
}

func FormatCentsToMoney(cents *int64) string {
	if cents == nil {
		return ""
	}
	return fmt.Sprintf("%.2f", float64(*cents)/100.0)
}

var AssetStatuses = []string{"pending", "in-use", "idle", "maintenance", "retired"}

var AssetStatusLabels = map[string][2]string{
	"pending":     {"Pending", "待入库"},
	"in-use":      {"In Use", "使用中"},
	"idle":        {"Idle", "闲置"},
	"maintenance": {"Maintenance", "维护中"},
	"retired":     {"Retired", "已退役"},
}

func IsValidAssetStatus(s string) bool {
	_, ok := AssetStatusLabels[s]
	return ok
}

var ConsumableStatuses = []string{"in-stock", "reserved", "low-stock", "out-of-stock", "archived"}

var ConsumableStatusLabels = map[string][2]string{
	"in-stock":     {"In Stock", "库存充足"},
	"reserved":     {"Reserved", "已预留"},
	"low-stock":    {"Low Stock", "低库存"},
	"out-of-stock": {"Out of Stock", "缺货"},
	"archived":     {"Archived", "已归档"},
}

func IsValidConsumableStatus(s string) bool {
	_, ok := ConsumableStatusLabels[s]
	return ok
}

var OperationTypes = []string{"purchase", "inbound", "receive", "borrow", "return", "maintenance", "dispose", "other"}

func IsValidOperationType(s string) bool {
	for _, t := range OperationTypes {
		if t == s {
			return true
		}
	}
	return false
}

var ConsumableOperationTypes = []string{"purchase", "inbound", "outbound", "reserve", "release", "adjust", "dispose"}

func IsValidConsumableOperationType(s string) bool {
	for _, t := range ConsumableOperationTypes {
		if t == s {
			return true
		}
	}
	return false
}

var ApprovalTypes = []string{
	"purchase", "inbound", "receive", "borrow", "return",
	"maintenance", "dispose", "outbound", "reserve", "release",
	"adjust", "generic",
}

func IsValidApprovalType(s string) bool {
	for _, t := range ApprovalTypes {
		if t == s {
			return true
		}
	}
	return false
}

var ApprovalStatuses = []string{"pending", "approved", "rejected", "cancelled"}

func IsValidApprovalStatus(s string) bool {
	for _, st := range ApprovalStatuses {
		if st == s {
			return true
		}
	}
	return false
}

var ActionConfigIDs = []string{
	"purchase", "inbound", "receive", "borrow", "return",
	"maintenance", "dispose", "outbound", "reserve", "release",
	"adjust", "other",
}

func IsValidActionConfigID(s string) bool {
	for _, id := range ActionConfigIDs {
		if id == s {
			return true
		}
	}
	return false
}

func ApprovalTypeToActionConfigID(t string) string {
	if t == "generic" || t == "" {
		return "other"
	}
	return t
}

func OperationTypeToActionConfigID(t string) string {
	if t == "" {
		return "other"
	}
	return t
}

func IsConsumableOnlyApprovalType(t string) bool {
	switch t {
	case "outbound", "reserve", "release", "adjust":
		return true
	default:
		return false
	}
}

func IsConsumableApprovalType(t string) bool {
	switch t {
	case "outbound", "reserve", "release", "adjust", "purchase", "inbound", "dispose":
		return true
	default:
		return false
	}
}

func InferAssetStatusFromAction(actionType string) string {
	switch actionType {
	case "receive", "borrow":
		return "in-use"
	case "return", "inbound":
		return "idle"
	case "maintenance":
		return "maintenance"
	case "dispose":
		return "retired"
	default:
		return ""
	}
}

// OperationTemplateMetadata parsing mirrors web/lib/utils/operation-template.ts.
type OperationTemplateSnapshotField struct {
	Key     string `json:"key"`
	LabelZh string `json:"labelZh"`
	LabelEn string `json:"labelEn"`
	Widget  string `json:"widget"`
}

type OperationTemplateSnapshot struct {
	ID                string                           `json:"id,omitempty"`
	Type              string                           `json:"type"`
	LabelZh           string                           `json:"labelZh"`
	LabelEn           string                           `json:"labelEn"`
	RequireAttachment bool                             `json:"requireAttachment"`
	Fields            []OperationTemplateSnapshotField `json:"fields"`
}

type OperationTemplateMetadata struct {
	Snapshot *OperationTemplateSnapshot `json:"snapshot,omitempty"`
	Values   map[string]any             `json:"values,omitempty"`
}

var reservedMetadataKeys = map[string]bool{
	"operationTemplate":             true,
	"templateSnapshot":              true,
	"configSnapshot":                true,
	"initiatedFrom":                 true,
	"autoGeneratedFromApprovalId":   true,
	"autoGeneratedFromApprovalType": true,
	"sourceApprovalTitle":           true,
}

func ExtractOperationTemplateMetadata(metadata map[string]any) *OperationTemplateMetadata {
	if len(metadata) == 0 {
		return nil
	}
	if wrapper, ok := metadata["operationTemplate"].(map[string]any); ok && wrapper != nil {
		snap := parseSnapshot(wrapper["snapshot"])
		vals := parseValues(wrapper["values"])
		if snap != nil || len(vals) > 0 {
			return &OperationTemplateMetadata{Snapshot: snap, Values: vals}
		}
	}
	snap := parseSnapshot(metadata["templateSnapshot"])
	vals := make(map[string]any)
	for k, v := range metadata {
		if reservedMetadataKeys[k] {
			continue
		}
		if isValidTemplateFieldValue(v) {
			vals[k] = v
		}
	}
	if snap == nil && len(vals) == 0 {
		return nil
	}
	if len(vals) == 0 {
		vals = nil
	}
	return &OperationTemplateMetadata{Snapshot: snap, Values: vals}
}

func isValidTemplateFieldValue(v any) bool {
	if v == nil {
		return true
	}
	switch val := v.(type) {
	case string, float64, int, int64:
		return true
	case []any:
		for _, item := range val {
			if _, ok := item.(string); !ok {
				return false
			}
		}
		return true
	case []string:
		return true
	default:
		return false
	}
}

func parseValues(raw any) map[string]any {
	m, ok := raw.(map[string]any)
	if !ok || m == nil {
		return nil
	}
	out := make(map[string]any)
	for k, v := range m {
		if isValidTemplateFieldValue(v) {
			out[k] = v
		}
	}
	if len(out) == 0 {
		return nil
	}
	return out
}

func parseSnapshot(raw any) *OperationTemplateSnapshot {
	m, ok := raw.(map[string]any)
	if !ok || m == nil {
		return nil
	}
	var fields []OperationTemplateSnapshotField
	if rawFields, ok := m["fields"].([]any); ok {
		for _, rf := range rawFields {
			fm, ok := rf.(map[string]any)
			if !ok {
				continue
			}
			key, ok := fm["key"].(string)
			if !ok || key == "" {
				continue
			}
			labelZh, _ := fm["labelZh"].(string)
			if labelZh == "" {
				labelZh = key
			}
			labelEn, _ := fm["labelEn"].(string)
			if labelEn == "" {
				labelEn = key
			}
			widget, _ := fm["widget"].(string)
			if widget == "" {
				widget = "text"
			}
			fields = append(fields, OperationTemplateSnapshotField{
				Key:     key,
				LabelZh: labelZh,
				LabelEn: labelEn,
				Widget:  widget,
			})
		}
	}
	typeStr, hasType := m["type"].(string)
	if len(fields) == 0 && !hasType {
		return nil
	}
	idStr, _ := m["id"].(string)
	labelZh, _ := m["labelZh"].(string)
	if labelZh == "" {
		if typeStr != "" {
			labelZh = typeStr
		} else {
			labelZh = "operation"
		}
	}
	labelEn, _ := m["labelEn"].(string)
	if labelEn == "" {
		if typeStr != "" {
			labelEn = typeStr
		} else {
			labelEn = "operation"
		}
	}
	reqAtt, _ := m["requireAttachment"].(bool)
	normType := typeStr
	if !IsValidOperationType(normType) {
		normType = "other"
	}
	if fields == nil {
		fields = []OperationTemplateSnapshotField{}
	}
	return &OperationTemplateSnapshot{
		ID:                idStr,
		Type:              normType,
		LabelZh:           labelZh,
		LabelEn:           labelEn,
		RequireAttachment: reqAtt,
		Fields:            fields,
	}
}

var ownerCandidateKeys = []string{"receiver", "borrower", "returner"}

func ExtractOwnerFromOperationMetadata(metadata map[string]any) string {
	if len(metadata) == 0 {
		return ""
	}
	tpl := ExtractOperationTemplateMetadata(metadata)
	if tpl != nil && tpl.Values != nil {
		for _, key := range ownerCandidateKeys {
			if s, ok := tpl.Values[key].(string); ok && strings.TrimSpace(s) != "" {
				return strings.TrimSpace(s)
			}
		}
	}
	for _, key := range ownerCandidateKeys {
		if s, ok := metadata[key].(string); ok && strings.TrimSpace(s) != "" {
			return strings.TrimSpace(s)
		}
	}
	return ""
}
