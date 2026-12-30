package service

import (
	"database/sql"
	"encoding/json"
	"errors"
	"net/http"
	"slices"
	"strings"

	"github.com/dootask/newsletter/internal/emailnorm"
	"github.com/dootask/newsletter/internal/model"
)

func (s *Service) ListLists(u *model.User) ([]model.MailingList, error) {
	rows, err := s.db.Query(
		`SELECT l.id, l.code, l.title, l.description, l.status, l.created_at, l.updated_at, l.row_version,
		 (SELECT COUNT(*) FROM memberships m WHERE m.list_id=l.id AND m.status='subscribed')
		 FROM lists l WHERE l.workspace_id=? AND l.domain_id=? ORDER BY l.created_at ASC`,
		u.WorkspaceID, u.DomainID,
	)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := make([]model.MailingList, 0)
	for rows.Next() {
		var l model.MailingList
		if err := rows.Scan(&l.ID, &l.Code, &l.Title, &l.Description, &l.Status, &l.CreatedAt, &l.UpdatedAt, &l.RowVersion, &l.MemberCount); err == nil {
			out = append(out, l)
		}
	}
	return out, nil
}

func (s *Service) ListTags(u *model.User) ([]model.Tag, error) {
	rows, err := s.db.Query(
		`SELECT id, code, name, color, created_at, row_version FROM tags WHERE workspace_id=? AND domain_id=? ORDER BY created_at ASC`,
		u.WorkspaceID, u.DomainID,
	)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := make([]model.Tag, 0)
	for rows.Next() {
		var t model.Tag
		if err := rows.Scan(&t.ID, &t.Code, &t.Name, &t.Color, &t.CreatedAt, &t.RowVersion); err == nil {
			out = append(out, t)
		}
	}
	return out, nil
}

func (s *Service) ListSegments(u *model.User) ([]model.Segment, error) {
	rows, err := s.db.Query(
		`SELECT id, code, name, rule_json, version_no, status, created_by, created_at, updated_at, row_version
		 FROM segments WHERE workspace_id=? AND domain_id=? ORDER BY code ASC, version_no DESC`,
		u.WorkspaceID, u.DomainID,
	)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := make([]model.Segment, 0)
	for rows.Next() {
		var seg model.Segment
		var ruleRaw string
		if err := rows.Scan(&seg.ID, &seg.Code, &seg.Name, &ruleRaw, &seg.VersionNo, &seg.Status, &seg.CreatedBy, &seg.CreatedAt, &seg.UpdatedAt, &seg.RowVersion); err == nil {
			_ = json.Unmarshal([]byte(ruleRaw), &seg.Rule)
			out = append(out, seg)
		}
	}
	return out, nil
}

type SaveSegmentInput struct {
	Code string            `json:"code"`
	Name string            `json:"name"`
	Rule model.SegmentRule `json:"rule"`
}

func (s *Service) SaveSegment(u *model.User, reqID string, in SaveSegmentInput) (*model.Segment, error) {
	if err := s.requireHuman(u, "admin", "editor", "list_admin"); err != nil {
		return nil, err
	}
	code := strings.TrimSpace(in.Code)
	name := strings.TrimSpace(in.Name)
	if code == "" || name == "" {
		return nil, NewErr(http.StatusUnprocessableEntity, "invalid_segment", "segment code and name are required")
	}
	ws, dom := u.WorkspaceID, u.DomainID
	var maxVer int
	_ = s.db.QueryRow(`SELECT COALESCE(MAX(version_no), 0) FROM segments WHERE workspace_id=? AND domain_id=? AND code=?`, ws, dom, code).Scan(&maxVer)
	nextVer := maxVer + 1
	id := newID("seg")
	now := nowUTC()
	ruleBytes, _ := json.Marshal(in.Rule)

	if _, err := s.db.Exec(
		`INSERT INTO segments (id, workspace_id, domain_id, code, name, rule_json, version_no, status, created_by, created_at, updated_at, row_version)
		 VALUES (?,?,?,?,?,?,?,'active',?,?,?,1)`,
		id, ws, dom, code, name, string(ruleBytes), nextVer, u.ID, now, now,
	); err != nil {
		return nil, err
	}
	s.recordAudit(s.db, ws, dom, u.ID, u.Nickname, "segment.save", "segment", id, "", "api", reqID, nil, map[string]any{"code": code, "version_no": nextVer})
	return &model.Segment{
		ID: id, Code: code, Name: name, Rule: in.Rule, VersionNo: nextVer,
		Status: "active", CreatedBy: u.ID, RowVersion: 1, CreatedAt: now, UpdatedAt: now,
	}, nil
}

// evaluateSegment resolves all matching subscribers in the workspace/domain,
// splitting them strictly into eligible (active + zero workspace suppressions)
// vs excluded reasons (unconfirmed, unsubscribed, suppressed, quarantined).
func (s *Service) evaluateSegment(ws, dom string, rule model.SegmentRule) (eligible []model.Subscriber, totalMatched int, excluded map[string]int, err error) {
	excluded = map[string]int{
		"unconfirmed":  0,
		"unsubscribed": 0,
		"suppressed":   0,
		"quarantined":  0,
	}
	rows, err := s.db.Query(
		`SELECT id, email_original, email_key, display_name, locale, status, consent_generation, policy_version, source, proof_ref, created_at, updated_at, row_version
		 FROM subscribers WHERE workspace_id=? AND domain_id=? ORDER BY created_at ASC`,
		ws, dom,
	)
	if err != nil {
		return nil, 0, excluded, err
	}
	defer rows.Close()

	type rawSub struct {
		sub model.Subscriber
	}
	var all []rawSub
	for rows.Next() {
		var sub model.Subscriber
		if err := rows.Scan(
			&sub.ID, &sub.EmailOriginal, &sub.EmailKey, &sub.DisplayName, &sub.Locale, &sub.Status,
			&sub.ConsentGeneration, &sub.PolicyVersion, &sub.Source, &sub.ProofRef, &sub.CreatedAt, &sub.UpdatedAt, &sub.RowVersion,
		); err == nil {
			sub.EmailMasked = emailnorm.Mask(sub.EmailOriginal)
			all = append(all, rawSub{sub: sub})
		}
	}
	rows.Close()

	for _, item := range all {
		sub := item.sub
		sub.Lists = s.getSubscriberLists(ws, dom, sub.ID)
		sub.Tags = s.getSubscriberTags(ws, dom, sub.ID)
		sub.SuppressedReasons = s.getActiveSuppressionReasons(ws, dom, sub.EmailKey)

		// Apply safe JSON filter rules (no scripts)
		if len(rule.ListCodes) > 0 && !intersects(sub.Lists, rule.ListCodes) {
			continue
		}
		if len(rule.TagCodes) > 0 && !intersects(sub.Tags, rule.TagCodes) {
			continue
		}
		if len(rule.Locales) > 0 && !slices.Contains(rule.Locales, sub.Locale) {
			continue
		}
		if len(rule.Sources) > 0 && !slices.Contains(rule.Sources, sub.Source) {
			continue
		}

		totalMatched++

		// Workspace suppression takes absolute precedence over list preferences
		if len(sub.SuppressedReasons) > 0 {
			if len(sub.SuppressedReasons) == 1 && sub.SuppressedReasons[0] == "unsubscribed" {
				excluded["unsubscribed"]++
			} else {
				excluded["suppressed"]++
			}
			continue
		}
		switch sub.Status {
		case "pending":
			excluded["unconfirmed"]++
		case "unsubscribed":
			excluded["unsubscribed"]++
		case "suppressed":
			excluded["suppressed"]++
		case "quarantined":
			excluded["quarantined"]++
		case "active":
			eligible = append(eligible, sub)
		default:
			excluded["suppressed"]++
		}
	}
	return eligible, totalMatched, excluded, nil
}

func intersects(a, b []string) bool {
	for _, x := range a {
		if slices.Contains(b, x) {
			return true
		}
	}
	return false
}

func (s *Service) PreviewSegment(u *model.User, rule model.SegmentRule, segmentID string) (*model.SegmentPreview, error) {
	ws, dom := u.WorkspaceID, u.DomainID
	if strings.TrimSpace(segmentID) != "" {
		var ruleRaw string
		err := s.db.QueryRow(`SELECT rule_json FROM segments WHERE workspace_id=? AND domain_id=? AND id=?`, ws, dom, segmentID).Scan(&ruleRaw)
		if errors.Is(err, sql.ErrNoRows) {
			return nil, NewErr(http.StatusNotFound, "not_found", "segment not found")
		}
		if err != nil {
			return nil, err
		}
		_ = json.Unmarshal([]byte(ruleRaw), &rule)
	}

	eligible, total, excluded, err := s.evaluateSegment(ws, dom, rule)
	if err != nil {
		return nil, err
	}
	// Redact raw emails in preview response (D endpoint usable by AI)
	samples := make([]model.Subscriber, 0, min(len(eligible), 10))
	for i := 0; i < len(eligible) && i < 10; i++ {
		cp := eligible[i]
		cp.EmailOriginal = ""
		cp.EmailKey = ""
		samples = append(samples, cp)
	}
	return &model.SegmentPreview{
		TotalMatched:      total,
		EligibleCount:     len(eligible),
		ExcludedCounts:    excluded,
		SampleSubscribers: samples,
		AsOf:              nowUTC(),
	}, nil
}
