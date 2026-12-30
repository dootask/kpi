package format

import (
	"bytes"
	"encoding/json"
	"fmt"
	"sort"
	"unicode/utf16"
	"unicode/utf8"
)

type jsonSpan struct {
	KeyPath string
	Start   int
	End     int
	Value   string
}

type jsonParser struct {
	data          []byte
	pos           int
	entries       []Entry
	spans         []jsonSpan
	duplicateKeys []string
	unknownNodes  []string
}

func ParseJSON(raw []byte) (*ParsedFile, error) {
	if len(raw) > MaxPayloadBytes {
		return nil, ErrPayloadTooLarge
	}
	hasBOM, eol := detectBOMAndEOL(raw)
	p := &jsonParser{
		data: raw,
		pos:  0,
	}
	if hasBOM {
		p.pos = len(utf8BOM)
	}
	p.skipWS()
	if p.pos >= len(p.data) {
		return nil, fmt.Errorf("%w: empty JSON document", ErrInvalidSyntax)
	}
	if p.data[p.pos] != '{' {
		return nil, fmt.Errorf("%w: root JSON value must be an object", ErrInvalidSyntax)
	}
	if err := p.parseObject("", 1); err != nil {
		return nil, err
	}
	p.skipWS()
	if p.pos != len(p.data) {
		return nil, fmt.Errorf("%w: trailing bytes at offset %d", ErrInvalidSyntax, p.pos)
	}
	return &ParsedFile{
		Format:             FormatJSON,
		Raw:                append([]byte(nil), raw...),
		HasBOM:             hasBOM,
		LineEnding:         eol,
		Entries:            p.entries,
		DuplicateKeys:      p.duplicateKeys,
		SameLeafCollisions: detectSameLeafCollisions(p.entries),
		UnknownNodes:       p.unknownNodes,
	}, nil
}

func ExportJSON(raw []byte, translations map[string]string) ([]byte, error) {
	if len(raw) > MaxPayloadBytes {
		return nil, ErrPayloadTooLarge
	}
	hasBOM, _ := detectBOMAndEOL(raw)
	p := &jsonParser{data: raw}
	if hasBOM {
		p.pos = len(utf8BOM)
	}
	p.skipWS()
	if p.pos >= len(p.data) || p.data[p.pos] != '{' {
		return nil, fmt.Errorf("%w: root JSON value must be an object", ErrInvalidSyntax)
	}
	if err := p.parseObject("", 1); err != nil {
		return nil, err
	}
	p.skipWS()
	if p.pos != len(p.data) {
		return nil, fmt.Errorf("%w: trailing bytes at offset %d", ErrInvalidSyntax, p.pos)
	}

	type patch struct {
		start int
		end   int
		rep   []byte
	}
	var patches []patch
	for _, sp := range p.spans {
		newVal, ok := translations[sp.KeyPath]
		if !ok || newVal == sp.Value {
			continue
		}
		enc, err := encodeJSONString(newVal)
		if err != nil {
			return nil, err
		}
		patches = append(patches, patch{start: sp.Start, end: sp.End, rep: enc})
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

func encodeJSONString(s string) ([]byte, error) {
	var buf bytes.Buffer
	enc := json.NewEncoder(&buf)
	enc.SetEscapeHTML(false)
	if err := enc.Encode(s); err != nil {
		return nil, err
	}
	b := buf.Bytes()
	if len(b) > 0 && b[len(b)-1] == '\n' {
		b = b[:len(b)-1]
	}
	return b, nil
}

func (p *jsonParser) skipWS() {
	for p.pos < len(p.data) {
		switch p.data[p.pos] {
		case ' ', '\t', '\r', '\n':
			p.pos++
		default:
			return
		}
	}
}

func (p *jsonParser) parseObject(prefix string, depth int) error {
	if depth > MaxNestingDepth {
		return ErrNestingTooDeep
	}
	if p.pos >= len(p.data) || p.data[p.pos] != '{' {
		return fmt.Errorf("%w: expected '{' at %d", ErrInvalidSyntax, p.pos)
	}
	p.pos++
	p.skipWS()
	if p.pos < len(p.data) && p.data[p.pos] == '}' {
		p.pos++
		return nil
	}
	seen := make(map[string]struct{})
	for {
		p.skipWS()
		if p.pos >= len(p.data) || p.data[p.pos] != '"' {
			return fmt.Errorf("%w: expected object key string at %d", ErrInvalidSyntax, p.pos)
		}
		key, _, _, err := p.parseString()
		if err != nil {
			return err
		}
		keyPath := JoinKeyPath(prefix, key)
		if _, dup := seen[key]; dup {
			p.duplicateKeys = append(p.duplicateKeys, keyPath)
		}
		seen[key] = struct{}{}

		p.skipWS()
		if p.pos >= len(p.data) || p.data[p.pos] != ':' {
			return fmt.Errorf("%w: expected ':' at %d", ErrInvalidSyntax, p.pos)
		}
		p.pos++
		p.skipWS()
		if p.pos >= len(p.data) {
			return fmt.Errorf("%w: unexpected EOF after ':'", ErrInvalidSyntax)
		}

		switch p.data[p.pos] {
		case '"':
			val, start, end, err := p.parseString()
			if err != nil {
				return err
			}
			p.entries = append(p.entries, Entry{
				KeyPath:    keyPath,
				DisplayKey: keyPath,
				Source:     val,
			})
			p.spans = append(p.spans, jsonSpan{
				KeyPath: keyPath,
				Start:   start,
				End:     end,
				Value:   val,
			})
		case '{':
			if err := p.parseObject(keyPath, depth+1); err != nil {
				return err
			}
		case '[':
			p.unknownNodes = append(p.unknownNodes, keyPath)
			if err := p.skipArray(depth + 1); err != nil {
				return err
			}
		default:
			p.unknownNodes = append(p.unknownNodes, keyPath)
			if err := p.skipPrimitive(); err != nil {
				return err
			}
		}

		p.skipWS()
		if p.pos >= len(p.data) {
			return fmt.Errorf("%w: unexpected EOF in object", ErrInvalidSyntax)
		}
		if p.data[p.pos] == ',' {
			p.pos++
			continue
		}
		if p.data[p.pos] == '}' {
			p.pos++
			return nil
		}
		return fmt.Errorf("%w: expected ',' or '}' at %d", ErrInvalidSyntax, p.pos)
	}
}

func (p *jsonParser) skipArray(depth int) error {
	if depth > MaxNestingDepth {
		return ErrNestingTooDeep
	}
	p.pos++ // '['
	p.skipWS()
	if p.pos < len(p.data) && p.data[p.pos] == ']' {
		p.pos++
		return nil
	}
	for {
		p.skipWS()
		if p.pos >= len(p.data) {
			return fmt.Errorf("%w: unexpected EOF in array", ErrInvalidSyntax)
		}
		switch p.data[p.pos] {
		case '"':
			if _, _, _, err := p.parseString(); err != nil {
				return err
			}
		case '{':
			if err := p.skipObject(depth + 1); err != nil {
				return err
			}
		case '[':
			if err := p.skipArray(depth + 1); err != nil {
				return err
			}
		default:
			if err := p.skipPrimitive(); err != nil {
				return err
			}
		}
		p.skipWS()
		if p.pos >= len(p.data) {
			return fmt.Errorf("%w: unexpected EOF in array", ErrInvalidSyntax)
		}
		if p.data[p.pos] == ',' {
			p.pos++
			continue
		}
		if p.data[p.pos] == ']' {
			p.pos++
			return nil
		}
		return fmt.Errorf("%w: expected ',' or ']' at %d", ErrInvalidSyntax, p.pos)
	}
}

func (p *jsonParser) skipObject(depth int) error {
	if depth > MaxNestingDepth {
		return ErrNestingTooDeep
	}
	p.pos++ // '{'
	p.skipWS()
	if p.pos < len(p.data) && p.data[p.pos] == '}' {
		p.pos++
		return nil
	}
	for {
		p.skipWS()
		if _, _, _, err := p.parseString(); err != nil {
			return err
		}
		p.skipWS()
		if p.pos >= len(p.data) || p.data[p.pos] != ':' {
			return fmt.Errorf("%w: expected ':' at %d", ErrInvalidSyntax, p.pos)
		}
		p.pos++
		p.skipWS()
		if p.pos >= len(p.data) {
			return fmt.Errorf("%w: unexpected EOF", ErrInvalidSyntax)
		}
		switch p.data[p.pos] {
		case '"':
			if _, _, _, err := p.parseString(); err != nil {
				return err
			}
		case '{':
			if err := p.skipObject(depth + 1); err != nil {
				return err
			}
		case '[':
			if err := p.skipArray(depth + 1); err != nil {
				return err
			}
		default:
			if err := p.skipPrimitive(); err != nil {
				return err
			}
		}
		p.skipWS()
		if p.pos >= len(p.data) {
			return fmt.Errorf("%w: unexpected EOF", ErrInvalidSyntax)
		}
		if p.data[p.pos] == ',' {
			p.pos++
			continue
		}
		if p.data[p.pos] == '}' {
			p.pos++
			return nil
		}
		return fmt.Errorf("%w: expected ',' or '}' at %d", ErrInvalidSyntax, p.pos)
	}
}

func (p *jsonParser) skipPrimitive() error {
	start := p.pos
	for p.pos < len(p.data) {
		c := p.data[p.pos]
		if c == ',' || c == '}' || c == ']' || c == ' ' || c == '\t' || c == '\r' || c == '\n' {
			break
		}
		p.pos++
	}
	token := p.data[start:p.pos]
	if len(token) == 0 {
		return fmt.Errorf("%w: empty primitive at %d", ErrInvalidSyntax, start)
	}
	if !json.Valid(token) {
		return fmt.Errorf("%w: invalid primitive %q at %d", ErrInvalidSyntax, string(token), start)
	}
	return nil
}

func (p *jsonParser) parseString() (string, int, int, error) {
	if p.pos >= len(p.data) || p.data[p.pos] != '"' {
		return "", 0, 0, fmt.Errorf("%w: expected '\"' at %d", ErrInvalidSyntax, p.pos)
	}
	start := p.pos
	p.pos++
	var out bytes.Buffer
	for p.pos < len(p.data) {
		c := p.data[p.pos]
		if c == '"' {
			p.pos++
			return out.String(), start, p.pos, nil
		}
		if c < 0x20 {
			return "", 0, 0, fmt.Errorf("%w: unescaped control character in string at %d", ErrInvalidSyntax, p.pos)
		}
		if c != '\\' {
			out.WriteByte(c)
			p.pos++
			continue
		}
		p.pos++
		if p.pos >= len(p.data) {
			return "", 0, 0, fmt.Errorf("%w: unterminated escape", ErrInvalidSyntax)
		}
		esc := p.data[p.pos]
		p.pos++
		switch esc {
		case '"', '\\', '/':
			out.WriteByte(esc)
		case 'b':
			out.WriteByte('\b')
		case 'f':
			out.WriteByte('\f')
		case 'n':
			out.WriteByte('\n')
		case 'r':
			out.WriteByte('\r')
		case 't':
			out.WriteByte('\t')
		case 'u':
			r1, err := p.readHex4()
			if err != nil {
				return "", 0, 0, err
			}
			if utf16.IsSurrogate(r1) {
				if p.pos+6 <= len(p.data) && p.data[p.pos] == '\\' && p.data[p.pos+1] == 'u' {
					p.pos += 2
					r2, err := p.readHex4()
					if err != nil {
						return "", 0, 0, err
					}
					dec := utf16.DecodeRune(r1, r2)
					out.WriteRune(dec)
				} else {
					out.WriteRune(utf8.RuneError)
				}
			} else {
				out.WriteRune(r1)
			}
		default:
			return "", 0, 0, fmt.Errorf("%w: invalid escape \\%c at %d", ErrInvalidSyntax, esc, p.pos-1)
		}
	}
	return "", 0, 0, fmt.Errorf("%w: unterminated string", ErrInvalidSyntax)
}

func (p *jsonParser) readHex4() (rune, error) {
	if p.pos+4 > len(p.data) {
		return 0, fmt.Errorf("%w: truncated \\u escape", ErrInvalidSyntax)
	}
	var val rune
	for i := 0; i < 4; i++ {
		c := p.data[p.pos+i]
		val <<= 4
		switch {
		case c >= '0' && c <= '9':
			val |= rune(c - '0')
		case c >= 'a' && c <= 'f':
			val |= rune(c - 'a' + 10)
		case c >= 'A' && c <= 'F':
			val |= rune(c - 'A' + 10)
		default:
			return 0, fmt.Errorf("%w: invalid hex in \\u escape", ErrInvalidSyntax)
		}
	}
	p.pos += 4
	return val, nil
}
