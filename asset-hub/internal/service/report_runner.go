package service

import (
	"strings"

	"github.com/dootask/asset-hub/internal/model"
	"github.com/dootask/asset-hub/internal/repo"
)

var assetReportFields = []string{"id", "name", "category", "status", "owner", "location", "purchaseDate"}
var approvalReportFields = []string{"id", "title", "type", "status", "applicantName", "approverName", "updatedAt"}

func containsStr(list []string, target string) bool {
	for _, s := range list {
		if s == target {
			return true
		}
	}
	return false
}

func extractStringSlice(filters map[string]any, key string, valid func(string) bool) []string {
	if filters == nil {
		return nil
	}
	var out []string
	switch v := filters[key].(type) {
	case []any:
		for _, item := range v {
			if s, ok := item.(string); ok && valid(s) {
				out = append(out, s)
			}
		}
	case []string:
		for _, s := range v {
			if valid(s) {
				out = append(out, s)
			}
		}
	}
	return out
}

func RunReportView(store *repo.Store, view *model.ReportView) (*model.ReportExecutionResult, error) {
	filters := view.Filters
	if view.DataSource == "assets" {
		q := repo.AssetQuery{
			Page:        1,
			PageSize:    200,
			MaxPageSize: 200,
		}
		if filters != nil {
			if s, ok := filters["search"].(string); ok {
				q.Search = strings.TrimSpace(s)
			}
			if c, ok := filters["category"].(string); ok {
				q.Category = strings.TrimSpace(c)
			}
			q.Status = extractStringSlice(filters, "status", model.IsValidAssetStatus)
		}
		res, err := store.ListAssets(q)
		if err != nil {
			return nil, err
		}
		fields := []string{}
		if len(view.Fields) > 0 {
			for _, f := range view.Fields {
				if containsStr(assetReportFields, f) {
					fields = append(fields, f)
				}
			}
		} else {
			fields = append(fields, assetReportFields...)
		}
		rows := make([]map[string]any, 0, len(res.Items))
		for _, a := range res.Items {
			full := map[string]any{
				"id":           a.ID,
				"name":         a.Name,
				"category":     a.Category,
				"status":       a.Status,
				"owner":        a.Owner,
				"location":     a.Location,
				"purchaseDate": a.PurchaseDate,
			}
			row := make(map[string]any, len(fields))
			for _, f := range fields {
				if val, ok := full[f]; ok {
					row[f] = val
				}
			}
			rows = append(rows, row)
		}
		return &model.ReportExecutionResult{Columns: fields, Rows: rows}, nil
	}

	f := repo.ApprovalListFilters{
		Page:     1,
		PageSize: 200,
	}
	if filters != nil {
		f.Status = extractStringSlice(filters, "status", model.IsValidApprovalStatus)
		f.Type = extractStringSlice(filters, "type", model.IsValidApprovalType)
		if s, ok := filters["applicantId"].(string); ok {
			f.ApplicantID = strings.TrimSpace(s)
		}
		if s, ok := filters["approverId"].(string); ok {
			f.ApproverID = strings.TrimSpace(s)
		}
	}
	approvals, err := store.ListApprovalRequests(f)
	if err != nil {
		return nil, err
	}
	fields := []string{}
	if len(view.Fields) > 0 {
		for _, field := range view.Fields {
			if containsStr(approvalReportFields, field) {
				fields = append(fields, field)
			}
		}
	} else {
		fields = append(fields, approvalReportFields...)
	}
	rows := make([]map[string]any, 0, len(approvals.Data))
	for _, ap := range approvals.Data {
		var appName, apvName any
		if ap.ApplicantName != nil {
			appName = *ap.ApplicantName
		}
		if ap.ApproverName != nil {
			apvName = *ap.ApproverName
		}
		full := map[string]any{
			"id":            ap.ID,
			"title":         ap.Title,
			"type":          ap.Type,
			"status":        ap.Status,
			"applicantName": appName,
			"approverName":  apvName,
			"updatedAt":     ap.UpdatedAt,
		}
		row := make(map[string]any, len(fields))
		for _, field := range fields {
			if val, ok := full[field]; ok {
				row[field] = val
			}
		}
		rows = append(rows, row)
	}
	return &model.ReportExecutionResult{Columns: fields, Rows: rows}, nil
}
