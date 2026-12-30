package repo

import (
	"database/sql"
	"fmt"

	"github.com/dootask/asset-hub/internal/model"
)

func normalizeDays(days, fallback int) int {
	switch days {
	case 7, 14, 30:
		return days
	default:
		return fallback
	}
}

func (s *Store) GetPendingApprovalCount() int {
	var c int
	_ = s.DB.QueryRow(`SELECT COUNT(1) FROM asset_approval_requests WHERE deleted_at IS NULL AND status = 'pending'`).Scan(&c)
	return c
}

func (s *Store) GetAssetStats() model.AssetStats {
	var total int
	var inUse, idle, maint, retired sql.NullInt64
	_ = s.DB.QueryRow(
		`SELECT COUNT(1),
		        SUM(CASE WHEN status = 'in-use' THEN 1 ELSE 0 END),
		        SUM(CASE WHEN status = 'idle' THEN 1 ELSE 0 END),
		        SUM(CASE WHEN status = 'maintenance' THEN 1 ELSE 0 END),
		        SUM(CASE WHEN status = 'retired' THEN 1 ELSE 0 END)
		 FROM assets WHERE deleted_at IS NULL`,
	).Scan(&total, &inUse, &idle, &maint, &retired)

	return model.AssetStats{
		Total:            total,
		InUse:            int(inUse.Int64),
		Idle:             int(idle.Int64),
		Maintenance:      int(maint.Int64),
		Retired:          int(retired.Int64),
		PendingApprovals: s.GetPendingApprovalCount(),
	}
}

func (s *Store) queryDistribution(query string, args ...any) []model.DistributionItem {
	rows, err := s.DB.Query(query, args...)
	if err != nil {
		return []model.DistributionItem{}
	}
	defer rows.Close()
	out := []model.DistributionItem{}
	for rows.Next() {
		var d model.DistributionItem
		if err := rows.Scan(&d.Label, &d.Count); err == nil {
			out = append(out, d)
		}
	}
	return out
}

func (s *Store) queryTrend(query string, args ...any) []model.TrendItem {
	rows, err := s.DB.Query(query, args...)
	if err != nil {
		return []model.TrendItem{}
	}
	defer rows.Close()
	out := []model.TrendItem{}
	for rows.Next() {
		var t model.TrendItem
		if err := rows.Scan(&t.Date, &t.Count); err == nil {
			out = append(out, t)
		}
	}
	return out
}

func (s *Store) GetAssetStatusDistribution() []model.DistributionItem {
	return s.queryDistribution(`SELECT status, COUNT(1) FROM assets WHERE deleted_at IS NULL GROUP BY status`)
}

func (s *Store) GetAssetCategoryDistribution(limit int) []model.DistributionItem {
	return s.queryDistribution(`SELECT category, COUNT(1) as cnt FROM assets WHERE deleted_at IS NULL GROUP BY category ORDER BY cnt DESC LIMIT ?`, limit)
}

func (s *Store) GetApprovalStatusDistribution() []model.DistributionItem {
	return s.queryDistribution(`SELECT status, COUNT(1) FROM asset_approval_requests WHERE deleted_at IS NULL GROUP BY status`)
}

func (s *Store) GetApprovalTypeDistribution() []model.DistributionItem {
	return s.queryDistribution(`SELECT type, COUNT(1) FROM asset_approval_requests WHERE deleted_at IS NULL GROUP BY type`)
}

func (s *Store) GetRecentApprovalOutcome(days int) []model.DistributionItem {
	return s.queryDistribution(
		`SELECT status, COUNT(1) FROM asset_approval_requests WHERE deleted_at IS NULL AND date(created_at) >= date('now', ?) GROUP BY status`,
		fmt.Sprintf("-%d days", days),
	)
}

func (s *Store) GetApprovalTrend(days int) []model.TrendItem {
	norm := normalizeDays(days, 14)
	return s.queryTrend(
		`SELECT strftime('%Y-%m-%d', created_at) as d, COUNT(1) FROM asset_approval_requests WHERE deleted_at IS NULL AND date(created_at) >= date('now', ?) GROUP BY d ORDER BY d ASC`,
		fmt.Sprintf("-%d days", norm-1),
	)
}

func (s *Store) GetOperationSummary(days int) []model.DistributionItem {
	norm := normalizeDays(days, 30)
	return s.queryDistribution(
		`SELECT type, COUNT(1) FROM asset_operations WHERE deleted_at IS NULL AND date(created_at) >= date('now', ?) GROUP BY type`,
		fmt.Sprintf("-%d days", norm),
	)
}

func (s *Store) GetOperationTrend(days int) []model.TrendItem {
	norm := normalizeDays(days, 14)
	return s.queryTrend(
		`SELECT strftime('%Y-%m-%d', created_at) as d, COUNT(1) FROM asset_operations WHERE deleted_at IS NULL AND date(created_at) >= date('now', ?) GROUP BY d ORDER BY d ASC`,
		fmt.Sprintf("-%d days", norm-1),
	)
}

func (s *Store) GetConsumableStatusDistribution() []model.DistributionItem {
	return s.queryDistribution(`SELECT status, COUNT(1) FROM consumables WHERE deleted_at IS NULL GROUP BY status`)
}

func (s *Store) GetConsumableCategoryDistribution(limit int) []model.DistributionItem {
	return s.queryDistribution(`SELECT category, COUNT(1) as cnt FROM consumables WHERE deleted_at IS NULL GROUP BY category ORDER BY cnt DESC LIMIT ?`, limit)
}

func (s *Store) GetConsumableOperationSummary(days int) []model.DistributionItem {
	norm := normalizeDays(days, 30)
	return s.queryDistribution(
		`SELECT type, COUNT(1) FROM consumable_operations WHERE deleted_at IS NULL AND date(created_at) >= date('now', ?) GROUP BY type`,
		fmt.Sprintf("-%d days", norm),
	)
}

func (s *Store) GetDashboardOverview(days int) model.DashboardOverview {
	norm := normalizeDays(days, 14)
	stats := s.GetAssetStats()
	return model.DashboardOverview{
		Stats:             stats,
		AssetsByStatus:    s.GetAssetStatusDistribution(),
		AssetsByCategory:  s.GetAssetCategoryDistribution(5),
		ApprovalsByStatus: s.GetApprovalStatusDistribution(),
		ApprovalsTrend:    s.GetApprovalTrend(norm),
		OperationsByType:  s.GetOperationSummary(norm),
		OperationsTrend:   s.GetOperationTrend(norm),
		PendingApprovals:  stats.PendingApprovals,
	}
}

func (s *Store) GetSystemOverviewCounts() map[string]int {
	var assets, companies, roles int
	_ = s.DB.QueryRow(`SELECT COUNT(1) FROM assets WHERE deleted_at IS NULL`).Scan(&assets)
	_ = s.DB.QueryRow(`SELECT COUNT(1) FROM companies`).Scan(&companies)
	_ = s.DB.QueryRow(`SELECT COUNT(1) FROM roles`).Scan(&roles)
	cStats := s.GetConsumableStockStats()
	return map[string]int{
		"assets":              assets,
		"companies":           companies,
		"roles":               roles,
		"consumables":         cStats.Total,
		"lowStockConsumables": cStats.LowStock + cStats.OutOfStock,
	}
}
