package service

import (
	"github.com/dootask/planogram/internal/model"
)

func (s *Service) GetPlanogramMetrics(u *model.User, regionFilter, storeFilter string) (*model.PlanogramMetrics, error) {
	ws, dom := wsDom(u)
	stores, err := s.ListStores(u, regionFilter, "", "")
	if err != nil {
		return nil, err
	}

	var activePlans int
	_ = s.db.QueryRow(`SELECT COUNT(1) FROM plan_versions WHERE workspace_id = ? AND domain_id = ? AND status = 'active'`, ws, dom).Scan(&activePlans)

	metrics := &model.PlanogramMetrics{
		AsOf:               nowUTC(),
		RegionFilter:       regionFilter,
		TotalStores:        len(stores),
		ActivePlanVersions: activePlans,
		Stores:             make([]model.StoreComplianceRow, 0, len(stores)),
	}

	storeRowMap := make(map[string]*model.StoreComplianceRow)
	for _, st := range stores {
		if storeFilter != "" && st.ID != storeFilter {
			continue
		}
		row := &model.StoreComplianceRow{
			StoreID:    st.ID,
			StoreCode:  st.Code,
			StoreName:  st.Name,
			RegionID:   st.RegionID,
			RegionName: st.RegionName,
		}
		storeRowMap[st.ID] = row
	}
	metrics.TotalStores = len(storeRowMap)

	visits, err := s.ListVisits(u, regionFilter, storeFilter, "")
	if err != nil {
		return nil, err
	}

	for _, v := range visits {
		row, ok := storeRowMap[v.StoreID]
		if !ok {
			continue
		}
		switch v.Status {
		case "submitted", "reviewing", "completed":
			row.SubmittedVisits++
			row.ApplicableSlots += v.RawApplicableSlots
			row.RawPassedSlots += v.RawPassedSlots
			row.PostFixPassedSlots += v.PostFixPassedSlots
			row.UnverifiedSlots += v.RawUnverifiedSlots

			metrics.SubmittedVisits++
			metrics.ApplicableSlots += v.RawApplicableSlots
			metrics.RawPassedSlots += v.RawPassedSlots
			metrics.PostFixPassedSlots += v.PostFixPassedSlots
			metrics.UnverifiedSlots += v.RawUnverifiedSlots

			// Count missing must-have slots (required=1 and result IN ('fail','unverified'))
			var missReq int
			_ = s.db.QueryRow(`SELECT COUNT(1) FROM visit_checks WHERE visit_id = ? AND required = 1 AND result IN ('fail','unverified')`, v.ID).Scan(&missReq)
			row.MissingMustHaveSlots += missReq
			metrics.MissingMustHaveSlots += missReq

		case "paused":
			row.PausedVisits++
			metrics.PausedVisits++
		case "assigned", "in_progress":
			row.IncompleteVisits++
			metrics.IncompleteVisits++
		}
	}

	issues, err := s.ListDisplayIssues(u, regionFilter, "")
	if err == nil {
		for _, iss := range issues {
			if storeFilter != "" && iss.StoreID != storeFilter {
				continue
			}
			if iss.Status != "verified" {
				metrics.OpenIssues++
				if row, ok := storeRowMap[iss.StoreID]; ok {
					row.OpenIssues++
				}
			}
		}
	}

	exemptions, err := s.ListDisplayExemptions(u, "pending")
	if err == nil {
		metrics.PendingExemptions = len(exemptions)
	}

	for _, st := range stores {
		row, ok := storeRowMap[st.ID]
		if !ok {
			continue
		}
		row.RawCompliancePct = roundPctFromBP(computeBP(row.RawPassedSlots, row.ApplicableSlots))
		row.PostFixCompliancePct = roundPctFromBP(computeBP(row.PostFixPassedSlots, row.ApplicableSlots))
		metrics.Stores = append(metrics.Stores, *row)
	}

	metrics.RawCompliancePct = roundPctFromBP(computeBP(metrics.RawPassedSlots, metrics.ApplicableSlots))
	metrics.PostFixCompliancePct = roundPctFromBP(computeBP(metrics.PostFixPassedSlots, metrics.ApplicableSlots))
	return metrics, nil
}
