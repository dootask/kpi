package repo

import (
	"strings"

	"github.com/dootask/proof/internal/model"
)

type SearchAnnotationHit struct {
	ID          string
	AssetID     string
	VersionID   string
	ProjectID   string
	AssetName   string
	ProjectName string
	Number      int
	AuthorName  string
	Visibility  string
	Body        string
	Status      string
	IsBlocking  bool
	UpdatedAt   string
}

type SearchResults struct {
	Projects    []model.Project
	Assets      []model.Asset
	Rounds      []model.ReviewRound
	Annotations []SearchAnnotationHit
}

func escapeLikePattern(term string) string {
	r := strings.NewReplacer(`\`, `\\`, `%`, `\%`, `_`, `\_`)
	return "%" + r.Replace(strings.ToLower(strings.TrimSpace(term))) + "%"
}

// SearchAccessible searches projects, assets, review rounds, and annotations
// strictly scoped to projects the user can access.
func (r *Repo) SearchAccessible(user *model.User, term string) (*SearchResults, error) {
	res := &SearchResults{}
	trimmed := strings.TrimSpace(term)
	if user == nil || trimmed == "" {
		return res, nil
	}
	like := escapeLikePattern(trimmed)
	accessCache := map[string]bool{}
	canAccess := func(projectID string) bool {
		if ok, found := accessCache[projectID]; found {
			return ok
		}
		ok, _ := r.HasProjectAccess(user, projectID)
		accessCache[projectID] = ok
		return ok
	}

	// 1. Projects
	pRows, err := r.db.Query(
		`SELECT id, code, name, description, status, updated_at
		 FROM projects
		 WHERE status != 'archived'
		   AND (LOWER(name) LIKE ? ESCAPE '\'
		     OR LOWER(code) LIKE ? ESCAPE '\'
		     OR LOWER(description) LIKE ? ESCAPE '\')
		 ORDER BY updated_at DESC
		 LIMIT 100`,
		like, like, like,
	)
	if err != nil {
		return nil, err
	}
	var rawProjects []model.Project
	for pRows.Next() {
		var p model.Project
		if err := pRows.Scan(&p.ID, &p.Code, &p.Name, &p.Description, &p.Status, &p.UpdatedAt); err != nil {
			_ = pRows.Close()
			return nil, err
		}
		rawProjects = append(rawProjects, p)
	}
	_ = pRows.Close()
	for _, p := range rawProjects {
		if !canAccess(p.ID) {
			continue
		}
		_ = r.db.QueryRow(`SELECT COUNT(1) FROM assets WHERE project_id = ? AND status != 'archived'`, p.ID).Scan(&p.AssetCount)
		_ = r.db.QueryRow(`SELECT COUNT(1) FROM review_rounds WHERE project_id = ? AND status IN ('in_review','changes_requested')`, p.ID).Scan(&p.OpenRoundCount)
		res.Projects = append(res.Projects, p)
	}

	// 2. Assets
	aRows, err := r.db.Query(
		`SELECT a.id, a.code, a.project_id, p.name, a.name, a.media_kind, a.latest_version_num, a.status, a.updated_at
		 FROM assets a
		 JOIN projects p ON a.project_id = p.id
		 WHERE a.status != 'archived' AND p.status != 'archived'
		   AND (LOWER(a.name) LIKE ? ESCAPE '\'
		     OR LOWER(a.code) LIKE ? ESCAPE '\'
		     OR LOWER(p.name) LIKE ? ESCAPE '\')
		 ORDER BY a.updated_at DESC
		 LIMIT 100`,
		like, like, like,
	)
	if err != nil {
		return nil, err
	}
	var rawAssets []model.Asset
	for aRows.Next() {
		var a model.Asset
		if err := aRows.Scan(&a.ID, &a.Code, &a.ProjectID, &a.ProjectName, &a.Name, &a.MediaKind, &a.LatestVersionNum, &a.Status, &a.UpdatedAt); err != nil {
			_ = aRows.Close()
			return nil, err
		}
		rawAssets = append(rawAssets, a)
	}
	_ = aRows.Close()
	for _, a := range rawAssets {
		if !canAccess(a.ProjectID) {
			continue
		}
		_ = r.db.QueryRow(`SELECT id FROM versions WHERE asset_id = ? ORDER BY version_num DESC LIMIT 1`, a.ID).Scan(&a.LatestVersionID)
		_ = r.db.QueryRow(`SELECT COUNT(1) FROM annotations WHERE asset_id = ? AND status = 'open'`, a.ID).Scan(&a.OpenAnnotations)
		res.Assets = append(res.Assets, a)
	}

	// 3. Review Rounds
	rRows, err := r.db.Query(
		`SELECT rr.id, rr.code, rr.project_id, p.name, rr.asset_id, a.name, a.code,
		        rr.version_id, rr.version_num, rr.name, rr.stage, rr.status, rr.external_summary, rr.updated_at
		 FROM review_rounds rr
		 JOIN projects p ON rr.project_id = p.id
		 JOIN assets a ON rr.asset_id = a.id
		 WHERE rr.status != 'archived' AND a.status != 'archived' AND p.status != 'archived'
		   AND (LOWER(rr.name) LIKE ? ESCAPE '\'
		     OR LOWER(rr.code) LIKE ? ESCAPE '\'
		     OR LOWER(rr.external_summary) LIKE ? ESCAPE '\'
		     OR LOWER(a.name) LIKE ? ESCAPE '\')
		 ORDER BY rr.updated_at DESC
		 LIMIT 100`,
		like, like, like, like,
	)
	if err != nil {
		return nil, err
	}
	var rawRounds []model.ReviewRound
	for rRows.Next() {
		var rr model.ReviewRound
		if err := rRows.Scan(&rr.ID, &rr.Code, &rr.ProjectID, &rr.ProjectName, &rr.AssetID, &rr.AssetName, &rr.AssetCode,
			&rr.VersionID, &rr.VersionNum, &rr.Name, &rr.Stage, &rr.Status, &rr.ExternalSummary, &rr.UpdatedAt); err != nil {
			_ = rRows.Close()
			return nil, err
		}
		rawRounds = append(rawRounds, rr)
	}
	_ = rRows.Close()
	for _, rr := range rawRounds {
		if !canAccess(rr.ProjectID) {
			continue
		}
		res.Rounds = append(res.Rounds, rr)
	}

	// 4. Annotations
	nRows, err := r.db.Query(
		`SELECT ann.id, ann.asset_id, ann.version_id, a.project_id, a.name, p.name,
		        ann.number, ann.author_name, ann.visibility, ann.body, ann.status, ann.is_blocking, ann.updated_at
		 FROM annotations ann
		 JOIN assets a ON ann.asset_id = a.id
		 JOIN projects p ON a.project_id = p.id
		 WHERE a.status != 'archived' AND p.status != 'archived'
		   AND (LOWER(ann.body) LIKE ? ESCAPE '\'
		     OR LOWER(ann.author_name) LIKE ? ESCAPE '\')
		 ORDER BY ann.updated_at DESC
		 LIMIT 100`,
		like, like,
	)
	if err != nil {
		return nil, err
	}
	var rawAnns []SearchAnnotationHit
	for nRows.Next() {
		var h SearchAnnotationHit
		var blocking int
		if err := nRows.Scan(&h.ID, &h.AssetID, &h.VersionID, &h.ProjectID, &h.AssetName, &h.ProjectName,
			&h.Number, &h.AuthorName, &h.Visibility, &h.Body, &h.Status, &blocking, &h.UpdatedAt); err != nil {
			_ = nRows.Close()
			return nil, err
		}
		h.IsBlocking = blocking != 0
		rawAnns = append(rawAnns, h)
	}
	_ = nRows.Close()
	for _, h := range rawAnns {
		if !canAccess(h.ProjectID) {
			continue
		}
		res.Annotations = append(res.Annotations, h)
	}

	return res, nil
}
