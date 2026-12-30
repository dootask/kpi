package repo

import (
	"archive/zip"
	"bytes"
	"encoding/csv"
	"encoding/json"
	"fmt"
	"strings"

	"github.com/dootask/l10n/internal/format"
)

type releaseSnapshot struct {
	Components map[string]componentSnapshot `json:"components"` // componentID -> snapshot
}

type componentSnapshot struct {
	ComponentID  string                       `json:"componentId"`
	Name         string                       `json:"name"`
	Format       format.Format                `json:"format"`
	FileTemplate string                       `json:"fileTemplate"`
	RevisionID   string                       `json:"revisionId"`
	Locales      map[string]localeTranslation `json:"locales"`
}

type localeTranslation struct {
	Strings map[string]string            `json:"strings"`
	Plurals map[string]map[string]string `json:"plurals"`
}

func (s *Store) buildReleaseSnapshot(projectID string, locales []string, fallbackPolicy string) (*releaseSnapshot, error) {
	comps, err := s.ListComponents(projectID)
	if err != nil {
		return nil, err
	}
	snap := &releaseSnapshot{Components: make(map[string]componentSnapshot, len(comps))}

	for _, c := range comps {
		var revID string
		_ = s.db.QueryRow(`SELECT id FROM file_revisions WHERE component_id = ? ORDER BY rev_number DESC LIMIT 1`, c.ID).Scan(&revID)
		cs := componentSnapshot{
			ComponentID:  c.ID,
			Name:         c.Name,
			Format:       c.Format,
			FileTemplate: c.FileTemplate,
			RevisionID:   revID,
			Locales:      make(map[string]localeTranslation, len(locales)),
		}
		for _, loc := range locales {
			strMap, pluralMap, err := s.collectLocaleStrings(c.ID, loc, fallbackPolicy, true)
			if err != nil {
				return nil, err
			}
			cs.Locales[loc] = localeTranslation{Strings: strMap, Plurals: pluralMap}
		}
		snap.Components[c.ID] = cs
	}
	return snap, nil
}

func (s *Store) collectLocaleStrings(componentID, locale, fallbackPolicy string, approvedOnly bool) (map[string]string, map[string]map[string]string, error) {
	rows, err := s.db.Query(`
		SELECT u.key_path, u.source_text, u.plural_source,
		       COALESCE(t.text, ''), COALESCE(t.plural_forms_json, '{}'),
		       COALESCE(t.status, 'untranslated'), COALESCE(t.hard_error_count, 0)
		FROM units u
		LEFT JOIN translations t ON t.unit_id = u.id AND t.locale = ?
		WHERE u.component_id = ? AND u.status = 'active'`, locale, componentID)
	if err != nil {
		return nil, nil, err
	}
	defer rows.Close()

	strMap := make(map[string]string)
	pluralMap := make(map[string]map[string]string)

	for rows.Next() {
		var keyPath, srcText, pluralSrc, trText, pJSON, status string
		var hardErr int
		if err := rows.Scan(&keyPath, &srcText, &pluralSrc, &trText, &pJSON, &status, &hardErr); err != nil {
			return nil, nil, err
		}
		usable := status == "approved" && hardErr == 0
		if !approvedOnly {
			usable = (status == "approved" || status == "pending_review" || status == "draft") && hardErr == 0
		}

		if pluralSrc != "" {
			var pf map[string]string
			_ = json.Unmarshal([]byte(pJSON), &pf)
			if usable && len(pf) > 0 {
				pluralMap[keyPath] = pf
			} else if fallbackPolicy == "source" {
				pluralMap[keyPath] = map[string]string{"0": srcText, "1": pluralSrc, "one": srcText, "other": pluralSrc}
			}
			continue
		}

		if usable && trText != "" {
			strMap[keyPath] = trText
		} else if fallbackPolicy == "source" {
			// Explicitly fall back to source; NEVER output empty string pretending to be translated.
			strMap[keyPath] = srcText
		}
	}
	return strMap, pluralMap, nil
}

// ExportComponentLocale renders a lossless file for one component and locale.
// When locale == project.SourceLocale or no translation differs from the raw template,
// output is byte-for-byte identical to the original uploaded source file.
func (s *Store) ExportComponentLocale(componentID, locale, fallbackPolicy string, approvedOnly bool) (filename string, data []byte, err error) {
	comp, err := s.GetComponent(componentID)
	if err != nil {
		return "", nil, err
	}
	proj, err := s.GetProject(comp.ProjectID)
	if err != nil {
		return "", nil, err
	}
	var raw []byte
	var origFilename string
	err = s.db.QueryRow(`
		SELECT raw_content, filename FROM file_revisions
		WHERE component_id = ? ORDER BY rev_number DESC LIMIT 1`, comp.ID).
		Scan(&raw, &origFilename)
	if err != nil {
		return "", nil, ErrNotFound
	}

	outName := strings.ReplaceAll(comp.FileTemplate, "{locale}", locale)
	if outName == "" {
		outName = origFilename
	}

	// Source locale export -> byte-for-byte original file
	if locale == proj.SourceLocale {
		return outName, append([]byte(nil), raw...), nil
	}

	if fallbackPolicy == "" {
		fallbackPolicy = proj.FallbackPolicy
	}
	strMap, pluralMap, err := s.collectLocaleStrings(comp.ID, locale, fallbackPolicy, approvedOnly)
	if err != nil {
		return "", nil, err
	}
	exported, err := format.Export(comp.Format, raw, strMap, pluralMap)
	if err != nil {
		return "", nil, err
	}
	return outName, exported, nil
}

// ExportProjectZip bundles components for the specified locales (or from a frozen release snapshot).
func (s *Store) ExportProjectZip(projectID string, locales []string, releaseID string, fallbackPolicy string) ([]byte, error) {
	proj, err := s.GetProject(projectID)
	if err != nil {
		return nil, err
	}
	if len(locales) == 0 {
		locales = proj.TargetLocales
	}

	var buf bytes.Buffer
	zw := zip.NewWriter(&buf)

	if releaseID != "" {
		rel, err := s.GetRelease(releaseID)
		if err != nil {
			return nil, err
		}
		if rel.ProjectID != projectID {
			return nil, ErrNotFound
		}
		var snap releaseSnapshot
		if err := json.Unmarshal([]byte(rel.SnapshotJSON), &snap); err != nil {
			return nil, err
		}
		for _, cs := range snap.Components {
			var raw []byte
			if cs.RevisionID != "" {
				_ = s.db.QueryRow(`SELECT raw_content FROM file_revisions WHERE id = ?`, cs.RevisionID).Scan(&raw)
			}
			if len(raw) == 0 {
				continue
			}
			for _, loc := range locales {
				lt, ok := cs.Locales[loc]
				if !ok {
					continue
				}
				exported, err := format.Export(cs.Format, raw, lt.Strings, lt.Plurals)
				if err != nil {
					return nil, err
				}
				entryPath := strings.TrimLeft(strings.ReplaceAll(cs.FileTemplate, "{locale}", loc), "/")
				w, err := zw.Create(entryPath)
				if err != nil {
					return nil, err
				}
				if _, err := w.Write(exported); err != nil {
					return nil, err
				}
			}
		}
	} else {
		comps, err := s.ListComponents(projectID)
		if err != nil {
			return nil, err
		}
		for _, c := range comps {
			for _, loc := range locales {
				entryPath, data, err := s.ExportComponentLocale(c.ID, loc, fallbackPolicy, true)
				if err != nil {
					continue
				}
				entryPath = strings.TrimLeft(entryPath, "/")
				w, err := zw.Create(entryPath)
				if err != nil {
					return nil, err
				}
				if _, err := w.Write(data); err != nil {
					return nil, err
				}
			}
		}
	}

	if err := zw.Close(); err != nil {
		return nil, err
	}
	return buf.Bytes(), nil
}

// ExportGlossaryCSV generates a UTF-8 BOM CSV with formula injection protection.
func (s *Store) ExportGlossaryCSV(projectID string) ([]byte, error) {
	terms, err := s.ListGlossary(projectID, "all", "")
	if err != nil {
		return nil, err
	}
	var buf bytes.Buffer
	buf.Write([]byte{0xEF, 0xBB, 0xBF}) // UTF-8 BOM
	w := csv.NewWriter(&buf)
	_ = w.Write([]string{"term", "target_locale", "translation", "do_not_translate", "forbidden", "description"})
	for _, g := range terms {
		_ = w.Write([]string{
			safeCSVCell(g.Term),
			safeCSVCell(g.TargetLocale),
			safeCSVCell(g.Translation),
			fmt.Sprintf("%t", g.DoNotTranslate),
			fmt.Sprintf("%t", g.Forbidden),
			safeCSVCell(g.Description),
		})
	}
	w.Flush()
	return buf.Bytes(), w.Error()
}

// ExportMissingReportCSV generates a UTF-8 BOM CSV report of all missing/blocking units.
func (s *Store) ExportMissingReportCSV(projectID string, locales []string) ([]byte, error) {
	cov, err := s.GetReleaseCoverage(projectID, locales)
	if err != nil {
		return nil, err
	}
	var buf bytes.Buffer
	buf.Write([]byte{0xEF, 0xBB, 0xBF})
	w := csv.NewWriter(&buf)
	_ = w.Write([]string{"locale", "component", "key_path", "status", "hard_errors", "reason"})
	for _, b := range cov.Blockers {
		_ = w.Write([]string{
			safeCSVCell(b.Locale),
			safeCSVCell(b.ComponentName),
			safeCSVCell(b.KeyPath),
			safeCSVCell(b.Status),
			fmt.Sprintf("%d", b.HardErrors),
			safeCSVCell(b.Reason),
		})
	}
	w.Flush()
	return buf.Bytes(), w.Error()
}

func safeCSVCell(s string) string {
	if len(s) > 0 {
		switch s[0] {
		case '=', '+', '-', '@', '\t', '\r':
			return "'" + s
		}
	}
	return s
}
