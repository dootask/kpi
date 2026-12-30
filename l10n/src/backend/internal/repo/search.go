package repo

import (
	"encoding/json"
	"fmt"
	"sort"
	"strings"

	"github.com/dootask/l10n/internal/model"
)

// UnifiedSearchMatch represents a single localization unit matched across
// authorized projects and locales for federated unified search.
type UnifiedSearchMatch struct {
	UnitID            string
	ProjectID         string
	ProjectName       string
	ProjectSlug       string
	ComponentID       string
	ComponentName     string
	ComponentSlug     string
	KeyPath           string
	SourceText        string
	PluralSource      string
	Context           string
	UnitStatus        string
	MatchedLocale     string
	MatchedText       string
	TranslationStatus string
	HardErrorCount    int
	Activity          string
	Score             int
}

type rawSearchTranslation struct {
	UnitID         string
	ProjectID      string
	Locale         string
	Text           string
	PluralForms    map[string]string
	Status         string
	HardErrorCount int
	ReviewComment  string
	UpdatedAt      string
}

func (t rawSearchTranslation) displayText() string {
	if s := strings.TrimSpace(t.Text); s != "" {
		return s
	}
	if len(t.PluralForms) == 0 {
		return ""
	}
	keys := make([]string, 0, len(t.PluralForms))
	for k := range t.PluralForms {
		keys = append(keys, k)
	}
	sort.Strings(keys)
	for _, k := range keys {
		if v := strings.TrimSpace(t.PluralForms[k]); v != "" {
			return v
		}
	}
	return ""
}

func (t rawSearchTranslation) matchesNeedle(needle string) bool {
	if strings.Contains(strings.ToLower(t.Text), needle) {
		return true
	}
	if strings.Contains(strings.ToLower(t.Locale), needle) {
		return true
	}
	if strings.Contains(strings.ToLower(t.ReviewComment), needle) {
		return true
	}
	for _, v := range t.PluralForms {
		if strings.Contains(strings.ToLower(v), needle) {
			return true
		}
	}
	return false
}

// SearchUnits performs a case-insensitive substring search over active translation units
// strictly scoped to the projects and locales visible to user.
func (s *Store) SearchUnits(user *model.User, term string) ([]UnifiedSearchMatch, error) {
	needle := strings.ToLower(strings.TrimSpace(term))
	if user == nil || needle == "" {
		return []UnifiedSearchMatch{}, nil
	}

	projects, err := s.ListProjects(user)
	if err != nil {
		return nil, err
	}
	if len(projects) == 0 {
		return []UnifiedSearchMatch{}, nil
	}

	projByID := make(map[string]model.Project, len(projects))
	accessByProj := make(map[string]ProjectAccess, len(projects))
	placeholders := make([]string, 0, len(projects))
	projArgs := make([]any, 0, len(projects))

	for _, p := range projects {
		acc, err := s.ResolveAccess(user, p.ID)
		if err != nil {
			return nil, err
		}
		if !acc.Allowed {
			continue
		}
		projByID[p.ID] = p
		accessByProj[p.ID] = acc
		placeholders = append(placeholders, "?")
		projArgs = append(projArgs, p.ID)
	}
	if len(projArgs) == 0 {
		return []UnifiedSearchMatch{}, nil
	}

	inClause := strings.Join(placeholders, ",")

	// Load translations for visible projects, then strictly filter by authorized locales.
	trRows, err := s.db.Query(fmt.Sprintf(`
		SELECT unit_id, project_id, locale, text, plural_forms_json, status,
		       hard_error_count, review_comment, updated_at
		FROM translations
		WHERE project_id IN (%s)`, inClause), projArgs...)
	if err != nil {
		return nil, err
	}
	defer trRows.Close()

	trByUnit := make(map[string][]rawSearchTranslation)
	for trRows.Next() {
		var tr rawSearchTranslation
		var pJSON string
		if err := trRows.Scan(
			&tr.UnitID, &tr.ProjectID, &tr.Locale, &tr.Text, &pJSON,
			&tr.Status, &tr.HardErrorCount, &tr.ReviewComment, &tr.UpdatedAt,
		); err != nil {
			return nil, err
		}
		acc := accessByProj[tr.ProjectID]
		if !acc.CanAccessLocale(tr.Locale) {
			continue
		}
		_ = json.Unmarshal([]byte(pJSON), &tr.PluralForms)
		trByUnit[tr.UnitID] = append(trByUnit[tr.UnitID], tr)
	}
	if err := trRows.Err(); err != nil {
		return nil, err
	}

	// Load active units joined with components for visible projects.
	uRows, err := s.db.Query(fmt.Sprintf(`
		SELECT u.id, u.project_id, u.component_id, c.name, c.slug, c.file_template,
		       u.key_path, u.context, u.source_text, u.plural_source, u.status, u.updated_at
		FROM units u
		JOIN components c ON c.id = u.component_id
		WHERE u.project_id IN (%s) AND u.status = 'active'`, inClause), projArgs...)
	if err != nil {
		return nil, err
	}
	defer uRows.Close()

	matches := make([]UnifiedSearchMatch, 0)
	for uRows.Next() {
		var (
			unitID, projectID, compID, compName, compSlug, fileTpl string
			keyPath, ctxText, srcText, pluralSrc, unitStatus       string
			unitUpdatedAt                                          string
		)
		if err := uRows.Scan(
			&unitID, &projectID, &compID, &compName, &compSlug, &fileTpl,
			&keyPath, &ctxText, &srcText, &pluralSrc, &unitStatus, &unitUpdatedAt,
		); err != nil {
			return nil, err
		}

		proj := projByID[projectID]
		acc := accessByProj[projectID]

		preferredLocales := proj.TargetLocales
		if !acc.AllLocales {
			preferredLocales = acc.AllowedLocales
		}
		localeRank := make(map[string]int, len(preferredLocales))
		for i, loc := range preferredLocales {
			localeRank[loc] = i
		}

		trs := trByUnit[unitID]
		sort.Slice(trs, func(i, j int) bool {
			ri, oki := localeRank[trs[i].Locale]
			rj, okj := localeRank[trs[j].Locale]
			if oki && okj && ri != rj {
				return ri < rj
			}
			if oki != okj {
				return oki
			}
			return trs[i].Locale < trs[j].Locale
		})

		score := 0
		keyLow := strings.ToLower(keyPath)
		if keyLow == needle {
			score = 100
		} else if strings.Contains(keyLow, needle) {
			score = 80
		}

		var matchedTr *rawSearchTranslation
		for i := range trs {
			if trs[i].matchesNeedle(needle) {
				if matchedTr == nil {
					t := trs[i]
					matchedTr = &t
				}
				if score < 65 {
					score = 65
				}
			}
		}

		if score < 60 && (strings.Contains(strings.ToLower(srcText), needle) ||
			strings.Contains(strings.ToLower(pluralSrc), needle)) {
			score = 60
		}
		if score < 45 && strings.Contains(strings.ToLower(ctxText), needle) {
			score = 45
		}
		if score < 30 && (strings.Contains(strings.ToLower(compName), needle) ||
			strings.Contains(strings.ToLower(compSlug), needle) ||
			strings.Contains(strings.ToLower(fileTpl), needle)) {
			score = 30
		}
		if score < 20 && (strings.Contains(strings.ToLower(proj.Name), needle) ||
			strings.Contains(strings.ToLower(proj.Slug), needle) ||
			strings.Contains(strings.ToLower(proj.Description), needle)) {
			score = 20
		}

		if score == 0 {
			continue
		}

		// Choose representative authorized translation for display & deep link
		chosenTr := matchedTr
		if chosenTr == nil && len(trs) > 0 {
			t := trs[0]
			chosenTr = &t
		}

		activity := unitUpdatedAt
		for _, tr := range trs {
			if tr.UpdatedAt > activity {
				activity = tr.UpdatedAt
			}
		}

		matchedLocale := ""
		matchedText := ""
		trStatus := "untranslated"
		hardErrors := 0
		if chosenTr != nil {
			matchedLocale = chosenTr.Locale
			matchedText = chosenTr.displayText()
			if chosenTr.Status != "" {
				trStatus = chosenTr.Status
			}
			hardErrors = chosenTr.HardErrorCount
		} else if len(preferredLocales) > 0 {
			matchedLocale = preferredLocales[0]
		}

		matches = append(matches, UnifiedSearchMatch{
			UnitID:            unitID,
			ProjectID:         projectID,
			ProjectName:       proj.Name,
			ProjectSlug:       proj.Slug,
			ComponentID:       compID,
			ComponentName:     compName,
			ComponentSlug:     compSlug,
			KeyPath:           keyPath,
			SourceText:        srcText,
			PluralSource:      pluralSrc,
			Context:           ctxText,
			UnitStatus:        unitStatus,
			MatchedLocale:     matchedLocale,
			MatchedText:       matchedText,
			TranslationStatus: trStatus,
			HardErrorCount:    hardErrors,
			Activity:          activity,
			Score:             score,
		})
	}
	if err := uRows.Err(); err != nil {
		return nil, err
	}

	sort.Slice(matches, func(i, j int) bool {
		if matches[i].Score != matches[j].Score {
			return matches[i].Score > matches[j].Score
		}
		if matches[i].Activity != matches[j].Activity {
			return matches[i].Activity > matches[j].Activity
		}
		if matches[i].KeyPath != matches[j].KeyPath {
			return matches[i].KeyPath < matches[j].KeyPath
		}
		return matches[i].UnitID < matches[j].UnitID
	})

	return matches, nil
}
