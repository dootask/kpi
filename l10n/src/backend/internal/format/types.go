package format

import (
	"bytes"
	"errors"
	"fmt"
	"path/filepath"
	"strings"
)

const (
	MaxPayloadBytes = 10 * 1024 * 1024 // 10 MB
	MaxNestingDepth = 64
)

var (
	ErrPayloadTooLarge  = errors.New("file size exceeds 10 MB limit")
	ErrNestingTooDeep   = errors.New("nesting depth exceeds maximum allowed limit (64)")
	ErrXXEDetected      = errors.New("external entities and DOCTYPE declarations are forbidden")
	ErrUnsupportedFmt   = errors.New("unsupported localization format")
	ErrInvalidSyntax    = errors.New("invalid file syntax")
)

type Format string

const (
	FormatJSON  Format = "json"
	FormatYAML  Format = "yaml"
	FormatPO    Format = "po"
	FormatXLIFF Format = "xliff"
)

type Entry struct {
	KeyPath       string            `json:"keyPath"`
	DisplayKey    string            `json:"displayKey"`
	Context       string            `json:"context,omitempty"`
	Source        string            `json:"source"`
	PluralSource  string            `json:"pluralSource,omitempty"`
	Target        string            `json:"target,omitempty"`
	PluralTargets map[string]string `json:"pluralTargets,omitempty"`
	Comments      []string          `json:"comments,omitempty"`
}

type ParsedFile struct {
	Format             Format   `json:"format"`
	Raw                []byte   `json:"-"`
	HasBOM             bool     `json:"hasBom"`
	LineEnding         string   `json:"lineEnding"`
	Entries            []Entry  `json:"entries"`
	DuplicateKeys      []string `json:"duplicateKeys"`
	SameLeafCollisions []string `json:"sameLeafCollisions"`
	UnknownNodes       []string `json:"unknownNodes"`
}

var utf8BOM = []byte{0xEF, 0xBB, 0xBF}

func DetectFormat(filename string, hint string) (Format, error) {
	h := strings.ToLower(strings.TrimSpace(hint))
	switch h {
	case "json":
		return FormatJSON, nil
	case "yaml", "yml":
		return FormatYAML, nil
	case "po", "pot":
		return FormatPO, nil
	case "xliff", "xlf":
		return FormatXLIFF, nil
	}
	ext := strings.ToLower(filepath.Ext(strings.TrimSpace(filename)))
	switch ext {
	case ".json":
		return FormatJSON, nil
	case ".yaml", ".yml":
		return FormatYAML, nil
	case ".po", ".pot":
		return FormatPO, nil
	case ".xlf", ".xliff":
		return FormatXLIFF, nil
	default:
		return "", fmt.Errorf("%w: %s", ErrUnsupportedFmt, filename)
	}
}

func detectBOMAndEOL(raw []byte) (hasBOM bool, eol string) {
	hasBOM = bytes.HasPrefix(raw, utf8BOM)
	if bytes.Contains(raw, []byte("\r\n")) {
		eol = "\r\n"
	} else {
		eol = "\n"
	}
	return
}

// EncodeKeySegment escapes a JSON/YAML object key using RFC 6901 (~ -> ~0, / -> ~1)
// so literal dotted keys like "a.b" NEVER collide with nested path "a/b".
func EncodeKeySegment(seg string) string {
	seg = strings.ReplaceAll(seg, "~", "~0")
	seg = strings.ReplaceAll(seg, "/", "~1")
	return seg
}

// DecodeKeySegments decodes an RFC 6901 style key path into its segments.
func DecodeKeySegments(keyPath string) []string {
	parts := strings.Split(keyPath, "/")
	out := make([]string, len(parts))
	for i, p := range parts {
		p = strings.ReplaceAll(p, "~1", "/")
		p = strings.ReplaceAll(p, "~0", "~")
		out[i] = p
	}
	return out
}

// JoinKeyPath joins parent path and an unescaped key segment.
func JoinKeyPath(parent, seg string) string {
	enc := EncodeKeySegment(seg)
	if parent == "" {
		return enc
	}
	return parent + "/" + enc
}

// detectSameLeafCollisions identifies cases like literal "a.b" alongside nested "a/b"
// or identical leaf names across distinct paths.
func detectSameLeafCollisions(entries []Entry) []string {
	dotNormalized := make(map[string][]string)
	for _, e := range entries {
		norm := strings.ReplaceAll(e.KeyPath, "/", ".")
		dotNormalized[norm] = append(dotNormalized[norm], e.KeyPath)
	}
	var collisions []string
	for norm, paths := range dotNormalized {
		if len(paths) > 1 {
			collisions = append(collisions, fmt.Sprintf("%s (%s)", norm, strings.Join(paths, " vs ")))
		}
	}
	return collisions
}

// Parse dispatches to the format-specific lossless parser.
func Parse(f Format, raw []byte) (*ParsedFile, error) {
	if len(raw) > MaxPayloadBytes {
		return nil, ErrPayloadTooLarge
	}
	switch f {
	case FormatJSON:
		return ParseJSON(raw)
	case FormatYAML:
		return ParseYAML(raw)
	case FormatPO:
		return ParsePO(raw)
	case FormatXLIFF:
		return ParseXLIFF(raw)
	default:
		return nil, fmt.Errorf("%w: %s", ErrUnsupportedFmt, f)
	}
}

// Export renders translated content into the original raw template byte stream
// without disturbing untouched entries, formatting, BOM, comments, or EOL.
func Export(f Format, raw []byte, translations map[string]string, plurals map[string]map[string]string) ([]byte, error) {
	if len(raw) > MaxPayloadBytes {
		return nil, ErrPayloadTooLarge
	}
	switch f {
	case FormatJSON:
		return ExportJSON(raw, translations)
	case FormatYAML:
		return ExportYAML(raw, translations)
	case FormatPO:
		return ExportPO(raw, translations, plurals)
	case FormatXLIFF:
		return ExportXLIFF(raw, translations)
	default:
		return nil, fmt.Errorf("%w: %s", ErrUnsupportedFmt, f)
	}
}
