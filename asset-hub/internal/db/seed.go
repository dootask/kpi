package db

import (
	"database/sql"
	"fmt"
)

var DefaultSystemSettings = map[string]string{
	"consumableAlertsEnabled":     "true",
	"consumableAlertsPushEnabled": "true",
	"notifyBotUserId":             "",
	"notifyBotToken":              "",
}

type seedActionConfig struct {
	ID                  string
	LabelZh             string
	LabelEn             string
	RequiresApproval    int
	DefaultApproverType string
	DefaultApproverRefs string
	AllowOverride       int
}

var seedActionConfigs = []seedActionConfig{
	{"purchase", "采购", "Purchase", 1, "none", "[]", 1},
	{"inbound", "入库", "Inbound", 1, "none", "[]", 1},
	{"receive", "领用", "Receive", 1, "none", "[]", 1},
	{"borrow", "借用", "Borrow", 1, "none", "[]", 1},
	{"return", "归还", "Return", 1, "none", "[]", 1},
	{"maintenance", "维护", "Maintenance", 1, "none", "[]", 1},
	{"dispose", "报废", "Dispose", 1, "none", "[]", 1},
	{"outbound", "出库", "Outbound", 1, "none", "[]", 1},
	{"reserve", "预留", "Reserve", 0, "none", "[]", 1},
	{"release", "释放预留", "Release", 0, "none", "[]", 1},
	{"adjust", "库存调整", "Adjust", 1, "none", "[]", 1},
	{"other", "其他", "Other", 1, "none", "[]", 1},
}

type seedOperationTemplate struct {
	ID                string
	Type              string
	LabelZh           string
	LabelEn           string
	DescriptionZh     string
	DescriptionEn     string
	RequireAttachment int
	Metadata          string
}

var SeedOperationTemplatesOrder = []string{
	"purchase",
	"inbound",
	"receive",
	"borrow",
	"return",
	"maintenance",
	"dispose",
	"outbound",
	"reserve",
	"release",
	"adjust",
	"other",
}

var seedOperationTemplates = []seedOperationTemplate{
	{"tpl-purchase", "purchase", "采购流程", "Purchase", "记录采购申请、预算和供应商信息。", "Capture purchase requests, budget, and vendor details.", 0, `{"fields":["budget","vendor","expectedDate"]}`},
	{"tpl-inbound", "inbound", "入库流程", "Inbound", "入库确认可上传检验报告和收货照片。", "Upload inspection reports or delivery photos during inbound.", 1, `{"fields":["warehouse","receiver","photos"]}`},
	{"tpl-receive", "receive", "领用流程", "Receive", "记录领取人、用途和计划归还时间。", "Track recipient, usage note, and planned return date.", 0, `{"fields":["receiver","purpose","returnPlan"]}`},
	{"tpl-borrow", "borrow", "借用流程", "Borrow", "借用需填写借用人、时长及押金凭证。", "Borrowing requires borrower details and deposit proof.", 0, `{"fields":["borrower","duration","returnPlan","depositAttachment"]}`},
	{"tpl-return", "return", "归还流程", "Return", "归还时可记录设备状态与异常说明。", "Record asset condition and exceptions when returning.", 0, `{"fields":["condition","notes"]}`},
	{"tpl-maintenance", "maintenance", "维护流程", "Maintenance", "维护记录需要维修商和费用信息。", "Capture vendor and cost information for maintenance.", 0, `{"fields":["vendor","cost","report"]}`},
	{"tpl-dispose", "dispose", "报废流程", "Disposal", "报废需上传佐证资料并填写处理方式。", "Upload supporting documents and specify disposal method.", 1, `{"fields":["method","evidence"]}`},
	{"tpl-outbound", "outbound", "出库流程", "Outbound", "记录出库目的地、接收人和运输信息。", "Record destination, recipient, and shipping details.", 0, `{"fields":["destination","recipient","shippingMethod"]}`},
	{"tpl-reserve", "reserve", "预留流程", "Reserve", "预留资产/耗材供后续使用，记录预留原因和期限。", "Reserve assets/consumables for future use with reason and duration.", 0, `{"fields":["reason","duration","reservedFor"]}`},
	{"tpl-release", "release", "释放预留流程", "Release", "释放已预留的资产/耗材，使其重新可用。", "Release reserved assets/consumables to make them available again.", 0, `{"fields":["releaseReason","notes"]}`},
	{"tpl-adjust", "adjust", "库存调整流程", "Inventory Adjustment", "调整库存数量，需说明调整原因（盘点差异、损耗等）。", "Adjust inventory quantities with reason (variance, shrinkage, etc.).", 0, `{"fields":["adjustmentType","reason","quantityDelta"]}`},
	{"tpl-other", "other", "其它操作", "Other", "用于记录其它资产操作，可自定义说明。", "Generic template for other asset operations.", 0, `{"fields":["notes"]}`},
}

func tableEmpty(database *sql.DB, table string) (bool, error) {
	var count int
	if err := database.QueryRow(fmt.Sprintf("SELECT COUNT(1) FROM %s", table)).Scan(&count); err != nil {
		return false, err
	}
	return count == 0, nil
}

func seedSystemConfig(database *sql.DB) error {
	for k, v := range DefaultSystemSettings {
		var existing sql.NullString
		err := database.QueryRow(`SELECT value FROM system_settings WHERE key = ? LIMIT 1`, k).Scan(&existing)
		if err == nil && existing.Valid {
			continue
		}
		if _, err := database.Exec(
			`INSERT INTO system_settings (key, value, updated_at)
			 VALUES (?, ?, datetime('now'))
			 ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = datetime('now')`,
			k, v,
		); err != nil {
			return err
		}
	}

	if empty, err := tableEmpty(database, "asset_action_configs"); err != nil {
		return err
	} else if empty {
		tx, err := database.Begin()
		if err != nil {
			return err
		}
		for _, item := range seedActionConfigs {
			if _, err := tx.Exec(
				`INSERT INTO asset_action_configs (id, label_zh, label_en, requires_approval, default_approver_type, default_approver_refs, allow_override, metadata)
				 VALUES (?, ?, ?, ?, ?, ?, ?, NULL)`,
				item.ID, item.LabelZh, item.LabelEn, item.RequiresApproval, item.DefaultApproverType, item.DefaultApproverRefs, item.AllowOverride,
			); err != nil {
				_ = tx.Rollback()
				return err
			}
		}
		if err := tx.Commit(); err != nil {
			return err
		}
	}

	if empty, err := tableEmpty(database, "asset_operation_templates"); err != nil {
		return err
	} else if empty {
		tx, err := database.Begin()
		if err != nil {
			return err
		}
		for _, tpl := range seedOperationTemplates {
			if _, err := tx.Exec(
				`INSERT INTO asset_operation_templates (id, type, label_zh, label_en, description_zh, description_en, require_attachment, metadata)
				 VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
				tpl.ID, tpl.Type, tpl.LabelZh, tpl.LabelEn, tpl.DescriptionZh, tpl.DescriptionEn, tpl.RequireAttachment, tpl.Metadata,
			); err != nil {
				_ = tx.Rollback()
				return err
			}
		}
		if err := tx.Commit(); err != nil {
			return err
		}
	}

	return nil
}

func seedSampleData(database *sql.DB) error {
	if empty, err := tableEmpty(database, "companies"); err != nil {
		return err
	} else if empty {
		rows := [][]any{
			{"COMP-001", "海豚有海", "HITOSEA", "让每一个热爱生活的灵魂有处安放"},
			{"COMP-002", "风筝国际", "HITOFLY", "国际贸易与跨境电商解决方案专家"},
		}
		if err := insertRows(database, `INSERT INTO companies (id, name, code, description) VALUES (?, ?, ?, ?)`, rows); err != nil {
			return err
		}
	}

	if empty, err := tableEmpty(database, "roles"); err != nil {
		return err
	} else if empty {
		rows := [][]any{
			{"ROLE-ADMIN", "超级管理员", "system", "拥有全部资产与配置权限", nil},
			{"ROLE-ASSET-MANAGER", "资产管理员", "asset", "负责资产新增、入库与盘点", nil},
		}
		if err := insertRows(database, `INSERT INTO roles (id, name, scope, description, member_user_ids) VALUES (?, ?, ?, ?, ?)`, rows); err != nil {
			return err
		}
	}

	if empty, err := tableEmpty(database, "asset_categories"); err != nil {
		return err
	} else if empty {
		rows := [][]any{
			{"CAT-LAPTOP", "Laptop", "笔记本电脑", "Laptop", "LAP", "常规办公与移动开发设备", "#2563eb"},
			{"CAT-SERVER", "Server", "服务器", "Server", "SRV", "机房或云数据中心服务器", "#7c3aed"},
			{"CAT-SECURITY", "Security", "安防设备", "Security", "SEC", "摄像头、门禁等安防设备", "#059669"},
			{"CAT-NETWORK", "Network", "网络设备", "Network", "NET", "交换机、路由器等网络设备", "#0f172a"},
			{"CAT-OTHER", "Other", "其他资产", "Other", "OTH", "暂未分类的其它资产", "#6b7280"},
		}
		if err := insertRows(database, `INSERT INTO asset_categories (id, code, label_zh, label_en, asset_no_prefix, description, color) VALUES (?, ?, ?, ?, ?, ?, ?)`, rows); err != nil {
			return err
		}
	}

	if empty, err := tableEmpty(database, "assets"); err != nil {
		return err
	} else if empty {
		rows := [][]any{
			{"AST-001", "MBP-2024-001", "MacBook Pro 16 英寸", "Laptop", "M3 Max / 64GB / 1TB", "in-use", "HITOSEA", "王小明", "上海总部", "2024-01-15", 1899900, "CNY"},
			{"AST-002", "SRV-2023-011", "Dell PowerEdge R760", "Server", "2x Xeon / 256GB / RAID", "idle", "HITOSEA", "基础架构组", "上海机房", "2023-11-03", 8900000, "CNY"},
			{"AST-003", "SEC-2022-003", "海康威视摄像头", "Security", "DS-2CD3T46G2", "maintenance", "HITOFLY", "行政部", "北京办公区", "2022-09-20", 299900, "CNY"},
		}
		if err := insertRows(database, `INSERT INTO assets (id, asset_no, name, category, spec_model, status, company_code, owner, location, purchase_date, purchase_price_cents, purchase_currency) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`, rows); err != nil {
			return err
		}
	}

	if empty, err := tableEmpty(database, "asset_operations"); err != nil {
		return err
	} else if empty {
		rows := [][]any{
			{"OP-001", "AST-001", "purchase", "完成采购审批并录入系统", "王小明", "done"},
			{"OP-002", "AST-001", "inbound", "资产入库并贴上二维码标签", "仓库管理员", "pending"},
			{"OP-003", "AST-002", "purchase", "采购服务器用于扩展机房容量", "基础架构组", "done"},
			{"OP-004", "AST-002", "inbound", "服务器到货并完成上架", "仓库管理员", "done"},
			{"OP-005", "AST-002", "maintenance", "例行巡检，更新 BIOS 固件", "基础架构组", "done"},
			{"OP-006", "AST-003", "purchase", "采购安防摄像头用于北京办公区", "行政部", "done"},
			{"OP-007", "AST-003", "inbound", "摄像头到货并完成安装", "仓库管理员", "done"},
			{"OP-008", "AST-003", "maintenance", "摄像头镜头模糊，送修中", "行政部", "pending"},
		}
		if err := insertRows(database, `INSERT INTO asset_operations (id, asset_id, type, description, actor, status) VALUES (?, ?, ?, ?, ?, ?)`, rows); err != nil {
			return err
		}
	}

	if empty, err := tableEmpty(database, "asset_approval_requests"); err != nil {
		return err
	} else if empty {
		rows := [][]any{
			{"APR-001", "AST-001", nil, "OP-001", nil, "purchase", "approved", "采购 MacBook Pro 16 英寸", "新成员入职需要开发设备", "user-asset-001", "王小明", "ROLE-ADMIN", "超级管理员", "同意采购并已完成下单", nil, `{"amount":18999,"currency":"CNY"}`, "2024-01-10T10:00:00.000Z"},
			{"APR-002", "AST-001", nil, "OP-002", nil, "inbound", "pending", "MacBook Pro 入库确认", "资产到货，需要仓库确认入库信息", "user-warehouse-001", "仓库管理员", "ROLE-ASSET-MANAGER", "资产管理员", nil, nil, `{"photosRequired":true}`, nil},
			{"APR-003", "AST-002", nil, "OP-003", nil, "purchase", "approved", "采购 Dell PowerEdge R760 服务器", "机房扩容，需要新增服务器节点", "user-infra-001", "基础架构组", "ROLE-ADMIN", "超级管理员", "同意采购，已走财务流程", nil, `{"amount":89000,"currency":"CNY"}`, "2023-10-20T14:30:00.000Z"},
			{"APR-004", "AST-002", nil, "OP-004", nil, "inbound", "approved", "Dell 服务器入库确认", "服务器到货，需确认配置并上架", "user-warehouse-001", "仓库管理员", "ROLE-ASSET-MANAGER", "资产管理员", "已完成上架并录入资产系统", nil, `{"rack":"R-A03","position":"U12-U14"}`, "2023-11-03T09:00:00.000Z"},
			{"APR-005", "AST-003", nil, "OP-006", nil, "purchase", "approved", "采购海康威视安防摄像头", "北京办公区安防升级", "user-admin-001", "行政部", "ROLE-ADMIN", "超级管理员", "批准采购", nil, `{"amount":2999,"currency":"CNY"}`, "2022-09-10T11:00:00.000Z"},
			{"APR-006", "AST-003", nil, "OP-007", nil, "inbound", "approved", "摄像头入库与安装确认", "摄像头到货，需完成安装调试", "user-warehouse-001", "仓库管理员", "ROLE-ASSET-MANAGER", "资产管理员", "已安装并接入监控系统", nil, `{"installLocation":"北京办公区入口"}`, "2022-09-20T16:00:00.000Z"},
			{"APR-007", "AST-003", nil, "OP-008", nil, "maintenance", "pending", "摄像头维修申请", "摄像头镜头模糊，影响监控效果", "user-admin-001", "行政部", "ROLE-ASSET-MANAGER", "资产管理员", nil, nil, `{"issue":"镜头模糊","priority":"medium"}`, nil},
		}
		if err := insertRows(database, `INSERT INTO asset_approval_requests (id, asset_id, consumable_id, operation_id, consumable_operation_id, type, status, title, reason, applicant_id, applicant_name, approver_id, approver_name, result, external_todo_id, metadata, completed_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`, rows); err != nil {
			return err
		}
	}

	if empty, err := tableEmpty(database, "consumable_categories"); err != nil {
		return err
	} else if empty {
		rows := [][]any{
			{"CC-PRINT", "PrinterSupplies", "打印耗材", "Printer Supplies", "PRN", "墨盒、硒鼓等打印机耗材", "pcs"},
			{"CC-OFFICE", "OfficeSupplies", "办公用品", "Office Supplies", "OFF", "常用办公耗材，如笔记本、便签等", "pcs"},
		}
		if err := insertRows(database, `INSERT INTO consumable_categories (id, code, label_zh, label_en, consumable_no_prefix, description, unit) VALUES (?, ?, ?, ?, ?, ?, ?)`, rows); err != nil {
			return err
		}
	}

	if empty, err := tableEmpty(database, "consumables"); err != nil {
		return err
	} else if empty {
		rows := [][]any{
			{"CON-001", "PRN-000001", "黑色硒鼓 135A", "HP 135A", "PrinterSupplies", "in-stock", "HITOSEA", 24, 0, "pcs", "行政部", "上海总部仓库", 10, 23900, "CNY", "适配 HP LaserJet MFP 135w", nil},
			{"CON-002", "OFF-000001", "A4 复印纸 70g", "70g / A4", "OfficeSupplies", "in-stock", "HITOSEA", 80, 0, "box", "行政部", "上海总部仓库", 30, 3500, "CNY", "500 张/包，5 包/箱", nil},
		}
		if err := insertRows(database, `INSERT INTO consumables (id, consumable_no, name, spec_model, category, status, company_code, quantity, reserved_quantity, unit, keeper, location, safety_stock, purchase_price_cents, purchase_currency, description, metadata) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`, rows); err != nil {
			return err
		}
	}

	return nil
}

func insertRows(database *sql.DB, query string, rows [][]any) error {
	tx, err := database.Begin()
	if err != nil {
		return err
	}
	stmt, err := tx.Prepare(query)
	if err != nil {
		_ = tx.Rollback()
		return err
	}
	defer stmt.Close()
	for _, r := range rows {
		if _, err := stmt.Exec(r...); err != nil {
			_ = tx.Rollback()
			return err
		}
	}
	return tx.Commit()
}
