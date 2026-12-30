package format

import (
	"bytes"
	"fmt"
	"strings"

	"go.yaml.in/yaml/v3"
)

func ParseYAML(raw []byte) (*ParsedFile, error) {
	if len(raw) > MaxPayloadBytes {
		return nil, ErrPayloadTooLarge
	}
	hasBOM, eol := detectBOMAndEOL(raw)
	body := raw
	if hasBOM {
		body = raw[len(utf8BOM):]
	}

	var doc yaml.Node
	if err := yaml.Unmarshal(body, &doc); err != nil {
		return nil, fmt.Errorf("%w: %v", ErrInvalidSyntax, err)
	}
	if doc.Kind == 0 || len(doc.Content) == 0 {
		return &ParsedFile{
			Format:     FormatYAML,
			Raw:        append([]byte(nil), raw...),
			HasBOM:     hasBOM,
			LineEnding: eol,
			Entries:    []Entry{},
		}, nil
	}

	root := doc.Content[0]
	if root.Kind != yaml.MappingNode {
		return nil, fmt.Errorf("%w: root YAML node must be a mapping", ErrInvalidSyntax)
	}

	var entries []Entry
	var duplicates []string
	var unknowns []string
	if err := walkYAMLMapping(root, "", 1, &entries, &duplicates, &unknowns, nil); err != nil {
		return nil, err
	}

	return &ParsedFile{
		Format:             FormatYAML,
		Raw:                append([]byte(nil), raw...),
		HasBOM:             hasBOM,
		LineEnding:         eol,
		Entries:            entries,
		DuplicateKeys:      duplicates,
		SameLeafCollisions: detectSameLeafCollisions(entries),
		UnknownNodes:       unknowns,
	}, nil
}

func ExportYAML(raw []byte, translations map[string]string) ([]byte, error) {
	if len(raw) > MaxPayloadBytes {
		return nil, ErrPayloadTooLarge
	}
	hasBOM, eol := detectBOMAndEOL(raw)
	body := raw
	if hasBOM {
		body = raw[len(utf8BOM):]
	}

	var doc yaml.Node
	if err := yaml.Unmarshal(body, &doc); err != nil {
		return nil, fmt.Errorf("%w: %v", ErrInvalidSyntax, err)
	}
	if doc.Kind == 0 || len(doc.Content) == 0 {
		return append([]byte(nil), raw...), nil
	}
	root := doc.Content[0]
	if root.Kind != yaml.MappingNode {
		return nil, fmt.Errorf("%w: root YAML node must be a mapping", ErrInvalidSyntax)
	}

	changed := false
	var entries []Entry
	var duplicates []string
	var unknowns []string
	err := walkYAMLMapping(root, "", 1, &entries, &duplicates, &unknowns, func(keyPath string, valNode *yaml.Node) {
		if newVal, ok := translations[keyPath]; ok && newVal != valNode.Value {
			valNode.Value = newVal
			valNode.Tag = "!!str"
			changed = true
		}
	})
	if err != nil {
		return nil, err
	}

	// Unmodified export returns exact original bytes (preserving BOM, comments, spacing, quotes, EOL).
	if !changed {
		return append([]byte(nil), raw...), nil
	}

	indent := detectYAMLIndent(body)
	var buf bytes.Buffer
	enc := yaml.NewEncoder(&buf)
	enc.SetIndent(indent)
	if err := enc.Encode(&doc); err != nil {
		return nil, err
	}
	if err := enc.Close(); err != nil {
		return nil, err
	}

	out := buf.Bytes()
	if eol == "\r\n" {
		out = bytes.ReplaceAll(out, []byte("\r\n"), []byte("\n"))
		out = bytes.ReplaceAll(out, []byte("\n"), []byte("\r\n"))
	}
	if hasBOM {
		out = append(append([]byte(nil), utf8BOM...), out...)
	}
	return out, nil
}

func detectYAMLIndent(body []byte) int {
	lines := strings.Split(strings.ReplaceAll(string(body), "\r\n", "\n"), "\n")
	minIndent := 0
	for _, line := range lines {
		trimmed := strings.TrimLeft(line, " ")
		if trimmed == "" || strings.HasPrefix(trimmed, "#") {
			continue
		}
		spaces := len(line) - len(trimmed)
		if spaces > 0 && (minIndent == 0 || spaces < minIndent) {
			minIndent = spaces
		}
	}
	if minIndent >= 2 && minIndent <= 8 {
		return minIndent
	}
	return 2
}

func walkYAMLMapping(
	node *yaml.Node,
	prefix string,
	depth int,
	entries *[]Entry,
	duplicates *[]string,
	unknowns *[]string,
	mutate func(keyPath string, valNode *yaml.Node),
) error {
	if depth > MaxNestingDepth {
		return ErrNestingTooDeep
	}
	seen := make(map[string]struct{})
	for i := 0; i+1 < len(node.Content); i += 2 {
		kNode := node.Content[i]
		vNode := node.Content[i+1]
		keyPath := JoinKeyPath(prefix, kNode.Value)
		if _, dup := seen[kNode.Value]; dup {
			*duplicates = append(*duplicates, keyPath)
		}
		seen[kNode.Value] = struct{}{}

		switch vNode.Kind {
		case yaml.ScalarNode:
			if vNode.Tag == "!!str" || vNode.Tag == "" {
				var comments []string
				if c := strings.TrimSpace(kNode.HeadComment); c != "" {
					comments = append(comments, c)
				}
				if c := strings.TrimSpace(vNode.LineComment); c != "" {
					comments = append(comments, c)
				}
				if mutate != nil {
					mutate(keyPath, vNode)
				}
				*entries = append(*entries, Entry{
					KeyPath:    keyPath,
					DisplayKey: keyPath,
					Context:    strings.Join(comments, " | "),
					Source:     vNode.Value,
					Comments:   comments,
				})
			} else {
				*unknowns = append(*unknowns, keyPath)
			}
		case yaml.MappingNode:
			if err := walkYAMLMapping(vNode, keyPath, depth+1, entries, duplicates, unknowns, mutate); err != nil {
				return err
			}
		default:
			*unknowns = append(*unknowns, keyPath)
		}
	}
	return nil
}
