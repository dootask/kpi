package sourcemap

import (
	"encoding/json"
	"errors"
	"fmt"
	"path"
	"sort"
	"strings"
)

// MaxSourceMapBytes limits uploaded SourceMap JSON size (8 MB) to prevent OOM.
const MaxSourceMapBytes = 8 * 1024 * 1024

// RawMap represents a standard SourceMap v3 JSON document (strictly offline, never fetched remotely).
type RawMap struct {
	Version        int      `json:"version"`
	File           string   `json:"file"`
	SourceRoot     string   `json:"sourceRoot"`
	Sources        []string `json:"sources"`
	SourcesContent []string `json:"sourcesContent"`
	Names          []string `json:"names"`
	Mappings       string   `json:"mappings"`
}

type mappingEntry struct {
	genCol  int
	srcIdx  int
	srcLine int // 1-based
	srcCol  int // 1-based
	nameIdx int
}

// Consumer provides offline minified-to-original position resolution.
type Consumer struct {
	raw   RawMap
	lines [][]mappingEntry // 0-based generated line index -> sorted entries by genCol
}

// Location is the resolved original source position.
type Location struct {
	Source      string
	Name        string
	Line        int // 1-based
	Column      int // 1-based
	ContextLine string
}

// Parse validates and decodes a SourceMap v3 JSON payload completely offline.
func Parse(data []byte) (*Consumer, error) {
	if len(data) == 0 {
		return nil, errors.New("empty sourcemap payload")
	}
	if len(data) > MaxSourceMapBytes {
		return nil, fmt.Errorf("sourcemap exceeds maximum size (%d bytes)", MaxSourceMapBytes)
	}
	var raw RawMap
	if err := json.Unmarshal(data, &raw); err != nil {
		return nil, fmt.Errorf("invalid sourcemap JSON: %w", err)
	}
	if raw.Version != 3 {
		return nil, fmt.Errorf("unsupported sourcemap version: %d (expected 3)", raw.Version)
	}
	if strings.TrimSpace(raw.Mappings) == "" {
		return nil, errors.New("sourcemap mappings field is empty")
	}

	c := &Consumer{raw: raw}
	if err := c.decodeMappings(); err != nil {
		return nil, err
	}
	return c, nil
}

// Resolve maps a 1-based minified (line, column) to original source location.
func (c *Consumer) Resolve(genLine, genCol int) (Location, bool) {
	if genLine <= 0 || genLine > len(c.lines) {
		return Location{}, false
	}
	entries := c.lines[genLine-1]
	if len(entries) == 0 {
		return Location{}, false
	}
	targetCol := genCol - 1
	if targetCol < 0 {
		targetCol = 0
	}
	// Binary search for greatest entry.genCol <= targetCol
	idx := sort.Search(len(entries), func(i int) bool {
		return entries[i].genCol > targetCol
	}) - 1
	if idx < 0 {
		idx = 0
	}
	e := entries[idx]
	if e.srcIdx < 0 || e.srcIdx >= len(c.raw.Sources) {
		return Location{}, false
	}
	src := c.raw.Sources[e.srcIdx]
	if c.raw.SourceRoot != "" && !strings.HasPrefix(src, c.raw.SourceRoot) {
		src = strings.TrimRight(c.raw.SourceRoot, "/") + "/" + strings.TrimLeft(src, "/")
	}
	name := ""
	if e.nameIdx >= 0 && e.nameIdx < len(c.raw.Names) {
		name = c.raw.Names[e.nameIdx]
	}
	ctxLine := ""
	if e.srcIdx < len(c.raw.SourcesContent) && c.raw.SourcesContent[e.srcIdx] != "" {
		srcLines := strings.Split(c.raw.SourcesContent[e.srcIdx], "\n")
		if e.srcLine >= 1 && e.srcLine <= len(srcLines) {
			ctxLine = strings.TrimSpace(srcLines[e.srcLine-1])
			if len(ctxLine) > 200 {
				ctxLine = ctxLine[:200]
			}
		}
	}
	return Location{
		Source:      src,
		Name:        name,
		Line:        e.srcLine,
		Column:      e.srcCol,
		ContextLine: ctxLine,
	}, true
}

// MatchFilename checks whether a stack frame filename corresponds to a stored minifiedFile.
func MatchFilename(frameFile, minifiedFile string) bool {
	a := strings.ToLower(strings.TrimSpace(frameFile))
	b := strings.ToLower(strings.TrimSpace(minifiedFile))
	if a == "" || b == "" {
		return false
	}
	if a == b {
		return true
	}
	return strings.EqualFold(path.Base(a), path.Base(b))
}

func (c *Consumer) decodeMappings() error {
	rawLines := strings.Split(c.raw.Mappings, ";")
	c.lines = make([][]mappingEntry, len(rawLines))

	prevSrc := 0
	prevSrcLine := 0
	prevSrcCol := 0
	prevName := 0

	for lineIdx, segs := range rawLines {
		if segs == "" {
			continue
		}
		prevGenCol := 0
		parts := strings.Split(segs, ",")
		entries := make([]mappingEntry, 0, len(parts))
		for _, seg := range parts {
			if seg == "" {
				continue
			}
			vals, err := decodeVLQSegment(seg)
			if err != nil {
				return fmt.Errorf("invalid VLQ segment at line %d: %w", lineIdx+1, err)
			}
			if len(vals) < 1 {
				continue
			}
			prevGenCol += vals[0]
			entry := mappingEntry{
				genCol:  prevGenCol,
				srcIdx:  -1,
				nameIdx: -1,
			}
			if len(vals) >= 4 {
				prevSrc += vals[1]
				prevSrcLine += vals[2]
				prevSrcCol += vals[3]
				entry.srcIdx = prevSrc
				entry.srcLine = prevSrcLine + 1
				entry.srcCol = prevSrcCol + 1
				if len(vals) >= 5 {
					prevName += vals[4]
					entry.nameIdx = prevName
				}
			}
			entries = append(entries, entry)
		}
		sort.Slice(entries, func(i, j int) bool {
			return entries[i].genCol < entries[j].genCol
		})
		c.lines[lineIdx] = entries
	}
	return nil
}

const b64Chars = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/"

var b64Lookup [128]int8

func init() {
	for i := range b64Lookup {
		b64Lookup[i] = -1
	}
	for i := 0; i < len(b64Chars); i++ {
		b64Lookup[b64Chars[i]] = int8(i)
	}
}

func decodeVLQSegment(seg string) ([]int, error) {
	out := make([]int, 0, 5)
	i := 0
	for i < len(seg) {
		result := 0
		shift := 0
		for {
			if i >= len(seg) {
				return nil, errors.New("unexpected end of VLQ")
			}
			ch := seg[i]
			i++
			if ch >= 128 || b64Lookup[ch] < 0 {
				return nil, fmt.Errorf("invalid base64 char %q", ch)
			}
			digit := int(b64Lookup[ch])
			cont := (digit & 32) != 0
			digit &= 31
			result += digit << shift
			shift += 5
			if !cont {
				break
			}
			if shift > 30 {
				return nil, errors.New("VLQ overflow")
			}
		}
		neg := (result & 1) == 1
		val := result >> 1
		if neg {
			val = -val
		}
		out = append(out, val)
	}
	return out, nil
}
