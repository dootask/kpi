package media

import (
	"bytes"
	"encoding/binary"
	"errors"
	"image"
	_ "image/gif"
	_ "image/jpeg"
	_ "image/png"
	"os"
	"path/filepath"
	"regexp"
	"strconv"
	"strings"

	"github.com/dootask/proof/internal/model"
)

var (
	ErrActiveContentRejected = errors.New("active web content (HTML/SVG/script) is strictly rejected")
	ErrUnsupportedMediaType  = errors.New("unsupported media format; only PNG, JPEG, WebP, GIF, PDF, MP4, and WebM are allowed")
)

var rejectedExtensions = map[string]bool{
	".html": true, ".htm": true, ".xhtml": true, ".mhtml": true,
	".svg": true, ".svgz": true, ".xml": true, ".xsl": true,
	".js": true, ".mjs": true, ".cjs": true, ".jsx": true, ".ts": true,
	".swf": true, ".exe": true, ".sh": true, ".bat": true, ".php": true,
}

var allowedExtToKind = map[string]string{
	".png":  model.MediaImage,
	".jpg":  model.MediaImage,
	".jpeg": model.MediaImage,
	".webp": model.MediaImage,
	".gif":  model.MediaImage,
	".pdf":  model.MediaPDF,
	".mp4":  model.MediaVideo,
	".m4v":  model.MediaVideo,
	".webm": model.MediaVideo,
}

var activeSignatures = [][]byte{
	[]byte("<html"),
	[]byte("<!doctype"),
	[]byte("<svg"),
	[]byte("<script"),
	[]byte("<?xml"),
	[]byte("<iframe"),
	[]byte("<object"),
	[]byte("<embed"),
}

// ValidateDeclaredUpload validates filename extension and declared MIME type before starting an upload.
func ValidateDeclaredUpload(filename, declaredMime string) (mediaKind string, err error) {
	ext := strings.ToLower(filepath.Ext(strings.TrimSpace(filename)))
	if rejectedExtensions[ext] {
		return "", ErrActiveContentRejected
	}
	lowerMime := strings.ToLower(strings.TrimSpace(declaredMime))
	if strings.Contains(lowerMime, "html") ||
		strings.Contains(lowerMime, "svg") ||
		strings.Contains(lowerMime, "javascript") ||
		strings.Contains(lowerMime, "ecmascript") ||
		strings.Contains(lowerMime, "xml") {
		return "", ErrActiveContentRejected
	}
	if kind, ok := allowedExtToKind[ext]; ok {
		return kind, nil
	}
	switch {
	case strings.HasPrefix(lowerMime, "image/png"),
		strings.HasPrefix(lowerMime, "image/jpeg"),
		strings.HasPrefix(lowerMime, "image/webp"),
		strings.HasPrefix(lowerMime, "image/gif"):
		return model.MediaImage, nil
	case lowerMime == "application/pdf":
		return model.MediaPDF, nil
	case lowerMime == "video/mp4", lowerMime == "video/webm":
		return model.MediaVideo, nil
	default:
		return "", ErrUnsupportedMediaType
	}
}

// SniffBytes inspects magic bytes to confirm a safe browser-native media format and strictly reject HTML/SVG/scripts.
func SniffBytes(head []byte) (mimeType string, mediaKind string, err error) {
	if len(head) == 0 {
		return "", "", ErrUnsupportedMediaType
	}
	sample := head
	if len(sample) > 512 {
		sample = sample[:512]
	}
	trimmed := bytes.TrimSpace(bytes.ToLower(sample))
	for _, sig := range activeSignatures {
		if bytes.HasPrefix(trimmed, sig) || bytes.Contains(trimmed, []byte("<svg")) || bytes.Contains(trimmed, []byte("<html")) || bytes.Contains(trimmed, []byte("<script")) {
			return "", "", ErrActiveContentRejected
		}
	}

	// PNG: 89 50 4E 47 0D 0A 1A 0A
	if len(head) >= 8 && bytes.Equal(head[:8], []byte{0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A}) {
		return "image/png", model.MediaImage, nil
	}
	// JPEG: FF D8 FF
	if len(head) >= 3 && head[0] == 0xFF && head[1] == 0xD8 && head[2] == 0xFF {
		return "image/jpeg", model.MediaImage, nil
	}
	// GIF: GIF87a / GIF89a
	if len(head) >= 6 && (bytes.Equal(head[:6], []byte("GIF87a")) || bytes.Equal(head[:6], []byte("GIF89a"))) {
		return "image/gif", model.MediaImage, nil
	}
	// WebP: RIFF....WEBP
	if len(head) >= 12 && bytes.Equal(head[:4], []byte("RIFF")) && bytes.Equal(head[8:12], []byte("WEBP")) {
		return "image/webp", model.MediaImage, nil
	}
	// PDF: %PDF-
	if len(head) >= 5 && bytes.Equal(head[:5], []byte("%PDF-")) {
		return "application/pdf", model.MediaPDF, nil
	}
	// MP4 / ISO BMFF: ....ftyp
	if len(head) >= 12 && bytes.Equal(head[4:8], []byte("ftyp")) {
		return "video/mp4", model.MediaVideo, nil
	}
	// WebM / EBML: 1A 45 DF A3
	if len(head) >= 4 && bytes.Equal(head[:4], []byte{0x1A, 0x45, 0xDF, 0xA3}) {
		return "video/webm", model.MediaVideo, nil
	}
	return "", "", ErrUnsupportedMediaType
}

// ProbeFile inspects a saved file for MIME type, media kind, dimensions, and basic PDF metadata.
func ProbeFile(filePath string) (mimeType, mediaKind string, width, height, pageCount int, pdfMeta []model.PDFPageMeta, err error) {
	f, err := os.Open(filePath)
	if err != nil {
		return "", "", 0, 0, 0, nil, err
	}
	defer f.Close()

	head := make([]byte, 512)
	n, _ := f.Read(head)
	mimeType, mediaKind, err = SniffBytes(head[:n])
	if err != nil {
		return "", "", 0, 0, 0, nil, err
	}

	switch mediaKind {
	case model.MediaImage:
		if _, err := f.Seek(0, 0); err == nil {
			if mimeType == "image/webp" {
				width, height = parseWebPDimensions(head[:n])
			} else if cfg, _, decErr := image.DecodeConfig(f); decErr == nil {
				width = cfg.Width
				height = cfg.Height
			}
		}
		pageCount = 1
	case model.MediaPDF:
		data, rErr := os.ReadFile(filePath)
		if rErr == nil {
			pdfMeta = InspectBasicPDFMeta(data)
			pageCount = len(pdfMeta)
			if pageCount == 0 {
				pageCount = 1
			}
			if len(pdfMeta) > 0 {
				width = int(pdfMeta[0].Width)
				height = int(pdfMeta[0].Height)
			}
		}
	case model.MediaVideo:
		pageCount = 1
	}
	return mimeType, mediaKind, width, height, pageCount, pdfMeta, nil
}

func parseWebPDimensions(b []byte) (int, int) {
	if len(b) < 30 {
		return 0, 0
	}
	chunk := string(b[12:16])
	switch chunk {
	case "VP8X":
		w := 1 + int(b[24]) | (int(b[25]) << 8) | (int(b[26]) << 16)
		h := 1 + int(b[27]) | (int(b[28]) << 8) | (int(b[29]) << 16)
		return w, h
	case "VP8 ":
		if len(b) >= 30 && b[23] == 0x9d && b[24] == 0x01 && b[25] == 0x2a {
			w := int(binary.LittleEndian.Uint16(b[26:28]) & 0x3fff)
			h := int(binary.LittleEndian.Uint16(b[28:30]) & 0x3fff)
			return w, h
		}
	case "VP8L":
		if len(b) >= 25 && b[20] == 0x2f {
			bits := binary.LittleEndian.Uint32(b[21:25])
			w := int(bits&0x3fff) + 1
			h := int((bits>>14)&0x3fff) + 1
			return w, h
		}
	}
	return 0, 0
}

var (
	rePageObj  = regexp.MustCompile(`/Type\s*/Page\b[^s]`)
	reMediaBox = regexp.MustCompile(`/(?:CropBox|MediaBox)\s*\[\s*([-\d.]+)\s+([-\d.]+)\s+([-\d.]+)\s+([-\d.]+)\s*\]`)
	reRotate   = regexp.MustCompile(`/Rotate\s+(-?\d+)`)
)

// InspectBasicPDFMeta extracts approximate page count, rotation, and CropBox/MediaBox from PDF dictionaries.
func InspectBasicPDFMeta(data []byte) []model.PDFPageMeta {
	// Cap regex scan on very large PDFs to first 2 MB + last 512 KB
	scan := data
	if len(data) > 2*1024*1024 {
		scan = append(append([]byte(nil), data[:1536*1024]...), data[len(data)-512*1024:]...)
	}
	locs := rePageObj.FindAllIndex(scan, -1)
	if len(locs) == 0 {
		return []model.PDFPageMeta{{
			Page:     1,
			Width:    595,
			Height:   842,
			Rotation: 0,
			CropBox:  [4]float64{0, 0, 595, 842},
		}}
	}
	out := make([]model.PDFPageMeta, 0, len(locs))
	for i, loc := range locs {
		start := loc[0] - 256
		if start < 0 {
			start = 0
		}
		end := loc[1] + 512
		if end > len(scan) {
			end = len(scan)
		}
		window := scan[start:end]
		cb := [4]float64{0, 0, 595, 842}
		if m := reMediaBox.FindSubmatch(window); len(m) == 5 {
			x0, _ := strconv.ParseFloat(string(m[1]), 64)
			y0, _ := strconv.ParseFloat(string(m[2]), 64)
			x1, _ := strconv.ParseFloat(string(m[3]), 64)
			y1, _ := strconv.ParseFloat(string(m[4]), 64)
			if x1 > x0 && y1 > y0 {
				cb = [4]float64{x0, y0, x1, y1}
			}
		}
		rot := 0
		if m := reRotate.FindSubmatch(window); len(m) == 2 {
			if r, err := strconv.Atoi(string(m[1])); err == nil {
				rot = ((r % 360) + 360) % 360
			}
		}
		w := cb[2] - cb[0]
		h := cb[3] - cb[1]
		if rot == 90 || rot == 270 {
			w, h = h, w
		}
		out = append(out, model.PDFPageMeta{
			Page:     i + 1,
			Width:    w,
			Height:   h,
			Rotation: rot,
			CropBox:  cb,
		})
	}
	return out
}

var versionSuffixRe = regexp.MustCompile(`(?i)(?:[\s._-]+(?:(?:v|ver|version|rev|r)\s*\d+|final|draft|edit|copy)|[\s._-]*\(\d+\)|[\s._-]+\d{6,8})+$`)

// NormalizeAssetBaseName strips extension and common version suffixes like "_v2", "-final", " (3)"
// to suggest attaching a newly uploaded file to an existing asset without overwriting.
func NormalizeAssetBaseName(filename string) string {
	base := strings.TrimSpace(filepath.Base(filename))
	ext := filepath.Ext(base)
	stem := strings.TrimSuffix(base, ext)
	stem = strings.TrimSpace(versionSuffixRe.ReplaceAllString(stem, ""))
	stem = strings.ToLower(stem)
	stem = strings.NewReplacer("_", " ", "-", " ").Replace(stem)
	return strings.Join(strings.Fields(stem), " ")
}

// SanitizeCSVCell defends against CSV formula injection while preserving readability.
func SanitizeCSVCell(v string) string {
	if v == "" {
		return ""
	}
	switch v[0] {
	case '=', '+', '-', '@', '\t', '\r':
		return "'" + v
	default:
		return v
	}
}
