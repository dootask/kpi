package httpapi

import (
	"encoding/json"
	"fmt"
	"net/http"
	"sort"
	"strconv"
	"strings"
	"time"

	"github.com/dootask/qms/internal/model"
)

type searchCandidate struct {
	entry        model.UnifiedSearchEntry
	exactBoost   int
	closedRank   int
	entityRank   int
	severityRank int
	updatedAt    string
}

func (s *Server) handleUnifiedSearch(w http.ResponseWriter, r *http.Request, u *model.User) {
	q := r.URL.Query()
	term := strings.TrimSpace(q.Get("term"))
	if term == "" {
		term = strings.TrimSpace(q.Get("q"))
	}

	limit := 10
	if raw := strings.TrimSpace(q.Get("limit")); raw != "" {
		if n, err := strconv.Atoi(raw); err == nil {
			limit = n
		}
	}
	if limit < 1 {
		limit = 1
	} else if limit > 50 {
		limit = 50
	}

	offset := 0
	if raw := strings.TrimSpace(q.Get("cursor")); raw != "" {
		if n, err := strconv.Atoi(raw); err == nil && n >= 0 {
			offset = n
		}
	}

	isEN := isEnglishAcceptLanguage(r.Header.Get("Accept-Language"))

	resp := model.UnifiedSearchResponse{
		Entries:     []model.UnifiedSearchEntry{},
		IsPaginated: false,
		Cursor:      "",
	}
	if term == "" {
		writeJSON(w, http.StatusOK, resp)
		return
	}

	likePattern := "%" + escapeSQLLike(term) + "%"
	lowerTerm := strings.ToLower(term)

	candidates := make([]searchCandidate, 0, 32)

	// 1. Search Quality Cases (q_cases)
	caseItems, err := s.searchCases(u, likePattern, lowerTerm, isEN)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "db_error", err.Error())
		return
	}
	candidates = append(candidates, caseItems...)

	// 2. Search CAPA Actions (capa_actions JOIN q_cases)
	capaItems, err := s.searchCAPAActions(u, likePattern, lowerTerm, isEN)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "db_error", err.Error())
		return
	}
	candidates = append(candidates, capaItems...)

	// 3. Search Root Cause Findings (root_cause_findings JOIN q_cases)
	rcaItems, err := s.searchRootCauses(u, likePattern, lowerTerm, isEN)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "db_error", err.Error())
		return
	}
	candidates = append(candidates, rcaItems...)

	// Deterministic ranking across pagination cursor pages
	sort.Slice(candidates, func(i, j int) bool {
		a, b := candidates[i], candidates[j]
		if a.exactBoost != b.exactBoost {
			return a.exactBoost < b.exactBoost
		}
		if a.closedRank != b.closedRank {
			return a.closedRank < b.closedRank
		}
		if a.entityRank != b.entityRank {
			return a.entityRank < b.entityRank
		}
		if a.severityRank != b.severityRank {
			return a.severityRank < b.severityRank
		}
		if a.updatedAt != b.updatedAt {
			return a.updatedAt > b.updatedAt
		}
		return a.entry.ID < b.entry.ID
	})

	if offset >= len(candidates) {
		writeJSON(w, http.StatusOK, resp)
		return
	}

	end := offset + limit
	if end < len(candidates) {
		resp.IsPaginated = true
		resp.Cursor = strconv.Itoa(end)
	} else {
		end = len(candidates)
	}

	for _, c := range candidates[offset:end] {
		resp.Entries = append(resp.Entries, c.entry)
	}
	writeJSON(w, http.StatusOK, resp)
}

func (s *Server) searchCases(u *model.User, likePattern, lowerTerm string, isEN bool) ([]searchCandidate, error) {
	scopeClause, scopeArgs := caseScopeSQL(u)
	matchedStatuses := matchCaseStatusKeywords(lowerTerm)

	matchParts := []string{
		"case_no LIKE ? ESCAPE '\\'",
		"title LIKE ? ESCAPE '\\'",
		"description LIKE ? ESCAPE '\\'",
		"product_code LIKE ? ESCAPE '\\'",
		"product_name LIKE ? ESCAPE '\\'",
		"lot_no LIKE ? ESCAPE '\\'",
		"factory_name LIKE ? ESCAPE '\\'",
		"location_found LIKE ? ESCAPE '\\'",
		"supplier_name LIKE ? ESCAPE '\\'",
		"owner_name LIKE ? ESCAPE '\\'",
		"reporter_name LIKE ? ESCAPE '\\'",
		"severity LIKE ? ESCAPE '\\'",
		"status LIKE ? ESCAPE '\\'",
	}
	args := append([]any{}, scopeArgs...)
	for range matchParts {
		args = append(args, likePattern)
	}
	if !u.IsSupplierOnly() {
		matchParts = append(matchParts, "customer_name LIKE ? ESCAPE '\\'")
		args = append(args, likePattern)
	}
	if len(matchedStatuses) > 0 {
		placeholders := make([]string, len(matchedStatuses))
		for i, st := range matchedStatuses {
			placeholders[i] = "?"
			args = append(args, st)
		}
		matchParts = append(matchParts, "status IN ("+strings.Join(placeholders, ",")+")")
	}

	query := `
		SELECT id, case_no, title, description, status, severity, product_code, product_name,
			lot_no, factory_name, supplier_name, owner_name, sla_escalated, updated_at
		FROM q_cases
		WHERE (` + scopeClause + `) AND (` + strings.Join(matchParts, " OR ") + `)
		ORDER BY updated_at DESC
		LIMIT 200`

	rows, err := s.db.Query(query, args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	out := make([]searchCandidate, 0, 16)
	for rows.Next() {
		var (
			id, caseNo, title, desc, status, severity string
			prodCode, prodName, lotNo, factory        string
			supplier, ownerName, updatedAt            string
			slaEscalated                              int
		)
		if err := rows.Scan(
			&id, &caseNo, &title, &desc, &status, &severity,
			&prodCode, &prodName, &lotNo, &factory,
			&supplier, &ownerName, &slaEscalated, &updatedAt,
		); err != nil {
			continue
		}

		tags := make([]model.UnifiedSearchTag, 0, 3)
		tags = append(tags, model.UnifiedSearchTag{
			Name: severity,
			Tone: severityTone(severity),
		})
		stLabel, stTone := caseStatusTag(status, isEN)
		tags = append(tags, model.UnifiedSearchTag{
			Name: stLabel,
			Tone: stTone,
		})
		if slaEscalated != 0 && status != model.StatusClosed && status != model.StatusRejected {
			label := "SLA 超期"
			if isEN {
				label = "SLA Overdue"
			}
			tags = append(tags, model.UnifiedSearchTag{Name: label, Tone: "danger"})
		} else {
			label := "质量单"
			if isEN {
				label = "Quality Case"
			}
			tags = append(tags, model.UnifiedSearchTag{Name: label, Tone: "muted"})
		}

		metaParts := make([]string, 0, 4)
		if prodCode != "" {
			if prodName != "" {
				metaParts = append(metaParts, prodCode+" "+prodName)
			} else {
				metaParts = append(metaParts, prodCode)
			}
		} else if prodName != "" {
			metaParts = append(metaParts, prodName)
		}
		if lotNo != "" {
			metaParts = append(metaParts, lotNo)
		}
		if factory != "" {
			metaParts = append(metaParts, factory)
		}
		if ownerName != "" {
			metaParts = append(metaParts, ownerName)
		}

		descText := joinSearchDesc(strings.Join(metaParts, " · "), desc, 160)
		exact := 1
		if strings.HasPrefix(strings.ToLower(caseNo), lowerTerm) || strings.Contains(strings.ToLower(caseNo), lowerTerm) {
			exact = 0
		}
		closed := 0
		if status == model.StatusClosed || status == model.StatusRejected {
			closed = 1
		}

		out = append(out, searchCandidate{
			entry: model.UnifiedSearchEntry{
				ID:       "case:" + id,
				Title:    caseNo + " · " + title,
				Desc:     descText,
				Activity: s.formatSearchActivity(updatedAt),
				Tags:     tags,
				Open: &model.UnifiedSearchOpen{
					Key: "home",
					Query: map[string]any{
						"case_id":    id,
						"detail_tab": "overview",
					},
				},
			},
			exactBoost:   exact,
			closedRank:   closed,
			entityRank:   0,
			severityRank: model.SeverityRank(severity),
			updatedAt:    updatedAt,
		})
	}
	return out, rows.Err()
}

func (s *Server) searchCAPAActions(u *model.User, likePattern, lowerTerm string, isEN bool) ([]searchCandidate, error) {
	scopeClause, scopeArgs := caseScopeSQLWithAlias(u, "c.")
	matchedStatuses := matchCAPAStatusKeywords(lowerTerm)
	matchedTypes := matchCAPATypeKeywords(lowerTerm)

	matchParts := []string{
		"a.action_no LIKE ? ESCAPE '\\'",
		"a.title LIKE ? ESCAPE '\\'",
		"a.description LIKE ? ESCAPE '\\'",
		"a.completion_note LIKE ? ESCAPE '\\'",
		"a.evidence_note LIKE ? ESCAPE '\\'",
		"a.owner_name LIKE ? ESCAPE '\\'",
		"a.status LIKE ? ESCAPE '\\'",
		"a.action_type LIKE ? ESCAPE '\\'",
		"c.case_no LIKE ? ESCAPE '\\'",
		"c.product_code LIKE ? ESCAPE '\\'",
		"c.lot_no LIKE ? ESCAPE '\\'",
	}
	args := append([]any{}, scopeArgs...)
	for range matchParts {
		args = append(args, likePattern)
	}
	if len(matchedStatuses) > 0 {
		placeholders := make([]string, len(matchedStatuses))
		for i, st := range matchedStatuses {
			placeholders[i] = "?"
			args = append(args, st)
		}
		matchParts = append(matchParts, "a.status IN ("+strings.Join(placeholders, ",")+")")
	}
	if len(matchedTypes) > 0 {
		placeholders := make([]string, len(matchedTypes))
		for i, tp := range matchedTypes {
			placeholders[i] = "?"
			args = append(args, tp)
		}
		matchParts = append(matchParts, "a.action_type IN ("+strings.Join(placeholders, ",")+")")
	}

	query := `
		SELECT a.id, a.case_id, c.case_no, c.severity, a.action_no, a.action_type, a.title,
			a.description, a.completion_note, a.owner_name, a.due_date, a.status, a.updated_at
		FROM capa_actions a
		JOIN q_cases c ON c.id = a.case_id
		WHERE (` + scopeClause + `) AND (` + strings.Join(matchParts, " OR ") + `)
		ORDER BY a.updated_at DESC
		LIMIT 200`

	rows, err := s.db.Query(query, args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	out := make([]searchCandidate, 0, 16)
	for rows.Next() {
		var (
			id, caseID, caseNo, severity, actionNo, actionType string
			title, desc, compNote, ownerName, dueDate          string
			status, updatedAt                                  string
		)
		if err := rows.Scan(
			&id, &caseID, &caseNo, &severity, &actionNo, &actionType, &title,
			&desc, &compNote, &ownerName, &dueDate, &status, &updatedAt,
		); err != nil {
			continue
		}

		capaLabel := "CAPA 措施"
		if isEN {
			capaLabel = "CAPA"
		}
		typeLabel, typeTone := capaTypeTag(actionType, isEN)
		stLabel, stTone := capaStatusTag(status, isEN)
		tags := []model.UnifiedSearchTag{
			{Name: capaLabel, Tone: "info"},
			{Name: typeLabel, Tone: typeTone},
			{Name: stLabel, Tone: stTone},
		}

		metaParts := []string{caseNo}
		if ownerName != "" {
			metaParts = append(metaParts, ownerName)
		}
		if dueDate != "" {
			metaParts = append(metaParts, dueDate)
		}
		body := desc
		if body == "" {
			body = compNote
		}
		descText := joinSearchDesc(strings.Join(metaParts, " · "), body, 160)

		exact := 1
		if strings.Contains(strings.ToLower(actionNo), lowerTerm) {
			exact = 0
		}
		closed := 0
		if status == model.CAPAStatusCompleted || status == model.CAPAStatusCancelled {
			closed = 1
		}

		out = append(out, searchCandidate{
			entry: model.UnifiedSearchEntry{
				ID:       "capa:" + id,
				Title:    actionNo + " · " + title,
				Desc:     descText,
				Activity: s.formatSearchActivity(updatedAt),
				Tags:     tags,
				Open: &model.UnifiedSearchOpen{
					Key: "home",
					Query: map[string]any{
						"case_id":    caseID,
						"detail_tab": "capa",
						"action_id":  id,
					},
				},
			},
			exactBoost:   exact,
			closedRank:   closed,
			entityRank:   1,
			severityRank: model.SeverityRank(severity),
			updatedAt:    updatedAt,
		})
	}
	return out, rows.Err()
}

func (s *Server) searchRootCauses(u *model.User, likePattern, lowerTerm string, isEN bool) ([]searchCandidate, error) {
	scopeClause, scopeArgs := caseScopeSQLWithAlias(u, "c.")

	matchParts := []string{
		"r.summary LIKE ? ESCAPE '\\'",
		"r.whys_json LIKE ? ESCAPE '\\'",
		"r.measurements_json LIKE ? ESCAPE '\\'",
		"r.interviews_json LIKE ? ESCAPE '\\'",
		"r.method LIKE ? ESCAPE '\\'",
		"r.category LIKE ? ESCAPE '\\'",
		"c.case_no LIKE ? ESCAPE '\\'",
		"c.product_code LIKE ? ESCAPE '\\'",
		"c.lot_no LIKE ? ESCAPE '\\'",
	}
	args := append([]any{}, scopeArgs...)
	for range matchParts {
		args = append(args, likePattern)
	}
	if strings.Contains(lowerTerm, "根因") || strings.Contains(lowerTerm, "root cause") || strings.Contains(lowerTerm, "5 why") || strings.Contains(lowerTerm, "5why") {
		matchParts = append(matchParts, "r.method = 'five_why'")
	}
	if strings.Contains(lowerTerm, "鱼骨") || strings.Contains(lowerTerm, "fishbone") {
		matchParts = append(matchParts, "r.method = 'fishbone'")
	}

	query := `
		SELECT r.id, r.case_id, c.case_no, c.title, c.status, c.severity,
			r.method, r.category, r.summary, r.whys_json, r.revision, r.is_confirmed, r.updated_at
		FROM root_cause_findings r
		JOIN q_cases c ON c.id = r.case_id
		WHERE (` + scopeClause + `) AND (` + strings.Join(matchParts, " OR ") + `)
		ORDER BY r.updated_at DESC
		LIMIT 100`

	rows, err := s.db.Query(query, args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	out := make([]searchCandidate, 0, 8)
	for rows.Next() {
		var (
			id, caseID, caseNo, caseTitle, caseStatus, severity string
			method, category, summary, whysJSON, updatedAt      string
			revision, isConfirmed                               int
		)
		if err := rows.Scan(
			&id, &caseID, &caseNo, &caseTitle, &caseStatus, &severity,
			&method, &category, &summary, &whysJSON, &revision, &isConfirmed, &updatedAt,
		); err != nil {
			continue
		}

		rcaLabel := "根因分析"
		if isEN {
			rcaLabel = "Root Cause"
		}
		methodLabel := rcaMethodLabel(method, isEN)
		confirmLabel, confirmTone := "待确认", "muted"
		if isEN {
			confirmLabel = "Draft"
		}
		if isConfirmed != 0 {
			confirmLabel, confirmTone = "已确认", "success"
			if isEN {
				confirmLabel = "Confirmed"
			}
		}
		tags := []model.UnifiedSearchTag{
			{Name: rcaLabel, Tone: "info"},
			{Name: methodLabel, Tone: "warning"},
			{Name: confirmLabel, Tone: confirmTone},
		}

		var whys []string
		_ = json.Unmarshal([]byte(whysJSON), &whys)
		whyPreview := ""
		for _, w := range whys {
			if strings.Contains(strings.ToLower(w), lowerTerm) {
				whyPreview = w
				break
			}
		}
		if whyPreview == "" && len(whys) > 0 {
			whyPreview = whys[0]
		}
		descText := joinSearchDesc(caseNo+" · "+caseTitle, whyPreview, 160)

		closed := 0
		if caseStatus == model.StatusClosed || caseStatus == model.StatusRejected {
			closed = 1
		}

		out = append(out, searchCandidate{
			entry: model.UnifiedSearchEntry{
				ID:       "rca:" + id,
				Title:    fmt.Sprintf("%s R%d · %s", caseNo, revision, summary),
				Desc:     descText,
				Activity: s.formatSearchActivity(updatedAt),
				Tags:     tags,
				Open: &model.UnifiedSearchOpen{
					Key: "home",
					Query: map[string]any{
						"case_id":    caseID,
						"detail_tab": "root_cause",
						"rca_id":     id,
					},
				},
			},
			exactBoost:   1,
			closedRank:   closed,
			entityRank:   2,
			severityRank: model.SeverityRank(severity),
			updatedAt:    updatedAt,
		})
	}
	return out, rows.Err()
}

func escapeSQLLike(s string) string {
	s = strings.ReplaceAll(s, `\`, `\\`)
	s = strings.ReplaceAll(s, `%`, `\%`)
	s = strings.ReplaceAll(s, `_`, `\_`)
	return s
}

func isEnglishAcceptLanguage(header string) bool {
	h := strings.ToLower(strings.TrimSpace(header))
	if h == "" {
		return false
	}
	first := strings.Split(h, ",")[0]
	first = strings.TrimSpace(strings.Split(first, ";")[0])
	return strings.HasPrefix(first, "en")
}

func (s *Server) formatSearchActivity(raw string) string {
	raw = strings.TrimSpace(raw)
	if raw == "" {
		return ""
	}
	if t, err := time.Parse(time.RFC3339, raw); err == nil {
		if s.cfg != nil && s.cfg.Timezone != "" {
			if loc, err := time.LoadLocation(s.cfg.Timezone); err == nil {
				t = t.In(loc)
			}
		}
		return t.Format("2006-01-02 15:04:05")
	}
	return raw
}

func joinSearchDesc(meta, body string, maxRunes int) string {
	meta = strings.TrimSpace(meta)
	body = strings.Join(strings.Fields(strings.TrimSpace(body)), " ")
	var text string
	switch {
	case meta != "" && body != "":
		text = meta + " — " + body
	case meta != "":
		text = meta
	default:
		text = body
	}
	runes := []rune(text)
	if len(runes) > maxRunes {
		return string(runes[:maxRunes-1]) + "…"
	}
	return text
}

func severityTone(sev string) string {
	switch sev {
	case model.SeverityS1:
		return "danger"
	case model.SeverityS2:
		return "warning"
	case model.SeverityS3:
		return "info"
	default:
		return "muted"
	}
}

func caseStatusTag(status string, isEN bool) (string, string) {
	switch status {
	case model.StatusNew:
		if isEN {
			return "New", "info"
		}
		return "待分诊", "info"
	case model.StatusTriaged:
		if isEN {
			return "Triaged", "info"
		}
		return "已分诊", "info"
	case model.StatusContained:
		if isEN {
			return "Contained", "warning"
		}
		return "已遏制", "warning"
	case model.StatusInvestigating:
		if isEN {
			return "Investigating", "warning"
		}
		return "调查中", "warning"
	case model.StatusActioning:
		if isEN {
			return "Actioning", "warning"
		}
		return "行动中", "warning"
	case model.StatusVerifying:
		if isEN {
			return "Verifying", "info"
		}
		return "验证中", "info"
	case model.StatusClosed:
		if isEN {
			return "Closed", "success"
		}
		return "已关闭", "success"
	case model.StatusRejected:
		if isEN {
			return "Rejected", "muted"
		}
		return "已驳回", "muted"
	case model.StatusReopened:
		if isEN {
			return "Reopened", "danger"
		}
		return "已重开", "danger"
	default:
		return status, "muted"
	}
}

func capaTypeTag(actionType string, isEN bool) (string, string) {
	switch actionType {
	case model.CAPACorrective:
		if isEN {
			return "Corrective", "warning"
		}
		return "纠正措施", "warning"
	case model.CAPAPreventive:
		if isEN {
			return "Preventive", "info"
		}
		return "预防措施", "info"
	case model.CAPADocChange:
		if isEN {
			return "Doc Change", "muted"
		}
		return "文件变更", "muted"
	case model.CAPATraining:
		if isEN {
			return "Training", "muted"
		}
		return "人员培训", "muted"
	default:
		return actionType, "muted"
	}
}

func capaStatusTag(status string, isEN bool) (string, string) {
	switch status {
	case model.CAPAStatusOpen:
		if isEN {
			return "Open", "warning"
		}
		return "待执行", "warning"
	case model.CAPAStatusInProgress:
		if isEN {
			return "In Progress", "info"
		}
		return "进行中", "info"
	case model.CAPAStatusCompleted:
		if isEN {
			return "Completed", "success"
		}
		return "已完成", "success"
	case model.CAPAStatusCancelled:
		if isEN {
			return "Cancelled", "muted"
		}
		return "已取消", "muted"
	default:
		return status, "muted"
	}
}

func rcaMethodLabel(method string, isEN bool) string {
	switch method {
	case "five_why":
		if isEN {
			return "5-Why"
		}
		return "5 Why"
	case "fishbone":
		if isEN {
			return "Fishbone"
		}
		return "鱼骨图"
	default:
		return method
	}
}

func matchCaseStatusKeywords(lowerTerm string) []string {
	aliases := map[string][]string{
		model.StatusNew:           {"待分诊", "新建"},
		model.StatusTriaged:       {"已分诊"},
		model.StatusContained:     {"已遏制", "遏制"},
		model.StatusInvestigating: {"调查中", "根因调查"},
		model.StatusActioning:     {"行动中", "整改中"},
		model.StatusVerifying:     {"验证中", "待验证"},
		model.StatusClosed:        {"已关闭", "闭环"},
		model.StatusRejected:      {"已驳回"},
		model.StatusReopened:      {"已重开", "重开"},
	}
	var out []string
	for status, words := range aliases {
		for _, w := range words {
			if strings.Contains(w, lowerTerm) || strings.Contains(lowerTerm, w) {
				out = append(out, status)
				break
			}
		}
	}
	return out
}

func matchCAPAStatusKeywords(lowerTerm string) []string {
	aliases := map[string][]string{
		model.CAPAStatusOpen:       {"待执行"},
		model.CAPAStatusInProgress: {"进行中"},
		model.CAPAStatusCompleted:  {"已完成"},
		model.CAPAStatusCancelled:  {"已取消"},
	}
	var out []string
	for status, words := range aliases {
		for _, w := range words {
			if strings.Contains(w, lowerTerm) || strings.Contains(lowerTerm, w) {
				out = append(out, status)
				break
			}
		}
	}
	return out
}

func matchCAPATypeKeywords(lowerTerm string) []string {
	aliases := map[string][]string{
		model.CAPACorrective: {"纠正"},
		model.CAPAPreventive: {"预防"},
		model.CAPADocChange:  {"文件变更", "规范"},
		model.CAPATraining:   {"培训"},
	}
	var out []string
	for tp, words := range aliases {
		for _, w := range words {
			if strings.Contains(w, lowerTerm) || strings.Contains(lowerTerm, w) {
				out = append(out, tp)
				break
			}
		}
	}
	return out
}
