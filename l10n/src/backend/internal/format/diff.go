package format

import "strings"

type ExistingUnit struct {
	KeyPath      string `json:"keyPath"`
	Source       string `json:"source"`
	PluralSource string `json:"pluralSource,omitempty"`
	Status       string `json:"status"`
}

type DiffAdded struct {
	KeyPath      string `json:"keyPath"`
	Source       string `json:"source"`
	PluralSource string `json:"pluralSource,omitempty"`
	Context      string `json:"context,omitempty"`
}

type DiffUpdated struct {
	KeyPath         string `json:"keyPath"`
	OldSource       string `json:"oldSource"`
	NewSource       string `json:"newSource"`
	OldPluralSource string `json:"oldPluralSource,omitempty"`
	NewPluralSource string `json:"newPluralSource,omitempty"`
}

type DiffRemoved struct {
	KeyPath   string `json:"keyPath"`
	OldSource string `json:"oldSource"`
}

type DiffSuspectedRename struct {
	FromKeyPath string  `json:"fromKeyPath"`
	ToKeyPath   string  `json:"toKeyPath"`
	Source      string  `json:"source"`
	Confidence  float64 `json:"confidence"`
}

type ImportDiff struct {
	Format             Format                `json:"format"`
	TotalParsed        int                   `json:"totalParsed"`
	HasBOM             bool                  `json:"hasBom"`
	LineEnding         string                `json:"lineEnding"`
	Added              []DiffAdded           `json:"added"`
	Updated            []DiffUpdated         `json:"updated"`
	Removed            []DiffRemoved         `json:"removed"`
	UnchangedCount     int                   `json:"unchangedCount"`
	DuplicateKeys      []string              `json:"duplicateKeys"`
	SameLeafCollisions []string              `json:"sameLeafCollisions"`
	SuspectedRenames   []DiffSuspectedRename `json:"suspectedRenames"`
	UnknownNodes       []string              `json:"unknownNodes"`
}

func ComputeImportDiff(existing map[string]ExistingUnit, parsed *ParsedFile) ImportDiff {
	diff := ImportDiff{
		Format:             parsed.Format,
		TotalParsed:        len(parsed.Entries),
		HasBOM:             parsed.HasBOM,
		LineEnding:         parsed.LineEnding,
		Added:              []DiffAdded{},
		Updated:            []DiffUpdated{},
		Removed:            []DiffRemoved{},
		DuplicateKeys:      nonNilStrings(parsed.DuplicateKeys),
		SameLeafCollisions: nonNilStrings(parsed.SameLeafCollisions),
		SuspectedRenames:   []DiffSuspectedRename{},
		UnknownNodes:       nonNilStrings(parsed.UnknownNodes),
	}

	seenInParsed := make(map[string]struct{}, len(parsed.Entries))
	for _, entry := range parsed.Entries {
		seenInParsed[entry.KeyPath] = struct{}{}
		ex, ok := existing[entry.KeyPath]
		if !ok || ex.Status == "deprecated" {
			diff.Added = append(diff.Added, DiffAdded{
				KeyPath:      entry.KeyPath,
				Source:       entry.Source,
				PluralSource: entry.PluralSource,
				Context:      entry.Context,
			})
			continue
		}
		if ex.Source != entry.Source || ex.PluralSource != entry.PluralSource {
			diff.Updated = append(diff.Updated, DiffUpdated{
				KeyPath:         entry.KeyPath,
				OldSource:       ex.Source,
				NewSource:       entry.Source,
				OldPluralSource: ex.PluralSource,
				NewPluralSource: entry.PluralSource,
			})
		} else {
			diff.UnchangedCount++
		}
	}

	for keyPath, ex := range existing {
		if ex.Status == "deprecated" {
			continue
		}
		if _, ok := seenInParsed[keyPath]; !ok {
			diff.Removed = append(diff.Removed, DiffRemoved{
				KeyPath:   keyPath,
				OldSource: ex.Source,
			})
		}
	}

	// Detect suspected renames: removed key and added key with identical trimmed source
	usedAdded := make(map[string]bool)
	for _, rem := range diff.Removed {
		remNorm := strings.TrimSpace(rem.OldSource)
		if remNorm == "" {
			continue
		}
		for _, add := range diff.Added {
			if usedAdded[add.KeyPath] {
				continue
			}
			if strings.TrimSpace(add.Source) == remNorm {
				usedAdded[add.KeyPath] = true
				diff.SuspectedRenames = append(diff.SuspectedRenames, DiffSuspectedRename{
					FromKeyPath: rem.KeyPath,
					ToKeyPath:   add.KeyPath,
					Source:      add.Source,
					Confidence:  1.0,
				})
				break
			}
		}
	}

	return diff
}

func nonNilStrings(in []string) []string {
	if in == nil {
		return []string{}
	}
	return in
}
