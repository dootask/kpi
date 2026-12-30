package service

import (
	"bytes"
	"context"
	"crypto/rand"
	"crypto/sha256"
	"database/sql"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"math"
	"os"
	"path/filepath"
	"strings"
	"time"

	"github.com/dootask/fieldservice/internal/auth"
	"github.com/dootask/fieldservice/internal/config"
	"github.com/dootask/fieldservice/internal/pdfgen"
)

type Service struct {
	db  *sql.DB
	cfg *config.Config
}

func New(database *sql.DB, cfg *config.Config) (*Service, error) {
	if err := os.MkdirAll(cfg.AttachmentsDir, 0o755); err != nil {
		return nil, fmt.Errorf("create attachments dir: %w", err)
	}
	if err := os.MkdirAll(cfg.ReportsDir, 0o755); err != nil {
		return nil, fmt.Errorf("create reports dir: %w", err)
	}
	return &Service{db: database, cfg: cfg}, nil
}

func newID(prefix string) string {
	var b [8]byte
	_, _ = rand.Read(b[:])
	return prefix + "-" + hex.EncodeToString(b[:])
}

func nowUTC() string {
	return time.Now().UTC().Format(time.RFC3339)
}

func parseTimeFlexible(raw string) (time.Time, error) {
	s := strings.TrimSpace(raw)
	if s == "" {
		return time.Now().UTC(), nil
	}
	for _, layout := range []string{time.RFC3339Nano, time.RFC3339, "2006-01-02 15:04:05", "2006-01-02T15:04"} {
		if t, err := time.Parse(layout, s); err == nil {
			return t.UTC(), nil
		}
	}
	return time.Time{}, fmt.Errorf("%w: invalid timestamp %q", ErrValidation, raw)
}

func BuiltinTemplates() []TemplateSpec {
	return []TemplateSpec{
		{
			Code:           "hvac-repair",
			NameZh:         "暖通空调机组维修模板",
			NameEn:         "HVAC Air Handling Unit Repair",
			ServiceType:    "repair",
			DefaultSLA:     4,
			RequiredSkills: []string{"HVAC", "皮带传动", "电气检测"},
			SafetyPrereqs:  []string{"切断主电源并挂牌上锁 (LOTO)", "佩戴绝缘手套与护目镜", "机房通风确认"},
			Checklist: []TemplateChecklist{
				{Code: "LOTO", Label: "断电挂牌上锁 (LOTO) 安全复核", ItemType: "boolean", Required: true},
				{Code: "AMP", Label: "风机电机运行电流读数", ItemType: "reading", Unit: "A", Required: true},
				{Code: "DELTA_T", Label: "出风口与回风口温差读数", ItemType: "reading", Unit: "℃", Required: true},
				{Code: "FAULT", Label: "故障码与异常原因记录", ItemType: "fault_code", Required: true},
				{Code: "PHOTO", Label: "关键部件更换前后对比照", ItemType: "photo_compare", Required: false},
			},
			Materials: []TemplateMaterial{
				{PartCode: "BELT-B1450", PartName: "V 型传动皮带 B-1450", Unit: "条", AuthorizedQty: 1},
			},
		},
		{
			Code:           "chiller-inspect",
			NameZh:         "冷水机组例行巡检模板",
			NameEn:         "Chiller Routine Inspection",
			ServiceType:    "inspect",
			DefaultSLA:     6,
			RequiredSkills: []string{"HVAC", "制冷系统"},
			SafetyPrereqs:  []string{"核查冷却水阀位", "佩戴降噪耳塞"},
			Checklist: []TemplateChecklist{
				{Code: "APPROACH", Label: "蒸发器趋近温差", ItemType: "reading", Unit: "℃", Required: true},
				{Code: "OIL_PRESS", Label: "压缩机润滑油压差", ItemType: "reading", Unit: "kPa", Required: true},
				{Code: "LEAK", Label: "冷媒管路检漏复核", ItemType: "boolean", Required: true},
			},
			Materials: []TemplateMaterial{},
		},
		{
			Code:           "ups-install",
			NameZh:         "配电与 UPS 安装验收模板",
			NameEn:         "UPS & Power Installation Commissioning",
			ServiceType:    "install",
			DefaultSLA:     8,
			RequiredSkills: []string{"高压电工", "UPS调试"},
			SafetyPrereqs:  []string{"双人监护倒闸", "穿戴防电弧护具", "核验接地电阻"},
			Checklist: []TemplateChecklist{
				{Code: "LOAD", Label: "满载切换输出电压稳定度", ItemType: "reading", Unit: "V", Required: true},
				{Code: "GROUND", Label: "接地电阻测量值", ItemType: "reading", Unit: "Ω", Required: true},
				{Code: "ALARM", Label: "干接点告警联动测试", ItemType: "boolean", Required: true},
			},
			Materials: []TemplateMaterial{
				{PartCode: "CABLE-16MM", PartName: "阻燃接地铜缆 16mm²", Unit: "米", AuthorizedQty: 10},
			},
		},
		{
			Code:           "hvac-followup",
			NameZh:         "设备返工回访闭环模板",
			NameEn:         "Revisit & Follow-up Verification",
			ServiceType:    "followup",
			DefaultSLA:     3,
			RequiredSkills: []string{"HVAC", "振动分析"},
			SafetyPrereqs:  []string{"复核前次拒签原因", "确认停机安全隔离"},
			Checklist: []TemplateChecklist{
				{Code: "VIB", Label: "激光对中与振动幅值复测", ItemType: "reading", Unit: "mm/s", Required: true},
				{Code: "VERIFY", Label: "客户现场试运行异响消除确认", ItemType: "boolean", Required: true},
			},
			Materials: []TemplateMaterial{},
		},
	}
}

func findTemplate(code string) *TemplateSpec {
	for _, t := range BuiltinTemplates() {
		if t.Code == code {
			cp := t
			return &cp
		}
	}
	return nil
}

// CheckIdempotency checks if an idempotency key already exists.
func (s *Service) CheckIdempotency(key, scope string) (int, string, bool) {
	key = strings.TrimSpace(key)
	if key == "" {
		return 0, "", false
	}
	var status int
	var body string
	err := s.db.QueryRow(`SELECT response_status, response_body FROM idempotency_keys WHERE key = ? AND scope = ?`, key, scope).Scan(&status, &body)
	if err != nil {
		return 0, "", false
	}
	return status, body, true
}

func (s *Service) SaveIdempotency(key, scope string, status int, body string) {
	key = strings.TrimSpace(key)
	if key == "" {
		return
	}
	_, _ = s.db.Exec(`INSERT OR IGNORE INTO idempotency_keys(key, scope, response_status, response_body, created_at) VALUES(?,?,?,?,?)`,
		key, scope, status, body, nowUTC())
}

// CanAccessOrder checks whether the current user has scope access to an order/task.
// Admins/dispatchers see all; technicians/creators/project owners see orders they own, created, or are assigned to;
// non-admin workspace users with no explicit restriction can view orders they participate in,
// while strict attachment/private checks enforce membership.
func (s *Service) CanAccessOrder(ctx context.Context, user *auth.User, orderID string) (bool, error) {
	if user == nil || user.UserID <= 0 {
		return false, nil
	}
	if user.IsAdmin {
		return true, nil
	}
	var ownerID, createdBy int64
	err := s.db.QueryRowContext(ctx, `SELECT project_owner_id, created_by FROM service_orders WHERE id = ?`, orderID).Scan(&ownerID, &createdBy)
	if err == sql.ErrNoRows {
		return false, ErrNotFound
	}
	if err != nil {
		return false, err
	}
	if ownerID == user.UserID || createdBy == user.UserID {
		return true, nil
	}
	var cnt int
	err = s.db.QueryRowContext(ctx, `SELECT COUNT(1) FROM assignments WHERE order_id = ? AND tech_id = ?`, orderID, user.UserID).Scan(&cnt)
	if err != nil {
		return false, err
	}
	return cnt > 0, nil
}

func (s *Service) ListOrders(ctx context.Context, user *auth.User, f OrderFilter) (*ListOrdersResult, error) {
	if f.Page < 1 {
		f.Page = 1
	}
	if f.PageSize < 1 || f.PageSize > 100 {
		f.PageSize = 20
	}

	var where []string
	var args []any

	// Scope check: admins see all; regular users see orders they created, own, or are assigned to (plus demo seed orders if user has zero personal orders? No: enforce real scope, and in demo seed all admin users see everything!)
	if user != nil && !user.IsAdmin {
		where = append(where, `(o.created_by = ? OR o.project_owner_id = ? OR EXISTS (SELECT 1 FROM assignments a WHERE a.order_id = o.id AND a.tech_id = ?))`)
		args = append(args, user.UserID, user.UserID, user.UserID)
	}
	if v := strings.TrimSpace(f.Customer); v != "" {
		where = append(where, `LOWER(o.customer_name) LIKE ?`)
		args = append(args, "%"+strings.ToLower(v)+"%")
	}
	if v := strings.TrimSpace(f.Site); v != "" {
		where = append(where, `LOWER(o.site_name) LIKE ?`)
		args = append(args, "%"+strings.ToLower(v)+"%")
	}
	if v := strings.TrimSpace(f.Skill); v != "" {
		where = append(where, `LOWER(o.required_skills_json) LIKE ?`)
		args = append(args, "%"+strings.ToLower(v)+"%")
	}
	if v := strings.TrimSpace(f.Status); v != "" && v != "all" {
		where = append(where, `o.status = ?`)
		args = append(args, v)
	}
	if v := strings.TrimSpace(f.ServiceType); v != "" && v != "all" {
		where = append(where, `o.service_type = ?`)
		args = append(args, v)
	}
	if f.TechID > 0 {
		where = append(where, `EXISTS (SELECT 1 FROM order_tasks t WHERE t.order_id = o.id AND t.primary_tech_id = ?)`)
		args = append(args, f.TechID)
	}
	if v := strings.TrimSpace(f.From); v != "" {
		where = append(where, `o.created_at >= ?`)
		args = append(args, v)
	}
	if v := strings.TrimSpace(f.To); v != "" {
		where = append(where, `o.created_at <= ?`)
		args = append(args, v)
	}

	whereSQL := ""
	if len(where) > 0 {
		whereSQL = " WHERE " + strings.Join(where, " AND ")
	}

	var total int
	if err := s.db.QueryRowContext(ctx, `SELECT COUNT(1) FROM service_orders o`+whereSQL, args...).Scan(&total); err != nil {
		return nil, err
	}

	offset := (f.Page - 1) * f.PageSize
	query := `SELECT o.id, o.order_no, o.source_key, o.template_code, o.title, o.customer_name, o.customer_contact, o.customer_phone,
		o.site_name, o.site_address, o.equipment_code, o.equipment_name, o.service_type, o.priority, o.sla_hours, o.sla_due_at,
		o.timezone, o.required_skills_json, o.safety_prereqs_json, o.status, o.version, o.project_owner_id, o.project_owner_name,
		o.created_by, o.created_by_name, o.created_at, o.updated_at
		FROM service_orders o` + whereSQL + ` ORDER BY o.created_at DESC LIMIT ? OFFSET ?`
	qArgs := append(append([]any{}, args...), f.PageSize, offset)

	rows, err := s.db.QueryContext(ctx, query, qArgs...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	now := time.Now().UTC()
	items := make([]ServiceOrder, 0)
	for rows.Next() {
		var o ServiceOrder
		var skillsRaw, safetyRaw string
		if err := rows.Scan(
			&o.ID, &o.OrderNo, &o.SourceKey, &o.TemplateCode, &o.Title, &o.CustomerName, &o.CustomerContact, &o.CustomerPhone,
			&o.SiteName, &o.SiteAddress, &o.EquipmentCode, &o.EquipmentName, &o.ServiceType, &o.Priority, &o.SLAHours, &o.SLADueAt,
			&o.Timezone, &skillsRaw, &safetyRaw, &o.Status, &o.Version, &o.ProjectOwnerID, &o.ProjectOwner,
			&o.CreatedBy, &o.CreatedByName, &o.CreatedAt, &o.UpdatedAt,
		); err != nil {
			return nil, err
		}
		_ = json.Unmarshal([]byte(skillsRaw), &o.RequiredSkills)
		_ = json.Unmarshal([]byte(safetyRaw), &o.SafetyPrereqs)
		if o.RequiredSkills == nil {
			o.RequiredSkills = []string{}
		}
		if o.SafetyPrereqs == nil {
			o.SafetyPrereqs = []string{}
		}
		if due, err := time.Parse(time.RFC3339, o.SLADueAt); err == nil {
			o.SLAOverdue = o.Status != "completed" && o.Status != "cancelled" && now.After(due)
		}
		items = append(items, o)
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}

	for i := range items {
		t, err := s.getLatestTaskForOrder(ctx, items[i].ID)
		if err == nil && t != nil {
			items[i].PrimaryTask = t
		}
		_ = s.db.QueryRowContext(ctx, `SELECT COUNT(1) FROM material_usages m JOIN order_tasks t ON m.task_id = t.id WHERE t.order_id = ? AND m.approval_status = 'pending_approval'`, items[i].ID).Scan(&items[i].PendingExtraCnt)
	}

	return &ListOrdersResult{
		Items:    items,
		Total:    total,
		Page:     f.Page,
		PageSize: f.PageSize,
	}, nil
}

func (s *Service) getLatestTaskForOrder(ctx context.Context, orderID string) (*OrderTask, error) {
	row := s.db.QueryRowContext(ctx, `SELECT id, order_id, task_no, title, description, status, version,
		primary_tech_id, primary_tech_name, scheduled_start_at, scheduled_end_at,
		depart_at, arrival_at, leave_at, checkin_trust, low_trust_reason, fallback_method,
		extra_work_suggestion, parent_task_id, is_revisit, cancel_reason, sla_escalated_at, sla_muted_until,
		created_at, updated_at
		FROM order_tasks WHERE order_id = ? ORDER BY is_revisit DESC, created_at DESC LIMIT 1`, orderID)
	var t OrderTask
	var isRev int
	err := row.Scan(
		&t.ID, &t.OrderID, &t.TaskNo, &t.Title, &t.Description, &t.Status, &t.Version,
		&t.PrimaryTechID, &t.PrimaryTechName, &t.ScheduledStartAt, &t.ScheduledEndAt,
		&t.DepartAt, &t.ArrivalAt, &t.LeaveAt, &t.CheckinTrust, &t.LowTrustReason, &t.FallbackMethod,
		&t.ExtraWorkSuggestion, &t.ParentTaskID, &isRev, &t.CancelReason, &t.SLAEscalatedAt, &t.SLAMutedUntil,
		&t.CreatedAt, &t.UpdatedAt,
	)
	if err == sql.ErrNoRows {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	t.IsRevisit = isRev != 0
	return &t, nil
}

func (s *Service) GetOrderDetail(ctx context.Context, user *auth.User, orderID string) (*OrderDetail, error) {
	allowed, err := s.CanAccessOrder(ctx, user, orderID)
	if err != nil {
		return nil, err
	}
	if !allowed {
		return nil, ErrForbidden
	}

	var o ServiceOrder
	var skillsRaw, safetyRaw string
	err = s.db.QueryRowContext(ctx, `SELECT id, order_no, source_key, template_code, title, customer_name, customer_contact, customer_phone,
		site_name, site_address, equipment_code, equipment_name, service_type, priority, sla_hours, sla_due_at,
		timezone, required_skills_json, safety_prereqs_json, status, version, project_owner_id, project_owner_name,
		created_by, created_by_name, created_at, updated_at
		FROM service_orders WHERE id = ?`, orderID).Scan(
		&o.ID, &o.OrderNo, &o.SourceKey, &o.TemplateCode, &o.Title, &o.CustomerName, &o.CustomerContact, &o.CustomerPhone,
		&o.SiteName, &o.SiteAddress, &o.EquipmentCode, &o.EquipmentName, &o.ServiceType, &o.Priority, &o.SLAHours, &o.SLADueAt,
		&o.Timezone, &skillsRaw, &safetyRaw, &o.Status, &o.Version, &o.ProjectOwnerID, &o.ProjectOwner,
		&o.CreatedBy, &o.CreatedByName, &o.CreatedAt, &o.UpdatedAt,
	)
	if err == sql.ErrNoRows {
		return nil, ErrNotFound
	}
	if err != nil {
		return nil, err
	}
	_ = json.Unmarshal([]byte(skillsRaw), &o.RequiredSkills)
	_ = json.Unmarshal([]byte(safetyRaw), &o.SafetyPrereqs)
	if o.RequiredSkills == nil {
		o.RequiredSkills = []string{}
	}
	if o.SafetyPrereqs == nil {
		o.SafetyPrereqs = []string{}
	}
	if due, err := time.Parse(time.RFC3339, o.SLADueAt); err == nil {
		o.SLAOverdue = o.Status != "completed" && o.Status != "cancelled" && time.Now().UTC().After(due)
	}

	detail := &OrderDetail{
		Order:       o,
		Tasks:       []OrderTask{},
		Assignments: []Assignment{},
		Checklists:  []ChecklistItem{},
		TimeLogs:    []TimeLog{},
		Materials:   []MaterialUsage{},
		Signoffs:    []CustomerSignoff{},
		Reports:     []ServiceReport{},
		GeoPoints:   []GeoPoint{},
		Events:      []OrderEvent{},
		Attachments: []Attachment{},
		ShareLinks:  []ShareLink{},
	}

	// Tasks
	tRows, err := s.db.QueryContext(ctx, `SELECT id, order_id, task_no, title, description, status, version,
		primary_tech_id, primary_tech_name, scheduled_start_at, scheduled_end_at,
		depart_at, arrival_at, leave_at, checkin_trust, low_trust_reason, fallback_method,
		extra_work_suggestion, parent_task_id, is_revisit, cancel_reason, sla_escalated_at, sla_muted_until,
		created_at, updated_at
		FROM order_tasks WHERE order_id = ? ORDER BY created_at ASC`, orderID)
	if err != nil {
		return nil, err
	}
	for tRows.Next() {
		var t OrderTask
		var isRev int
		if err := tRows.Scan(
			&t.ID, &t.OrderID, &t.TaskNo, &t.Title, &t.Description, &t.Status, &t.Version,
			&t.PrimaryTechID, &t.PrimaryTechName, &t.ScheduledStartAt, &t.ScheduledEndAt,
			&t.DepartAt, &t.ArrivalAt, &t.LeaveAt, &t.CheckinTrust, &t.LowTrustReason, &t.FallbackMethod,
			&t.ExtraWorkSuggestion, &t.ParentTaskID, &isRev, &t.CancelReason, &t.SLAEscalatedAt, &t.SLAMutedUntil,
			&t.CreatedAt, &t.UpdatedAt,
		); err != nil {
			tRows.Close()
			return nil, err
		}
		t.IsRevisit = isRev != 0
		detail.Tasks = append(detail.Tasks, t)
	}
	tRows.Close()
	if len(detail.Tasks) > 0 {
		last := detail.Tasks[len(detail.Tasks)-1]
		detail.Order.PrimaryTask = &last
	}

	// Assignments
	aRows, err := s.db.QueryContext(ctx, `SELECT id, task_id, order_id, tech_id, tech_name, role, active, assigned_by, assigned_by_name, reassign_reason, assigned_at, ended_at
		FROM assignments WHERE order_id = ? ORDER BY assigned_at DESC`, orderID)
	if err == nil {
		for aRows.Next() {
			var a Assignment
			var active int
			if err := aRows.Scan(&a.ID, &a.TaskID, &a.OrderID, &a.TechID, &a.TechName, &a.Role, &active, &a.AssignedBy, &a.AssignedByName, &a.ReassignReason, &a.AssignedAt, &a.EndedAt); err == nil {
				a.Active = active != 0
				detail.Assignments = append(detail.Assignments, a)
			}
		}
		aRows.Close()
	}

	// Checklists + Answers
	cRows, err := s.db.QueryContext(ctx, `SELECT c.id, c.task_id, c.code, c.label, c.item_type, c.unit, c.required, c.sort_order,
		COALESCE(a.id,''), COALESCE(a.value_text,''), a.reading_value, COALESCE(a.fault_code,''), COALESCE(a.passed, 1),
		COALESCE(a.before_attachment_id,''), COALESCE(a.after_attachment_id,''), COALESCE(a.notes,''), COALESCE(a.answered_by_name,''), COALESCE(a.answered_at,'')
		FROM checklists c
		JOIN order_tasks t ON c.task_id = t.id
		LEFT JOIN checklist_answers a ON a.checklist_id = c.id
		WHERE t.order_id = ? ORDER BY c.sort_order ASC`, orderID)
	if err == nil {
		for cRows.Next() {
			var item ChecklistItem
			var req, passed int
			var rv sql.NullFloat64
			if err := cRows.Scan(
				&item.ID, &item.TaskID, &item.Code, &item.Label, &item.ItemType, &item.Unit, &req, &item.SortOrder,
				&item.AnswerID, &item.ValueText, &rv, &item.FaultCode, &passed,
				&item.BeforeAttachmentID, &item.AfterAttachmentID, &item.Notes, &item.AnsweredByName, &item.AnsweredAt,
			); err == nil {
				item.Required = req != 0
				item.Passed = passed != 0
				if rv.Valid {
					v := rv.Float64
					item.ReadingValue = &v
				}
				detail.Checklists = append(detail.Checklists, item)
			}
		}
		cRows.Close()
	}

	// TimeLogs
	tlRows, err := s.db.QueryContext(ctx, `SELECT tl.id, tl.task_id, tl.log_type, tl.logged_at, tl.is_manual, tl.manual_reason,
		tl.trust_level, tl.low_trust_reason, tl.fallback_method, tl.lat, tl.lng, tl.accuracy_m, tl.device_id, tl.device_seq,
		tl.actor_id, tl.actor_name, tl.created_at
		FROM time_logs tl JOIN order_tasks t ON tl.task_id = t.id
		WHERE t.order_id = ? ORDER BY tl.logged_at ASC, tl.device_seq ASC`, orderID)
	if err == nil {
		for tlRows.Next() {
			var tl TimeLog
			var isMan int
			var lat, lng, acc sql.NullFloat64
			if err := tlRows.Scan(
				&tl.ID, &tl.TaskID, &tl.LogType, &tl.LoggedAt, &isMan, &tl.ManualReason,
				&tl.TrustLevel, &tl.LowTrustReason, &tl.FallbackMethod, &lat, &lng, &acc,
				&tl.DeviceID, &tl.DeviceSeq, &tl.ActorID, &tl.ActorName, &tl.CreatedAt,
			); err == nil {
				tl.IsManual = isMan != 0
				if lat.Valid {
					v := lat.Float64
					tl.Lat = &v
				}
				if lng.Valid {
					v := lng.Float64
					tl.Lng = &v
				}
				if acc.Valid {
					v := acc.Float64
					tl.AccuracyM = &v
				}
				detail.TimeLogs = append(detail.TimeLogs, tl)
			}
		}
		tlRows.Close()
	}

	// Materials
	mRows, err := s.db.QueryContext(ctx, `SELECT m.id, m.task_id, m.part_code, m.part_name, m.unit, m.authorized_qty, m.approved_extra_qty,
		m.pending_extra_qty, m.used_qty, m.returned_qty, m.remaining_qty, m.approval_status, m.requested_by_name, m.approved_by_name,
		m.notes, m.version, m.updated_at
		FROM material_usages m JOIN order_tasks t ON m.task_id = t.id
		WHERE t.order_id = ? ORDER BY m.part_code ASC`, orderID)
	if err == nil {
		for mRows.Next() {
			var m MaterialUsage
			if err := mRows.Scan(
				&m.ID, &m.TaskID, &m.PartCode, &m.PartName, &m.Unit, &m.AuthorizedQty, &m.ApprovedExtraQty,
				&m.PendingExtraQty, &m.UsedQty, &m.ReturnedQty, &m.RemainingQty, &m.ApprovalStatus,
				&m.RequestedByName, &m.ApprovedByName, &m.Notes, &m.Version, &m.UpdatedAt,
			); err == nil {
				detail.Materials = append(detail.Materials, m)
			}
		}
		mRows.Close()
	}

	// Signoffs
	sRows, err := s.db.QueryContext(ctx, `SELECT cs.id, cs.task_id, cs.report_id, cs.report_version, cs.decision, cs.signer_name,
		cs.signer_role, cs.signer_contact, cs.method, cs.signature_data, cs.otp_code_masked, cs.reject_reason, cs.snapshot_json, cs.signed_at
		FROM customer_signoffs cs JOIN order_tasks t ON cs.task_id = t.id
		WHERE t.order_id = ? ORDER BY cs.signed_at DESC`, orderID)
	if err == nil {
		for sRows.Next() {
			var cs CustomerSignoff
			if err := sRows.Scan(
				&cs.ID, &cs.TaskID, &cs.ReportID, &cs.ReportVersion, &cs.Decision, &cs.SignerName,
				&cs.SignerRole, &cs.SignerContact, &cs.Method, &cs.SignatureData, &cs.OTPCodeMasked,
				&cs.RejectReason, &cs.SnapshotJSON, &cs.SignedAt,
			); err == nil {
				detail.Signoffs = append(detail.Signoffs, cs)
			}
		}
		sRows.Close()
	}

	// Reports
	rRows, err := s.db.QueryContext(ctx, `SELECT id, task_id, order_id, version, parent_report_id, revision_reason, status, snapshot_json, sha256, generated_by, generated_by_name, generated_at
		FROM service_reports WHERE order_id = ? ORDER BY version DESC`, orderID)
	if err == nil {
		for rRows.Next() {
			var rep ServiceReport
			if err := rRows.Scan(&rep.ID, &rep.TaskID, &rep.OrderID, &rep.Version, &rep.ParentReportID, &rep.RevisionReason, &rep.Status, &rep.SnapshotJSON, &rep.SHA256, &rep.GeneratedBy, &rep.GeneratedByName, &rep.GeneratedAt); err == nil {
				rep.OrderNo = o.OrderNo
				rep.CustomerName = o.CustomerName
				rep.SiteName = o.SiteName
				rep.EquipmentCode = o.EquipmentCode
				detail.Reports = append(detail.Reports, rep)
			}
		}
		rRows.Close()
	}

	// GeoPoints
	gRows, err := s.db.QueryContext(ctx, `SELECT gp.id, gp.task_id, gp.event_type, gp.lat, gp.lng, gp.accuracy_m, gp.trust_level, gp.fallback_method, gp.low_trust_reason, gp.captured_at
		FROM geo_points gp JOIN order_tasks t ON gp.task_id = t.id
		WHERE t.order_id = ? ORDER BY gp.captured_at ASC`, orderID)
	if err == nil {
		for gRows.Next() {
			var gp GeoPoint
			var lat, lng, acc sql.NullFloat64
			if err := gRows.Scan(&gp.ID, &gp.TaskID, &gp.EventType, &lat, &lng, &acc, &gp.TrustLevel, &gp.FallbackMethod, &gp.LowTrustReason, &gp.CapturedAt); err == nil {
				if lat.Valid {
					v := lat.Float64
					gp.Lat = &v
				}
				if lng.Valid {
					v := lng.Float64
					gp.Lng = &v
				}
				if acc.Valid {
					v := acc.Float64
					gp.AccuracyM = &v
				}
				detail.GeoPoints = append(detail.GeoPoints, gp)
			}
		}
		gRows.Close()
	}

	// Order Events
	eRows, err := s.db.QueryContext(ctx, `SELECT id, order_id, task_id, event_type, actor_id, actor_name, payload_json, device_id, device_seq, occurred_at, created_at
		FROM order_events WHERE order_id = ? ORDER BY occurred_at ASC, created_at ASC`, orderID)
	if err == nil {
		for eRows.Next() {
			var ev OrderEvent
			if err := eRows.Scan(&ev.ID, &ev.OrderID, &ev.TaskID, &ev.EventType, &ev.ActorID, &ev.ActorName, &ev.PayloadJSON, &ev.DeviceID, &ev.DeviceSeq, &ev.OccurredAt, &ev.CreatedAt); err == nil {
				detail.Events = append(detail.Events, ev)
			}
		}
		eRows.Close()
	}

	// Attachments
	attRows, err := s.db.QueryContext(ctx, `SELECT id, order_id, task_id, category, filename, mime_type, size_bytes, sha256, uploaded_by, uploaded_by_name, uploaded_at
		FROM attachments WHERE order_id = ? ORDER BY uploaded_at DESC`, orderID)
	if err == nil {
		for attRows.Next() {
			var att Attachment
			if err := attRows.Scan(&att.ID, &att.OrderID, &att.TaskID, &att.Category, &att.Filename, &att.MimeType, &att.SizeBytes, &att.SHA256, &att.UploadedBy, &att.UploadedByName, &att.UploadedAt); err == nil {
				detail.Attachments = append(detail.Attachments, att)
			}
		}
		attRows.Close()
	}

	// Share Links
	nowT := time.Now().UTC()
	shRows, err := s.db.QueryContext(ctx, `SELECT token, order_id, task_id, enabled, expires_at, created_by_name, created_at
		FROM share_links WHERE order_id = ? ORDER BY created_at DESC`, orderID)
	if err == nil {
		for shRows.Next() {
			var sl ShareLink
			var enabled int
			if err := shRows.Scan(&sl.Token, &sl.OrderID, &sl.TaskID, &enabled, &sl.ExpiresAt, &sl.CreatedByName, &sl.CreatedAt); err == nil {
				sl.Enabled = enabled != 0
				if exp, err := time.Parse(time.RFC3339, sl.ExpiresAt); err == nil {
					sl.Expired = nowT.After(exp)
				}
				detail.ShareLinks = append(detail.ShareLinks, sl)
			}
		}
		shRows.Close()
	}

	return detail, nil
}

type CreateOrderInput struct {
	OrderNo          string             `json:"orderNo"`
	SourceKey        string             `json:"sourceKey"`
	TemplateCode     string             `json:"templateCode"`
	Title            string             `json:"title"`
	Description      string             `json:"description"`
	CustomerName     string             `json:"customerName"`
	CustomerContact  string             `json:"customerContact"`
	CustomerPhone    string             `json:"customerPhone"`
	SiteName         string             `json:"siteName"`
	SiteAddress      string             `json:"siteAddress"`
	EquipmentCode    string             `json:"equipmentCode"`
	EquipmentName    string             `json:"equipmentName"`
	ServiceType      string             `json:"serviceType"`
	Priority         string             `json:"priority"`
	SLAHours         float64            `json:"slaHours"`
	Timezone         string             `json:"timezone"`
	RequiredSkills   []string           `json:"requiredSkills"`
	SafetyPrereqs    []string           `json:"safetyPrereqs"`
	ProjectOwnerID   int64              `json:"projectOwnerId"`
	ProjectOwnerName string             `json:"projectOwnerName"`
	PrimaryTechID    int64              `json:"primaryTechId"`
	PrimaryTechName  string             `json:"primaryTechName"`
	ScheduledStartAt string             `json:"scheduledStartAt"`
	ScheduledEndAt   string             `json:"scheduledEndAt"`
	Materials        []TemplateMaterial `json:"materials"`
}

func (s *Service) CreateOrder(ctx context.Context, user *auth.User, in CreateOrderInput) (*OrderDetail, error) {
	in.Title = strings.TrimSpace(in.Title)
	in.CustomerName = strings.TrimSpace(in.CustomerName)
	in.SiteName = strings.TrimSpace(in.SiteName)
	in.EquipmentCode = strings.TrimSpace(in.EquipmentCode)
	if in.Title == "" || in.CustomerName == "" || in.SiteName == "" || in.EquipmentCode == "" {
		return nil, fmt.Errorf("%w: title, customerName, siteName, equipmentCode are required", ErrValidation)
	}

	tmpl := findTemplate(in.TemplateCode)
	if in.ServiceType == "" {
		if tmpl != nil {
			in.ServiceType = tmpl.ServiceType
		} else {
			in.ServiceType = "repair"
		}
	}
	switch in.ServiceType {
	case "install", "inspect", "repair", "followup":
	default:
		return nil, fmt.Errorf("%w: invalid serviceType", ErrValidation)
	}
	if in.Priority == "" {
		in.Priority = "normal"
	}
	switch in.Priority {
	case "low", "normal", "high", "urgent":
	default:
		return nil, fmt.Errorf("%w: invalid priority", ErrValidation)
	}
	if in.SLAHours <= 0 {
		if tmpl != nil && tmpl.DefaultSLA > 0 {
			in.SLAHours = tmpl.DefaultSLA
		} else {
			in.SLAHours = 4
		}
	}
	if strings.TrimSpace(in.Timezone) == "" {
		in.Timezone = s.cfg.DefaultTimezone
	}
	if _, err := time.LoadLocation(in.Timezone); err != nil {
		return nil, fmt.Errorf("%w: invalid timezone %q", ErrValidation, in.Timezone)
	}
	if len(in.RequiredSkills) == 0 && tmpl != nil {
		in.RequiredSkills = tmpl.RequiredSkills
	}
	if len(in.SafetyPrereqs) == 0 && tmpl != nil {
		in.SafetyPrereqs = tmpl.SafetyPrereqs
	}
	if len(in.Materials) == 0 && tmpl != nil {
		in.Materials = tmpl.Materials
	}

	now := time.Now().UTC()
	nowStr := now.Format(time.RFC3339)
	slaDue := now.Add(time.Duration(in.SLAHours * float64(time.Hour))).Format(time.RFC3339)

	orderID := newID("ord")
	taskID := newID("tsk")
	orderNo := strings.TrimSpace(in.OrderNo)
	if orderNo == "" {
		orderNo = fmt.Sprintf("FS-%s-%03d", now.Format("060102"), (now.UnixNano()%900)+100)
	}
	taskNo := strings.Replace(orderNo, "FS-", "TSK-", 1) + "-1"

	skillsJSON, _ := json.Marshal(in.RequiredSkills)
	safetyJSON, _ := json.Marshal(in.SafetyPrereqs)

	ownerID := in.ProjectOwnerID
	ownerName := strings.TrimSpace(in.ProjectOwnerName)
	if ownerID == 0 && user != nil {
		ownerID = user.UserID
		ownerName = user.Nickname
	}

	status := "draft"
	if in.PrimaryTechID > 0 && strings.TrimSpace(in.PrimaryTechName) != "" {
		status = "assigned"
	}

	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return nil, err
	}
	defer func() { _ = tx.Rollback() }()

	if strings.TrimSpace(in.SourceKey) != "" {
		var existingID string
		if err := tx.QueryRowContext(ctx, `SELECT id FROM service_orders WHERE source_key = ?`, in.SourceKey).Scan(&existingID); err == nil && existingID != "" {
			return nil, fmt.Errorf("%w: duplicate source_key %s", ErrConflict, in.SourceKey)
		}
	}

	_, err = tx.ExecContext(ctx, `INSERT INTO service_orders (
		id, order_no, source_key, template_code, title, customer_name, customer_contact, customer_phone,
		site_name, site_address, equipment_code, equipment_name, service_type, priority, sla_hours, sla_due_at,
		timezone, required_skills_json, safety_prereqs_json, status, version, project_owner_id, project_owner_name,
		created_by, created_by_name, created_at, updated_at
	) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,1,?,?,?,?,?,?)`,
		orderID, orderNo, strings.TrimSpace(in.SourceKey), in.TemplateCode, in.Title, in.CustomerName, in.CustomerContact, in.CustomerPhone,
		in.SiteName, in.SiteAddress, in.EquipmentCode, in.EquipmentName, in.ServiceType, in.Priority, in.SLAHours, slaDue,
		in.Timezone, string(skillsJSON), string(safetyJSON), status, ownerID, ownerName,
		user.UserID, user.Nickname, nowStr, nowStr,
	)
	if err != nil {
		if strings.Contains(err.Error(), "UNIQUE") {
			return nil, fmt.Errorf("%w: order_no already exists", ErrConflict)
		}
		return nil, err
	}

	_, err = tx.ExecContext(ctx, `INSERT INTO order_tasks (
		id, order_id, task_no, title, description, status, version,
		primary_tech_id, primary_tech_name, scheduled_start_at, scheduled_end_at,
		created_at, updated_at
	) VALUES (?,?,?,?,?,?,1,?,?,?,?,?,?)`,
		taskID, orderID, taskNo, in.Title, in.Description, status,
		in.PrimaryTechID, strings.TrimSpace(in.PrimaryTechName), in.ScheduledStartAt, in.ScheduledEndAt,
		nowStr, nowStr,
	)
	if err != nil {
		return nil, err
	}

	if status == "assigned" {
		_, err = tx.ExecContext(ctx, `INSERT INTO assignments (
			id, task_id, order_id, tech_id, tech_name, role, active, assigned_by, assigned_by_name, reassign_reason, assigned_at, ended_at
		) VALUES (?,?,?,?,?,'primary',1,?,?, '', ?, '')`,
			newID("asg"), taskID, orderID, in.PrimaryTechID, strings.TrimSpace(in.PrimaryTechName), user.UserID, user.Nickname, nowStr,
		)
		if err != nil {
			return nil, err
		}
	}

	// Default checklist from template or standard 3 items
	checkItems := []TemplateChecklist{
		{Code: "SAFETY", Label: "现场安全前置条件确认", ItemType: "boolean", Required: true},
		{Code: "READING", Label: "核心运行参数读数", ItemType: "reading", Unit: "", Required: true},
		{Code: "FAULT", Label: "故障码或异常说明", ItemType: "fault_code", Required: false},
	}
	if tmpl != nil && len(tmpl.Checklist) > 0 {
		checkItems = tmpl.Checklist
	}
	for idx, ci := range checkItems {
		req := 0
		if ci.Required {
			req = 1
		}
		_, err = tx.ExecContext(ctx, `INSERT INTO checklists(id, task_id, code, label, item_type, unit, required, sort_order) VALUES(?,?,?,?,?,?,?,?)`,
			newID("chk"), taskID, ci.Code, ci.Label, ci.ItemType, ci.Unit, req, idx+1)
		if err != nil {
			return nil, err
		}
	}

	for _, mat := range in.Materials {
		if strings.TrimSpace(mat.PartCode) == "" || mat.AuthorizedQty < 0 {
			continue
		}
		unit := strings.TrimSpace(mat.Unit)
		if unit == "" {
			unit = "件"
		}
		_, err = tx.ExecContext(ctx, `INSERT INTO material_usages(
			id, task_id, part_code, part_name, unit, authorized_qty, approved_extra_qty, pending_extra_qty,
			used_qty, returned_qty, remaining_qty, approval_status, version, updated_at
		) VALUES(?,?,?,?,?,?,0,0,0,0,?,'within_quota',1,?)`,
			newID("mat"), taskID, strings.TrimSpace(mat.PartCode), strings.TrimSpace(mat.PartName), unit, mat.AuthorizedQty, mat.AuthorizedQty, nowStr)
		if err != nil {
			return nil, err
		}
	}

	payload, _ := json.Marshal(map[string]any{
		"orderNo":      orderNo,
		"customerName": in.CustomerName,
		"equipment":    in.EquipmentCode,
		"slaHours":     in.SLAHours,
	})
	_, err = tx.ExecContext(ctx, `INSERT INTO order_events(id, order_id, task_id, event_type, actor_id, actor_name, payload_json, occurred_at, created_at) VALUES(?,?,?,?,?,?,?,?,?)`,
		newID("evt"), orderID, taskID, "order.created", user.UserID, user.Nickname, string(payload), nowStr, nowStr)
	if err != nil {
		return nil, err
	}

	if err := tx.Commit(); err != nil {
		return nil, err
	}
	return s.GetOrderDetail(ctx, user, orderID)
}

type AssignInput struct {
	TaskID           string `json:"taskId"`
	TechID           int64  `json:"techId"`
	TechName         string `json:"techName"`
	ReassignReason   string `json:"reassignReason"`
	ScheduledStartAt string `json:"scheduledStartAt"`
	ScheduledEndAt   string `json:"scheduledEndAt"`
	ExpectedVersion  int    `json:"expectedVersion"`
}

func (s *Service) AssignOrder(ctx context.Context, user *auth.User, orderID string, in AssignInput) (*OrderDetail, error) {
	if in.TechID <= 0 || strings.TrimSpace(in.TechName) == "" {
		return nil, fmt.Errorf("%w: techId and techName are required", ErrValidation)
	}
	allowed, err := s.CanAccessOrder(ctx, user, orderID)
	if err != nil {
		return nil, err
	}
	if !allowed {
		return nil, ErrForbidden
	}

	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return nil, err
	}
	defer func() { _ = tx.Rollback() }()

	taskID := strings.TrimSpace(in.TaskID)
	var curStatus string
	var curVersion int
	var oldTechID int64
	var oldTechName string
	if taskID == "" {
		err = tx.QueryRowContext(ctx, `SELECT id, status, version, primary_tech_id, primary_tech_name FROM order_tasks WHERE order_id = ? ORDER BY is_revisit DESC, created_at DESC LIMIT 1`, orderID).
			Scan(&taskID, &curStatus, &curVersion, &oldTechID, &oldTechName)
	} else {
		err = tx.QueryRowContext(ctx, `SELECT id, status, version, primary_tech_id, primary_tech_name FROM order_tasks WHERE id = ? AND order_id = ?`, taskID, orderID).
			Scan(&taskID, &curStatus, &curVersion, &oldTechID, &oldTechName)
	}
	if err == sql.ErrNoRows {
		return nil, ErrNotFound
	}
	if err != nil {
		return nil, err
	}
	if curStatus == "completed" || curStatus == "cancelled" {
		return nil, fmt.Errorf("%w: cannot assign a %s task", ErrConflict, curStatus)
	}
	if in.ExpectedVersion > 0 && in.ExpectedVersion != curVersion {
		return nil, fmt.Errorf("%w: version mismatch (expected %d, current %d)", ErrConflict, in.ExpectedVersion, curVersion)
	}

	isReassign := oldTechID > 0 && oldTechID != in.TechID
	if isReassign && strings.TrimSpace(in.ReassignReason) == "" {
		return nil, fmt.Errorf("%w: reassignReason is required when changing primary technician", ErrValidation)
	}

	nowStr := nowUTC()
	// End previous active primary assignment so at most one active primary exists
	_, err = tx.ExecContext(ctx, `UPDATE assignments SET active = 0, ended_at = ? WHERE task_id = ? AND role = 'primary' AND active = 1`, nowStr, taskID)
	if err != nil {
		return nil, err
	}

	_, err = tx.ExecContext(ctx, `INSERT INTO assignments(id, task_id, order_id, tech_id, tech_name, role, active, assigned_by, assigned_by_name, reassign_reason, assigned_at, ended_at)
		VALUES(?,?,?,?,?,'primary',1,?,?,?,?, '')`,
		newID("asg"), taskID, orderID, in.TechID, strings.TrimSpace(in.TechName), user.UserID, user.Nickname, strings.TrimSpace(in.ReassignReason), nowStr)
	if err != nil {
		return nil, err
	}

	nextStatus := curStatus
	if curStatus == "draft" {
		nextStatus = "assigned"
	}
	_, err = tx.ExecContext(ctx, `UPDATE order_tasks SET status = ?, primary_tech_id = ?, primary_tech_name = ?,
		scheduled_start_at = COALESCE(NULLIF(?, ''), scheduled_start_at),
		scheduled_end_at = COALESCE(NULLIF(?, ''), scheduled_end_at),
		version = version + 1, updated_at = ? WHERE id = ?`,
		nextStatus, in.TechID, strings.TrimSpace(in.TechName), in.ScheduledStartAt, in.ScheduledEndAt, nowStr, taskID)
	if err != nil {
		return nil, err
	}

	_, err = tx.ExecContext(ctx, `UPDATE service_orders SET status = ?, version = version + 1, updated_at = ? WHERE id = ?`, nextStatus, nowStr, orderID)
	if err != nil {
		return nil, err
	}

	evType := "task.assigned"
	if isReassign {
		evType = "task.reassigned"
		recips, _ := json.Marshal([]int64{oldTechID, in.TechID})
		_, _ = tx.ExecContext(ctx, `INSERT INTO outbox_events(id, topic, dedup_key, recipient_ids_json, title, body, status, created_at) VALUES(?,?,?,?,?,?, 'pending', ?)`,
			newID("out"), "task.reassigned", fmt.Sprintf("reassign:%s:%d:%d", taskID, oldTechID, in.TechID), string(recips),
			fmt.Sprintf("工单改派通知：%s -> %s", oldTechName, strings.TrimSpace(in.TechName)),
			fmt.Sprintf("任务已由 %s 改派给 %s，原因：%s", oldTechName, strings.TrimSpace(in.TechName), strings.TrimSpace(in.ReassignReason)),
			nowStr)
	}
	payload, _ := json.Marshal(map[string]any{
		"oldTechId":      oldTechID,
		"oldTechName":    oldTechName,
		"techId":         in.TechID,
		"techName":       strings.TrimSpace(in.TechName),
		"reassignReason": strings.TrimSpace(in.ReassignReason),
	})
	_, err = tx.ExecContext(ctx, `INSERT INTO order_events(id, order_id, task_id, event_type, actor_id, actor_name, payload_json, occurred_at, created_at) VALUES(?,?,?,?,?,?,?,?,?)`,
		newID("evt"), orderID, taskID, evType, user.UserID, user.Nickname, string(payload), nowStr, nowStr)
	if err != nil {
		return nil, err
	}

	if err := tx.Commit(); err != nil {
		return nil, err
	}
	return s.GetOrderDetail(ctx, user, orderID)
}

type CheckinInput struct {
	OccurredAt     string   `json:"occurredAt"`
	Lat            *float64 `json:"lat"`
	Lng            *float64 `json:"lng"`
	AccuracyM      *float64 `json:"accuracyM"`
	IsManual       bool     `json:"isManual"`
	ManualReason   string   `json:"manualReason"`
	FallbackMethod string   `json:"fallbackMethod"`
	LowTrustReason string   `json:"lowTrustReason"`
	DeviceID       string   `json:"deviceId"`
	DeviceSeq      int      `json:"deviceSeq"`
}

func (s *Service) DepartTask(ctx context.Context, user *auth.User, taskID string, in CheckinInput) (*OrderDetail, error) {
	if in.IsManual && strings.TrimSpace(in.ManualReason) == "" {
		return nil, fmt.Errorf("%w: manualReason is required for manual time entry", ErrValidation)
	}
	ts, err := parseTimeFlexible(in.OccurredAt)
	if err != nil {
		return nil, err
	}
	tsStr := ts.Format(time.RFC3339)

	var orderID, status, departAt, arrivalAt string
	err = s.db.QueryRowContext(ctx, `SELECT order_id, status, depart_at, arrival_at FROM order_tasks WHERE id = ?`, taskID).Scan(&orderID, &status, &departAt, &arrivalAt)
	if err == sql.ErrNoRows {
		return nil, ErrNotFound
	}
	if err != nil {
		return nil, err
	}
	allowed, err := s.CanAccessOrder(ctx, user, orderID)
	if err != nil {
		return nil, err
	}
	if !allowed {
		return nil, ErrForbidden
	}
	if status == "completed" || status == "cancelled" {
		return nil, fmt.Errorf("%w: cannot depart a %s task", ErrConflict, status)
	}
	// If arrival already exists (e.g. out-of-order offline sync), depart must not be after arrival
	if arrivalAt != "" {
		if arrT, err := time.Parse(time.RFC3339, arrivalAt); err == nil && ts.After(arrT) {
			return nil, fmt.Errorf("%w: depart_at cannot be later than arrival_at", ErrValidation)
		}
	}

	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return nil, err
	}
	defer func() { _ = tx.Rollback() }()

	// Idempotent duplicate depart check
	if departAt != "" {
		_ = tx.Rollback()
		return s.GetOrderDetail(ctx, user, orderID)
	}

	nowStr := nowUTC()
	nextStatus := status
	if status == "assigned" || status == "draft" {
		nextStatus = "en_route"
	}
	trust := "high"
	if in.Lat == nil || in.Lng == nil {
		trust = "low"
	}
	isMan := 0
	if in.IsManual {
		isMan = 1
	}

	_, err = tx.ExecContext(ctx, `UPDATE order_tasks SET status = ?, depart_at = ?, version = version + 1, updated_at = ? WHERE id = ?`,
		nextStatus, tsStr, nowStr, taskID)
	if err != nil {
		return nil, err
	}
	if nextStatus != status {
		_, _ = tx.ExecContext(ctx, `UPDATE service_orders SET status = ?, version = version + 1, updated_at = ? WHERE id = ?`, nextStatus, nowStr, orderID)
	}

	_, err = tx.ExecContext(ctx, `INSERT OR IGNORE INTO time_logs(
		id, task_id, log_type, logged_at, is_manual, manual_reason, trust_level, low_trust_reason, fallback_method,
		lat, lng, accuracy_m, device_id, device_seq, actor_id, actor_name, created_at
	) VALUES(?,?,'depart',?,?,?,?,?,'none',?,?,?,?,?,?,?,?)`,
		newID("tl"), taskID, tsStr, isMan, strings.TrimSpace(in.ManualReason), trust, strings.TrimSpace(in.LowTrustReason),
		in.Lat, in.Lng, in.AccuracyM, strings.TrimSpace(in.DeviceID), in.DeviceSeq, user.UserID, user.Nickname, nowStr)
	if err != nil {
		return nil, err
	}

	_, _ = tx.ExecContext(ctx, `INSERT INTO geo_points(id, task_id, event_type, lat, lng, accuracy_m, trust_level, fallback_method, low_trust_reason, captured_at, device_id, device_seq)
		VALUES(?,?,'depart',?,?,?,?,'none',?,?,?,?)`,
		newID("gp"), taskID, in.Lat, in.Lng, in.AccuracyM, trust, strings.TrimSpace(in.LowTrustReason), tsStr, strings.TrimSpace(in.DeviceID), in.DeviceSeq)

	payload, _ := json.Marshal(map[string]any{"departAt": tsStr, "isManual": in.IsManual, "trust": trust})
	_, _ = tx.ExecContext(ctx, `INSERT INTO order_events(id, order_id, task_id, event_type, actor_id, actor_name, payload_json, device_id, device_seq, occurred_at, created_at) VALUES(?,?,?,?,?,?,?,?,?,?,?)`,
		newID("evt"), orderID, taskID, "task.departed", user.UserID, user.Nickname, string(payload), strings.TrimSpace(in.DeviceID), in.DeviceSeq, tsStr, nowStr)

	if err := tx.Commit(); err != nil {
		return nil, err
	}
	return s.GetOrderDetail(ctx, user, orderID)
}

func (s *Service) ArriveTask(ctx context.Context, user *auth.User, taskID string, in CheckinInput) (*OrderDetail, bool, error) {
	if in.IsManual && strings.TrimSpace(in.ManualReason) == "" {
		return nil, false, fmt.Errorf("%w: manualReason is required for manual arrival", ErrValidation)
	}
	ts, err := parseTimeFlexible(in.OccurredAt)
	if err != nil {
		return nil, false, err
	}
	tsStr := ts.Format(time.RFC3339)

	var orderID, status, departAt, arrivalAt string
	err = s.db.QueryRowContext(ctx, `SELECT order_id, status, depart_at, arrival_at FROM order_tasks WHERE id = ?`, taskID).Scan(&orderID, &status, &departAt, &arrivalAt)
	if err == sql.ErrNoRows {
		return nil, false, ErrNotFound
	}
	if err != nil {
		return nil, false, err
	}
	allowed, err := s.CanAccessOrder(ctx, user, orderID)
	if err != nil {
		return nil, false, err
	}
	if !allowed {
		return nil, false, ErrForbidden
	}
	if status == "completed" || status == "cancelled" {
		return nil, false, fmt.Errorf("%w: cannot arrive on a %s task", ErrConflict, status)
	}

	// Idempotent: duplicate arrival event is recorded only once!
	if arrivalAt != "" {
		detail, err := s.GetOrderDetail(ctx, user, orderID)
		return detail, true, err
	}

	// Invariant: arrival_at >= depart_at
	if departAt != "" {
		if depT, err := time.Parse(time.RFC3339, departAt); err == nil && ts.Before(depT) {
			return nil, false, fmt.Errorf("%w: arrival_at (%s) must be >= depart_at (%s)", ErrValidation, tsStr, departAt)
		}
	}

	// Trust scoring: no GPS or poor accuracy (>150m) requires fallback + lowTrustReason
	hasGPS := in.Lat != nil && in.Lng != nil
	poorAccuracy := in.AccuracyM != nil && *in.AccuracyM > 150
	trust := "high"
	fallback := strings.TrimSpace(in.FallbackMethod)
	if fallback == "" {
		fallback = "none"
	}
	lowReason := strings.TrimSpace(in.LowTrustReason)
	if !hasGPS || poorAccuracy {
		trust = "low"
		if fallback != "photo" && fallback != "customer_otp" {
			return nil, false, fmt.Errorf("%w: GPS unavailable or low accuracy requires fallbackMethod (photo or customer_otp)", ErrValidation)
		}
		if lowReason == "" {
			return nil, false, fmt.Errorf("%w: lowTrustReason is required when GPS is unavailable or low accuracy", ErrValidation)
		}
	}

	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return nil, false, err
	}
	defer func() { _ = tx.Rollback() }()

	nowStr := nowUTC()
	nextStatus := status
	if status == "draft" || status == "assigned" || status == "en_route" {
		nextStatus = "on_site"
	}
	isMan := 0
	if in.IsManual {
		isMan = 1
	}

	_, err = tx.ExecContext(ctx, `UPDATE order_tasks SET status = ?, arrival_at = ?, checkin_trust = ?, low_trust_reason = ?, fallback_method = ?, version = version + 1, updated_at = ? WHERE id = ?`,
		nextStatus, tsStr, trust, lowReason, fallback, nowStr, taskID)
	if err != nil {
		return nil, false, err
	}
	if nextStatus != status {
		_, _ = tx.ExecContext(ctx, `UPDATE service_orders SET status = ?, version = version + 1, updated_at = ? WHERE id = ?`, nextStatus, nowStr, orderID)
	}

	_, err = tx.ExecContext(ctx, `INSERT OR IGNORE INTO time_logs(
		id, task_id, log_type, logged_at, is_manual, manual_reason, trust_level, low_trust_reason, fallback_method,
		lat, lng, accuracy_m, device_id, device_seq, actor_id, actor_name, created_at
	) VALUES(?,?,'arrive',?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
		newID("tl"), taskID, tsStr, isMan, strings.TrimSpace(in.ManualReason), trust, lowReason, fallback,
		in.Lat, in.Lng, in.AccuracyM, strings.TrimSpace(in.DeviceID), in.DeviceSeq, user.UserID, user.Nickname, nowStr)
	if err != nil {
		return nil, false, err
	}

	_, _ = tx.ExecContext(ctx, `INSERT INTO geo_points(id, task_id, event_type, lat, lng, accuracy_m, trust_level, fallback_method, low_trust_reason, captured_at, device_id, device_seq)
		VALUES(?,?,'arrive',?,?,?,?,?,?,?,?,?)`,
		newID("gp"), taskID, in.Lat, in.Lng, in.AccuracyM, trust, fallback, lowReason, tsStr, strings.TrimSpace(in.DeviceID), in.DeviceSeq)

	payload, _ := json.Marshal(map[string]any{
		"arrivalAt":      tsStr,
		"trust":          trust,
		"fallbackMethod": fallback,
		"lowTrustReason": lowReason,
	})
	_, _ = tx.ExecContext(ctx, `INSERT INTO order_events(id, order_id, task_id, event_type, actor_id, actor_name, payload_json, device_id, device_seq, occurred_at, created_at) VALUES(?,?,?,?,?,?,?,?,?,?,?)`,
		newID("evt"), orderID, taskID, "task.arrived", user.UserID, user.Nickname, string(payload), strings.TrimSpace(in.DeviceID), in.DeviceSeq, tsStr, nowStr)

	if err := tx.Commit(); err != nil {
		return nil, false, err
	}
	detail, err := s.GetOrderDetail(ctx, user, orderID)
	return detail, false, err
}

type ChecklistAnswerInput struct {
	ChecklistID        string   `json:"checklistId"`
	ValueText          string   `json:"valueText"`
	ReadingValue       *float64 `json:"readingValue"`
	FaultCode          string   `json:"faultCode"`
	Passed             bool     `json:"passed"`
	BeforeAttachmentID string   `json:"beforeAttachmentId"`
	AfterAttachmentID  string   `json:"afterAttachmentId"`
	Notes              string   `json:"notes"`
}

type SubmitChecklistInput struct {
	ExtraWorkSuggestion string                 `json:"extraWorkSuggestion"`
	Answers             []ChecklistAnswerInput `json:"answers"`
	DeviceID            string                 `json:"deviceId"`
	DeviceSeq           int                    `json:"deviceSeq"`
	OccurredAt          string                 `json:"occurredAt"`
}

func (s *Service) SubmitChecklist(ctx context.Context, user *auth.User, taskID string, in SubmitChecklistInput) (*OrderDetail, error) {
	var orderID, status string
	err := s.db.QueryRowContext(ctx, `SELECT order_id, status FROM order_tasks WHERE id = ?`, taskID).Scan(&orderID, &status)
	if err == sql.ErrNoRows {
		return nil, ErrNotFound
	}
	if err != nil {
		return nil, err
	}
	allowed, err := s.CanAccessOrder(ctx, user, orderID)
	if err != nil {
		return nil, err
	}
	if !allowed {
		return nil, ErrForbidden
	}
	if status == "completed" || status == "cancelled" {
		return nil, fmt.Errorf("%w: cannot edit checklist on %s task", ErrConflict, status)
	}

	ts, err := parseTimeFlexible(in.OccurredAt)
	if err != nil {
		return nil, err
	}
	tsStr := ts.Format(time.RFC3339)
	nowStr := nowUTC()

	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return nil, err
	}
	defer func() { _ = tx.Rollback() }()

	for _, ans := range in.Answers {
		if strings.TrimSpace(ans.ChecklistID) == "" {
			continue
		}
		passedInt := 0
		if ans.Passed {
			passedInt = 1
		}
		_, err = tx.ExecContext(ctx, `INSERT INTO checklist_answers(
			id, checklist_id, task_id, value_text, reading_value, fault_code, passed,
			before_attachment_id, after_attachment_id, notes, answered_by, answered_by_name, answered_at, updated_at
		) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?)
		ON CONFLICT(checklist_id) DO UPDATE SET
			value_text=excluded.value_text,
			reading_value=excluded.reading_value,
			fault_code=excluded.fault_code,
			passed=excluded.passed,
			before_attachment_id=excluded.before_attachment_id,
			after_attachment_id=excluded.after_attachment_id,
			notes=excluded.notes,
			answered_by=excluded.answered_by,
			answered_by_name=excluded.answered_by_name,
			updated_at=excluded.updated_at`,
			newID("ans"), ans.ChecklistID, taskID, strings.TrimSpace(ans.ValueText), ans.ReadingValue,
			strings.TrimSpace(ans.FaultCode), passedInt, strings.TrimSpace(ans.BeforeAttachmentID),
			strings.TrimSpace(ans.AfterAttachmentID), strings.TrimSpace(ans.Notes),
			user.UserID, user.Nickname, tsStr, nowStr)
		if err != nil {
			return nil, err
		}
	}

	nextStatus := status
	if status == "on_site" || status == "en_route" || status == "assigned" {
		nextStatus = "working"
	}
	_, err = tx.ExecContext(ctx, `UPDATE order_tasks SET status = ?, extra_work_suggestion = COALESCE(NULLIF(?, ''), extra_work_suggestion), version = version + 1, updated_at = ? WHERE id = ?`,
		nextStatus, strings.TrimSpace(in.ExtraWorkSuggestion), nowStr, taskID)
	if err != nil {
		return nil, err
	}
	if nextStatus != status {
		_, _ = tx.ExecContext(ctx, `UPDATE service_orders SET status = ?, version = version + 1, updated_at = ? WHERE id = ?`, nextStatus, nowStr, orderID)
	}

	payload, _ := json.Marshal(map[string]any{"answerCount": len(in.Answers), "extraWorkSuggestion": strings.TrimSpace(in.ExtraWorkSuggestion)})
	_, _ = tx.ExecContext(ctx, `INSERT INTO order_events(id, order_id, task_id, event_type, actor_id, actor_name, payload_json, device_id, device_seq, occurred_at, created_at) VALUES(?,?,?,?,?,?,?,?,?,?,?)`,
		newID("evt"), orderID, taskID, "checklist.updated", user.UserID, user.Nickname, string(payload), strings.TrimSpace(in.DeviceID), in.DeviceSeq, tsStr, nowStr)

	if err := tx.Commit(); err != nil {
		return nil, err
	}
	return s.GetOrderDetail(ctx, user, orderID)
}

type MaterialRecordItem struct {
	MaterialID  string  `json:"materialId"`
	PartCode    string  `json:"partCode"`
	PartName    string  `json:"partName"`
	Unit        string  `json:"unit"`
	UsedQty     float64 `json:"usedQty"`
	ReturnedQty float64 `json:"returnedQty"`
	Notes       string  `json:"notes"`
}

type RecordMaterialsInput struct {
	Items []MaterialRecordItem `json:"items"`
}

type RecordMaterialsResult struct {
	Detail           *OrderDetail `json:"detail"`
	PendingApprovals []string     `json:"pendingApprovals"`
}

// RecordMaterials strictly enforces material conservation:
// authorized_qty + approved_extra_qty = used_qty + returned_qty + remaining_qty.
// If requested used_qty + returned_qty exceeds (authorized_qty + approved_extra_qty),
// the booked used_qty is capped at available quota and the excess is saved in pending_extra_qty
// with approval_status = 'pending_approval' so conservation holds at every instant.
func (s *Service) RecordMaterials(ctx context.Context, user *auth.User, taskID string, in RecordMaterialsInput) (*RecordMaterialsResult, error) {
	if len(in.Items) == 0 {
		return nil, fmt.Errorf("%w: items cannot be empty", ErrValidation)
	}
	var orderID, status string
	err := s.db.QueryRowContext(ctx, `SELECT order_id, status FROM order_tasks WHERE id = ?`, taskID).Scan(&orderID, &status)
	if err == sql.ErrNoRows {
		return nil, ErrNotFound
	}
	if err != nil {
		return nil, err
	}
	allowed, err := s.CanAccessOrder(ctx, user, orderID)
	if err != nil {
		return nil, err
	}
	if !allowed {
		return nil, ErrForbidden
	}
	if status == "completed" || status == "cancelled" {
		return nil, fmt.Errorf("%w: cannot record materials on %s task", ErrConflict, status)
	}

	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return nil, err
	}
	defer func() { _ = tx.Rollback() }()

	nowStr := nowUTC()
	pendingParts := []string{}

	for _, item := range in.Items {
		if item.UsedQty < 0 || item.ReturnedQty < 0 {
			return nil, fmt.Errorf("%w: material quantities cannot be negative", ErrValidation)
		}
		partCode := strings.TrimSpace(item.PartCode)
		if partCode == "" && item.MaterialID == "" {
			return nil, fmt.Errorf("%w: partCode or materialId is required", ErrValidation)
		}

		var matID string
		var authQty, approvedExtra float64
		var existingPartCode, existingPartName, existingUnit string
		var rowErr error
		if item.MaterialID != "" {
			rowErr = tx.QueryRowContext(ctx, `SELECT id, part_code, part_name, unit, authorized_qty, approved_extra_qty FROM material_usages WHERE id = ? AND task_id = ?`,
				item.MaterialID, taskID).Scan(&matID, &existingPartCode, &existingPartName, &existingUnit, &authQty, &approvedExtra)
		} else {
			rowErr = tx.QueryRowContext(ctx, `SELECT id, part_code, part_name, unit, authorized_qty, approved_extra_qty FROM material_usages WHERE task_id = ? AND part_code = ?`,
				taskID, partCode).Scan(&matID, &existingPartCode, &existingPartName, &existingUnit, &authQty, &approvedExtra)
		}

		if rowErr == sql.ErrNoRows {
			// New ad-hoc material with 0 authorized quota -> entire usedQty goes to pending_approval draft
			matID = newID("mat")
			pName := strings.TrimSpace(item.PartName)
			if pName == "" {
				pName = partCode
			}
			unit := strings.TrimSpace(item.Unit)
			if unit == "" {
				unit = "件"
			}
			pendingExtra := item.UsedQty
			appStatus := "within_quota"
			if pendingExtra > 0 {
				appStatus = "pending_approval"
				pendingParts = append(pendingParts, partCode)
			}
			_, err = tx.ExecContext(ctx, `INSERT INTO material_usages(
				id, task_id, part_code, part_name, unit, authorized_qty, approved_extra_qty, pending_extra_qty,
				used_qty, returned_qty, remaining_qty, approval_status, requested_by, requested_by_name, notes, version, updated_at
			) VALUES(?,?,?,?,?,0,0,?,0,0,0,?,?,?,?,1,?)`,
				matID, taskID, partCode, pName, unit, pendingExtra, appStatus, user.UserID, user.Nickname, strings.TrimSpace(item.Notes), nowStr)
			if err != nil {
				return nil, err
			}
			continue
		}
		if rowErr != nil {
			return nil, rowErr
		}

		totalAllowed := authQty + approvedExtra
		totalRequested := item.UsedQty + item.ReturnedQty

		if totalRequested > totalAllowed+1e-9 {
			// Excess cannot be booked until approved; cap booked usage within quota and put excess into pending_extra_qty
			excess := roundQty(totalRequested - totalAllowed)
			cappedReturned := math.Min(item.ReturnedQty, totalAllowed)
			cappedUsed := roundQty(totalAllowed - cappedReturned)
			remaining := roundQty(totalAllowed - cappedUsed - cappedReturned)
			if remaining < 0 {
				remaining = 0
			}
			_, err = tx.ExecContext(ctx, `UPDATE material_usages SET
				used_qty = ?, returned_qty = ?, remaining_qty = ?, pending_extra_qty = ?,
				approval_status = 'pending_approval', requested_by = ?, requested_by_name = ?,
				notes = COALESCE(NULLIF(?, ''), notes), version = version + 1, updated_at = ?
				WHERE id = ?`,
				cappedUsed, cappedReturned, remaining, excess, user.UserID, user.Nickname, strings.TrimSpace(item.Notes), nowStr, matID)
			if err != nil {
				return nil, err
			}
			pendingParts = append(pendingParts, existingPartCode)
		} else {
			remaining := roundQty(totalAllowed - item.UsedQty - item.ReturnedQty)
			appStatus := "within_quota"
			if approvedExtra > 0 {
				appStatus = "approved"
			}
			_, err = tx.ExecContext(ctx, `UPDATE material_usages SET
				used_qty = ?, returned_qty = ?, remaining_qty = ?, pending_extra_qty = 0,
				approval_status = ?, notes = COALESCE(NULLIF(?, ''), notes), version = version + 1, updated_at = ?
				WHERE id = ?`,
				roundQty(item.UsedQty), roundQty(item.ReturnedQty), remaining, appStatus, strings.TrimSpace(item.Notes), nowStr, matID)
			if err != nil {
				return nil, err
			}
		}
	}

	payload, _ := json.Marshal(map[string]any{"items": len(in.Items), "pendingApprovals": pendingParts})
	_, _ = tx.ExecContext(ctx, `INSERT INTO order_events(id, order_id, task_id, event_type, actor_id, actor_name, payload_json, occurred_at, created_at) VALUES(?,?,?,?,?,?,?,?,?)`,
		newID("evt"), orderID, taskID, "materials.recorded", user.UserID, user.Nickname, string(payload), nowStr, nowStr)

	if err := tx.Commit(); err != nil {
		return nil, err
	}
	detail, err := s.GetOrderDetail(ctx, user, orderID)
	if err != nil {
		return nil, err
	}
	return &RecordMaterialsResult{Detail: detail, PendingApprovals: pendingParts}, nil
}

func roundQty(v float64) float64 {
	return math.Round(v*1000) / 1000
}

func (s *Service) ApproveExtraMaterial(ctx context.Context, user *auth.User, taskID, materialID string, approve bool, notes string) (*OrderDetail, error) {
	if !user.IsAdmin {
		return nil, fmt.Errorf("%w: dispatcher/admin permission required to approve extra materials", ErrForbidden)
	}
	var orderID string
	var authQty, approvedExtra, pendingExtra, usedQty, returnedQty float64
	var appStatus string
	err := s.db.QueryRowContext(ctx, `SELECT t.order_id, m.authorized_qty, m.approved_extra_qty, m.pending_extra_qty, m.used_qty, m.returned_qty, m.approval_status
		FROM material_usages m JOIN order_tasks t ON m.task_id = t.id WHERE m.id = ? AND m.task_id = ?`, materialID, taskID).
		Scan(&orderID, &authQty, &approvedExtra, &pendingExtra, &usedQty, &returnedQty, &appStatus)
	if err == sql.ErrNoRows {
		return nil, ErrNotFound
	}
	if err != nil {
		return nil, err
	}
	if appStatus != "pending_approval" || pendingExtra <= 0 {
		return nil, fmt.Errorf("%w: material item is not awaiting approval", ErrConflict)
	}

	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return nil, err
	}
	defer func() { _ = tx.Rollback() }()

	nowStr := nowUTC()
	if approve {
		newApprovedExtra := roundQty(approvedExtra + pendingExtra)
		newUsed := roundQty(usedQty + pendingExtra)
		newRemaining := roundQty((authQty + newApprovedExtra) - newUsed - returnedQty)
		if newRemaining < 0 {
			newRemaining = 0
		}
		_, err = tx.ExecContext(ctx, `UPDATE material_usages SET
			approved_extra_qty = ?, pending_extra_qty = 0, used_qty = ?, remaining_qty = ?,
			approval_status = 'approved', approved_by = ?, approved_by_name = ?,
			notes = COALESCE(NULLIF(?, ''), notes), version = version + 1, updated_at = ? WHERE id = ?`,
			newApprovedExtra, newUsed, newRemaining, user.UserID, user.Nickname, strings.TrimSpace(notes), nowStr, materialID)
	} else {
		newRemaining := roundQty((authQty + approvedExtra) - usedQty - returnedQty)
		if newRemaining < 0 {
			newRemaining = 0
		}
		_, err = tx.ExecContext(ctx, `UPDATE material_usages SET
			pending_extra_qty = 0, remaining_qty = ?, approval_status = 'rejected',
			approved_by = ?, approved_by_name = ?,
			notes = COALESCE(NULLIF(?, ''), notes), version = version + 1, updated_at = ? WHERE id = ?`,
			newRemaining, user.UserID, user.Nickname, strings.TrimSpace(notes), nowStr, materialID)
	}
	if err != nil {
		return nil, err
	}

	evType := "material.extra_approved"
	if !approve {
		evType = "material.extra_rejected"
	}
	payload, _ := json.Marshal(map[string]any{"materialId": materialID, "extraQty": pendingExtra, "approved": approve, "notes": notes})
	_, _ = tx.ExecContext(ctx, `INSERT INTO order_events(id, order_id, task_id, event_type, actor_id, actor_name, payload_json, occurred_at, created_at) VALUES(?,?,?,?,?,?,?,?,?)`,
		newID("evt"), orderID, taskID, evType, user.UserID, user.Nickname, string(payload), nowStr, nowStr)

	if err := tx.Commit(); err != nil {
		return nil, err
	}
	return s.GetOrderDetail(ctx, user, orderID)
}

type SignoffInput struct {
	Decision      string `json:"decision"` // signed | rejected
	SignerName    string `json:"signerName"`
	SignerRole    string `json:"signerRole"`
	SignerContact string `json:"signerContact"`
	Method        string `json:"method"` // signature_pad | otp
	SignatureData string `json:"signatureData"`
	OTPCode       string `json:"otpCode"`
	RejectReason  string `json:"rejectReason"`
}

func (s *Service) SignoffTask(ctx context.Context, user *auth.User, taskID string, in SignoffInput) (*OrderDetail, error) {
	in.Decision = strings.TrimSpace(in.Decision)
	in.SignerName = strings.TrimSpace(in.SignerName)
	if in.Decision != "signed" && in.Decision != "rejected" {
		return nil, fmt.Errorf("%w: decision must be signed or rejected", ErrValidation)
	}
	if in.SignerName == "" {
		return nil, fmt.Errorf("%w: signerName is required", ErrValidation)
	}
	if in.Method == "" {
		in.Method = "signature_pad"
	}
	if in.Method != "signature_pad" && in.Method != "otp" {
		return nil, fmt.Errorf("%w: method must be signature_pad or otp", ErrValidation)
	}
	if in.Decision == "signed" {
		if in.Method == "otp" && len(strings.TrimSpace(in.OTPCode)) < 4 {
			return nil, fmt.Errorf("%w: valid 4+ digit OTP code is required", ErrValidation)
		}
		if in.Method == "signature_pad" && strings.TrimSpace(in.SignatureData) == "" {
			return nil, fmt.Errorf("%w: signatureData is required for signature_pad", ErrValidation)
		}
	}
	if in.Decision == "rejected" && strings.TrimSpace(in.RejectReason) == "" {
		return nil, fmt.Errorf("%w: rejectReason is required when customer rejects", ErrValidation)
	}

	var orderID, status, orderNo, customerName, siteName, eqCode, taskTitle, techName string
	err := s.db.QueryRowContext(ctx, `SELECT t.order_id, t.status, o.order_no, o.customer_name, o.site_name, o.equipment_code, t.title, t.primary_tech_name
		FROM order_tasks t JOIN service_orders o ON t.order_id = o.id WHERE t.id = ?`, taskID).
		Scan(&orderID, &status, &orderNo, &customerName, &siteName, &eqCode, &taskTitle, &techName)
	if err == sql.ErrNoRows {
		return nil, ErrNotFound
	}
	if err != nil {
		return nil, err
	}
	allowed, err := s.CanAccessOrder(ctx, user, orderID)
	if err != nil {
		return nil, err
	}
	if !allowed {
		return nil, ErrForbidden
	}
	if status == "completed" || status == "cancelled" {
		return nil, fmt.Errorf("%w: task is already %s", ErrConflict, status)
	}

	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return nil, err
	}
	defer func() { _ = tx.Rollback() }()

	nowStr := nowUTC()

	// Ensure a report version exists to bind the signoff to
	var reportID string
	var reportVer int
	err = tx.QueryRowContext(ctx, `SELECT id, version FROM service_reports WHERE task_id = ? ORDER BY version DESC LIMIT 1`, taskID).Scan(&reportID, &reportVer)
	if err == sql.ErrNoRows {
		reportID = newID("rep")
		reportVer = 1
		snapObj := map[string]any{
			"orderNo":       orderNo,
			"customerName":  customerName,
			"siteName":      siteName,
			"equipmentCode": eqCode,
			"taskTitle":     taskTitle,
			"technician":    techName,
			"generatedAt":   nowStr,
		}
		snapBytes, _ := json.Marshal(snapObj)
		pdfBytes, digest := pdfgen.BuildReportPDF(
			fmt.Sprintf("Field Service Report - %s (v%d)", orderNo, reportVer),
			[]string{
				"Organization: " + s.cfg.OrgName,
				"Order No: " + orderNo,
				"Customer: " + customerName,
				"Site: " + siteName,
				"Equipment: " + eqCode,
				"Technician: " + techName,
				"Generated UTC: " + nowStr,
			},
		)
		pdfPath := filepath.Join(s.cfg.ReportsDir, reportID+".pdf")
		_ = os.WriteFile(pdfPath, pdfBytes, 0o644)

		repStatus := "draft"
		if in.Decision == "signed" {
			repStatus = "signed"
		}
		_, err = tx.ExecContext(ctx, `INSERT INTO service_reports(
			id, task_id, order_id, version, parent_report_id, revision_reason, status, snapshot_json, pdf_path, sha256, generated_by, generated_by_name, generated_at
		) VALUES(?,?,?,1,'','',?,?,?,?,?,?,?)`,
			reportID, taskID, orderID, repStatus, string(snapBytes), pdfPath, digest, user.UserID, user.Nickname, nowStr)
		if err != nil {
			return nil, err
		}
	} else if err != nil {
		return nil, err
	} else if in.Decision == "signed" {
		_, _ = tx.ExecContext(ctx, `UPDATE service_reports SET status = 'signed' WHERE id = ? AND status = 'draft'`, reportID)
	}

	maskedOTP := ""
	if in.Method == "otp" {
		code := strings.TrimSpace(in.OTPCode)
		if len(code) >= 4 {
			maskedOTP = code[:2] + "**" + code[len(code)-2:]
		} else {
			maskedOTP = "****"
		}
	}

	signerSnap, _ := json.Marshal(map[string]any{
		"reportId":      reportID,
		"reportVersion": reportVer,
		"signerName":    in.SignerName,
		"signerRole":    in.SignerRole,
		"signerContact": in.SignerContact,
		"method":        in.Method,
		"decision":      in.Decision,
		"signedAt":      nowStr,
	})

	_, err = tx.ExecContext(ctx, `INSERT INTO customer_signoffs(
		id, task_id, report_id, report_version, decision, signer_name, signer_role, signer_contact,
		method, signature_data, otp_code_masked, reject_reason, snapshot_json, signed_at
	) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
		newID("sig"), taskID, reportID, reportVer, in.Decision, in.SignerName, strings.TrimSpace(in.SignerRole),
		strings.TrimSpace(in.SignerContact), in.Method, in.SignatureData, maskedOTP, strings.TrimSpace(in.RejectReason),
		string(signerSnap), nowStr)
	if err != nil {
		return nil, err
	}

	var revisitTaskID string
	if in.Decision == "rejected" {
		// Transition to revisit_required and automatically spawn linked revisit task!
		_, err = tx.ExecContext(ctx, `UPDATE order_tasks SET status = 'revisit_required', version = version + 1, updated_at = ? WHERE id = ?`, nowStr, taskID)
		if err != nil {
			return nil, err
		}
		_, err = tx.ExecContext(ctx, `UPDATE service_orders SET status = 'revisit_required', version = version + 1, updated_at = ? WHERE id = ?`, nowStr, orderID)
		if err != nil {
			return nil, err
		}

		revisitTaskID = newID("tsk")
		var revisitCount int
		_ = tx.QueryRowContext(ctx, `SELECT COUNT(1) FROM order_tasks WHERE order_id = ? AND is_revisit = 1`, orderID).Scan(&revisitCount)
		revTaskNo := fmt.Sprintf("%s-R%d", strings.Replace(orderNo, "FS-", "TSK-", 1), revisitCount+1)
		_, err = tx.ExecContext(ctx, `INSERT INTO order_tasks(
			id, order_id, task_no, title, description, status, version, parent_task_id, is_revisit, created_at, updated_at
		) VALUES(?,?,?,?,?,'draft',1,?,1,?,?)`,
			revisitTaskID, orderID, revTaskNo, taskTitle+"（返工复查）",
			"客户拒签触发返工："+strings.TrimSpace(in.RejectReason), taskID, nowStr, nowStr)
		if err != nil {
			return nil, err
		}

		payload, _ := json.Marshal(map[string]any{
			"signerName":    in.SignerName,
			"rejectReason":  strings.TrimSpace(in.RejectReason),
			"reportVersion": reportVer,
			"revisitTaskId": revisitTaskID,
		})
		_, _ = tx.ExecContext(ctx, `INSERT INTO order_events(id, order_id, task_id, event_type, actor_id, actor_name, payload_json, occurred_at, created_at) VALUES(?,?,?,?,?,?,?,?,?)`,
			newID("evt"), orderID, taskID, "customer.rejected", user.UserID, in.SignerName, string(payload), nowStr, nowStr)
	} else {
		_, err = tx.ExecContext(ctx, `UPDATE order_tasks SET status = 'pending_customer', version = version + 1, updated_at = ? WHERE id = ?`, nowStr, taskID)
		if err != nil {
			return nil, err
		}
		_, err = tx.ExecContext(ctx, `UPDATE service_orders SET status = 'pending_customer', version = version + 1, updated_at = ? WHERE id = ?`, nowStr, orderID)
		if err != nil {
			return nil, err
		}
		payload, _ := json.Marshal(map[string]any{
			"signerName":    in.SignerName,
			"method":        in.Method,
			"reportId":      reportID,
			"reportVersion": reportVer,
		})
		_, _ = tx.ExecContext(ctx, `INSERT INTO order_events(id, order_id, task_id, event_type, actor_id, actor_name, payload_json, occurred_at, created_at) VALUES(?,?,?,?,?,?,?,?,?)`,
			newID("evt"), orderID, taskID, "customer.signed", user.UserID, in.SignerName, string(payload), nowStr, nowStr)
	}

	if err := tx.Commit(); err != nil {
		return nil, err
	}
	return s.GetOrderDetail(ctx, user, orderID)
}

type CompleteInput struct {
	LeaveAt         string `json:"leaveAt"`
	IsManual        bool   `json:"isManual"`
	ManualReason    string `json:"manualReason"`
	ExpectedVersion int    `json:"expectedVersion"`
}

func (s *Service) CompleteTask(ctx context.Context, user *auth.User, taskID string, in CompleteInput) (*OrderDetail, error) {
	if in.IsManual && strings.TrimSpace(in.ManualReason) == "" {
		return nil, fmt.Errorf("%w: manualReason is required for manual leave time", ErrValidation)
	}
	leaveT, err := parseTimeFlexible(in.LeaveAt)
	if err != nil {
		return nil, err
	}
	leaveStr := leaveT.Format(time.RFC3339)

	var orderID, status, arrivalAt, orderNo, customerName, siteName, eqCode, taskTitle, techName string
	var version int
	err = s.db.QueryRowContext(ctx, `SELECT t.order_id, t.status, t.version, t.arrival_at, o.order_no, o.customer_name, o.site_name, o.equipment_code, t.title, t.primary_tech_name
		FROM order_tasks t JOIN service_orders o ON t.order_id = o.id WHERE t.id = ?`, taskID).
		Scan(&orderID, &status, &version, &arrivalAt, &orderNo, &customerName, &siteName, &eqCode, &taskTitle, &techName)
	if err == sql.ErrNoRows {
		return nil, ErrNotFound
	}
	if err != nil {
		return nil, err
	}
	allowed, err := s.CanAccessOrder(ctx, user, orderID)
	if err != nil {
		return nil, err
	}
	if !allowed {
		return nil, ErrForbidden
	}
	if status == "completed" || status == "cancelled" {
		return nil, fmt.Errorf("%w: task is already %s", ErrConflict, status)
	}
	if in.ExpectedVersion > 0 && in.ExpectedVersion != version {
		return nil, fmt.Errorf("%w: version mismatch", ErrConflict)
	}
	// Invariant: leave_at >= arrival_at
	if arrivalAt != "" {
		if arrT, err := time.Parse(time.RFC3339, arrivalAt); err == nil && leaveT.Before(arrT) {
			return nil, fmt.Errorf("%w: leave_at (%s) must be >= arrival_at (%s)", ErrValidation, leaveStr, arrivalAt)
		}
	}

	// Block completion if there are pending extra material approvals
	var pendingMat int
	_ = s.db.QueryRowContext(ctx, `SELECT COUNT(1) FROM material_usages WHERE task_id = ? AND approval_status = 'pending_approval'`, taskID).Scan(&pendingMat)
	if pendingMat > 0 {
		return nil, fmt.Errorf("%w: %d material extra-quota draft(s) still awaiting approval", ErrConflict, pendingMat)
	}

	// Verify customer has signed (unless admin overrides? PRD says customer confirms before completion)
	var signedCnt int
	_ = s.db.QueryRowContext(ctx, `SELECT COUNT(1) FROM customer_signoffs WHERE task_id = ? AND decision = 'signed'`, taskID).Scan(&signedCnt)
	if signedCnt == 0 {
		return nil, fmt.Errorf("%w: customer sign-off is required before completing task", ErrConflict)
	}

	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return nil, err
	}
	defer func() { _ = tx.Rollback() }()

	nowStr := nowUTC()
	isMan := 0
	if in.IsManual {
		isMan = 1
	}
	_, err = tx.ExecContext(ctx, `UPDATE order_tasks SET status = 'completed', leave_at = ?, version = version + 1, updated_at = ? WHERE id = ?`,
		leaveStr, nowStr, taskID)
	if err != nil {
		return nil, err
	}
	_, err = tx.ExecContext(ctx, `UPDATE service_orders SET status = 'completed', version = version + 1, updated_at = ? WHERE id = ?`, nowStr, orderID)
	if err != nil {
		return nil, err
	}

	_, _ = tx.ExecContext(ctx, `INSERT INTO time_logs(id, task_id, log_type, logged_at, is_manual, manual_reason, trust_level, fallback_method, actor_id, actor_name, created_at)
		VALUES(?,?,'leave',?,?,?,'high','none',?,?,?)`,
		newID("tl"), taskID, leaveStr, isMan, strings.TrimSpace(in.ManualReason), user.UserID, user.Nickname, nowStr)

	// Ensure finalized PDF report snapshot exists
	var repID string
	var repVer int
	err = tx.QueryRowContext(ctx, `SELECT id, version FROM service_reports WHERE task_id = ? ORDER BY version DESC LIMIT 1`, taskID).Scan(&repID, &repVer)
	if err == sql.ErrNoRows {
		repID = newID("rep")
		repVer = 1
		snapBytes, _ := json.Marshal(map[string]any{
			"orderNo":       orderNo,
			"customerName":  customerName,
			"siteName":      siteName,
			"equipmentCode": eqCode,
			"taskTitle":     taskTitle,
			"technician":    techName,
			"completedAt":   leaveStr,
		})
		pdfBytes, digest := pdfgen.BuildReportPDF(
			fmt.Sprintf("Field Service Report - %s (v%d)", orderNo, repVer),
			[]string{
				"Organization: " + s.cfg.OrgName,
				"Order No: " + orderNo,
				"Customer: " + customerName,
				"Site: " + siteName,
				"Equipment: " + eqCode,
				"Technician: " + techName,
				"Completed UTC: " + leaveStr,
			},
		)
		pdfPath := filepath.Join(s.cfg.ReportsDir, repID+".pdf")
		_ = os.WriteFile(pdfPath, pdfBytes, 0o644)
		_, _ = tx.ExecContext(ctx, `INSERT INTO service_reports(
			id, task_id, order_id, version, parent_report_id, revision_reason, status, snapshot_json, pdf_path, sha256, generated_by, generated_by_name, generated_at
		) VALUES(?,?,?,1,'','','signed',?,?,?,?,?,?)`,
			repID, taskID, orderID, string(snapBytes), pdfPath, digest, user.UserID, user.Nickname, nowStr)
	} else {
		_, _ = tx.ExecContext(ctx, `UPDATE service_reports SET status = 'signed' WHERE id = ?`, repID)
	}

	payload, _ := json.Marshal(map[string]any{"leaveAt": leaveStr, "reportId": repID, "reportVersion": repVer})
	_, _ = tx.ExecContext(ctx, `INSERT INTO order_events(id, order_id, task_id, event_type, actor_id, actor_name, payload_json, occurred_at, created_at) VALUES(?,?,?,?,?,?,?,?,?)`,
		newID("evt"), orderID, taskID, "task.completed", user.UserID, user.Nickname, string(payload), leaveStr, nowStr)

	if err := tx.Commit(); err != nil {
		return nil, err
	}
	return s.GetOrderDetail(ctx, user, orderID)
}

type RevisitInput struct {
	Reason           string `json:"reason"`
	TechID           int64  `json:"techId"`
	TechName         string `json:"techName"`
	ScheduledStartAt string `json:"scheduledStartAt"`
}

func (s *Service) CreateRevisit(ctx context.Context, user *auth.User, taskID string, in RevisitInput) (*OrderDetail, error) {
	if strings.TrimSpace(in.Reason) == "" {
		return nil, fmt.Errorf("%w: reason is required", ErrValidation)
	}
	var orderID, orderNo, title string
	err := s.db.QueryRowContext(ctx, `SELECT t.order_id, o.order_no, t.title FROM order_tasks t JOIN service_orders o ON t.order_id = o.id WHERE t.id = ?`, taskID).
		Scan(&orderID, &orderNo, &title)
	if err == sql.ErrNoRows {
		return nil, ErrNotFound
	}
	if err != nil {
		return nil, err
	}
	allowed, err := s.CanAccessOrder(ctx, user, orderID)
	if err != nil {
		return nil, err
	}
	if !allowed {
		return nil, ErrForbidden
	}

	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return nil, err
	}
	defer func() { _ = tx.Rollback() }()

	nowStr := nowUTC()
	var revCnt int
	_ = tx.QueryRowContext(ctx, `SELECT COUNT(1) FROM order_tasks WHERE order_id = ? AND is_revisit = 1`, orderID).Scan(&revCnt)
	newTaskID := newID("tsk")
	newTaskNo := fmt.Sprintf("%s-R%d", strings.Replace(orderNo, "FS-", "TSK-", 1), revCnt+1)
	newStatus := "draft"
	if in.TechID > 0 && strings.TrimSpace(in.TechName) != "" {
		newStatus = "assigned"
	}

	_, err = tx.ExecContext(ctx, `UPDATE order_tasks SET status = 'revisit_required', version = version + 1, updated_at = ? WHERE id = ? AND status != 'completed'`, nowStr, taskID)
	if err != nil {
		return nil, err
	}
	_, err = tx.ExecContext(ctx, `INSERT INTO order_tasks(
		id, order_id, task_no, title, description, status, version, primary_tech_id, primary_tech_name, scheduled_start_at, parent_task_id, is_revisit, created_at, updated_at
	) VALUES(?,?,?,?,?,?,1,?,?,?,?,1,?,?)`,
		newTaskID, orderID, newTaskNo, title+"（返工）", strings.TrimSpace(in.Reason), newStatus,
		in.TechID, strings.TrimSpace(in.TechName), in.ScheduledStartAt, taskID, nowStr, nowStr)
	if err != nil {
		return nil, err
	}
	if newStatus == "assigned" {
		_, _ = tx.ExecContext(ctx, `INSERT INTO assignments(id, task_id, order_id, tech_id, tech_name, role, active, assigned_by, assigned_by_name, reassign_reason, assigned_at, ended_at)
			VALUES(?,?,?,?,?,'primary',1,?,?,?,?, '')`,
			newID("asg"), newTaskID, orderID, in.TechID, strings.TrimSpace(in.TechName), user.UserID, user.Nickname, strings.TrimSpace(in.Reason), nowStr)
	}

	_, _ = tx.ExecContext(ctx, `UPDATE service_orders SET status = 'revisit_required', version = version + 1, updated_at = ? WHERE id = ?`, nowStr, orderID)
	payload, _ := json.Marshal(map[string]any{"parentTaskId": taskID, "revisitTaskId": newTaskID, "reason": strings.TrimSpace(in.Reason)})
	_, _ = tx.ExecContext(ctx, `INSERT INTO order_events(id, order_id, task_id, event_type, actor_id, actor_name, payload_json, occurred_at, created_at) VALUES(?,?,?,?,?,?,?,?,?)`,
		newID("evt"), orderID, newTaskID, "task.revisit_created", user.UserID, user.Nickname, string(payload), nowStr, nowStr)

	if err := tx.Commit(); err != nil {
		return nil, err
	}
	return s.GetOrderDetail(ctx, user, orderID)
}

func (s *Service) CancelTask(ctx context.Context, user *auth.User, taskID, reason string) (*OrderDetail, error) {
	if strings.TrimSpace(reason) == "" {
		return nil, fmt.Errorf("%w: cancel reason is required", ErrValidation)
	}
	var orderID, status string
	err := s.db.QueryRowContext(ctx, `SELECT order_id, status FROM order_tasks WHERE id = ?`, taskID).Scan(&orderID, &status)
	if err == sql.ErrNoRows {
		return nil, ErrNotFound
	}
	if err != nil {
		return nil, err
	}
	allowed, err := s.CanAccessOrder(ctx, user, orderID)
	if err != nil {
		return nil, err
	}
	if !allowed {
		return nil, ErrForbidden
	}
	if status == "completed" {
		return nil, fmt.Errorf("%w: cannot cancel completed task", ErrConflict)
	}

	nowStr := nowUTC()
	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return nil, err
	}
	defer func() { _ = tx.Rollback() }()

	_, _ = tx.ExecContext(ctx, `UPDATE order_tasks SET status = 'cancelled', cancel_reason = ?, version = version + 1, updated_at = ? WHERE id = ?`, strings.TrimSpace(reason), nowStr, taskID)
	_, _ = tx.ExecContext(ctx, `UPDATE service_orders SET status = 'cancelled', version = version + 1, updated_at = ? WHERE id = ?`, nowStr, orderID)
	_, _ = tx.ExecContext(ctx, `UPDATE assignments SET active = 0, ended_at = ? WHERE task_id = ? AND active = 1`, nowStr, taskID)
	payload, _ := json.Marshal(map[string]any{"reason": strings.TrimSpace(reason)})
	_, _ = tx.ExecContext(ctx, `INSERT INTO order_events(id, order_id, task_id, event_type, actor_id, actor_name, payload_json, occurred_at, created_at) VALUES(?,?,?,?,?,?,?,?,?)`,
		newID("evt"), orderID, taskID, "task.cancelled", user.UserID, user.Nickname, string(payload), nowStr, nowStr)
	if err := tx.Commit(); err != nil {
		return nil, err
	}
	return s.GetOrderDetail(ctx, user, orderID)
}

func (s *Service) MuteSLA(ctx context.Context, user *auth.User, taskID string, hours int) (*OrderDetail, error) {
	if hours <= 0 || hours > 168 {
		hours = 4
	}
	var orderID string
	err := s.db.QueryRowContext(ctx, `SELECT order_id FROM order_tasks WHERE id = ?`, taskID).Scan(&orderID)
	if err == sql.ErrNoRows {
		return nil, ErrNotFound
	}
	if err != nil {
		return nil, err
	}
	allowed, err := s.CanAccessOrder(ctx, user, orderID)
	if err != nil {
		return nil, err
	}
	if !allowed {
		return nil, ErrForbidden
	}
	until := time.Now().UTC().Add(time.Duration(hours) * time.Hour).Format(time.RFC3339)
	nowStr := nowUTC()
	_, err = s.db.ExecContext(ctx, `UPDATE order_tasks SET sla_muted_until = ?, updated_at = ? WHERE id = ?`, until, nowStr, taskID)
	if err != nil {
		return nil, err
	}
	payload, _ := json.Marshal(map[string]any{"mutedUntil": until, "hours": hours})
	_, _ = s.db.ExecContext(ctx, `INSERT INTO order_events(id, order_id, task_id, event_type, actor_id, actor_name, payload_json, occurred_at, created_at) VALUES(?,?,?,?,?,?,?,?,?)`,
		newID("evt"), orderID, taskID, "sla.muted", user.UserID, user.Nickname, string(payload), nowStr, nowStr)
	return s.GetOrderDetail(ctx, user, orderID)
}

func (s *Service) ListReports(ctx context.Context, user *auth.User) ([]ServiceReport, error) {
	query := `SELECT r.id, r.task_id, r.order_id, o.order_no, o.customer_name, o.site_name, o.equipment_code,
		r.version, r.parent_report_id, r.revision_reason, r.status, r.snapshot_json, r.sha256, r.generated_by, r.generated_by_name, r.generated_at
		FROM service_reports r JOIN service_orders o ON r.order_id = o.id`
	var args []any
	if user != nil && !user.IsAdmin {
		query += ` WHERE (o.created_by = ? OR o.project_owner_id = ? OR EXISTS (SELECT 1 FROM assignments a WHERE a.order_id = o.id AND a.tech_id = ?))`
		args = append(args, user.UserID, user.UserID, user.UserID)
	}
	query += ` ORDER BY r.generated_at DESC, r.version DESC`

	rows, err := s.db.QueryContext(ctx, query, args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	out := []ServiceReport{}
	for rows.Next() {
		var r ServiceReport
		if err := rows.Scan(&r.ID, &r.TaskID, &r.OrderID, &r.OrderNo, &r.CustomerName, &r.SiteName, &r.EquipmentCode,
			&r.Version, &r.ParentReportID, &r.RevisionReason, &r.Status, &r.SnapshotJSON, &r.SHA256, &r.GeneratedBy, &r.GeneratedByName, &r.GeneratedAt); err != nil {
			return nil, err
		}
		out = append(out, r)
	}
	return out, nil
}

func (s *Service) GetReport(ctx context.Context, user *auth.User, reportID string) (*ServiceReport, []byte, error) {
	var r ServiceReport
	var pdfPath string
	err := s.db.QueryRowContext(ctx, `SELECT r.id, r.task_id, r.order_id, o.order_no, o.customer_name, o.site_name, o.equipment_code,
		r.version, r.parent_report_id, r.revision_reason, r.status, r.snapshot_json, r.pdf_path, r.sha256, r.generated_by, r.generated_by_name, r.generated_at
		FROM service_reports r JOIN service_orders o ON r.order_id = o.id WHERE r.id = ?`, reportID).
		Scan(&r.ID, &r.TaskID, &r.OrderID, &r.OrderNo, &r.CustomerName, &r.SiteName, &r.EquipmentCode,
			&r.Version, &r.ParentReportID, &r.RevisionReason, &r.Status, &r.SnapshotJSON, &pdfPath, &r.SHA256, &r.GeneratedBy, &r.GeneratedByName, &r.GeneratedAt)
	if err == sql.ErrNoRows {
		return nil, nil, ErrNotFound
	}
	if err != nil {
		return nil, nil, err
	}
	if user != nil {
		allowed, err := s.CanAccessOrder(ctx, user, r.OrderID)
		if err != nil {
			return nil, nil, err
		}
		if !allowed {
			return nil, nil, ErrForbidden
		}
	}

	var pdfBytes []byte
	if pdfPath != "" {
		pdfBytes, _ = os.ReadFile(pdfPath)
	}
	if len(pdfBytes) == 0 {
		// Deterministically regenerate PDF from immutable snapshot if seeded without file on disk
		pdfBytes, _ = pdfgen.BuildReportPDF(
			fmt.Sprintf("Field Service Report - %s (v%d)", r.OrderNo, r.Version),
			[]string{
				"Organization: " + s.cfg.OrgName,
				"Report ID: " + r.ID,
				"Order No: " + r.OrderNo,
				"Customer: " + r.CustomerName,
				"Site: " + r.SiteName,
				"Equipment: " + r.EquipmentCode,
				"Status: " + r.Status,
				"Revision Reason: " + r.RevisionReason,
				"Generated UTC: " + r.GeneratedAt,
				"SHA-256: " + r.SHA256,
			},
		)
	}
	return &r, pdfBytes, nil
}

func (s *Service) ReviseReport(ctx context.Context, user *auth.User, reportID, reason, summary string) (*ServiceReport, error) {
	if strings.TrimSpace(reason) == "" {
		return nil, fmt.Errorf("%w: revisionReason is required", ErrValidation)
	}
	var old ServiceReport
	err := s.db.QueryRowContext(ctx, `SELECT r.id, r.task_id, r.order_id, o.order_no, o.customer_name, o.site_name, o.equipment_code, r.version, r.status, r.snapshot_json
		FROM service_reports r JOIN service_orders o ON r.order_id = o.id WHERE r.id = ?`, reportID).
		Scan(&old.ID, &old.TaskID, &old.OrderID, &old.OrderNo, &old.CustomerName, &old.SiteName, &old.EquipmentCode, &old.Version, &old.Status, &old.SnapshotJSON)
	if err == sql.ErrNoRows {
		return nil, ErrNotFound
	}
	if err != nil {
		return nil, err
	}
	allowed, err := s.CanAccessOrder(ctx, user, old.OrderID)
	if err != nil {
		return nil, err
	}
	if !allowed {
		return nil, ErrForbidden
	}

	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return nil, err
	}
	defer func() { _ = tx.Rollback() }()

	var maxVer int
	_ = tx.QueryRowContext(ctx, `SELECT COALESCE(MAX(version), 0) FROM service_reports WHERE task_id = ?`, old.TaskID).Scan(&maxVer)
	nextVer := maxVer + 1
	newRepID := newID("rep")
	nowStr := nowUTC()

	// Mark prior active versions superseded (old report rows remain immutable!)
	_, err = tx.ExecContext(ctx, `UPDATE service_reports SET status = 'superseded' WHERE task_id = ? AND status != 'superseded'`, old.TaskID)
	if err != nil {
		return nil, err
	}

	snap := map[string]any{}
	_ = json.Unmarshal([]byte(old.SnapshotJSON), &snap)
	snap["version"] = nextVer
	snap["revisionReason"] = strings.TrimSpace(reason)
	if strings.TrimSpace(summary) != "" {
		snap["summary"] = strings.TrimSpace(summary)
	}
	snap["revisedBy"] = user.Nickname
	snap["revisedAt"] = nowStr
	snapBytes, _ := json.Marshal(snap)

	pdfBytes, digest := pdfgen.BuildReportPDF(
		fmt.Sprintf("Field Service Report - %s (Revision v%d)", old.OrderNo, nextVer),
		[]string{
			"Organization: " + s.cfg.OrgName,
			"Order No: " + old.OrderNo,
			"Customer: " + old.CustomerName,
			"Site: " + old.SiteName,
			"Equipment: " + old.EquipmentCode,
			"Parent Report: " + old.ID,
			"Revision Reason: " + strings.TrimSpace(reason),
			"Revised By: " + user.Nickname,
			"Revised UTC: " + nowStr,
		},
	)
	pdfPath := filepath.Join(s.cfg.ReportsDir, newRepID+".pdf")
	_ = os.WriteFile(pdfPath, pdfBytes, 0o644)

	_, err = tx.ExecContext(ctx, `INSERT INTO service_reports(
		id, task_id, order_id, version, parent_report_id, revision_reason, status, snapshot_json, pdf_path, sha256, generated_by, generated_by_name, generated_at
	) VALUES(?,?,?,?,?,?,'signed',?,?,?,?,?,?)`,
		newRepID, old.TaskID, old.OrderID, nextVer, old.ID, strings.TrimSpace(reason), string(snapBytes), pdfPath, digest, user.UserID, user.Nickname, nowStr)
	if err != nil {
		return nil, err
	}

	payload, _ := json.Marshal(map[string]any{"parentReportId": old.ID, "newReportId": newRepID, "version": nextVer, "reason": strings.TrimSpace(reason)})
	_, _ = tx.ExecContext(ctx, `INSERT INTO order_events(id, order_id, task_id, event_type, actor_id, actor_name, payload_json, occurred_at, created_at) VALUES(?,?,?,?,?,?,?,?,?)`,
		newID("evt"), old.OrderID, old.TaskID, "report.revised", user.UserID, user.Nickname, string(payload), nowStr, nowStr)

	if err := tx.Commit(); err != nil {
		return nil, err
	}

	rep, _, err := s.GetReport(ctx, user, newRepID)
	return rep, err
}

func (s *Service) GetDashboard(ctx context.Context, user *auth.User) (*DashboardData, error) {
	d := &DashboardData{
		StatusBreakdown: map[string]int{},
		OutboxRecent:    []OutboxItem{},
	}
	var scopeSQL string
	var args []any
	if user != nil && !user.IsAdmin {
		scopeSQL = ` WHERE (o.created_by = ? OR o.project_owner_id = ? OR EXISTS (SELECT 1 FROM assignments a WHERE a.order_id = o.id AND a.tech_id = ?))`
		args = append(args, user.UserID, user.UserID, user.UserID)
	}

	now := time.Now().UTC()
	rows, err := s.db.QueryContext(ctx, `SELECT o.status, o.sla_due_at FROM service_orders o`+scopeSQL, args...)
	if err != nil {
		return nil, err
	}
	for rows.Next() {
		var st, dueStr string
		if err := rows.Scan(&st, &dueStr); err == nil {
			d.TotalOrders++
			d.StatusBreakdown[st]++
			switch st {
			case "assigned", "en_route", "on_site", "working":
				d.InProgressOrders++
			case "pending_customer":
				d.PendingCustomerCnt++
			case "completed":
				d.CompletedOrders++
			case "revisit_required":
				d.RevisitRequiredCnt++
			}
			if st != "completed" && st != "cancelled" {
				if due, err := time.Parse(time.RFC3339, dueStr); err == nil && now.After(due) {
					d.OverdueSLACount++
				}
			}
		}
	}
	rows.Close()

	_ = s.db.QueryRowContext(ctx, `SELECT COUNT(1) FROM material_usages WHERE approval_status = 'pending_approval'`).Scan(&d.PendingExtraMatCnt)
	_ = s.db.QueryRowContext(ctx, `SELECT COUNT(1) FROM order_tasks WHERE checkin_trust = 'low'`).Scan(&d.LowTrustCheckins)

	oRows, err := s.db.QueryContext(ctx, `SELECT id, topic, title, body, status, created_at FROM outbox_events ORDER BY created_at DESC LIMIT 8`)
	if err == nil {
		for oRows.Next() {
			var item OutboxItem
			if err := oRows.Scan(&item.ID, &item.Topic, &item.Title, &item.Body, &item.Status, &item.CreatedAt); err == nil {
				d.OutboxRecent = append(d.OutboxRecent, item)
			}
		}
		oRows.Close()
	}

	return d, nil
}

func (s *Service) GetSLAMetrics(ctx context.Context, user *auth.User, customer, site, from, to string) (*SLAMetrics, error) {
	var where []string
	var args []any
	if user != nil && !user.IsAdmin {
		where = append(where, `(o.created_by = ? OR o.project_owner_id = ? OR EXISTS (SELECT 1 FROM assignments a WHERE a.order_id = o.id AND a.tech_id = ?))`)
		args = append(args, user.UserID, user.UserID, user.UserID)
	}
	if strings.TrimSpace(customer) != "" {
		where = append(where, `LOWER(o.customer_name) LIKE ?`)
		args = append(args, "%"+strings.ToLower(strings.TrimSpace(customer))+"%")
	}
	if strings.TrimSpace(site) != "" {
		where = append(where, `LOWER(o.site_name) LIKE ?`)
		args = append(args, "%"+strings.ToLower(strings.TrimSpace(site))+"%")
	}
	if strings.TrimSpace(from) != "" {
		where = append(where, `o.created_at >= ?`)
		args = append(args, from)
	}
	if strings.TrimSpace(to) != "" {
		where = append(where, `o.created_at <= ?`)
		args = append(args, to)
	}
	whereSQL := ""
	if len(where) > 0 {
		whereSQL = " WHERE " + strings.Join(where, " AND ")
	}

	rows, err := s.db.QueryContext(ctx, `SELECT o.id, o.order_no, o.title, o.customer_name, o.site_name, o.equipment_code,
		o.status, o.sla_due_at, o.project_owner_name, o.created_at,
		t.id, t.primary_tech_name, t.arrival_at, t.leave_at, t.sla_escalated_at, t.sla_muted_until,
		(SELECT MIN(a.assigned_at) FROM assignments a WHERE a.order_id = o.id),
		(SELECT COUNT(1) FROM order_tasks rt WHERE rt.order_id = o.id AND rt.is_revisit = 1)
		FROM service_orders o
		JOIN order_tasks t ON t.order_id = o.id AND t.is_revisit = 0`+whereSQL+` ORDER BY o.sla_due_at ASC`, args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	now := time.Now().UTC()
	var respSum, arrSum, resSum float64
	var respCnt, arrCnt, resCnt int
	var totalOrders, repeatOrders, completedOrders, ftfOrders, compliantOrders int
	overdueItems := []SLAOverdueRow{}

	for rows.Next() {
		var orderID, orderNo, title, cust, stName, eq, st, dueStr, ownerName, createdStr string
		var taskID, techName, arrStr, leaveStr, escStr, muteStr string
		var firstAssign sql.NullString
		var revCnt int
		if err := rows.Scan(&orderID, &orderNo, &title, &cust, &stName, &eq, &st, &dueStr, &ownerName, &createdStr,
			&taskID, &techName, &arrStr, &leaveStr, &escStr, &muteStr, &firstAssign, &revCnt); err != nil {
			return nil, err
		}
		totalOrders++
		if revCnt > 0 {
			repeatOrders++
		}
		createdT, _ := time.Parse(time.RFC3339, createdStr)
		dueT, _ := time.Parse(time.RFC3339, dueStr)

		if firstAssign.Valid && firstAssign.String != "" {
			if ft, err := time.Parse(time.RFC3339, firstAssign.String); err == nil && !ft.Before(createdT) {
				respSum += ft.Sub(createdT).Minutes()
				respCnt++
			}
		}
		if arrStr != "" {
			if at, err := time.Parse(time.RFC3339, arrStr); err == nil && !at.Before(createdT) {
				arrSum += at.Sub(createdT).Minutes()
				arrCnt++
			}
		}
		if st == "completed" {
			completedOrders++
			if revCnt == 0 {
				ftfOrders++
			}
			if leaveStr != "" {
				if lt, err := time.Parse(time.RFC3339, leaveStr); err == nil {
					if !lt.Before(createdT) {
						resSum += lt.Sub(createdT).Minutes()
						resCnt++
					}
					if !lt.After(dueT) {
						compliantOrders++
					}
				}
			}
		} else if st != "cancelled" {
			if now.After(dueT) {
				isMuted := false
				if muteStr != "" {
					if mt, err := time.Parse(time.RFC3339, muteStr); err == nil && mt.After(now) {
						isMuted = true
					}
				}
				overdueItems = append(overdueItems, SLAOverdueRow{
					OrderID:          orderID,
					OrderNo:          orderNo,
					TaskID:           taskID,
					Title:            title,
					CustomerName:     cust,
					SiteName:         stName,
					EquipmentCode:    eq,
					Status:           st,
					PrimaryTechName:  techName,
					ProjectOwnerName: ownerName,
					SLADueAt:         dueStr,
					OverdueMinutes:   int(math.Ceil(now.Sub(dueT).Minutes())),
					EscalatedAt:      escStr,
					MutedUntil:       muteStr,
					IsMuted:          isMuted,
				})
			} else {
				compliantOrders++
			}
		}
	}

	m := &SLAMetrics{
		TotalEvaluated: totalOrders,
		OverdueCount:   len(overdueItems),
		OverdueItems:   overdueItems,
	}
	if respCnt > 0 {
		m.AvgFirstResponseMinutes = math.Round((respSum/float64(respCnt))*10) / 10
	}
	if arrCnt > 0 {
		m.AvgArrivalMinutes = math.Round((arrSum/float64(arrCnt))*10) / 10
	}
	if resCnt > 0 {
		m.AvgResolutionMinutes = math.Round((resSum/float64(resCnt))*10) / 10
	}
	if completedOrders > 0 {
		m.FirstTimeFixRate = math.Round((float64(ftfOrders)/float64(completedOrders))*1000) / 10
	}
	if totalOrders > 0 {
		m.RepeatVisitRate = math.Round((float64(repeatOrders)/float64(totalOrders))*1000) / 10
		m.SLAComplianceRate = math.Round((float64(compliantOrders)/float64(totalOrders))*1000) / 10
	}
	return m, nil
}

// Validate & store attachment with strict magic-byte, extension, and size validation
func detectAllowedMime(filename string, data []byte) (string, bool) {
	ext := strings.ToLower(filepath.Ext(filename))
	switch ext {
	case ".png":
		if len(data) >= 8 && bytes.Equal(data[:8], []byte{0x89, 'P', 'N', 'G', '\r', '\n', 0x1a, '\n'}) {
			return "image/png", true
		}
	case ".jpg", ".jpeg":
		if len(data) >= 3 && data[0] == 0xff && data[1] == 0xd8 && data[2] == 0xff {
			return "image/jpeg", true
		}
	case ".webp":
		if len(data) >= 12 && string(data[:4]) == "RIFF" && string(data[8:12]) == "WEBP" {
			return "image/webp", true
		}
	case ".pdf":
		if len(data) >= 5 && string(data[:5]) == "%PDF-" {
			return "application/pdf", true
		}
	}
	return "", false
}

func (s *Service) UploadAttachment(ctx context.Context, user *auth.User, taskID, category, filename string, data []byte) (*Attachment, error) {
	maxBytes := s.cfg.MaxUploadMB * 1024 * 1024
	if int64(len(data)) == 0 || int64(len(data)) > maxBytes {
		return nil, fmt.Errorf("%w: file size must be between 1 byte and %d MB", ErrValidation, s.cfg.MaxUploadMB)
	}
	mimeType, ok := detectAllowedMime(filename, data)
	if !ok {
		return nil, fmt.Errorf("%w: unsupported file type or magic-byte mismatch (allowed: png, jpg, webp, pdf)", ErrValidation)
	}

	var orderID string
	err := s.db.QueryRowContext(ctx, `SELECT order_id FROM order_tasks WHERE id = ?`, taskID).Scan(&orderID)
	if err == sql.ErrNoRows {
		return nil, ErrNotFound
	}
	if err != nil {
		return nil, err
	}
	allowed, err := s.CanAccessOrder(ctx, user, orderID)
	if err != nil {
		return nil, err
	}
	if !allowed {
		return nil, ErrForbidden
	}

	switch category {
	case "before_photo", "after_photo", "checkin_fallback", "evidence", "document":
	default:
		category = "evidence"
	}

	attID := newID("att")
	ext := strings.ToLower(filepath.Ext(filename))
	storagePath := filepath.Join(s.cfg.AttachmentsDir, attID+ext)
	if err := os.WriteFile(storagePath, data, 0o644); err != nil {
		return nil, err
	}
	sum := sha256.Sum256(data)
	digest := hex.EncodeToString(sum[:])
	nowStr := nowUTC()

	_, err = s.db.ExecContext(ctx, `INSERT INTO attachments(
		id, order_id, task_id, category, filename, mime_type, size_bytes, sha256, storage_path, uploaded_by, uploaded_by_name, uploaded_at
	) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)`,
		attID, orderID, taskID, category, filepath.Base(filename), mimeType, int64(len(data)), digest, storagePath, user.UserID, user.Nickname, nowStr)
	if err != nil {
		_ = os.Remove(storagePath)
		return nil, err
	}

	return &Attachment{
		ID:             attID,
		OrderID:        orderID,
		TaskID:         taskID,
		Category:       category,
		Filename:       filepath.Base(filename),
		MimeType:       mimeType,
		SizeBytes:      int64(len(data)),
		SHA256:         digest,
		UploadedBy:     user.UserID,
		UploadedByName: user.Nickname,
		UploadedAt:     nowStr,
	}, nil
}

// DownloadAttachment enforces secondary authorization check against order scope on every download!
func (s *Service) DownloadAttachment(ctx context.Context, user *auth.User, attachmentID string) (*Attachment, []byte, error) {
	var att Attachment
	var storagePath string
	err := s.db.QueryRowContext(ctx, `SELECT id, order_id, task_id, category, filename, mime_type, size_bytes, sha256, storage_path, uploaded_by, uploaded_by_name, uploaded_at
		FROM attachments WHERE id = ?`, attachmentID).
		Scan(&att.ID, &att.OrderID, &att.TaskID, &att.Category, &att.Filename, &att.MimeType, &att.SizeBytes, &att.SHA256, &storagePath, &att.UploadedBy, &att.UploadedByName, &att.UploadedAt)
	if err == sql.ErrNoRows {
		return nil, nil, ErrNotFound
	}
	if err != nil {
		return nil, nil, err
	}

	// Secondary scope check
	allowed, err := s.CanAccessOrder(ctx, user, att.OrderID)
	if err != nil {
		return nil, nil, err
	}
	if !allowed {
		return nil, nil, ErrForbidden
	}

	data, err := os.ReadFile(storagePath)
	if err != nil {
		return nil, nil, ErrNotFound
	}
	return &att, data, nil
}

// Share Links (default disabled; strictly scoped to single task/order; expiry enforced)
func (s *Service) CreateOrUpdateShareLink(ctx context.Context, user *auth.User, taskID string, enabled bool, expireHours int) (*ShareLink, error) {
	if expireHours <= 0 || expireHours > 720 {
		expireHours = 72
	}
	var orderID string
	err := s.db.QueryRowContext(ctx, `SELECT order_id FROM order_tasks WHERE id = ?`, taskID).Scan(&orderID)
	if err == sql.ErrNoRows {
		return nil, ErrNotFound
	}
	if err != nil {
		return nil, err
	}
	allowed, err := s.CanAccessOrder(ctx, user, orderID)
	if err != nil {
		return nil, err
	}
	if !allowed {
		return nil, ErrForbidden
	}

	var raw [16]byte
	_, _ = rand.Read(raw[:])
	token := "fs_" + hex.EncodeToString(raw[:])
	now := time.Now().UTC()
	exp := now.Add(time.Duration(expireHours) * time.Hour).Format(time.RFC3339)
	enInt := 0
	if enabled {
		enInt = 1
	}

	_, err = s.db.ExecContext(ctx, `INSERT INTO share_links(token, order_id, task_id, enabled, expires_at, created_by, created_by_name, created_at)
		VALUES(?,?,?,?,?,?,?,?)`, token, orderID, taskID, enInt, exp, user.UserID, user.Nickname, now.Format(time.RFC3339))
	if err != nil {
		return nil, err
	}
	return &ShareLink{
		Token:         token,
		OrderID:       orderID,
		TaskID:        taskID,
		Enabled:       enabled,
		ExpiresAt:     exp,
		Expired:       false,
		CreatedByName: user.Nickname,
		CreatedAt:     now.Format(time.RFC3339),
	}, nil
}

func (s *Service) ToggleShareLink(ctx context.Context, user *auth.User, token string, enabled bool) (*ShareLink, error) {
	var sl ShareLink
	var enInt int
	err := s.db.QueryRowContext(ctx, `SELECT token, order_id, task_id, enabled, expires_at, created_by_name, created_at FROM share_links WHERE token = ?`, token).
		Scan(&sl.Token, &sl.OrderID, &sl.TaskID, &enInt, &sl.ExpiresAt, &sl.CreatedByName, &sl.CreatedAt)
	if err == sql.ErrNoRows {
		return nil, ErrNotFound
	}
	if err != nil {
		return nil, err
	}
	allowed, err := s.CanAccessOrder(ctx, user, sl.OrderID)
	if err != nil {
		return nil, err
	}
	if !allowed {
		return nil, ErrForbidden
	}
	nextInt := 0
	if enabled {
		nextInt = 1
	}
	_, err = s.db.ExecContext(ctx, `UPDATE share_links SET enabled = ? WHERE token = ?`, nextInt, token)
	if err != nil {
		return nil, err
	}
	sl.Enabled = enabled
	if exp, err := time.Parse(time.RFC3339, sl.ExpiresAt); err == nil {
		sl.Expired = time.Now().UTC().After(exp)
	}
	return &sl, nil
}

type PublicShareView struct {
	OrderNo       string            `json:"orderNo"`
	Title         string            `json:"title"`
	CustomerName  string            `json:"customerName"`
	SiteName      string            `json:"siteName"`
	EquipmentCode string            `json:"equipmentCode"`
	EquipmentName string            `json:"equipmentName"`
	Status        string            `json:"status"`
	Timezone      string            `json:"timezone"`
	Technician    string            `json:"technician"`
	DepartAt      string            `json:"departAt,omitempty"`
	ArrivalAt     string            `json:"arrivalAt,omitempty"`
	LeaveAt       string            `json:"leaveAt,omitempty"`
	Reports       []ServiceReport   `json:"reports"`
	Signoffs      []CustomerSignoff `json:"signoffs"`
	ExpiresAt     string            `json:"expiresAt"`
}

func (s *Service) GetPublicShare(ctx context.Context, token string) (*PublicShareView, error) {
	var orderID, taskID, expiresAt string
	var enabled int
	err := s.db.QueryRowContext(ctx, `SELECT order_id, task_id, enabled, expires_at FROM share_links WHERE token = ?`, token).
		Scan(&orderID, &taskID, &enabled, &expiresAt)
	if err == sql.ErrNoRows {
		return nil, ErrNotFound
	}
	if err != nil {
		return nil, err
	}
	if enabled == 0 {
		return nil, fmt.Errorf("%w: share link is disabled", ErrForbidden)
	}
	if exp, err := time.Parse(time.RFC3339, expiresAt); err == nil && time.Now().UTC().After(exp) {
		return nil, fmt.Errorf("%w: share link has expired", ErrForbidden)
	}

	view := &PublicShareView{
		Reports:   []ServiceReport{},
		Signoffs:  []CustomerSignoff{},
		ExpiresAt: expiresAt,
	}
	err = s.db.QueryRowContext(ctx, `SELECT o.order_no, o.title, o.customer_name, o.site_name, o.equipment_code, o.equipment_name,
		t.status, o.timezone, t.primary_tech_name, t.depart_at, t.arrival_at, t.leave_at
		FROM order_tasks t JOIN service_orders o ON t.order_id = o.id WHERE t.id = ? AND o.id = ?`, taskID, orderID).
		Scan(&view.OrderNo, &view.Title, &view.CustomerName, &view.SiteName, &view.EquipmentCode, &view.EquipmentName,
			&view.Status, &view.Timezone, &view.Technician, &view.DepartAt, &view.ArrivalAt, &view.LeaveAt)
	if err != nil {
		return nil, ErrNotFound
	}

	rRows, err := s.db.QueryContext(ctx, `SELECT id, task_id, order_id, version, parent_report_id, revision_reason, status, snapshot_json, sha256, generated_by, generated_by_name, generated_at
		FROM service_reports WHERE task_id = ? ORDER BY version DESC`, taskID)
	if err == nil {
		for rRows.Next() {
			var r ServiceReport
			if err := rRows.Scan(&r.ID, &r.TaskID, &r.OrderID, &r.Version, &r.ParentReportID, &r.RevisionReason, &r.Status, &r.SnapshotJSON, &r.SHA256, &r.GeneratedBy, &r.GeneratedByName, &r.GeneratedAt); err == nil {
				view.Reports = append(view.Reports, r)
			}
		}
		rRows.Close()
	}

	sRows, err := s.db.QueryContext(ctx, `SELECT id, task_id, report_id, report_version, decision, signer_name, signer_role, method, otp_code_masked, reject_reason, signed_at
		FROM customer_signoffs WHERE task_id = ? ORDER BY signed_at DESC`, taskID)
	if err == nil {
		for sRows.Next() {
			var cs CustomerSignoff
			if err := sRows.Scan(&cs.ID, &cs.TaskID, &cs.ReportID, &cs.ReportVersion, &cs.Decision, &cs.SignerName, &cs.SignerRole, &cs.Method, &cs.OTPCodeMasked, &cs.RejectReason, &cs.SignedAt); err == nil {
				view.Signoffs = append(view.Signoffs, cs)
			}
		}
		sRows.Close()
	}

	return view, nil
}

// AIDraftChecklist generates read-only checklist suggestions & report summary draft from historical fault codes.
// Strictly read-only / draft-only: never checks in or signs on behalf of users.
func (s *Service) AIDraftChecklist(ctx context.Context, equipmentCode, serviceType string) map[string]any {
	eq := strings.TrimSpace(equipmentCode)
	pastFaults := []string{}
	rows, err := s.db.QueryContext(ctx, `SELECT DISTINCT a.fault_code FROM checklist_answers a
		JOIN order_tasks t ON a.task_id = t.id
		JOIN service_orders o ON t.order_id = o.id
		WHERE a.fault_code != '' AND (? = '' OR o.equipment_code = ?) LIMIT 5`, eq, eq)
	if err == nil {
		for rows.Next() {
			var fc string
			if err := rows.Scan(&fc); err == nil {
				pastFaults = append(pastFaults, fc)
			}
		}
		rows.Close()
	}
	draftItems := []TemplateChecklist{
		{Code: "LOTO", Label: "断电挂牌上锁 (LOTO) 安全核查", ItemType: "boolean", Required: true},
		{Code: "CURR", Label: "额定负载运行电流读数", ItemType: "reading", Unit: "A", Required: true},
		{Code: "TEMP", Label: "关键温升/温差检测", ItemType: "reading", Unit: "℃", Required: true},
		{Code: "PHOTO", Label: "维修前后对比照片留存", ItemType: "photo_compare", Required: false},
	}
	if len(pastFaults) > 0 {
		draftItems = append(draftItems, TemplateChecklist{
			Code: "HIST_CHK", Label: fmt.Sprintf("历史高频故障码复查 (%s)", strings.Join(pastFaults, ", ")), ItemType: "boolean", Required: true,
		})
	}
	return map[string]any{
		"mode":            "draft_only",
		"equipmentCode":   eq,
		"serviceType":     serviceType,
		"historicalFaults": pastFaults,
		"suggestedItems":  draftItems,
		"policyNotice":    "AI 仅生成检查清单草稿与排障建议，严禁替技师签到或代客户签字。",
	}
}
