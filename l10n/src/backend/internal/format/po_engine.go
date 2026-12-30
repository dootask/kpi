package format

import (
	"bytes"
	"fmt"
	"sort"
	"strconv"
	"strings"
)

type poSpan struct {
	start int
	end   int
}

type poBlock struct {
	keyPath       string
	msgctxt       string
	msgid         string
	msgidPlural   string
	msgstr        string
	msgstrSpan    *poSpan
	plurals       map[string]string
	pluralSpans   map[string]poSpan
	comments      []string
	isHeader      bool
}

func makePOKey(msgctxt, msgid string) string {
	if msgctxt == "" {
		return msgid
	}
	return EncodeKeySegment(msgctxt) + "::" + msgid
}

type poLine struct {
	text  string
	start int
	end   int // exclusive, excluding EOL
	eol   string
}

func splitPOLines(raw []byte, startOffset int) []poLine {
	var lines []poLine
	i := startOffset
	n := len(raw)
	for i < n {
		lineStart := i
		for i < n && raw[i] != '\n' && raw[i] != '\r' {
			i++
		}
		lineEnd := i
		eol := ""
		if i < n {
			if raw[i] == '\r' && i+1 < n && raw[i+1] == '\n' {
				eol = "\r\n"
				i += 2
			} else {
				eol = string(raw[i])
				i++
			}
		}
		lines = append(lines, poLine{
			text:  string(raw[lineStart:lineEnd]),
			start: lineStart,
			end:   lineEnd,
			eol:   eol,
		})
	}
	return lines
}

func parsePOInternal(raw []byte) (*ParsedFile, []poBlock, error) {
	if len(raw) > MaxPayloadBytes {
		return nil, nil, ErrPayloadTooLarge
	}
	hasBOM, eol := detectBOMAndEOL(raw)
	offset := 0
	if hasBOM {
		offset = len(utf8BOM)
	}
	lines := splitPOLines(raw, offset)

	var blocks []poBlock
	var cur *poBlock
	var pendingComments []string
	var curField string
	var curPluralIdx string
	var curSpanStart int
	var curSpanEnd int
	hasMsgID := false

	flushFieldSpan := func() {
		if cur == nil || curField == "" {
			return
		}
		if curField == "msgstr" {
			sp := poSpan{start: curSpanStart, end: curSpanEnd}
			cur.msgstrSpan = &sp
		} else if curField == "msgstr_plural" && curPluralIdx != "" {
			if cur.pluralSpans == nil {
				cur.pluralSpans = make(map[string]poSpan)
			}
			cur.pluralSpans[curPluralIdx] = poSpan{start: curSpanStart, end: curSpanEnd}
		}
		curField = ""
		curPluralIdx = ""
	}

	flushBlock := func() {
		flushFieldSpan()
		if cur == nil || !hasMsgID {
			cur = nil
			hasMsgID = false
			return
		}
		if cur.msgid == "" && cur.msgctxt == "" {
			cur.isHeader = true
		}
		cur.keyPath = makePOKey(cur.msgctxt, cur.msgid)
		blocks = append(blocks, *cur)
		cur = nil
		hasMsgID = false
	}

	for _, ln := range lines {
		trimmed := strings.TrimSpace(ln.text)
		if trimmed == "" {
			flushBlock()
			pendingComments = nil
			continue
		}
		if strings.HasPrefix(trimmed, "#") {
			if hasMsgID {
				flushBlock()
			}
			pendingComments = append(pendingComments, trimmed)
			continue
		}

		ensureBlock := func() {
			if cur == nil {
				cur = &poBlock{
					comments: append([]string(nil), pendingComments...),
					plurals:  make(map[string]string),
				}
				pendingComments = nil
			}
		}

		switch {
		case strings.HasPrefix(trimmed, "msgctxt "):
			if hasMsgID {
				flushBlock()
			}
			flushFieldSpan()
			ensureBlock()
			s, err := unquotePOString(strings.TrimSpace(trimmed[len("msgctxt"):]))
			if err != nil {
				return nil, nil, err
			}
			cur.msgctxt = s
			curField = "msgctxt"
		case strings.HasPrefix(trimmed, "msgid_plural "):
			flushFieldSpan()
			ensureBlock()
			s, err := unquotePOString(strings.TrimSpace(trimmed[len("msgid_plural"):]))
			if err != nil {
				return nil, nil, err
			}
			cur.msgidPlural = s
			curField = "msgid_plural"
		case strings.HasPrefix(trimmed, "msgid "):
			if hasMsgID && curField != "msgctxt" {
				flushBlock()
			}
			flushFieldSpan()
			ensureBlock()
			s, err := unquotePOString(strings.TrimSpace(trimmed[len("msgid"):]))
			if err != nil {
				return nil, nil, err
			}
			cur.msgid = s
			hasMsgID = true
			curField = "msgid"
		case strings.HasPrefix(trimmed, "msgstr["):
			flushFieldSpan()
			ensureBlock()
			closeBracket := strings.IndexByte(trimmed, ']')
			if closeBracket < 0 {
				return nil, nil, fmt.Errorf("%w: invalid msgstr[n] syntax", ErrInvalidSyntax)
			}
			idxStr := trimmed[len("msgstr["):closeBracket]
			if _, err := strconv.Atoi(idxStr); err != nil {
				return nil, nil, fmt.Errorf("%w: invalid plural index %q", ErrInvalidSyntax, idxStr)
			}
			rest := strings.TrimSpace(trimmed[closeBracket+1:])
			s, err := unquotePOString(rest)
			if err != nil {
				return nil, nil, err
			}
			cur.plurals[idxStr] = s
			curField = "msgstr_plural"
			curPluralIdx = idxStr
			curSpanStart = ln.start
			curSpanEnd = ln.end
		case strings.HasPrefix(trimmed, "msgstr "):
			flushFieldSpan()
			ensureBlock()
			s, err := unquotePOString(strings.TrimSpace(trimmed[len("msgstr"):]))
			if err != nil {
				return nil, nil, err
			}
			cur.msgstr = s
			curField = "msgstr"
			curSpanStart = ln.start
			curSpanEnd = ln.end
		case strings.HasPrefix(trimmed, "\""):
			if cur == nil || curField == "" {
				return nil, nil, fmt.Errorf("%w: unexpected PO continuation string", ErrInvalidSyntax)
			}
			s, err := unquotePOString(trimmed)
			if err != nil {
				return nil, nil, err
			}
			switch curField {
			case "msgctxt":
				cur.msgctxt += s
			case "msgid":
				cur.msgid += s
			case "msgid_plural":
				cur.msgidPlural += s
			case "msgstr":
				cur.msgstr += s
				curSpanEnd = ln.end
			case "msgstr_plural":
				cur.plurals[curPluralIdx] += s
				curSpanEnd = ln.end
			}
		default:
			return nil, nil, fmt.Errorf("%w: unrecognized PO line: %s", ErrInvalidSyntax, trimmed)
		}
	}
	flushBlock()

	var entries []Entry
	var dups []string
	seen := make(map[string]struct{})
	for _, b := range blocks {
		if b.isHeader {
			continue
		}
		if _, dup := seen[b.keyPath]; dup {
			dups = append(dups, b.keyPath)
		}
		seen[b.keyPath] = struct{}{}
		var pt map[string]string
		if len(b.plurals) > 0 {
			pt = make(map[string]string, len(b.plurals))
			for k, v := range b.plurals {
				pt[k] = v
			}
		}
		entries = append(entries, Entry{
			KeyPath:       b.keyPath,
			DisplayKey:    b.keyPath,
			Context:       b.msgctxt,
			Source:        b.msgid,
			PluralSource:  b.msgidPlural,
			Target:        b.msgstr,
			PluralTargets: pt,
			Comments:      b.comments,
		})
	}

	pf := &ParsedFile{
		Format:             FormatPO,
		Raw:                append([]byte(nil), raw...),
		HasBOM:             hasBOM,
		LineEnding:         eol,
		Entries:            entries,
		DuplicateKeys:      dups,
		SameLeafCollisions: []string{},
		UnknownNodes:       []string{},
	}
	return pf, blocks, nil
}

func ParsePO(raw []byte) (*ParsedFile, error) {
	pf, _, err := parsePOInternal(raw)
	return pf, err
}

func ExportPO(raw []byte, translations map[string]string, plurals map[string]map[string]string) ([]byte, error) {
	pf, blocks, err := parsePOInternal(raw)
	if err != nil {
		return nil, err
	}

	type patch struct {
		start int
		end   int
		rep   []byte
	}
	var patches []patch

	for _, b := range blocks {
		if b.isHeader {
			continue
		}
		if b.msgidPlural != "" {
			if pmap, ok := plurals[b.keyPath]; ok {
				for idx, sp := range b.pluralSpans {
					newVal, exists := pmap[idx]
					if !exists {
						// Map CLDR alias "one"/"other" -> "0"/"1" if caller used CLDR names.
						if idx == "0" {
							newVal, exists = pmap["one"]
						} else if idx == "1" {
							newVal, exists = pmap["other"]
						}
					}
					if !exists || newVal == b.plurals[idx] {
						continue
					}
					formatted := formatPOField(fmt.Sprintf("msgstr[%s]", idx), newVal, pf.LineEnding)
					patches = append(patches, patch{start: sp.start, end: sp.end, rep: []byte(formatted)})
				}
			}
		} else if b.msgstrSpan != nil {
			if newVal, ok := translations[b.keyPath]; ok && newVal != b.msgstr {
				formatted := formatPOField("msgstr", newVal, pf.LineEnding)
				patches = append(patches, patch{start: b.msgstrSpan.start, end: b.msgstrSpan.end, rep: []byte(formatted)})
			}
		}
	}

	if len(patches) == 0 {
		return append([]byte(nil), raw...), nil
	}

	sort.Slice(patches, func(i, j int) bool { return patches[i].start < patches[j].start })
	var out bytes.Buffer
	out.Grow(len(raw) + 64)
	cursor := 0
	for _, pt := range patches {
		out.Write(raw[cursor:pt.start])
		out.Write(pt.rep)
		cursor = pt.end
	}
	out.Write(raw[cursor:])
	return out.Bytes(), nil
}

func unquotePOString(s string) (string, error) {
	s = strings.TrimSpace(s)
	if len(s) < 2 || s[0] != '"' || s[len(s)-1] != '"' {
		return "", fmt.Errorf("%w: invalid PO quoted string %q", ErrInvalidSyntax, s)
	}
	inner := s[1 : len(s)-1]
	var out strings.Builder
	for i := 0; i < len(inner); i++ {
		if inner[i] != '\\' {
			out.WriteByte(inner[i])
			continue
		}
		if i+1 >= len(inner) {
			return "", fmt.Errorf("%w: dangling escape in PO string", ErrInvalidSyntax)
		}
		i++
		switch inner[i] {
		case 'n':
			out.WriteByte('\n')
		case 'r':
			out.WriteByte('\r')
		case 't':
			out.WriteByte('\t')
		case '"':
			out.WriteByte('"')
		case '\\':
			out.WriteByte('\\')
		default:
			out.WriteByte('\\')
			out.WriteByte(inner[i])
		}
	}
	return out.String(), nil
}

func escapePOString(s string) string {
	var b strings.Builder
	for i := 0; i < len(s); i++ {
		switch s[i] {
		case '\\':
			b.WriteString(`\\`)
		case '"':
			b.WriteString(`\"`)
		case '\n':
			b.WriteString(`\n`)
		case '\r':
			b.WriteString(`\r`)
		case '\t':
			b.WriteString(`\t`)
		default:
			b.WriteByte(s[i])
		}
	}
	return b.String()
}

func formatPOField(keyword, val, eol string) string {
	if !strings.Contains(val, "\n") {
		return fmt.Sprintf(`%s "%s"`, keyword, escapePOString(val))
	}
	// Multi-line PO formatting preserving trailing newlines cleanly
	parts := strings.SplitAfter(val, "\n")
	var b strings.Builder
	b.WriteString(keyword + ` ""`)
	for _, part := range parts {
		if part == "" {
			continue
		}
		b.WriteString(eol)
		b.WriteString(`"` + escapePOString(part) + `"`)
	}
	return b.String()
}
