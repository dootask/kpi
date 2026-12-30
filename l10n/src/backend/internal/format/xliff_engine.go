package format

import (
	"bytes"
	"encoding/xml"
	"fmt"
	"io"
	"sort"
	"strings"
)

type xliffUnitSpan struct {
	id             string
	sourceEndOff   int
	hasTarget      bool
	targetOpenEnd  int
	targetCloseOff int
	targetValue    string
	indent         string
}

func checkXLIFFSafety(raw []byte) error {
	if len(raw) > MaxPayloadBytes {
		return ErrPayloadTooLarge
	}
	upper := bytes.ToUpper(raw)
	if bytes.Contains(upper, []byte("<!DOCTYPE")) || bytes.Contains(upper, []byte("<!ENTITY")) {
		return ErrXXEDetected
	}
	return nil
}

func parseXLIFFInternal(raw []byte) (*ParsedFile, []xliffUnitSpan, error) {
	if err := checkXLIFFSafety(raw); err != nil {
		return nil, nil, err
	}
	hasBOM, eol := detectBOMAndEOL(raw)
	startOff := 0
	if hasBOM {
		startOff = len(utf8BOM)
	}
	body := raw[startOff:]

	dec := xml.NewDecoder(bytes.NewReader(body))
	dec.Strict = true
	dec.Entity = map[string]string{} // disable custom entities

	var (
		depth       int
		entries     []Entry
		spans       []xliffUnitSpan
		dups        []string
		seen        = make(map[string]struct{})
		inUnit      bool
		curEntry    Entry
		curSpan     xliffUnitSpan
		inSource    bool
		inTarget    bool
		inNote      bool
		textBuf     strings.Builder
		foundXLIFF  bool
	)

	for {
		tokStart := int(dec.InputOffset())
		tok, err := dec.Token()
		tokEnd := int(dec.InputOffset())
		if err == io.EOF {
			break
		}
		if err != nil {
			return nil, nil, fmt.Errorf("%w: %v", ErrInvalidSyntax, err)
		}

		switch t := tok.(type) {
		case xml.Directive:
			upper := strings.ToUpper(string(t))
			if strings.Contains(upper, "DOCTYPE") || strings.Contains(upper, "ENTITY") {
				return nil, nil, ErrXXEDetected
			}
		case xml.StartElement:
			depth++
			if depth > MaxNestingDepth {
				return nil, nil, ErrNestingTooDeep
			}
			name := strings.ToLower(t.Name.Local)
			if name == "xliff" {
				foundXLIFF = true
			} else if name == "trans-unit" {
				inUnit = true
				curEntry = Entry{}
				curSpan = xliffUnitSpan{}
				for _, attr := range t.Attr {
					switch strings.ToLower(attr.Name.Local) {
					case "id":
						curEntry.KeyPath = attr.Value
						curEntry.DisplayKey = attr.Value
						curSpan.id = attr.Value
					case "resname":
						if curEntry.Context == "" {
							curEntry.Context = attr.Value
						}
					}
				}
			} else if inUnit {
				switch name {
				case "source":
					inSource = true
					textBuf.Reset()
					curSpan.indent = detectLineIndentBefore(body, tokStart)
				case "target":
					inTarget = true
					textBuf.Reset()
					curSpan.hasTarget = true
					curSpan.targetOpenEnd = startOff + tokEnd
				case "note":
					inNote = true
					textBuf.Reset()
				}
			}
		case xml.CharData:
			if inSource || inTarget || inNote {
				textBuf.Write(t)
			}
		case xml.EndElement:
			depth--
			name := strings.ToLower(t.Name.Local)
			if inUnit {
				switch name {
				case "source":
					curEntry.Source = textBuf.String()
					curSpan.sourceEndOff = startOff + tokEnd
					inSource = false
				case "target":
					curEntry.Target = textBuf.String()
					curSpan.targetValue = curEntry.Target
					curSpan.targetCloseOff = startOff + tokStart
					inTarget = false
				case "note":
					note := strings.TrimSpace(textBuf.String())
					if note != "" {
						curEntry.Comments = append(curEntry.Comments, note)
						if curEntry.Context == "" {
							curEntry.Context = note
						} else {
							curEntry.Context = curEntry.Context + " | " + note
						}
					}
					inNote = false
				case "trans-unit":
					if curEntry.KeyPath != "" {
						if _, dup := seen[curEntry.KeyPath]; dup {
							dups = append(dups, curEntry.KeyPath)
						}
						seen[curEntry.KeyPath] = struct{}{}
						entries = append(entries, curEntry)
						spans = append(spans, curSpan)
					}
					inUnit = false
				}
			}
		}
	}

	if !foundXLIFF {
		return nil, nil, fmt.Errorf("%w: missing <xliff> root element", ErrInvalidSyntax)
	}

	return &ParsedFile{
		Format:             FormatXLIFF,
		Raw:                append([]byte(nil), raw...),
		HasBOM:             hasBOM,
		LineEnding:         eol,
		Entries:            entries,
		DuplicateKeys:      dups,
		SameLeafCollisions: []string{},
		UnknownNodes:       []string{},
	}, spans, nil
}

func detectLineIndentBefore(body []byte, off int) string {
	if off <= 0 || off > len(body) {
		return "      "
	}
	i := off - 1
	for i >= 0 && body[i] != '\n' && body[i] != '\r' {
		i--
	}
	seg := body[i+1 : off]
	for j := 0; j < len(seg); j++ {
		if seg[j] != ' ' && seg[j] != '\t' {
			return string(seg[:j])
		}
	}
	return string(seg)
}

func ParseXLIFF(raw []byte) (*ParsedFile, error) {
	pf, _, err := parseXLIFFInternal(raw)
	return pf, err
}

func ExportXLIFF(raw []byte, translations map[string]string) ([]byte, error) {
	pf, spans, err := parseXLIFFInternal(raw)
	if err != nil {
		return nil, err
	}

	type patch struct {
		start int
		end   int
		rep   []byte
	}
	var patches []patch

	for _, sp := range spans {
		newVal, ok := translations[sp.id]
		if !ok {
			continue
		}
		if sp.hasTarget {
			if newVal == sp.targetValue {
				continue
			}
			var esc bytes.Buffer
			_ = xml.EscapeText(&esc, []byte(newVal))
			patches = append(patches, patch{
				start: sp.targetOpenEnd,
				end:   sp.targetCloseOff,
				rep:   esc.Bytes(),
			})
		} else if sp.sourceEndOff > 0 {
			var esc bytes.Buffer
			_ = xml.EscapeText(&esc, []byte(newVal))
			inserted := pf.LineEnding + sp.indent + "<target>" + esc.String() + "</target>"
			patches = append(patches, patch{
				start: sp.sourceEndOff,
				end:   sp.sourceEndOff,
				rep:   []byte(inserted),
			})
		}
	}

	if len(patches) == 0 {
		return append([]byte(nil), raw...), nil
	}

	sort.Slice(patches, func(i, j int) bool { return patches[i].start < patches[j].start })
	var out bytes.Buffer
	out.Grow(len(raw) + 128)
	cursor := 0
	for _, pt := range patches {
		out.Write(raw[cursor:pt.start])
		out.Write(pt.rep)
		cursor = pt.end
	}
	out.Write(raw[cursor:])
	return out.Bytes(), nil
}
